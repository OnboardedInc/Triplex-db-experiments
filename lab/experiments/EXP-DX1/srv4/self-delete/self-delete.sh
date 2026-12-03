#!/usr/bin/env bash
# [DX-SRV4] Ends the rental of the machine it runs on without any agent or person: a root systemd timer runs this every
# minute (srv4-self-delete.timer, installed by install.sh). It deletes the machine through the provider's API
# (DELETE <API_BASE>/servers/<id> with the key; 204 = done, 404 = already gone) as soon as one of these holds:
#   deadline  the wall clock is past the deadline in the private file;
#   idle      for IDLE_MINUTES (30) no session step has run (no process matching ACTIVITY_PATTERN) and no session
#             container exists (no `docker ps` name starting tx2-); Docker not answering counts as no container;
#   spend     SPEND_BEFORE + hours since ORDERED_EPOCH x PRICE_PER_HOUR reaches SPEND_LIMIT, or session.sh's spend watcher
#             wrote OUT_ROOT/STOP-DELETE-NOW.
# Before the DELETE it writes a log line and tries once to copy the session's evidence to the object storage bucket
# when STORAGE_ENV names a file that exists (a failed copy never stops the delete). A refused DELETE (a wrong key, the
# provider down) is logged and tried again at the next minute, for as long as the trigger holds.
#
#   srv4-self-delete run                    what the timer runs (also by hand)
#   srv4-self-delete dry-run                everything except the DELETE; says what it would have done
#   srv4-self-delete check                  one harmless GET /servers/<id>; prints only the HTTP status
#   srv4-self-delete status                 which triggers hold, idle minutes, spend; no private value
#   srv4-self-delete postpone MINUTES --by NAME    moves the deadline later (1 to 600 minutes) and logs who asked
# There is no command that removes the deadline.
#
# The private file (CONFIG, default /root/srv4-self-delete.env, owned by root, mode 600, never in the repository) holds
# plain KEY=VALUE lines: API_KEY SERVER_ID DEADLINE_EPOCH ORDERED_EPOCH PRICE_PER_HOUR SPEND_BEFORE SPEND_LIMIT and
# optionally IDLE_MINUTES (30) API_BASE (https://api.latitude.sh) OUT_ROOT (/var/tmp/srv2) STORAGE_ENV SESSION_LABEL
# (srv4) POSTPONED_MINUTES. The key, the server ID and the deadline are never printed or logged.
#
# It depends on bash, curl, awk, date and pgrep only (rclone and tar only for the evidence copy, docker only to look
# for containers): no node, no repository checkout, nothing of the session's scripts. Its state is in /run (memory),
# so it keeps working on a full disk; a log line that cannot be written is skipped.
# The environment variables SELF_DELETE_* (CONFIG, STATE, LOG, DOCKER, RCLONE) exist for the Mac tests (test.sh).
set -uo pipefail
umask 077
config=${SELF_DELETE_CONFIG:-/root/srv4-self-delete.env}
state=${SELF_DELETE_STATE:-/run/srv4-self-delete}
logfile=${SELF_DELETE_LOG:-/var/log/srv4-self-delete.log}
docker_cmd=${SELF_DELETE_DOCKER:-docker}
rclone_cmd=${SELF_DELETE_RCLONE:-rclone}
activity_pattern=${SELF_DELETE_ACTIVITY:-EXP-DX1/srv2/session[.]sh}
mode=${1:-}

now() { date +%s; }
stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }
say() { local line; line="$(stamp) [self-delete] $*"; echo "$line"; { echo "$line" >> "$logfile"; } 2>/dev/null || true; }
die() { say "STOP: $*"; exit "${2:-1}"; }
mode_of() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1" 2>/dev/null; }
owner_of() { stat -c %u "$1" 2>/dev/null || stat -f %u "$1" 2>/dev/null; }
# A command with a deadline in seconds, without coreutils' timeout (not on the Mac).
deadline_run() {
  local secs=$1; shift
  "$@" & local pid=$!
  # The watcher holds no output pipe, so a $(...) around this never waits for its sleep.
  ( sleep "$secs"; kill "$pid" 2>/dev/null ) >/dev/null 2>&1 </dev/null & local watch=$!
  wait "$pid"; local rc=$?
  kill "$watch" 2>/dev/null; wait "$watch" 2>/dev/null
  return "$rc"
}

# ---------- the private file: parsed, never sourced ----------
API_KEY= SERVER_ID= DEADLINE_EPOCH= ORDERED_EPOCH= PRICE_PER_HOUR= SPEND_BEFORE= SPEND_LIMIT= IDLE_MINUTES=30
API_BASE=https://api.latitude.sh OUT_ROOT=/var/tmp/srv2 STORAGE_ENV= SESSION_LABEL=srv4 POSTPONED_MINUTES=0
read_config() {
  [[ -f $config ]] || die "no private file at the configured path" 2
  [[ $(mode_of "$config") == 600 ]] || die "the private file must have mode 600" 2
  [[ $(owner_of "$config") == "$(id -u)" ]] || die "the private file must belong to the user that runs this (root on the server)" 2
  local line key value
  while IFS= read -r line || [[ -n $line ]]; do
    [[ -z $line || $line == \#* ]] && continue
    [[ $line =~ ^([A-Z_]+)=([A-Za-z0-9._:/+-]*)$ ]] || die "a line of the private file is not KEY=plain-value" 2
    key=${BASH_REMATCH[1]} value=${BASH_REMATCH[2]}
    case $key in
      API_KEY|SERVER_ID|DEADLINE_EPOCH|ORDERED_EPOCH|PRICE_PER_HOUR|SPEND_BEFORE|SPEND_LIMIT|IDLE_MINUTES|API_BASE|OUT_ROOT|STORAGE_ENV|SESSION_LABEL|POSTPONED_MINUTES)
        printf -v "$key" '%s' "$value";;
      *) die "unknown key $key in the private file" 2;;
    esac
  done < "$config"
  [[ -n $API_KEY && $SERVER_ID =~ ^[A-Za-z0-9_-]+$ && $DEADLINE_EPOCH =~ ^[0-9]{10}$ && $ORDERED_EPOCH =~ ^[0-9]{10}$ &&
     $PRICE_PER_HOUR =~ ^[0-9]+([.][0-9]+)?$ && $SPEND_BEFORE =~ ^[0-9]+([.][0-9]+)?$ && $SPEND_LIMIT =~ ^[0-9]+([.][0-9]+)?$ &&
     $IDLE_MINUTES =~ ^[0-9]+$ && $API_BASE =~ ^https?://[A-Za-z0-9.:-]+$ && $SESSION_LABEL =~ ^[a-z0-9-]+$ && $POSTPONED_MINUTES =~ ^[0-9]+$ ]] ||
    die "the private file lacks a value or has one out of form (API_KEY SERVER_ID DEADLINE_EPOCH ORDERED_EPOCH PRICE_PER_HOUR SPEND_BEFORE SPEND_LIMIT)" 2
  ((IDLE_MINUTES >= 5)) || die "IDLE_MINUTES is at least 5" 2
}

# ---------- the provider's API: the key goes to curl on its standard input, never on a command line ----------
api() {  # $1 method; prints the HTTP status (000 when there was no answer)
  printf 'header = "Authorization: Bearer %s"\nheader = "Accept: application/json"\n' "$API_KEY" |
    curl --config - -sS -o /dev/null -w '%{http_code}' -X "$1" --connect-timeout 10 --max-time 60 "$API_BASE/servers/$SERVER_ID" 2>/dev/null ||
    true
}

# ---------- activity and triggers ----------
spend_now() { awk -v n="$(now)" -v o="$ORDERED_EPOCH" -v p="$PRICE_PER_HOUR" -v b="$SPEND_BEFORE" 'BEGIN{printf "%.2f", b + (n - o) / 3600 * p}'; }
activity() {  # prints "steps containers docker" and keeps the last-active time in the state folder
  mkdir -p "$state"
  local steps containers docker_state=answering out
  steps=$(pgrep -f "$activity_pattern" 2>/dev/null | wc -l | tr -d ' ')
  if out=$(deadline_run 15 "$docker_cmd" ps -q --filter name=^tx2- 2>/dev/null); then containers=$(printf '%s' "$out" | grep -c . || true)
  else containers=0 docker_state=not-answering; fi
  if ((steps > 0 || containers > 0)) || [[ ! -s $state/last-active ]]; then now > "$state/last-active"; fi
  echo "$steps $containers $docker_state"
}
triggers() {  # prints the reasons that hold, one per line
  local t; t=$(now)
  ((t >= DEADLINE_EPOCH)) && echo "deadline"
  local last idle; last=$(cat "$state/last-active" 2>/dev/null || now); idle=$(( (t - last) / 60 ))
  ((idle >= IDLE_MINUTES)) && echo "idle ${idle} min"
  awk -v s="$(spend_now)" -v l="$SPEND_LIMIT" 'BEGIN{exit !(s >= l)}' && echo "spend USD $(spend_now) at the limit $SPEND_LIMIT"
  [[ -e $OUT_ROOT/STOP-DELETE-NOW ]] && echo "spend stop file from session.sh"
  return 0
}

# ---------- the evidence copy (once; never fails the delete) ----------
evidence_copy() {  # $1 "real" or "dry"
  [[ -n $STORAGE_ENV && -f $STORAGE_ENV ]] || { say "evidence copy: no storage file; skipped"; return 0; }
  local line k v AWS_ACCESS_KEY_ID= AWS_SECRET_ACCESS_KEY= S3_ENDPOINT= S3_BUCKET= AWS_DEFAULT_REGION=us-east-1
  while IFS= read -r line || [[ -n $line ]]; do
    line=${line#export }
    [[ $line =~ ^(AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|S3_ENDPOINT|S3_BUCKET|AWS_DEFAULT_REGION)=[\"\']?([^\"\']*)[\"\']?$ ]] || continue
    printf -v "${BASH_REMATCH[1]}" '%s' "${BASH_REMATCH[2]}"
  done < "$STORAGE_ENV"
  [[ -n $AWS_ACCESS_KEY_ID && -n $AWS_SECRET_ACCESS_KEY && -n $S3_ENDPOINT && -n $S3_BUCKET ]] || { say "evidence copy: the storage file lacks a value; skipped"; return 0; }
  local archive target
  archive=$(ls -1 "$OUT_ROOT"/srv2-*-evidence.tar.gz 2>/dev/null | head -1)
  target="s:$S3_BUCKET/evidence/$SESSION_LABEL/self-delete-$(date -u +%Y%m%dT%H%M%SZ)"
  if [[ $1 == dry ]]; then say "DRY RUN: would copy ${archive:-a stream of $OUT_ROOT} to the bucket under evidence/$SESSION_LABEL/"; return 0; fi
  export RCLONE_CONFIG_S_TYPE=s3 RCLONE_CONFIG_S_PROVIDER=Other RCLONE_CONFIG_S_ENV_AUTH=false RCLONE_CONFIG_S_ACCESS_KEY_ID=$AWS_ACCESS_KEY_ID \
    RCLONE_CONFIG_S_SECRET_ACCESS_KEY=$AWS_SECRET_ACCESS_KEY RCLONE_CONFIG_S_ENDPOINT=$S3_ENDPOINT RCLONE_CONFIG_S_REGION=$AWS_DEFAULT_REGION
  local rc
  if [[ -n $archive ]]; then deadline_run 900 "$rclone_cmd" copyto "$archive" "$target.tar.gz" >/dev/null 2>&1; rc=$?
  elif [[ -d $OUT_ROOT ]]; then  # no archive (finish did not run): stream the folder, which needs no free disk
    tar -czf - -C "$(dirname "$OUT_ROOT")" "$(basename "$OUT_ROOT")" 2>/dev/null | deadline_run 900 "$rclone_cmd" rcat "$target-stream.tar.gz" >/dev/null 2>&1; rc=$?
  else say "evidence copy: no $OUT_ROOT; skipped"; return 0; fi
  unset RCLONE_CONFIG_S_ACCESS_KEY_ID RCLONE_CONFIG_S_SECRET_ACCESS_KEY
  if ((rc == 0)); then say "evidence copy: done (evidence/$SESSION_LABEL/)"; else say "evidence copy: failed (exit $rc); deleting anyway"; fi
  return 0
}

# ---------- the modes ----------
case $mode in
run|dry-run)
  read_config
  mkdir -p "$state"
  if [[ $mode == run && -e $state/gone ]]; then exit 0; fi
  pending=0
  if [[ $mode == run && -e $state/delete-pending ]]; then
    # [DX-SRV7] Why: acceptance can leave provisioned resources and billing active.
    # Rejected: treating HTTP 202 as absence or allowing a later idle reset to stop polling.
    pending=1
    code=$(api GET)
    if [[ $code == 404 ]]; then
      : > "$state/gone"
      say "confirmed gone: the provider answered HTTP 404 to the read after an accepted delete"
      exit 0
    fi
    say "delete pending: read answered HTTP $code; sending DELETE again"
  fi
  read -r steps containers docker_state < <(activity)
  reasons=$(triggers)
  if ((pending)); then reasons=${reasons:+$reasons$'\n'}"pending provider deletion"; fi
  if [[ -z $reasons ]]; then
    # One quiet line at most every 10 minutes when nothing holds, so the log shows the timer is alive.
    if (( $(now) / 60 % 10 == 0 )) || [[ $mode == dry-run ]]; then say "alive: no trigger; steps $steps, containers $containers, docker $docker_state, spend USD $(spend_now)"; fi
    exit 0
  fi
  reason_line=$(printf '%s' "$reasons" | paste -sd ';' -)
  say "TRIGGER: $reason_line (steps $steps, containers $containers, docker $docker_state, spend USD $(spend_now))"
  if [[ $mode == dry-run ]]; then
    evidence_copy dry
    say "DRY RUN: would DELETE the server named in the private file through $API_BASE; nothing was deleted"
    exit 0
  fi
  if [[ ! -e $state/evidence-tried ]]; then : > "$state/evidence-tried"; evidence_copy real; fi
  attempt=$(( $(cat "$state/attempts" 2>/dev/null || echo 0) + 1 )); echo "$attempt" > "$state/attempts"
  code=$(api DELETE)
  case $code in
    200|202) : > "$state/delete-pending"; say "delete pending: the provider answered HTTP $code to the delete (attempt $attempt); checking again in 1 minute";;
    204)
      if ((pending)); then
        say "delete pending: the provider answered HTTP 204 to the retry (attempt $attempt); checking again in 1 minute"
      else
        : > "$state/gone"
        say "DELETED: the provider answered HTTP 204 to the delete (attempt $attempt)"
      fi;;
    404) : > "$state/gone"; say "already gone: the provider answered HTTP 404; nothing more to do";;
    *) say "DELETE NOT DONE: the provider answered HTTP $code (attempt $attempt); trying again in 1 minute while the trigger holds";;
  esac
  exit 0;;
check)
  read_config
  code=$(api GET)
  echo "HTTP $code"
  say "check: HTTP $code"
  [[ $code == 200 ]];;
status)
  read_config
  read -r steps containers docker_state < <(activity)
  last=$(cat "$state/last-active" 2>/dev/null || now)
  held=$(triggers | paste -sd ';' -)
  echo "triggers: ${held:-none}"
  echo "idle minutes: $(( ($(now) - last) / 60 )) of $IDLE_MINUTES; steps running: $steps; session containers: $containers; docker: $docker_state"
  echo "spend: USD $(spend_now) of the limit $SPEND_LIMIT; deadline passed: $( (( $(now) >= DEADLINE_EPOCH )) && echo yes || echo no ); postponed so far: $POSTPONED_MINUTES min"
  [[ -e $state/gone ]] && echo "the provider has answered that this server is deleted or gone"
  exit 0;;
postpone)
  minutes=${2:-} by=
  [[ ${3:-} == --by ]] && by=${4:-}
  [[ $minutes =~ ^[0-9]+$ ]] && ((minutes >= 1 && minutes <= 600)) || die "postpone takes 1 to 600 minutes: postpone MINUTES --by NAME" 2
  [[ $by =~ ^[A-Za-z0-9._-]{1,40}$ ]] || die "postpone needs --by NAME (letters, digits, dot, dash, underscore)" 2
  read_config
  new=$((DEADLINE_EPOCH + minutes * 60)) total=$((POSTPONED_MINUTES + minutes))
  tmp=$config.new.$$
  { grep -v -e '^DEADLINE_EPOCH=' -e '^POSTPONED_MINUTES=' "$config"; echo "DEADLINE_EPOCH=$new"; echo "POSTPONED_MINUTES=$total"; } > "$tmp" &&
    chmod 600 "$tmp" && mv -f "$tmp" "$config" || { rm -f "$tmp"; die "could not rewrite the private file (disk full?); the deadline is unchanged"; }
  say "postponed: the deadline moved $minutes minutes later, asked by $by (postponed so far: $total minutes)"
  exit 0;;
*) echo "usage: srv4-self-delete run | dry-run | check | status | postpone MINUTES --by NAME" >&2; exit 2;;
esac
