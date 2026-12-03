#!/usr/bin/env bash
# [DX-SRV4] The self-delete script's tests on the Mac, against stand-in.mjs (no provider is called):
#   bash lab/experiments/EXP-DX1/srv4/self-delete/test.sh NEW_OUT_DIR
# One case per trigger, a wrong key (retried, logged), the provider answering 404 (stops quietly), dry-run, check,
# postpone, a refused private file, an unwritable log (as on a full disk), Docker down, the evidence copy, and a scan of
# every output and log for the key and the server ID. Docker and rclone are stand-in scripts here; the timer's
# one-minute cadence is systemd's and is not tested on the Mac (each tick is one `run`).
set -uo pipefail
out=${1:?usage: test.sh NEW_OUT_DIR}
[[ ! -e $out ]] || { echo "test.sh: give a new folder" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out/bin" "$out/api"
KEY=test-key-$RANDOM$RANDOM SID=test-server-$RANDOM
echo 204 > "$out/api/mode"
node "$here/stand-in.mjs" "$out/api/port" "$out/api" "$KEY" & api_pid=$!
trap 'kill $api_pid 2>/dev/null' EXIT
for i in $(seq 50); do [[ -s $out/api/port ]] && break; sleep 0.1; done
port=$(cat "$out/api/port")
# Stand-ins: docker answers from a file (ids, or "down" to fail); rclone records its call and exits by a file.
printf '#!/usr/bin/env bash\nf=%q\n[[ $(cat "$f" 2>/dev/null) == down ]] && exit 1\ncat "$f" 2>/dev/null\nexit 0\n' "$out/bin/docker-answer" > "$out/bin/docker"
printf '#!/usr/bin/env bash\necho "rclone $1" >> %q\nexit $(cat %q 2>/dev/null || echo 0)\n' "$out/bin/rclone-calls" "$out/bin/rclone-exit" > "$out/bin/rclone"
chmod +x "$out/bin/docker" "$out/bin/rclone"
pass=0 fail=0
ok() { if eval "$2"; then echo "PASS $1"; pass=$((pass + 1)); else echo "FAIL $1   ($2)"; fail=$((fail + 1)); fi; }
requests() { grep -c "\"method\":\"$1\"" "$out/api/requests.jsonl" 2>/dev/null || true; }
newcase() {  # $1 name; then KEY=VALUE overrides of the private file
  c=$out/$1; mkdir -p "$c/out"; : > "$out/api/requests.jsonl"; : > "$out/bin/docker-answer"; : > "$out/bin/rclone-calls"; echo 0 > "$out/bin/rclone-exit"
  local t; t=$(date +%s)
  { echo "API_KEY=$KEY"; echo "SERVER_ID=$SID"; echo "DEADLINE_EPOCH=$((t + 3600))"; echo "ORDERED_EPOCH=$((t - 600))"
    echo "PRICE_PER_HOUR=1.09"; echo "SPEND_BEFORE=0"; echo "SPEND_LIMIT=19"; echo "IDLE_MINUTES=30"
    echo "API_BASE=http://127.0.0.1:$port"; echo "OUT_ROOT=$c/out"; echo "SESSION_LABEL=srv4"; } > "$c/config"
  shift; local kv; for kv in "$@"; do
    grep -v "^${kv%%=*}=" "$c/config" > "$c/config.t"; echo "$kv" >> "$c/config.t"; mv "$c/config.t" "$c/config"; done
  chmod 600 "$c/config"
}
sd() {  # runs the script for the current case; output to $c/stdout (appended)
  SELF_DELETE_CONFIG=$c/config SELF_DELETE_STATE=$c/state SELF_DELETE_LOG=${LOGFILE:-$c/log} SELF_DELETE_DOCKER=$out/bin/docker \
    SELF_DELETE_RCLONE=$out/bin/rclone SELF_DELETE_ACTIVITY="${ACTIVITY:-$c/no-such-step-xyz}" \
    bash "$here/self-delete.sh" "$@" >> "$c/stdout" 2>&1
}
idle_since() { mkdir -p "$c/state"; echo $(( $(date +%s) - $1 * 60 )) > "$c/state/last-active"; }
now=$(date +%s)

# 1. No trigger: nothing is called.
newcase quiet; sd run
ok "quiet: no trigger, no API call" '[[ $(requests DELETE) == 0 && $(requests GET) == 0 ]]'
# 2. Deadline passed: one DELETE with the right key; the second tick calls nothing (gone).
newcase deadline "DEADLINE_EPOCH=$((now - 5))"; sd run; sd run
ok "deadline: DELETE sent once with the right key" '[[ $(requests DELETE) == 1 ]] && grep -q "\"key\":\"right\"" "$out/api/requests.jsonl"'
ok "deadline: logged TRIGGER deadline and DELETED" 'grep -q "TRIGGER: deadline" "$c/log" && grep -q "DELETED: the provider answered HTTP 204" "$c/log"'
# 3. Idle 31 minutes, no step, no container: DELETE.
newcase idle; idle_since 31; sd run
ok "idle 31 min: DELETE" '[[ $(requests DELETE) == 1 ]] && grep -q "TRIGGER: idle 31 min" "$c/log"'
# 4. Idle 10 minutes: nothing.
newcase idle-short; idle_since 10; sd run
ok "idle 10 min: no DELETE" '[[ $(requests DELETE) == 0 ]]'
# 5. A session step running (a process whose command line holds the pattern) resets the idle clock.
newcase step-running; idle_since 45
mkdir -p "$c/EXP-DX1/srv2"; printf 'sleep 20\n' > "$c/EXP-DX1/srv2/session.sh"; bash "$c/EXP-DX1/srv2/session.sh" & step_pid=$!
ACTIVITY='EXP-DX1/srv2/session[.]sh' sd run; kill $step_pid 2>/dev/null; wait $step_pid 2>/dev/null
ok "step running: no DELETE, idle clock reset" '[[ $(requests DELETE) == 0 && $(( $(date +%s) - $(cat "$c/state/last-active") )) -lt 60 ]]'
# 6. A session container (docker ps lists one) resets the idle clock.
newcase container; idle_since 45; echo 0123abcd > "$out/bin/docker-answer"; sd run
ok "container present: no DELETE" '[[ $(requests DELETE) == 0 ]]'
# 7. Docker down counts as no container: idle still deletes, and the log says Docker did not answer.
newcase docker-down; idle_since 31; echo down > "$out/bin/docker-answer"; sd run
ok "docker down: idle DELETE, log says not-answering" '[[ $(requests DELETE) == 1 ]] && grep -q "docker not-answering" "$c/log"'
# 8. Spend at the limit (ordered 18 hours ago at 1.09 an hour = 19.62).
newcase spend "ORDERED_EPOCH=$((now - 18 * 3600))"; sd run
ok "spend 19.62 >= 19: DELETE" '[[ $(requests DELETE) == 1 ]] && grep -q "TRIGGER: spend USD 19.6" "$c/log"'
# 9. session.sh's stop file.
newcase stopfile; date > "$c/out/STOP-DELETE-NOW"; sd run
ok "stop file: DELETE" '[[ $(requests DELETE) == 1 ]] && grep -q "spend stop file" "$c/log"'
# 10. Wrong key: 401, logged, tried again at the next tick; the evidence copy only once.
echo auth > "$out/api/mode"
printf 'AWS_ACCESS_KEY_ID=a\nAWS_SECRET_ACCESS_KEY=b\nS3_ENDPOINT=https://s3.invalid\nS3_BUCKET=bucket\n' > "$out/storage.env"; chmod 600 "$out/storage.env"
newcase wrong-key "API_KEY=not-the-key" "DEADLINE_EPOCH=$((now - 5))" "STORAGE_ENV=$out/storage.env"; sd run; sd run; sd run
ok "wrong key: three ticks, three DELETEs, each with the wrong key" '[[ $(requests DELETE) == 3 && $(grep -c "\"key\":\"wrong\"" "$out/api/requests.jsonl") == 3 ]]'
ok "wrong key: log says HTTP 401 and trying again, attempt 3" 'grep -q "DELETE NOT DONE: the provider answered HTTP 401 (attempt 3); trying again in 1 minute" "$c/log"'
ok "wrong key: evidence copy tried once" '[[ $(wc -l < "$out/bin/rclone-calls" | tr -d " ") == 1 ]]'
ok "wrong key: the wrong key is not in the log or output" '! grep -q "not-the-key" "$c/log" "$c/stdout"'
# 11. The provider answers 404: already gone, stop quietly (no further call).
echo 404 > "$out/api/mode"
newcase gone "DEADLINE_EPOCH=$((now - 5))"; sd run; lines=$(wc -l < "$c/log" | tr -d " "); sd run; sd run
ok "404: one DELETE, then quiet (no call and no log line on the next ticks)" '[[ $(requests DELETE) == 1 ]] && grep -q "already gone: the provider answered HTTP 404" "$c/log" && [[ $(wc -l < "$c/log" | tr -d " ") == $lines ]]'
# 12. A 500 is retried like a wrong key.
echo 500 > "$out/api/mode"
newcase server-error "DEADLINE_EPOCH=$((now - 5))"; sd run; sd run
ok "500: retried" '[[ $(requests DELETE) == 2 ]] && grep -q "HTTP 500 (attempt 2)" "$c/log"'

newcase accepted-present
date > "$c/out/STOP-DELETE-NOW"
echo 202 > "$out/api/mode"; sd run
ok "202: accepted, awaiting confirmed absence" '[[ $(requests DELETE) == 1 && $(requests GET) == 0 && -e $c/state/delete-pending && ! -e $c/state/gone ]] && grep -q "HTTP 202 to the delete" "$c/log"'
mv "$c/out/STOP-DELETE-NOW" "$c/old-trigger"
echo 204 > "$out/api/mode"; sd run
ok "202 then present: GET 200 and another DELETE even after the trigger clears" '[[ $(requests GET) == 1 && $(requests DELETE) == 2 && ! -e $c/state/gone ]] && grep -q "read answered HTTP 200; sending DELETE again" "$c/log"'
echo 404 > "$out/api/mode"; sd run; sd run
ok "202 then absent: GET 404 ends polling" '[[ $(requests GET) == 2 && $(requests DELETE) == 2 && -e $c/state/gone ]] && grep -q "confirmed gone: the provider answered HTTP 404 to the read" "$c/log"'

newcase accepted-server-error "DEADLINE_EPOCH=$((now - 5))"
echo 202 > "$out/api/mode"; sd run
echo 500 > "$out/api/mode"; sd run; sd run; sd run
ok "202 then repeated 500: each tick reads and retries deletion without marking gone" '[[ $(requests GET) == 3 && $(requests DELETE) == 4 && ! -e $c/state/gone ]] && [[ $(grep -c "read answered HTTP 500; sending DELETE again" "$c/log") == 3 ]] && grep -q "HTTP 500 (attempt 4)" "$c/log"'

echo 204 > "$out/api/mode"
# 13. Dry run: everything but the DELETE, and it says so.
newcase dry "DEADLINE_EPOCH=$((now - 5))" "STORAGE_ENV=$out/storage.env"; sd dry-run
ok "dry-run: no DELETE, says what it would do" '[[ $(requests DELETE) == 0 ]] && grep -q "DRY RUN: would DELETE" "$c/stdout" && grep -q "DRY RUN: would copy" "$c/stdout" && [[ ! -e $c/state/gone ]]'
# 14. check: one GET, prints only the status.
newcase check; sd check; rc=$?
ok "check: one GET, prints HTTP 200 only, exit 0" '[[ $(requests GET) == 1 && $(requests DELETE) == 0 && $rc == 0 && $(head -1 "$c/stdout") == "HTTP 200" ]]'
echo auth > "$out/api/mode"; newcase check-wrong "API_KEY=bad"; sd check; rc=$?; echo 204 > "$out/api/mode"
ok "check with a wrong key: HTTP 401, exit 1" '[[ $rc == 1 && $(head -1 "$c/stdout") == "HTTP 401" ]]'
# 15. postpone: moves the deadline, records who asked; refuses 0, negative, over 600, no name; no other command.
newcase postpone; before=$(grep '^DEADLINE_EPOCH=' "$c/config" | cut -d= -f2); sd postpone 45 --by tester-1
after=$(grep '^DEADLINE_EPOCH=' "$c/config" | cut -d= -f2)
ok "postpone 45: deadline +2,700 s, logged with the name, file still mode 600" '[[ $((after - before)) == 2700 ]] && grep -q "moved 45 minutes later, asked by tester-1 (postponed so far: 45 minutes)" "$c/log" && [[ $(stat -c %a "$c/config" 2>/dev/null || stat -f %Lp "$c/config") == 600 ]]'
sd postpone 0 --by x; sd postpone -5 --by x; sd postpone 601 --by x; sd postpone 10
ok "postpone refuses 0, -5, 601 and a missing name; the deadline unchanged" '[[ $(grep "^DEADLINE_EPOCH=" "$c/config" | cut -d= -f2) == $after ]]'
sd remove-deadline; rc=$?
ok "no command removes the deadline" '[[ $rc == 2 ]]'
# 16. A private file with mode 644 is refused, nothing called.
newcase bad-mode "DEADLINE_EPOCH=$((now - 5))"; chmod 644 "$c/config"; sd run
ok "mode 644: refused, no call" '[[ $(requests DELETE) == 0 ]] && grep -q "mode 600" "$c/stdout"'
# 17. The log cannot be written (as on a full disk): the delete still happens.
newcase log-unwritable "DEADLINE_EPOCH=$((now - 5))"; LOGFILE=$c/no-such-folder/log sd run
ok "unwritable log: DELETE still sent" '[[ $(requests DELETE) == 1 && -e $c/state/gone ]]'
# 18. Evidence copy: an archive is copied; without one the folder is streamed; a failing copy does not stop the delete.
newcase evidence-archive "DEADLINE_EPOCH=$((now - 5))" "STORAGE_ENV=$out/storage.env"; date > "$c/out/srv2-A-evidence.tar.gz"; sd run
ok "evidence: archive copied (rclone copyto) before the DELETE" 'grep -q "rclone copyto" "$out/bin/rclone-calls" && [[ $(requests DELETE) == 1 ]]'
newcase evidence-stream "DEADLINE_EPOCH=$((now - 5))" "STORAGE_ENV=$out/storage.env"; date > "$c/out/x.json"; sd run
ok "evidence: no archive, folder streamed (rclone rcat)" 'grep -q "rclone rcat" "$out/bin/rclone-calls" && [[ $(requests DELETE) == 1 ]]'
newcase evidence-fails "DEADLINE_EPOCH=$((now - 5))" "STORAGE_ENV=$out/storage.env"; echo 3 > "$out/bin/rclone-exit"; sd run
ok "evidence copy fails: logged, DELETE still sent" 'grep -q "evidence copy: failed (exit 3); deleting anyway" "$c/log" && [[ $(requests DELETE) == 1 ]]'
# 19. status prints no private value.
newcase status; sd status
ok "status: triggers none, no private value" 'grep -q "^triggers: none" "$c/stdout"'
# 20. Across every case: neither the key nor the server ID in any output or log.
ok "no key and no server ID in any output or log" '! grep -rqs -e "$KEY" -e "$SID" "$out"/*/stdout "$out"/*/log'
echo "self-delete tests: $pass passed, $fail failed"
((fail == 0))
