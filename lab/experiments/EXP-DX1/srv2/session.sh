#!/usr/bin/env bash
# [DX-SRV2] One driver for every step of the rented-server session of srv1/SESSION-PLAN.md (at most 50 US dollars, 1
# billion records). Each step takes its options from ONE settings file and has a --dry-run that goes through the
# step's stages on the Mac toy. It never creates, rents or deletes a machine and holds no provider credential: creation
# stays with the orchestrator, deletion with the last-run driver (step `finish` prepares it and says so).
#
#   On the server (log in as ubuntu; every step runs as root through sudo):
#                             sudo bash lab/experiments/EXP-DX1/srv2/session.sh STEP --settings /root/srv2.settings
#                             sudo bash lab/experiments/EXP-DX1/srv2/run.sh STEP TAG     (the same, detached, logged)
#   On the Mac (dry run):     bash lab/experiments/EXP-DX1/srv2/session.sh STEP --dry-run --settings FILE
#   Spend only:               bash lab/experiments/EXP-DX1/srv2/session.sh spend --settings FILE
#
# STEP: stage carddry a1 a2 a2b a9 a4 b1 b2 b3 b4 b5 b6 b7 a5 a6 a7 a8 b8 finish spend check
#       and the SRV4 plan's steps (srv4/SESSION-PLAN-2.md): q1 (= b4) q2 q3 (= b5) q4 (= b7) p1 p2 p3 p4 r1
# [DX-SRV4] Every fault SRV3's drivers worked around by hand is repaired here (srv4/PREP-2.md has the list).
# The settings file is KEY=VALUE lines (srv2/session.settings.example names every key). It is private: it may hold
# server-side paths and private addresses, never credentials (object storage credentials stay in STORAGE_ENV, a second
# private file read only by `stage`). Nothing in this script or its records names a host, an address or an account.
#
# Every step: refuses when the session's spend estimate plus the step's high estimate plus 30 minutes of cleanup per
# running machine passes STOP_NEW_STEP (46); while it runs, a watcher stops it at DELETE_AT (48) and writes
# $OUT_ROOT/STOP-DELETE-NOW; it records run-record.json (step, commit, image IDs, options, settings digest, spend at
# start and end) in the step's evidence directory, which is where the server run writes it.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
step=${1:?usage: session.sh STEP [--dry-run] --settings FILE}; shift
dry=0 settings= action=
while (($#)); do
  case $1 in --dry-run) dry=1;; --settings) settings=${2:?}; shift;; --action) action=${2:?}; shift;;
    *) echo "session.sh: unknown argument $1" >&2; exit 2;; esac
  shift
done
[[ -n $settings && -f $settings ]] || { echo "session.sh: give --settings FILE" >&2; exit 2; }

# ---------- settings: one file, plain values only (no expansion, no spaces, no shell syntax) ----------
allowed=" SESSION MACHINE COMMIT BUILD OUT_ROOT SCRATCH WAL_ROOT PRICE_PER_HOUR SPEND_BEFORE STOP_NEW_STEP DELETE_AT
  CLEANUP_MINUTES MACHINE_A_STARTED MACHINE_B_STARTED MACHINE_A_ENDED MACHINE_B_ENDED DEMO_ROOT AGED_PGDATA_SOURCE
  AGE_HANDOFF_JSON AGE_HANDOFF_SHA256 SCALE1_IMAGE SCALE1_IMAGE_SHA256 SCALE1_TRANSFER_SHA256 AGE_JAVA AGE_DATOMIC_HOME
  FRESH_PGDATA_SOURCE STORAGE_ENV READ_AHEAD_OFF DX_REMOTE_READER_HOST SECOND_READER_LISTEN SECOND_READER_URL
  MACHINE1_PRIVATE DRY_ROOT DRY_IMAGE DRY_CHECKOUT EVIDENCE_HOST_DIR
  WAL_DEVICE STAGE_CARD_DRY CARD_PERMITS CARD_PARTS VERIFY_SAMPLES REBUILD_DRY_RUN DEMO_TRACE A1_VARIANTS A1_PINS
  A1_SEATS PERMITS_LINE PUBLISH_BESIDE DEMO_TRACE_COMPONENTS READ_OPTIONS_REF STAGED_ROW_LIMIT
  SRV6_LEDGER SRV6_LOSS_CONFIG SRV6_NOTICES_REF SRV6_CATALOGUE_REF SRV6_CATALOGUE_DRIVER SRV6_CATALOGUE_DRIVER_SHA256
  SRV6_CATALOGUE_MARGIN_MS RELEASE_TAG "
allowed=" $(echo $allowed) "
settings_sha256=$( (command -v sha256sum >/dev/null && sha256sum "$settings" || shasum -a 256 "$settings") | cut -d' ' -f1)
while IFS= read -r line || [[ -n $line ]]; do
  [[ -z $line || $line == \#* ]] && continue
  [[ $line =~ ^([A-Z][A-Z0-9_]*)=([A-Za-z0-9_./:,+@=-]*)$ ]] || { echo "session.sh: settings line not KEY=plain-value" >&2; exit 2; }
  [[ $allowed == *" ${BASH_REMATCH[1]} "* ]] || { echo "session.sh: unknown setting ${BASH_REMATCH[1]}" >&2; exit 2; }
  export "${BASH_REMATCH[1]}=${BASH_REMATCH[2]}"
done < "$settings"
need() { local v; for v; do [[ -n ${!v:-} ]] || { echo "session.sh: settings lack $v (step $step)" >&2; exit 2; }; done; }
need SESSION MACHINE COMMIT OUT_ROOT PRICE_PER_HOUR SPEND_BEFORE STOP_NEW_STEP DELETE_AT CLEANUP_MINUTES MACHINE_A_STARTED
[[ $MACHINE == A || $MACHINE == B ]] || { echo "session.sh: MACHINE is A or B" >&2; exit 2; }
[[ $COMMIT =~ ^[a-f0-9]{40}$ ]] || { echo "session.sh: COMMIT is a full 40-hex commit" >&2; exit 2; }
for v in STOP_NEW_STEP DELETE_AT PRICE_PER_HOUR SPEND_BEFORE; do [[ ${!v} =~ ^[0-9]+(\.[0-9]+)?$ ]] || { echo "session.sh: $v is a number" >&2; exit 2; }; done
[[ $(awk -v a="$STOP_NEW_STEP" -v b="$DELETE_AT" 'BEGIN{print (a<b && b<=50)}') == 1 ]] || { echo "session.sh: need STOP_NEW_STEP < DELETE_AT <= 50" >&2; exit 2; }
# [DX-SRV4] Settings with a stated default; a bad value stops here, before any step.
: "${WAL_DEVICE:=none}" "${STAGE_CARD_DRY:=0}" "${CARD_PARTS:=1,2,3}" "${VERIFY_SAMPLES:=1000}" \
  "${REBUILD_DRY_RUN:=on}" "${DEMO_TRACE:=summary}" "${A1_VARIANTS:=control,off-permits4,cut-only}" "${A1_PINS:=old}" \
  "${A1_SEATS:=1,16,256}" "${PERMITS_LINE:=3,6,12}" "${PUBLISH_BESIDE:=1}" "${DEMO_TRACE_COMPONENTS:=gateway}"
: "${READ_OPTIONS_REF:=9892d9205bbf09eea03ff8bcf04724787aad4a68}" "${STAGED_ROW_LIMIT:=2200000000}"
[[ $READ_OPTIONS_REF =~ ^[a-f0-9]{40}$ && $STAGED_ROW_LIMIT =~ ^[1-9][0-9]{0,11}$ ]] || exit 2
# [DX-PRF1] Why: forward the explicit override or the profile's permit count to every tuned card invocation.
# Rejected: a session default that masks changes in the profile.
CARD_PERMITS=$(node "$repo/profiles/v0.1.mjs" server-permits)
export CARD_PERMITS
[[ $WAL_DEVICE =~ ^(none|auto)$ && $STAGE_CARD_DRY =~ ^[01]$ && ( -z $CARD_PERMITS || $CARD_PERMITS =~ ^[1-9][0-9]?$ ) && $CARD_PARTS =~ ^[123](,[123])*$ &&
   $VERIFY_SAMPLES =~ ^[1-9][0-9]{0,4}$ && $REBUILD_DRY_RUN =~ ^(on|off)$ && $DEMO_TRACE =~ ^(off|summary|full)$ &&
   $A1_PINS =~ ^(old|both)$ && $A1_SEATS =~ ^[0-9]+(,[0-9]+)*$ && $PERMITS_LINE =~ ^[0-9]+(,[0-9]+)*$ && $PUBLISH_BESIDE =~ ^[01]$ &&
   $DEMO_TRACE_COMPONENTS =~ ^(node|gateway|tx-jfr|gw-jfr|postgres)(,(node|gateway|tx-jfr|gw-jfr|postgres))*$ ]] ||
  { echo "session.sh: a setting is out of range (WAL_DEVICE STAGE_CARD_DRY CARD_PERMITS CARD_PARTS VERIFY_SAMPLES REBUILD_DRY_RUN DEMO_TRACE A1_* PERMITS_LINE PUBLISH_BESIDE)" >&2; exit 2; }
card_parts_list=${CARD_PARTS//,/ }
# [DX-SRV9] Why: describe and launch use the same card arguments, including the real sequence scope.
# Rejected: a dry description that only confirms the launcher exists.
card_launch_args() {
  card_launch=(--arm "$1" --age "$2" --tape "$3" --profile "$4" --credit-mode rolling6 --window-seconds "$5")
  if [[ $6 == tuned ]]; then
    card_launch+=(--reader tuned)
    if [[ -n $CARD_PERMITS ]]; then card_launch+=(--read-permits "$CARD_PERMITS"); fi
  fi
  if [[ -n ${CROSS:-} ]]; then card_launch+=(--cross-index "$CROSS"); fi
  if [[ ${CARD_LOADED_ONLY:-0} == 1 ]]; then card_launch+=(--loaded-only); fi
}
commits_card() { CARD_LOADED_ONLY=1 "$1" "$2" 2 1B production-S-noburst server-32 300 tuned; }
describe_card() {
  local card_launch=()
  card_launch_args "${@:2}"
  printf '[srv6] card options %s\n' "${card_launch[*]}"
}
if [[ $SESSION == srv6 && $action == srv6-describe ]]; then
  case $step in
    stage|p1|q1|q2|q3) target=srv2/session.sh;;
    finish) target=srv2/finish.sh;;
    removal) target=srv6/removal.sh;;
    commits) target=v01/run.ts;;
    loss) target=srv6/loss.sh;;
    catalogue-pair) target=srv6/catalogue.mjs;;
    *) exit 2;;
  esac
  [[ -f "$here/../$target" ]] || { echo "[srv6] missing driver $target" >&2; exit 2; }
  case $target in *.sh) bash -n "$here/../$target";; *.mjs) node --check "$here/../$target";; esac
  case $step in
    commits) commits_card describe_card "$OUT_ROOT/card";;
    removal) bash "$here/../$target" --describe "$OUT_ROOT" off "$STAGED_ROW_LIMIT"
             bash "$here/../$target" --describe "$OUT_ROOT" on "$STAGED_ROW_LIMIT";;
    catalogue-pair) node "$here/../$target" --describe;;
    loss) role=a; [[ $MACHINE == A ]] || role=b
          printf -v toy_pin '%064d' 0
          bash "$here/../$target" --describe "$role" /toy/pair.json /toy/handoff.json "$toy_pin";;
  esac
  printf '[srv6] driver %s accepts %s\n' "$target" "$step"
  exit 0
fi
if ((dry)); then
  [[ $(uname -s) == Darwin ]] || { echo "session.sh: --dry-run runs on the Mac toy" >&2; exit 2; }
  need DRY_ROOT; [[ $DRY_ROOT == /* ]] || exit 2
  export DOCKER_HOST=unix://$HOME/.colima/triplex2/docker.sock
  # The dry run writes where the server run would, under DRY_ROOT (so /var/tmp/srv2/a4 becomes $DRY_ROOT/var/tmp/srv2/a4).
  root() { printf '%s%s' "$DRY_ROOT" "$1"; }
else
  [[ $(uname -s) == Linux && $EUID == 0 ]] || { echo "session.sh: run it with sudo on the rented Linux machine (the login user is ubuntu; or pass --dry-run on the Mac)" >&2; exit 2; }
  root() { printf '%s' "$1"; }
fi
EVID=$(root "$OUT_ROOT/$step")
export SRV2_STEP=$step   # [DX-SRV4] the step's name inside the functions that steps run in a child bash

# ---------- spend: elapsed machine minutes at PRICE_PER_HOUR, plus what was spent before ----------
# MACHINE_x_STARTED / _ENDED are epoch seconds the orchestrator writes from the provider's order and delete times.
. "$here/lib.sh"
if [[ $SESSION == srv6 && $step != finish ]]; then
  require_srv4_timer
  # [DX-SRV7] Why: bind the operator's release tag to this checkout and dispatch.
  # Rejected: a tag literal in the driver, which becomes stale at the next candidate.
  need RELEASE_TAG
  [[ $RELEASE_TAG =~ ^v[0-9]+\.[0-9]+\.[0-9]+-rc[1-9][0-9]*$ ]] || exit 2
  [[ ${SRV6_DISPATCH:-} == "$step" && $(git -C "$repo" rev-parse HEAD) == "$COMMIT" &&
     $(git -C "$repo" rev-parse --verify "refs/tags/${RELEASE_TAG}^{commit}") == "$COMMIT" ]] || exit 2
  [[ $CARD_PARTS == 2 && $PUBLISH_BESIDE == 1 &&
     $STAGE_CARD_DRY == 0 && $REBUILD_DRY_RUN == on ]] || exit 2
  export TRIPLEX_DATOMIC_FAST_PATHS=save-wire DX_REMOVAL_SUBJECT_CHECK=1 DX_REMOVAL_COMMIT_BOUNDARY=1
  export SRV6_PROFILE=1
  # [DX-PRF1] Why: the aged seal uses legacy declarations, but both arms still start with the release settings.
  # Rejected: admitting a restored copy to the new-database catalogue or changing the DC driver's paired arms.
  export DX_RELEASE_CATALOGUE=archived
  if [[ $step == catalogue-pair ]]; then
    unset DX_RELEASE_CATALOGUE
    export DX_REMOVAL_PER_ACCOUNT=1 DX_PINNED_SHORTCUT=1 DX_PINNED_CUT_LOOKUP=1 DX_RD1_READ_FILTER=1
  fi
  profile_sdk=$(node "$repo/profiles/v0.1.mjs" sdk-env)
  while IFS= read -r setting; do export "$setting"; done <<< "$profile_sdk"
fi
if [[ $SESSION == srv4 ]]; then
  # [DX-SRV5] Why: one machine and the reviewed opt-in read build are the SRV4 contract.
  # Rejected: running an older gateway and interpreting absent read counters as zero.
  [[ $MACHINE == A && -z ${MACHINE_B_STARTED:-} && $PRICE_PER_HOUR == 1.09 && $SPEND_BEFORE == 0 &&
    $STOP_NEW_STEP == 17 && $DELETE_AT == 19 && $CLEANUP_MINUTES == 30 && $CARD_PARTS == 2 && $PUBLISH_BESIDE == 1 &&
    $STAGE_CARD_DRY == 0 && $REBUILD_DRY_RUN == on ]] ||
    { echo "[srv2] invalid SRV4 settings: use the session template" >&2; exit 2; }
  [[ $MACHINE_A_STARTED =~ ^[1-9][0-9]{0,10}$ && $MACHINE_A_STARTED -le $(date +%s) ]] ||
    { echo "[srv2] invalid SRV4 order epoch" >&2; exit 2; }
  case $step in
    check|spend|stage|q1|q2|q3|p1|frame|declaration|finish) ;;
    *) echo "[srv2] $step is outside the SRV4 plan" >&2; exit 2;;
  esac
  if [[ $step != spend && $step != finish ]]; then
    if ((!dry)); then require_srv4_timer; fi
    if ! git -C "$repo" merge-base --is-ancestor "$READ_OPTIONS_REF" "$COMMIT"; then
      if ((dry)); then echo "[srv2] read-options merge pending at dry-run revision"
      else echo "[srv2] REFUSED: approved read-options revision is absent from COMMIT" >&2; exit 2; fi
    fi
    [[ $(git -C "$repo" rev-parse HEAD) == "$COMMIT" ]] || { echo "[srv2] checkout is not COMMIT" >&2; exit 2; }
  fi
fi
guard() {  # refuse a new step past STOP_NEW_STEP; refuse anything past DELETE_AT
  [[ $SESSION != srv6 ]] || return 0 # SRV6 dispatch owns the two-clock admission.
  local spent running high verdict
  read -r spent running < <(spend_now)
  [[ $step != finish ]] || return 0   # [DX-SRV5] Evidence collection is still allowed at either stop line.
  high=$(step_high_minutes "$1")
  verdict=$(awk -v s="$spent" -v h="$high" -v r="$running" -v c="$CLEANUP_MINUTES" -v p="$PRICE_PER_HOUR" -v stop="$STOP_NEW_STEP" -v del="$DELETE_AT" \
    'BEGIN{ f=s+h/60*p*(r>0?r:1)+r*c/60*p; if (s>=del) print "delete"; else if (f>stop) print "refuse " f; else print "ok " f }')
  echo "[srv2] spend so far USD $spent, $running machine(s) running; step $1 high ${high} min; forecast after it: ${verdict#* }"
  case $verdict in
    delete*) mkdir -p "$(root "$OUT_ROOT")"; date -u +%FT%TZ > "$(root "$OUT_ROOT")/STOP-DELETE-NOW"
      echo "[srv2] STOP: spend is at or past USD $DELETE_AT. Copy evidence (session.sh finish) and delete this machine now." >&2; exit 99;;
    refuse*) echo "[srv2] REFUSED: step $1 would end past USD $STOP_NEW_STEP with cleanup; skip it (plan C.2 'If money runs short')." >&2; exit 98;;
  esac
}
watcher() {  # stops the step at DELETE_AT or 25% past the planned ceiling
  [[ $SESSION != srv6 ]] || return 0
  local target=$1 spent running started high reason
  started=$(date +%s); high=$(step_high_minutes "$step")
  while kill -0 "$target" 2>/dev/null; do
    sleep 60
    read -r spent running < <(spend_now)
    reason=
    if [[ $step != finish ]] && awk -v s="$spent" -v d="$DELETE_AT" 'BEGIN{exit !(s>=d)}'; then
      mkdir -p "$(root "$OUT_ROOT")"; date -u +%FT%TZ > "$(root "$OUT_ROOT")/STOP-DELETE-NOW"
      reason="spend USD $spent reached $DELETE_AT; copy evidence and delete"
    elif [[ $SESSION == srv4 ]] && ((!dry && high > 0 && $(date +%s) - started >= high * 75)); then
      reason="25% past the $high-minute ceiling"
    fi
    if [[ -n $reason ]]; then
      echo "[srv2] stopping step $step ($reason)" >&2
      kill -TERM -- "-$target" 2>/dev/null || { pkill -TERM -P "$target" 2>/dev/null; kill -TERM "$target" 2>/dev/null; } || true
      return
    fi
  done
}

# ---------- records ----------
images_json() {
  if ((dry)); then
    if [[ -n ${DRY_IMAGE:-} ]]; then
      printf '[%s]' "$(docker image inspect --format '{"ref":"{{index .RepoTags 0}}","id":"{{.Id}}"}' "$DRY_IMAGE" | paste -sd, -)"
    else printf '[]'; fi
  else
    node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); console.log(JSON.stringify(r.images ?? null))' "$BUILD/BUILD-v0.1.json" 2>/dev/null || echo null
  fi
}
record() {  # $1 phase (start|end), $2 exit code, then option assignments
  local phase=$1 code=$2; shift 2
  mkdir -p "$EVID"
  local spent running; read -r spent running < <(spend_now)
  SRV2_REPO=$repo node -e '
    const [file, phase, code, step, machine, commit, sha, dry, spent, running, images, ...opts] = process.argv.slice(1);
    const fs = require("fs"); const prev = phase === "end" ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    const at = new Date().toISOString();
    const git = (...a) => require("child_process").execFileSync("git", ["-C", process.env.SRV2_REPO, ...a], { encoding: "utf8" }).trim();
    const rec = { ...prev, step, machine, commit, settingsSha256: sha, mode: dry === "1" ? "mac-dry-run" : "server",
      // [DX-SRV4] The code that ran, on the server as on the Mac: a driver wrapper or an edited copy shows as dirty files.
      codeRan: git("rev-parse", "HEAD"), dirtyFiles: git("status", "--porcelain").split("\n").filter(Boolean),
      environment: { DOCKER_HOST: process.env.DOCKER_HOST ?? null, DX_V01_BUILD_RECEIPT: process.env.DX_V01_BUILD_RECEIPT ?? null,
        buildToolsOnPath: (process.env.PATH ?? "").split(":").some((p) => p.endsWith("/tools/bin")) },
      images: JSON.parse(images), options: Object.fromEntries(opts.map((o) => [o.slice(0, o.indexOf("=")), o.slice(o.indexOf("=") + 1)])) };
    rec[phase] = { at, spendUsd: Number(spent), runningMachines: Number(running), ...(phase === "end" ? { exit: Number(code) } : {}) };
    fs.writeFileSync(file, JSON.stringify(rec, null, 2) + "\n");' \
    "$EVID/run-record.json" "$phase" "$code" "$step" "$MACHINE" "$COMMIT" "$settings_sha256" "$dry" "$spent" "$running" "$(images_json)" "$@"
}
run_step() {  # runs "$@" in its own process group with the spend watcher beside it; records start and end
  local opts=() code
  while [[ $1 != -- ]]; do opts+=("$1"); shift; done; shift
  guard "$step"
  record start 0 ${opts[@]+"${opts[@]}"}
  set +e
  # Its own process group where the command is a program (setsid on the server), so the watcher stops all of it.
  if [[ $SESSION != srv6 && $(type -t "$1") != function ]] && command -v setsid >/dev/null; then setsid "$@" & else ( "$@" ) & fi
  local pid=$!
  watcher "$pid" & local w=$!
  wait "$pid"; code=$?
  kill "$w" 2>/dev/null; wait "$w" 2>/dev/null
  set -e
  record end "$code" ${opts[@]+"${opts[@]}"}
  echo "[srv2] step $step exit $code; record $EVID/run-record.json"
  return "$code"
}
heavy() { node "$repo/lab/bin/heavy.mjs" --label "DX-SRV2-dry-$step-$1" -- "${@:2}"; }

# ---------- the server's shared functions (the pages' part(), arm(), rd5_arm(), ACT7's prepare/held/discard) ----------
server_env() {
  need BUILD SCRATCH WAL_ROOT AGED_PGDATA_SOURCE AGE_HANDOFF_JSON AGE_HANDOFF_SHA256 SCALE1_IMAGE SCALE1_IMAGE_SHA256 \
    SCALE1_TRANSFER_SHA256 AGE_JAVA AGE_DATOMIC_HOME
  [[ -f $BUILD/BUILD-v0.1.json ]] || { echo "session.sh: no build at $BUILD (run stage first)" >&2; exit 2; }
  [[ $(node -p 'require(process.argv[1]).source' "$BUILD/BUILD-v0.1.json") == "$COMMIT" ]] || { echo "session.sh: the build is not COMMIT" >&2; exit 2; }
  cd "$BUILD/repository"
  [[ $(git rev-parse HEAD) == "$COMMIT" ]] || { echo "session.sh: the build checkout at $BUILD/repository is not COMMIT" >&2; exit 2; }
  export SCORECARD_WAL_DIRECTORY=$WAL_ROOT/card-wal WAL_DIR=$WAL_ROOT/study-wal
  # [DX-SRV4] What SRV3's drivers passed by hand: the Docker socket (scale1/bench.ts physical() asserts it), the build
  # receipt (v01/source.ts verifyBuild) and the build's tools first on PATH, for every program a step starts; and the two
  # WAL folders the card's and the study's preflight require.
  export DOCKER_HOST=unix:///var/run/docker.sock DX_V01_BUILD_RECEIPT=$BUILD/BUILD-v0.1.json PATH=$BUILD/tools/bin:$PATH
  mkdir -p "$SCORECARD_WAL_DIRECTORY" "$WAL_DIR"
}
part() {  # $1 part, $2 new copy, $3 campaign, $4 fresh|1B, $5 tape, $6 profile, $7 window seconds, $8 reader; $EXTRA; $CROSS
  local source aged=() card_launch=()
  if [[ $4 == 1B ]]; then source=${PART_SOURCE:-$AGED_PGDATA_SOURCE}; aged=(--aged-bundle "$AGE_HANDOFF_JSON" --aged-bundle-sha256 "$AGE_HANDOFF_SHA256")
  else need FRESH_PGDATA_SOURCE; source=$FRESH_PGDATA_SOURCE; fi
  card_launch_args "$1" "${@:4}"
  env "PATH=$BUILD/tools/bin:$PATH" "DX_V01_BUILD_RECEIPT=$BUILD/BUILD-v0.1.json" ${EXTRA:-} \
    "AGE_JAVA=$AGE_JAVA" "AGE_DATOMIC_HOME=$AGE_DATOMIC_HOME" DX_W1_SERIAL_APPLY=0 PREP1_LOOKUP_EVERY=0 \
    ${DX_DRY_RUN_FIRST_OFFER:+DX_DRY_RUN_FIRST_OFFER=1} \
    "$BUILD/tools/bin/node" lab/bin/scorecard.mjs --commit "$COMMIT" --out "$3" "${card_launch[@]}" \
    --jvm j21-g1 --write-jvm j21-g1 --tx-jvm j25-zgc --wal-directory "$SCORECARD_WAL_DIRECTORY" \
    --seed "$SCALE1_IMAGE" --image-sha256 "$SCALE1_IMAGE_SHA256" --transfer-sha256 "$SCALE1_TRANSFER_SHA256" \
    "${aged[@]}" --pgdata-source "$source" --pgdata "$2"
}
card_parts() {  # $1 campaign, $2 "1 2 3" or "1 2", then part's $4..$8
  local out=$1 parts=$2 n; shift 2
  for n in $parts; do
    local copy=$SCRATCH/card-$n-$$
    make_copy "$copy" "${PART_SOURCE:-}" || return 1
    part "$n" "$copy" "$out" "$@" || { remove_copy "$copy"; return 1; }
    remove_copy "$copy"
  done
}
rd5_arm() {  # $1 new copy, $2 new campaign directory, $3 deadline ms, $4 permits, $5 prefetch, $6 read-ahead off, $7 cache MiB
  env "PATH=$BUILD/tools/bin:$PATH" "DX_V01_BUILD_RECEIPT=$BUILD/BUILD-v0.1.json" \
    "AGE_JAVA=$AGE_JAVA" "AGE_DATOMIC_HOME=$AGE_DATOMIC_HOME" DX_RD3_PINNED_SAVES=1 "DX_RD3_WINDOWS=${DX_RD3_WINDOWS:-random}" \
    "DX_RD3_READ_PERMITS=$4" "DX_RD5_READ_PREFETCH=$5" "DX_RD5_READ_AHEAD_OFF=$6" "DX_RD5_READ_CACHE_MIB=$7" \
    ${DX_REMOTE_READER_HOST:+DX_REMOTE_READER_HOST=$DX_REMOTE_READER_HOST} ${DX_RD5_SECOND_READER:+DX_RD5_SECOND_READER=$DX_RD5_SECOND_READER} \
    DX_W1_SERIAL_APPLY=0 PREP1_LOOKUP_EVERY=0 \
    "DX_RD1_PGDATA_SOURCE=$AGED_PGDATA_SOURCE" DX_RD1_LADDER=pinned-saves "DX_RD1_PGDATA=$1" \
    ${DX_DRY_RUN_FIRST_OFFER:+DX_DRY_RUN_FIRST_OFFER=1} \
    bash lab/experiments/EXP-DX1/v01/study-server.sh "$COMMIT" "$2" "$3" "$SCALE1_IMAGE" "$SCALE1_IMAGE_SHA256" \
    "$SCALE1_TRANSFER_SHA256" 1B per-person-ordered j21-g1 "$AGE_HANDOFF_JSON" "$AGE_HANDOFF_SHA256" "" "" \
    j25-zgc "$WAL_DIR" j21-g1 rolling6
}
rd5_config() {  # $1 name, $2 permits, $3 read-ahead off, $4 cache MiB, $5 minutes until its deadline
  local copy=$SCRATCH/rd5-$1-$$
  # [DX-SRV4] SRV2_STEP: this runs in a child bash where `step` is not set (SRV3's a2 wrote to $OUT_ROOT/pf3 for that).
  mkdir -p "$OUT_ROOT/$SRV2_STEP/$1"
  make_copy "$copy" || return 1
  rd5_arm "$copy" "$OUT_ROOT/$SRV2_STEP/$1/campaign" $(( $(date +%s%3N) + $5 * 60 * 1000 )) "$2" 1 "$3" "$4"; local c=$?
  remove_copy "$copy"; return $c
}
pinned_variant() {  # $1 variant (control|off-permits4|cut-only); the off ladder of the pinned pair, old pin, 1/16/256 seats
  local copy=$SCRATCH/pair-$1-$$ out=$OUT_ROOT/a1/$1
  mkdir -p "$out"; make_copy "$copy" || return 1
  # [DX-SRV4] Pins and seats from the settings (A1_PINS, A1_SEATS): machine A's extras.sh ran both pins at 16 seats.
  env "PATH=$BUILD/tools/bin:$PATH" "DX_V01_BUILD_RECEIPT=$BUILD/BUILD-v0.1.json" \
    "AGE_JAVA=$AGE_JAVA" "AGE_DATOMIC_HOME=$AGE_DATOMIC_HOME" DX_RD2_PINNED_PAIR=1 \
    "DX_RD2_PAIR_VARIANT=$1" "DX_RD2_PAIR_PINS=${A1_PINS:-old}" "DX_RD2_PAIR_SEATS=${A1_SEATS:-1,16,256}" \
    "DX_RD1_PGDATA_SOURCE=$AGED_PGDATA_SOURCE" DX_RD1_LADDER=off "DX_RD1_PGDATA=$copy" \
    ${DX_DRY_RUN_FIRST_OFFER:+DX_DRY_RUN_FIRST_OFFER=1} \
    bash lab/experiments/EXP-DX1/v01/study-server.sh "$COMMIT" "$out/pair" $(( $(date +%s%3N) + 20 * 60 * 1000 )) "$SCALE1_IMAGE" "$SCALE1_IMAGE_SHA256" \
    "$SCALE1_TRANSFER_SHA256" 1B per-person-ordered j21-g1 "$AGE_HANDOFF_JSON" "$AGE_HANDOFF_SHA256" "" "" \
    j25-zgc "$WAL_DIR" j21-g1 rolling6; local c=$?
  remove_copy "$copy"; return $c
}
demo_up() {  # bring-up of the sealed working copy with the given options; prints DEMO READY
  need DEMO_ROOT
  # [DX-SRV4] Tracing (DEMO_TRACE, default summary; SRV3 ran the demo with tracing forced off) with only the recorders in
  # DEMO_TRACE_COMPONENTS (default gateway: the gateway's own spans; summary alone would also log every PostgreSQL
  # statement's duration and run JFR on the transactor and gateways, too much beside 256 readers), and, on the backfilled
  # copy, DEMO_INDEXED_COPY=1 (its native t and datom count are above the seal's).
  env "$@" DEMO_ROOT="$DEMO_ROOT" DEMO_ORIGINAL="${DEMO_ORIGINAL_OVERRIDE:-$AGED_PGDATA_SOURCE}" DEMO_HANDOFF="$AGE_HANDOFF_JSON" \
    DEMO_TRACE_LEVEL="${DEMO_TRACE:-summary}" TRIPLEX_TRACE_COMPONENTS="${DEMO_TRACE_COMPONENTS:-gateway}" \
    ${DEMO_ORIGINAL_OVERRIDE:+DEMO_INDEXED_COPY=1} bash lab/experiments/EXP-DX1/srv2/demo-up.sh --reset
  scan_stats "$OUT_ROOT/$SRV2_STEP/scan-stats-start.json"
}
demo_down() {  # [DX-SRV4] the readers' scan-stats (the read guard's counters among them) and the stack's traces first
  scan_stats "$OUT_ROOT/$SRV2_STEP/scan-stats-end.json" || true
  local prefix; prefix=$(cat "$DEMO_ROOT/stack.prefix" 2>/dev/null || true)
  env DEMO_ROOT="$DEMO_ROOT" bash demo/server-down.sh
  if [[ -n $prefix && -d $DEMO_ROOT/state/evidence/$prefix ]]; then
    tar -czf "$OUT_ROOT/$SRV2_STEP/stack-$prefix.tar.gz" -C "$DEMO_ROOT/state/evidence" "$prefix" && rm -rf --one-file-system "$DEMO_ROOT/state/evidence/$prefix"
  fi
}
scan_stats() {  # $1 file: GET /v2/admin/scan-stats of the main reader and of the question reader when one runs
  local ready=$DEMO_ROOT/ready.json port
  [[ -f $ready ]] || return 0
  mkdir -p "$(dirname "$1")"
  port=$(node -p 'require(process.argv[1]).readPort' "$ready")
  { printf '{"at":"%s","main":' "$(date -u +%FT%TZ)"; curl -fsS --max-time 10 "http://127.0.0.1:$port/v2/admin/scan-stats" || printf null
    printf ',"question":'; curl -fsS --max-time 10 "http://127.0.0.1:$((port + 10))/v2/admin/scan-stats" 2>/dev/null || printf null; printf '}\n'; } > "$1"
  node -e 'const x=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); console.log("[srv2] read guard " + JSON.stringify(x.main?.pinnedShortcut?.cutLookupGuard ?? null))' "$1"
}
act7_prepare() { PREPARED_PGDATA=$SCRATCH/act7-prepared-$$ PREPARED_WAL=$WAL_ROOT/act7-wal-$$; export PREPARED_PGDATA PREPARED_WAL
  bash lab/experiments/EXP-DX1/actv-lazy/act7/prepare-copy.sh "$1" "$PREPARED_PGDATA" "$PREPARED_WAL"; }
act7_discard() { rm -rf --one-file-system "$PREPARED_PGDATA" "$PREPARED_WAL"; }
held() {  # the rest of the environment comes from the caller; $TEMPLATE and $DX_LAZY_OUT set
  # [DX-SRV2] The held account's compiler stamp (srv2/stamp.ts): printed before the run; when the runner writes
  # held-setup.json (at enrolment, before the first Publish window) the stored stamp is compared with this build's and
  # a difference stops the runner before any Publish (the runner's own assertion in account.ts is the second stop).
  "$BUILD/tools/bin/node" --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv2/stamp.ts build
  setsid env "PATH=$BUILD/tools/bin:$PATH" "DX_V01_BUILD_RECEIPT=$BUILD/BUILD-v0.1.json" "$@" \
    bash lab/experiments/EXP-DX1/actv-lazy/join/held-server.sh \
    "$COMMIT" "$SCALE1_IMAGE" "$SCALE1_IMAGE_SHA256" "$SCALE1_TRANSFER_SHA256" \
    "$TEMPLATE" "$PREPARED_PGDATA" "$PREPARED_WAL" "$DX_LAZY_OUT" & local runner=$! setup=
  trap 'kill -TERM -- "-$runner" 2>/dev/null || true; wait "$runner" || true; exit 143' TERM
  while kill -0 "$runner" 2>/dev/null && [[ -z $setup ]]; do
    # [DX-SRV4] `|| true`: until the runner makes DX_LAZY_OUT, find fails, and under the step's `set -e` that ended the step
    # (found by srv4/first-action; no held run had reached this line on a server).
    setup=$(find "$DX_LAZY_OUT" -name held-setup.json -print -quit 2>/dev/null || true); sleep 2
  done
  if [[ -n $setup ]] && ! "$BUILD/tools/bin/node" --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv2/stamp.ts check "$setup"; then
    kill -TERM -- "-$runner" 2>/dev/null; wait "$runner"; return 4
  fi
  local code=0
  wait "$runner" || code=$?
  trap - TERM
  return "$code"
}
# Fixed comparison arms: the product's save path on the fast writers (S2 arm C).
comparison_product_opts="DX_S2_PRODUCT=1 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_HINTS=1 TX2_GENERAL_PREFETCH=1"
read_opts() { printf 'DX_READ_PREFETCH=1%s DX_V01_SAMPLE_EVERY=1' "$([[ ${READ_AHEAD_OFF:-0} == 1 ]] && printf ' DX_READ_AHEAD_OFF=1')"; }

# ---------- Mac dry runs (toy equivalents; each under one ordinary heavy token; times diagnostic) ----------
dry_card() {  # $1 name, then env assignments for the toy card (v01/mac.ts --fixture)
  need DRY_CHECKOUT
  local name=$1; shift
  (cd "$repo" && env DX_V01_TAPE=${TOY_TAPE:-production-S-noburst} DX_V01_READER=tuned ${CARD_PERMITS:+DX_V01_READ_PERMITS=$CARD_PERMITS} "$@" \
    node "$repo/lab/bin/heavy.mjs" --label "DX-SRV2-dry-$step-$name" -- \
    node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/v01/mac.ts --fixture "$(git -C "$DRY_CHECKOUT/repository" rev-parse HEAD)" "$DRY_CHECKOUT" per-person-ordered rolling6)
  local f; f=$(ls -d "$DRY_CHECKOUT"/repository/runs/DX-V01/fixture-* | tail -1)
  mkdir -p "$EVID"; tar -czf "$EVID/$name.tar.gz" -C "$(dirname "$f")" "$(basename "$f")"
  cp "$f/SCORECARD-v0.1.md" "$EVID/$name-SCORECARD.md"
  node --no-warnings --experimental-transform-types "$here/dry-check.ts" card "$f" "$@"
}
dry_gate() {  # $1 name, $2 script (relative to the repository), then its arguments after OUT
  local name=$1 script=$2; shift 2
  mkdir -p "$EVID"
  (cd "$repo" && heavy "$name" bash "$script" "$EVID/$name" "$@")
}
dry_stack_gate() {  # $1 name, $2 script taking REPO OUT [SCRIPT] (xq6/xq7 gates), then its script argument
  local name=$1 script=$2; shift 2
  mkdir -p "$EVID"
  (cd "$repo" && heavy "$name" bash "$script" "$repo" "$EVID/$name" "$@")
}
plan_dry() {  # the server commands of this step, with every page script checked present and parseable at COMMIT
  local f
  for f in "$@"; do
    git -C "$repo" cat-file -e "$COMMIT:$f" 2>/dev/null || { echo "[srv2] MISSING at COMMIT: $f" >&2; return 1; }
    [[ $f != *.sh ]] || git -C "$repo" show "$COMMIT:$f" | bash -n || { echo "[srv2] bash syntax error: $f" >&2; return 1; }
  done
  echo "[srv2] $# page scripts present at ${COMMIT:0:9}: $*"
}

# ---------- the steps ----------
case $step in
spend)
  read -r s r < <(spend_now); echo "session spend USD $s; machines running $r; no new step past USD $STOP_NEW_STEP; delete at USD $DELETE_AT"; exit 0;;
check)  # settings and scripts only; no stack
  plan_dry lab/experiments/EXP-DX1/v01/build.ts demo/server-up.sh lab/experiments/EXP-DX1/srv2/demo-up.sh demo/server-down.sh lab/bin/scorecard.mjs \
    lab/experiments/EXP-DX1/v01/study-server.sh lab/experiments/EXP-DX1/actv-lazy/join/held-server.sh \
    lab/experiments/EXP-DX1/actv-lazy/act7/prepare-copy.sh lab/experiments/EXP-DX1/rd5/second-reader.sh \
    lab/experiments/EXP-DX1/xq1/server.ts lab/experiments/EXP-DX1/xq3/server.ts lab/experiments/EXP-DX1/xq6/server.ts \
    lab/experiments/EXP-DX1/xq7/server.ts lab/experiments/EXP-DX1/xq10/server.ts lab/experiments/EXP-DX1/api1/server.ts \
    lab/experiments/EXP-DX1/jrn1/probe.ts lab/experiments/EXP-DX1/w3/threads-sampler.sh lab/experiments/EXP-DX1/srv2/session.sh \
    lab/experiments/EXP-DX1/srv2/wal-disk.sh lab/experiments/EXP-DX1/srv2/run.sh lab/experiments/EXP-DX1/xq1/long-post.ts \
    lab/experiments/EXP-DX1/srv4/self-delete/self-delete.sh lab/experiments/EXP-DX1/srv4/self-delete/install.sh \
    lab/experiments/EXP-DX1/srv4/protect/stack.ts lab/experiments/EXP-DX1/srv4/protect/run.ts lab/experiments/EXP-DX1/erase1/erase1.clj \
    lab/experiments/EXP-DX1/srv2/bootstrap.sh lab/experiments/EXP-DX1/srv5/run-probe.sh \
    lab/experiments/EXP-DX1/srv5/frame.ts lab/experiments/EXP-DX1/srv5/frame-matrix.mjs lab/experiments/EXP-DX1/srv5/declaration.ts
  guard check; exit 0;;
stage)  # A0 / B0: build at COMMIT, fetch and check the 1 billion cluster and the SCALE1 metadata, bring-up check, card dry run
  if ((dry)); then
    run_step -- bash -c '
      set -e
      '"$(declare -f plan_dry)"'
      COMMIT='"$COMMIT"' repo='"$repo"'
      plan_dry lab/experiments/EXP-DX1/v01/build.ts lab/experiments/EXP-DX1/srv2/demo-up.sh demo/server/inventory.py lab/experiments/EXP-DX1/srv2/session.sh
      node --no-warnings --experimental-transform-types '"$here"'/dry-check.ts copy '"$EVID"'
      node --no-warnings --experimental-transform-types '"$here"'/dry-check.ts downloads '"$EVID"'
    '
  else
    need BUILD DEMO_ROOT STORAGE_ENV SCRATCH WAL_ROOT
    # [DX-SRV4] The second NVMe formatted and mounted for WAL_ROOT when WAL_DEVICE=auto (SRV3 did it by hand on both
    # machines); the script refuses a drive that holds / or has a mounted partition, and does nothing when it is mounted.
    run_step DX_PINNED_SHORTCUT=1 DX_PINNED_CUT_LOOKUP=1 "walDevice=$WAL_DEVICE" -- bash -c '
      set -euo pipefail
      '"$(declare -f demo_down scan_stats)"'
      [[ $WAL_DEVICE == none ]] || bash "$1" "$(dirname "$WAL_ROOT")"
      # [DX-SRV4] Every folder before its first use: DEMO_ROOT before df reads it (SRV3 stopped here on machine A),
      # and the card'"'"'s and the study'"'"'s WAL folders, which their preflights require.
      mkdir -p -m 700 '"$DEMO_ROOT"'
      mkdir -p '"$SCRATCH"' '"$WAL_ROOT"'/card-wal '"$WAL_ROOT"'/study-wal '"$OUT_ROOT"'
      [[ -e '"$BUILD"' ]] || node --no-warnings --experimental-transform-types '"$repo"'/lab/experiments/EXP-DX1/v01/build.ts '"$COMMIT"' '"$BUILD"'   # [DX-SRV4] by path, from any folder
      free=$(df -P --block-size=1G '"$DEMO_ROOT"' | awk "NR==2{print \$4}"); echo "[srv2] free GB under DEMO_ROOT: $free (520 needed while the archive is kept)"
      [[ $(stat -c %d '"$SCRATCH"') != $(stat -c %d '"$WAL_ROOT"') ]] || { echo "SCRATCH and WAL_ROOT must be on different drives" >&2; exit 2; }
      cd '"$BUILD"'/repository
      set -a; . '"$STORAGE_ENV"'; set +a   # AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, S3_ENDPOINT, S3_BUCKET: environment only
      # [DX-SRV7] Why: stage retains the requested trace alongside its other evidence.
      # Rejected: the public demo launcher, which forces tracing off.
      DEMO_ROOT='"$DEMO_ROOT"' DX_PINNED_SHORTCUT=1 DX_PINNED_CUT_LOOKUP=1 \
        DEMO_TRACE_LEVEL='"$DEMO_TRACE"' TRIPLEX_TRACE_COMPONENTS='"$DEMO_TRACE_COMPONENTS"' \
        bash lab/experiments/EXP-DX1/srv2/demo-up.sh --fetch
      demo_down
      # The SCALE1 metadata directory (image.json, transfer.json) beside the fresh archive; pinned by digest.
      mkdir -p '"$SCALE1_IMAGE"'
      export RCLONE_CONFIG_S_TYPE=s3 RCLONE_CONFIG_S_PROVIDER=Other RCLONE_CONFIG_S_ENV_AUTH=false RCLONE_CONFIG_S_ACCESS_KEY_ID=$AWS_ACCESS_KEY_ID \
        RCLONE_CONFIG_S_SECRET_ACCESS_KEY=$AWS_SECRET_ACCESS_KEY RCLONE_CONFIG_S_ENDPOINT=$S3_ENDPOINT RCLONE_CONFIG_S_REGION=${AWS_DEFAULT_REGION:-us-east-1}
      rclone copy "s:$S3_BUCKET/fresh-a" '"$SCALE1_IMAGE"' --include image.json --include transfer.json
      unset RCLONE_CONFIG_S_ACCESS_KEY_ID RCLONE_CONFIG_S_SECRET_ACCESS_KEY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
      [[ $(sha256sum '"$SCALE1_IMAGE"'/image.json | cut -d" " -f1) == '"$SCALE1_IMAGE_SHA256"' ]] || { echo "[srv2] SCALE1 image manifest missing or digest differs" >&2; exit 2; }
      [[ $(sha256sum '"$SCALE1_IMAGE"'/transfer.json | cut -d" " -f1) == '"$SCALE1_TRANSFER_SHA256"' ]] || { echo "[srv2] SCALE1 transfer manifest missing or digest differs" >&2; exit 2; }
      # [DX-SRV4] adopt.ts readScaleSeal asserts the folder'"'"'s name equals transfer.json'"'"'s tag: say so here, not at the first step.
      tag=$(node -p "require(process.argv[1]).tag" '"$SCALE1_IMAGE"'/transfer.json)
      [[ $(basename '"$SCALE1_IMAGE"') == "$tag" ]] || { echo "SCALE1_IMAGE must end in the tag $tag (readScaleSeal)" >&2; exit 2; }
      [[ $(sha256sum '"$AGE_HANDOFF_JSON"' | cut -d" " -f1) == '"$AGE_HANDOFF_SHA256"' ]] || { echo "[srv2] AGE1 handoff missing or digest differs" >&2; exit 2; }
      [[ -f '"$AGE_DATOMIC_HOME"'/datomic-transactor-pro-1.0.7745.jar ]] || { echo "[srv2] AGE_DATOMIC_HOME lacks the pinned transactor JAR" >&2; exit 2; }
      echo "[srv2] staged: build, cluster, handoff, SCALE1 metadata, Datomic home"
    ' stage "$here/wal-disk.sh"
    # [DX-SRV4] The card's dry run by setting (STAGE_CARD_DRY=1), not by machine letter; `carddry` runs it alone.
    if [[ $STAGE_CARD_DRY == 1 ]]; then exec bash "$0" carddry --settings "$settings"; fi
  fi;;
carddry)  # the card's dry run to its first offer, on its own copy, in a new folder each time (machine A's carddry.sh)
  if ((dry)); then run_step -- plan_dry lab/bin/scorecard.mjs
  else server_env; tag=$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$OUT_ROOT/carddry"
    EXTRA="$comparison_product_opts $(read_opts)" DX_DRY_RUN_FIRST_OFFER=1 card_parts "$OUT_ROOT/carddry/card-dry-$tag" "1" 1B production-S-noburst server-32 300 tuned \
      | tee "$OUT_ROOT/carddry/card-dry-$tag.log"
    grep -q "DX-DRY-RUN first offer reached" "$OUT_ROOT/carddry/card-dry-$tag.log"; fi;;
a1)  # the flat-goodput check: three off ladders at the old pin, one copy each
  if ((dry)); then run_step variants=control,off-permits4,cut-only -- dry_gate read-cost lab/experiments/EXP-DX1/srv2/read-cost.sh
  else server_env; run_step "variants=$A1_VARIANTS" "pins=$A1_PINS" "seats=$A1_SEATS" -- bash -c "$(declare -f make_copy remove_copy copy_shape pinned_variant); set -e
      for v in ${A1_VARIANTS//,/ }; do pinned_variant \$v; done"; fi;;
a2)  # uncached reads, RD5 command 1: pf3, pf3r, pf3c
  if ((dry)); then run_step configs=pf3,pf3r,pf3c -- dry_gate rd5 lab/experiments/EXP-DX1/rd5/gate.sh
  else server_env; run_step configs=pf3,pf3r,pf3c -- bash -c "$(declare -f make_copy remove_copy copy_shape rd5_arm rd5_config); set -e
      rd5_config pf3 3 0 3072 20; rd5_config pf3r 3 1 3072 20; rd5_config pf3c 3 0 1536 20"; fi;;
a2b)  # the card's read configuration: 12 permits, prefetch, A2's read-ahead choice
  if ((dry)); then run_step permits=12 "readAheadOff=${READ_AHEAD_OFF:-0}" -- dry_gate rd5-p12 lab/experiments/EXP-DX1/rd5/gate.sh
  else server_env; run_step permits=12 "readAheadOff=${READ_AHEAD_OFF:-0}" -- bash -c "$(declare -f make_copy remove_copy copy_shape rd5_arm rd5_config); set -e
      rd5_config pf12 12 ${READ_AHEAD_OFF:-0} 3072 22"; fi;;
a9)  # two readers (RD5 command 2): machine B runs the second reader, machine A the stack and odd seats to B
  if ((dry)); then run_step -- bash -c "set -e; $(declare -f plan_dry); COMMIT=$COMMIT repo=$repo; plan_dry lab/experiments/EXP-DX1/rd5/second-reader.sh lab/experiments/EXP-DX1/v01/study-server.sh
      echo '[srv2] A9 not possible on the Mac: the cross-machine reader path has never run anywhere (accepted risk, plan E.2 item 6)'"
  elif [[ $MACHINE == B ]]; then  # --action start0 (two-pf), switch (after A ended two-pf), stop (after A ended two-pfr)
    need SECOND_READER_LISTEN MACHINE1_PRIVATE BUILD
    second() { RD5_MACHINE1=$MACHINE1_PRIVATE RD5_LISTEN=$SECOND_READER_LISTEN RD5_IMAGE=$SCALE1_IMAGE RD5_REPO=$BUILD/repository \
      RD5_CPUS=0-2 RD5_PERMITS=3 RD5_PREFETCH=1 "RD5_READ_AHEAD_OFF=$1" RD5_HEAP_MIB=6144 RD5_CACHE_MIB=3072 RD5_MEMORY_MIB=9216 \
      "RD5_OUT=$OUT_ROOT/a9/second-$1" bash lab/experiments/EXP-DX1/rd5/second-reader.sh "$2"; }
    cd "$BUILD/repository"; EVID=$OUT_ROOT/a9/second-${action:?give --action start0, switch or stop}
    case $action in
      start0) run_step role=second-reader readAheadOff=0 -- second 0 start;;
      switch) second 0 stop; run_step role=second-reader readAheadOff=1 -- second 1 start;;
      stop) second 1 stop;;
      *) echo "session.sh a9: --action start0, switch or stop" >&2; exit 2;;
    esac
  else
    need DX_REMOTE_READER_HOST SECOND_READER_URL; server_env; export DX_RD5_SECOND_READER=$SECOND_READER_URL
    run_step role=first-reader -- bash -c "$(declare -f make_copy remove_copy copy_shape rd5_arm rd5_config); set -e
      rd5_config two-pf 3 0 3072 25; rd5_config two-pfr 3 1 3072 30"
  fi;;
a4)  # the full card on the merged head: tuned reader, 12 permits, product save path, read options, classification
  if ((dry)); then run_step "EXTRA=$comparison_product_opts $(read_opts)" -- dry_card a4 $comparison_product_opts $(read_opts)
  else server_env; run_step "EXTRA=$comparison_product_opts $(read_opts)" -- bash -c "$(declare -f make_copy remove_copy copy_shape card_launch_args part card_parts need); set -e
      EXTRA='$comparison_product_opts $(read_opts)' card_parts '$OUT_ROOT/a4/card' '$card_parts_list' 1B production-S-noburst server-32 300 tuned
      env PATH=$BUILD/tools/bin:\$PATH $BUILD/tools/bin/node lab/bin/scorecard.mjs --assemble --commit $COMMIT --out '$OUT_ROOT/a4/card'"; fi;;
b1)  # bring-up 1: journal probe, ID lists, sweep arms A and B (B writes, last), shapes arm C
  if ((dry)); then run_step -- dry_stack_gate xq6 lab/experiments/EXP-DX1/xq6/gate.sh dryrun.ts
  else server_env; run_step -- bash -c "set -e; $(declare -f demo_up demo_down scan_stats need)
      demo_up DX_ID_LISTS=1 DX_SWEEP=1 DX_SWEEP_SHAPES=all DX_SWEEP_PERMITS=6 DX_SWEEP_PER_ACCOUNT=6 DX_SWEEP_QUEUE_MS=5000
      ready=$DEMO_ROOT/ready.json; db=\$(node -p 'require(process.argv[1]).database' \$ready)
      ns=\$(node -p 'require(process.argv[1]).roster.find((r) => r.account === \"account-003\")?.namespace ?? \"\"' \$ready)
      echo \"[srv2] b1 database \${db:0:12} namespace \$ns\"; [[ \$db == s2-* && \$ns == acct/account-003/ ]]   # [DX-SRV4] field names as the ready file writes them
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/jrn1/probe.ts http://127.0.0.1:18495 \$db 28309866 \
        \"\${ns}i9:00050000\" \"\${ns}i9:00000000\" --attribute :task/field-0 --far 87002 --entity-pages 200 --feed-pages 5 > $OUT_ROOT/b1/jrn1-probe-1b.jsonl
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq3/server.ts \$ready $OUT_ROOT/b1/xq3-1b account-003
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq6/server.ts \$ready $OUT_ROOT/b1/xq6-1b account-003
      demo_down"; fi;;
b2)  # bring-up 2: the question reader against sweeps on the main reader
  if ((dry)); then run_step -- dry_stack_gate xq7 lab/experiments/EXP-DX1/xq7/gate.sh dryrun.ts
  else server_env; secret=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
    run_step -- bash -c "set -e; $(declare -f demo_up demo_down scan_stats need)
      demo_up DEMO_QUESTION_READER=1 DX_QUESTION_MAIN_REFUSES=0 DX_READ_IO_COUNTERS=1 DX_SWEEP=1 DX_ID_LISTS=1 DX_SWEEP_PERMITS=3 \
        DX_SWEEP_PER_ACCOUNT=3 DX_SWEEP_QUEUE_MS=5000 DX_SWEEP_CURSOR_SECRET=$secret DX_QUESTION_SWEEP_PERMITS=2 DX_QUESTION_SWEEP_PER_ACCOUNT=3 \
        DX_QUESTION_SWEEP_QUEUE_MS=5000 DX_QUESTION_INDEX_QUERY_PERMITS=1 DX_QUESTION_ID_LIST_QUEUE_MS=1000
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq7/server.ts $DEMO_ROOT/ready.json $OUT_ROOT/b2/xq7-1b
      demo_down"; fi;;
b3)  # API-call reads: today, batch1, floor; re-read and random; 64 and 256 callers; list page at 8
  if ((dry)); then run_step -- dry_gate api1 lab/experiments/EXP-DX1/api1/gate.sh server
  else server_env; run_step -- bash -c "set -e; $(declare -f demo_up demo_down scan_stats need)
      demo_up DEMO_READER=tuned DX_READ_BATCH=1 DX_ID_LISTS=1 DX_INDEX_QUERY_PERMITS=4
      env PATH=$BUILD/tools/bin:\$PATH API1_WINDOW_SECONDS=60 API1_CALLERS=64,256 API1_LIST_CALLERS=8 API1_ARMS=today,batch1,floor \
        API1_SETS=reread,random API1_SAVES_PER_SECOND=23 API1_ALONE_CALLS=20 \
        $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/api1/server.ts $DEMO_ROOT/ready.json $OUT_ROOT/b3/api1-1b
      demo_down"; fi;;
b4|q1)  # the commit-time index: backfill of a copy of the 1 billion database, VERIFY_SAMPLES sampled subjects per account
  # [DX-SRV4] Progress every 60 s (batches done), the sample check and the rebuild dry run timed apart, the sample size a
  # setting (VERIFY_SAMPLES, default 1,000 per account), the dry run a setting (REBUILD_DRY_RUN, default on); the
  # backfilled copy is left stopped at $SCRATCH/backfilled and every later step reads only copies of it.
  if ((dry)); then run_step -- dry_gate aged-index lab/experiments/EXP-DX1/real2/aged-gate.sh
  else server_env; expect_entries=(); [[ $SESSION != srv4 && $SESSION != srv6 ]] || expect_entries=(--expect-entries 17934000)
    run_step declaration=deep-6 reader=tuned DX_CROSS_INDEX=1 DX_PINNED_SHORTCUT=1 DX_PINNED_CUT_LOOKUP=1 "samples=$VERIFY_SAMPLES" "rebuildDryRun=$REBUILD_DRY_RUN" -- bash -c "set -e
      [[ ! -e '$SCRATCH/backfilled' ]] || { echo '[srv2] $SCRATCH/backfilled exists: a backfill already ran; remove it to run again' >&2; exit 2; }
      cp -a --reflink=auto '$AGED_PGDATA_SOURCE' '$SCRATCH/backfilled'
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq1/server.ts backfill \
        --commit $COMMIT --declaration lab/experiments/EXP-DX1/xq1/declarations/deep-6.json \
        --aged-bundle $AGE_HANDOFF_JSON --aged-bundle-sha256 $AGE_HANDOFF_SHA256 \
        --pgdata-source $AGED_PGDATA_SOURCE --pgdata $SCRATCH/backfilled --out $OUT_ROOT/$step/backfill \
        --reader tuned --verify-samples $VERIFY_SAMPLES --rebuild-dry-run $REBUILD_DRY_RUN \"\$@\"" q1 ${expect_entries[@]+"${expect_entries[@]}"}; fi;;
b5|q3)  # the index save pair: card parts CARD_PARTS, index off and on, on copies of the backfilled database, product save path
  # [DX-SRV4] Every copy of the backfilled database is made first and checked against it (make_copy: same file bytes
  # and entry count, its "used" marker removed); SRV3's b5 asked the verify to open a copy nothing had made.
  if ((dry)); then run_step -- plan_dry lab/bin/scorecard.mjs lab/experiments/EXP-DX1/xq1/server.ts lab/experiments/EXP-DX1/xq1/declarations/deep-6.json
  else server_env; loaded_only=0
    # [DX-SRV9] Why: the single-part pair compares the loaded measurements on independent copies.
    # Rejected: taking the first-offer exemption or running the zero-reader arm in both groups.
    [[ $CARD_PARTS != 2 ]] || loaded_only=1
    run_step "EXTRA=$comparison_product_opts" "parts=$CARD_PARTS" "loadedOnly=$loaded_only" -- bash -c "$(declare -f make_copy remove_copy copy_shape card_launch_args part card_parts need); set -e
      make_copy $SCRATCH/verify-copy $SCRATCH/backfilled
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq1/server.ts verify --commit $COMMIT \
        --declaration lab/experiments/EXP-DX1/xq1/declarations/deep-6.json --aged-bundle $AGE_HANDOFF_JSON --aged-bundle-sha256 $AGE_HANDOFF_SHA256 \
        --pgdata-source $SCRATCH/backfilled --pgdata $SCRATCH/verify-copy --out $OUT_ROOT/$step/verify
      remove_copy $SCRATCH/verify-copy
      for x in off on; do c=; [[ \$x == on ]] && c=lab/experiments/EXP-DX1/xq1/declarations/deep-6.json
        CARD_LOADED_ONLY=$loaded_only PART_SOURCE=$SCRATCH/backfilled CROSS=\${c:-off} EXTRA='$comparison_product_opts' card_parts $OUT_ROOT/$step/pair-\$x '$card_parts_list' 1B production-S-noburst server-32 300 tuned; done"; fi;;
b6)  # the agreement gate at 1 billion: bring-up 3 on the backfilled copy, index against the exact sweep, account-003
  if ((dry)); then run_step -- plan_dry lab/experiments/EXP-DX1/xq10/server.ts lab/experiments/EXP-DX1/srv2/demo-up.sh
  else server_env; run_step -- bash -c "set -e; $(declare -f demo_up demo_down scan_stats need)
      DEMO_ORIGINAL_OVERRIDE=$SCRATCH/backfilled demo_up DX_CROSS_INDEX=1 DX_SWEEP=1 DX_SWEEP_SHAPES=all DX_SWEEP_PERMITS=6 DX_SWEEP_PER_ACCOUNT=6 DX_ID_LISTS=1
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq10/server.ts $DEMO_ROOT/ready.json $OUT_ROOT/b6/xq10-1b account-003
      demo_down"; fi;;
b7|q4)  # the index question bench (on a copy made first, as b5)
  if ((dry)); then run_step -- plan_dry lab/experiments/EXP-DX1/xq1/server.ts
  else server_env; run_step -- bash -c "$(declare -f make_copy remove_copy copy_shape); set -e
      make_copy $SCRATCH/bench-copy $SCRATCH/backfilled
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq1/server.ts bench \
        --commit $COMMIT --aged-bundle $AGE_HANDOFF_JSON --aged-bundle-sha256 $AGE_HANDOFF_SHA256 \
        --pgdata-source $SCRATCH/backfilled --pgdata $SCRATCH/bench-copy --reader tuned \
        --questions q1,q2,q3,q4,q5 --accounts 3,4 --pins head,epoch --valid now,minus30d --cold-and-warm --quiet-account 7 --out $OUT_ROOT/$step/bench
      remove_copy $SCRATCH/bench-copy"; fi;;
q2)  # SRV4 Q2: questions across subjects on the backfilled index at 1 billion, on the question reader, alone then beside load
  # One bring-up of the backfilled copy with the index, the sweep and the question reader (b2's options plus the index):
  # the agreement gate (xq10: the index against the exact sweep, 11 comparisons, account-003, now and 30 days ago, its
  # sweeps on the question reader), then xq7's index plan (four questions at 1, 3 and 6 parts, cold and warm, then each
  # beside 256 pinned re-readers and saves at 23 a second).
  if ((dry)); then run_step -- env DX_CROSS_INDEX=1 DX_SWEEP_SHAPES=all DX_XQ7_PLAN=index bash -c "$(declare -f dry_stack_gate heavy); repo=$repo EVID=$EVID step=$step
      dry_stack_gate xq7-index lab/experiments/EXP-DX1/xq7/gate.sh dryrun.ts"
  else server_env; secret=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
    strict=0; [[ $SESSION != srv4 && $SESSION != srv6 ]] || strict=1
    run_step plan=index DX_PINNED_SHORTCUT=1 DX_PINNED_CUT_LOOKUP=1 DX_CROSS_INDEX=1 DEMO_QUESTION_READER=1 DX_READ_IO_COUNTERS=1 "DX_SRV5_STRICT=$strict" -- bash -c "set -e; $(declare -f demo_up demo_down scan_stats need)
      # [DX-SRV9] Why: bring-up can start containers and fail before it writes ready.json.
      # Rejected: an unconditional early trap that could stop an existing demo stack.
      previous=\$(cat $DEMO_ROOT/stack.prefix 2>/dev/null || true)
      cleanup_q2() {
        local current
        current=\$(cat $DEMO_ROOT/stack.prefix 2>/dev/null || true)
        if [[ -n \$current && \$current != \$previous ]]; then demo_down; fi
      }
      trap cleanup_q2 EXIT
      DEMO_ORIGINAL_OVERRIDE=$SCRATCH/backfilled demo_up DEMO_QUESTION_READER=1 DX_QUESTION_MAIN_REFUSES=0 DX_READ_IO_COUNTERS=1 \
        DX_PINNED_SHORTCUT=1 DX_PINNED_CUT_LOOKUP=1 \
        DX_CROSS_INDEX=1 DX_SWEEP=1 DX_SWEEP_SHAPES=all DX_ID_LISTS=1 DX_SWEEP_PERMITS=3 DX_SWEEP_PER_ACCOUNT=3 DX_SWEEP_QUEUE_MS=5000 \
        DX_SWEEP_CURSOR_SECRET=$secret DX_QUESTION_SWEEP_PERMITS=2 DX_QUESTION_SWEEP_PER_ACCOUNT=3 DX_QUESTION_SWEEP_QUEUE_MS=5000 \
        DX_QUESTION_INDEX_QUERY_PERMITS=1 DX_QUESTION_ID_LIST_QUEUE_MS=1000
      port=\$(node -p 'require(process.argv[1]).readPort' $DEMO_ROOT/ready.json)
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq10/server.ts $DEMO_ROOT/ready.json $OUT_ROOT/$step/xq10-1b account-003 http://127.0.0.1:\$((port + 10))
      DX_SRV5_STRICT=$strict DX_XQ7_PLAN=index $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/xq7/server.ts $DEMO_ROOT/ready.json $OUT_ROOT/$step/xq7-index-1b
      trap - EXIT
      demo_down"; fi;;
frame|declaration)
  if ((dry)); then
    run_step -- plan_dry "lab/experiments/EXP-DX1/srv5/$step.ts" lab/experiments/EXP-DX1/srv5/run-probe.sh
  else
    server_env
    if [[ $step == declaration ]] && ! grep -Fq 'triplex.gateway.removal-commit/staged-check!' packages/datomic/gateway/src/triplex/gateway/erase.clj; then
      echo "[srv2] REFUSED: the staged declaration scan has not merged" >&2; exit 2
    fi
    opts=(writer=per-person-ordered TRIPLEX_DATOMIC_FAST_PATHS=save-wire)
    [[ $step != frame ]] || opts+=(DX_GROUP_QUEUE_CLOCK=1 DX_GROUP_STAGE_CLOCK=1)
    [[ $step != declaration ]] || opts+=("TX2_PROTECTION_CHECK_STAGED_ROWS=$STAGED_ROW_LIMIT")
    run_step "${opts[@]}" -- bash lab/experiments/EXP-DX1/srv5/run-probe.sh "$step" "$STAGED_ROW_LIMIT"
  fi;;
a5)  # Publish at 100,000 subjects on the aged database: ACT3's twelve windows, the probe reading at least each receipt
  if ((dry)); then run_step -- bash -c "set -e; mkdir -p '$EVID/phases'
      printf 'DX_ACT3_SETTLE=0\nDX_ACT3_AT_LEAST=1\n' > '$EVID/phases/a5.env'
      cd '$repo'; node lab/bin/heavy.mjs --label DX-SRV2-dry-a5 -- bash lab/experiments/EXP-DX1/actv-lazy/act7/miniature.sh '$EVID/miniature' a5
      node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv2/stamp.ts check \$(find '$EVID/miniature' -name held-setup.json -print -quit)"
  else server_env; run_step -- bash -c "set -e; $(declare -f act7_prepare act7_discard held)
      TEMPLATE=$AGED_PGDATA_SOURCE; act7_prepare \$TEMPLATE; export TEMPLATE DX_LAZY_OUT=$OUT_ROOT/a5/publish-1b
      held DX_ACT7_AGED_BUNDLE=$AGE_HANDOFF_JSON DX_ACT7_AGED_PIN=$AGE_HANDOFF_SHA256 DX_HELD_PROFILE=server-32 DX_ACT3_SETTLE=0 DX_ACT3_AT_LEAST=1 DX_HELD_MINUTES=120
      act7_discard"; fi;;
k1|k2)  # SRV4 protection block (srv4/SESSION-PLAN-2.md K0 to K4): k1 the per-subject writer with one removal (K0, K1, K3,
  # K4), k2 the grouped writer (K0, K2); each on its own copy of the seal, through srv4/protect/stack.ts and run.ts
  if ((dry)); then run_step -- bash -c "set -e; $(declare -f heavy); repo=$repo step=$step; mkdir -p '$EVID'
      cd '$repo'; heavy k-gate bash lab/experiments/EXP-DX1/srv4/protect/gate.sh '$repo' '$EVID/k-gate'"
  else server_env; kwriter=per-person-ordered kremoval=on; [[ $step == k2 ]] && kwriter=grouped kremoval=off
    run_step "writer=$kwriter" "removal=$kremoval" fields=:form/government-id,:form/date-of-birth -- bash -c "$(declare -f make_copy remove_copy copy_shape); set -e
      make_copy $SCRATCH/k-$step
      $BUILD/tools/bin/node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv4/protect/stack.ts --commit $COMMIT \
        --pgdata $SCRATCH/k-$step --aged-bundle $AGE_HANDOFF_JSON --aged-bundle-sha256 $AGE_HANDOFF_SHA256 \
        --writer $kwriter --removal $kremoval --out $OUT_ROOT/$step/k || { c=\$?; remove_copy $SCRATCH/k-$step; exit \$c; }
      remove_copy $SCRATCH/k-$step"; fi;;
p1|p2|p3|p4)  # SRV4 priority 2: Publish at 1 billion beside saves (srv4/SESSION-PLAN-2.md P1 to P4), the held runner as a5
  # Each step's runner settings are written once below and used by both the server run and its Mac miniature, so the
  # dry run proves the same settings. PUBLISH_BESIDE=1 (default) adds the Publish line's beside-saves settings: the
  # windows publish while every account's saves keep running (DX_ACT8_UNPAUSED=1), under the account guard.
  beside=() dryonly=(); ((PUBLISH_BESIDE)) && beside=(TX2_PUBLISH_BESIDE=1 TX2_ENROL_BESIDE_SAVES=1 TX2_ACCOUNT_KEYS=1 DX_ACT8_UNPAUSED=1)
  case $step in
    p1) both=(DX_ACT3_SETTLE=0 DX_ACT3_AT_LEAST=1); server=(DX_HELD_MINUTES=120);;   # a5 + beside: 100,000 subjects, twelve windows
    p2) both=(DX_ACT5_LIVE=1 TX2_SETTLE_FRAMES=bytes DX_ACT7_TAPE=production-S:394 TRIPLEX_DATOMIC_BOUNDED_JOURNAL=1 DX_ACT7_FRAME_COUNTERS=1
          DX_ACT7_STREAM_CHECK=1 TX2_SETTLE_CONTROL=1 DX_ACT5_ACCOUNTS=3 DX_ACT3_SETTLE=0)
        server=(DX_ACT5_SERVER=1 DX_HELD_MINUTES=150 DX_ACT7_MULTI_KILL=1 DX_ACT7_CONTROL=2:2400:300:200:600
          DX_ACT5_CASES=control:progress:bytes:none:23.5:1:::300,many:progress:bytes:large:23.5:1:multi:admission:6000)  # a6 + beside
        dryonly=(DX_ACT7_LEDGER_EXAMINE=3 DX_ACT7_CONTROL=1:0.5:2:300:3
          DX_ACT5_CASES=control:progress:bytes:none:23.5:1:::8,many:progress:bytes:large:23.5:1:multi:admission:12);;  # a6's miniature values
    p3) both=(TX2_SETTLE_FRAMES=bytes TX2_NOTICE_LEDGER=parts TX2_SETTLE_PRECONDITION=progress DX_ACT3_RELEASE=forms=200,policies=200,permille=100
          DX_ACT3_SETTLE=1 DX_ACT4_INITIAL=large DX_ACT6_STREAM_CHECK=1 DX_HELD_WINDOWS=rolling6/39.4/0,rolling6/39.4/1)
        server=(DX_HELD_MINUTES=150);;   # RELEASE-LIMITS.md 6.1 run A: one subject in ten owes 200 forms, settled
    p4) both=(TX2_RELEASE_DOCS=ref DX_ACT3_RELEASE=forms=5000,policies=5000,permille=100 DX_ACT3_SETTLE=0
          DX_HELD_WINDOWS=rolling6/3.5/0,rolling6/3.5/1,rolling6/23.5/0,rolling6/23.5/1,rolling6/39.4/0,rolling6/39.4/1)
        server=(DX_HELD_MINUTES=60);;    # RELEASE-LIMITS.md 6.2 arm 3: 1.25 MiB of definitions by reference
  esac
  if ((dry)); then run_step "${both[@]}" ${beside[@]+"${beside[@]}"} -- bash -c "set -e; mkdir -p '$EVID/phases'
      printf '%s\n' ${both[*]} ${beside[*]:-} ${dryonly[*]:-} > '$EVID/phases/$step.env'
      cd '$repo'; node lab/bin/heavy.mjs --label DX-SRV4-dry-$step -- bash lab/experiments/EXP-DX1/actv-lazy/act7/miniature.sh '$EVID/miniature' $step
      node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv2/stamp.ts check \$(find '$EVID/miniature' -name held-setup.json -print -quit)"
  else server_env; run_step "${both[@]}" ${beside[@]+"${beside[@]}"} "${server[@]}" -- bash -c "set -e; $(declare -f act7_prepare act7_discard held)
      TEMPLATE=$AGED_PGDATA_SOURCE; act7_prepare \$TEMPLATE; export TEMPLATE DX_LAZY_OUT=$OUT_ROOT/$step/held
      held DX_ACT7_AGED_BUNDLE=$AGE_HANDOFF_JSON DX_ACT7_AGED_PIN=$AGE_HANDOFF_SHA256 DX_HELD_PROFILE=server-32 ${both[*]} ${beside[*]:-} ${server[*]}
      act7_discard"; fi;;
r1)  # SRV4 priority 3: the read-permit line: 256 re-read seats (the ladder) and 256 random seats at PERMITS_LINE permits
  if ((dry)); then run_step "permits=$PERMITS_LINE" -- dry_gate rd5-line lab/experiments/EXP-DX1/rd5/gate.sh
  else server_env; run_step "permits=$PERMITS_LINE" "readAheadOff=${READ_AHEAD_OFF:-0}" -- bash -c "$(declare -f make_copy remove_copy copy_shape rd5_arm rd5_config); set -e
      for n in ${PERMITS_LINE//,/ }; do DX_RD3_WINDOWS=all rd5_config pf\$n \$n ${READ_AHEAD_OFF:-0} 3072 30; done"; fi;;
a6)  # optional: settlement beside saves, three accounts at 1 billion (ACT7 (b))
  if ((dry)); then run_step -- bash -c "set -e; mkdir -p '$EVID/phases'
      printf 'DX_ACT5_LIVE=1\nTX2_SETTLE_FRAMES=bytes\nDX_ACT7_TAPE=production-S:394\nTRIPLEX_DATOMIC_BOUNDED_JOURNAL=1\nDX_ACT7_LEDGER_EXAMINE=3\nDX_ACT7_FRAME_COUNTERS=1\nDX_ACT7_STREAM_CHECK=1\nTX2_SETTLE_CONTROL=1\nDX_ACT7_CONTROL=1:0.5:2:300:3\nDX_ACT5_ACCOUNTS=3\nDX_ACT5_CASES=control:progress:bytes:none:23.5:1:::8,many:progress:bytes:large:23.5:1:multi:admission:12\n' > '$EVID/phases/a6.env'
      cd '$repo'; node lab/bin/heavy.mjs --label DX-SRV2-dry-a6 -- bash lab/experiments/EXP-DX1/actv-lazy/act7/miniature.sh '$EVID/miniature' a6
      node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv2/stamp.ts check \$(find '$EVID/miniature' -name held-setup.json -print -quit)"
  else server_env; run_step -- bash -c "set -e; $(declare -f act7_prepare act7_discard held)
      TEMPLATE=$AGED_PGDATA_SOURCE; act7_prepare \$TEMPLATE; export TEMPLATE DX_LAZY_OUT=$OUT_ROOT/a6/act7-run2-3
      held TX2_SETTLE_FRAMES=bytes DX_ACT3_SETTLE=0 DX_ACT5_LIVE=1 DX_ACT5_SERVER=1 DX_ACT7_FRAME_COUNTERS=1 \
        DX_ACT7_AGED_BUNDLE=$AGE_HANDOFF_JSON DX_ACT7_AGED_PIN=$AGE_HANDOFF_SHA256 DX_HELD_PROFILE=server-32 \
        DX_HELD_MINUTES=240 DX_ACT5_ACCOUNTS=3 DX_ACT7_STREAM_CHECK=1 DX_ACT7_TAPE=production-S:394 TRIPLEX_DATOMIC_BOUNDED_JOURNAL=1 \
        DX_ACT7_MULTI_KILL=1 TX2_SETTLE_CONTROL=1 DX_ACT7_CONTROL=2:2400:300:200:600 \
        DX_ACT5_CASES=control:progress:bytes:none:23.5:1:::300,many:progress:bytes:large:23.5:1:multi:admission:6000
      act7_discard"; fi;;
a7)  # optional: tape M with the creation option (S4's arm F)
  if ((dry)); then TOY_TAPE=production-M run_step "EXTRA=$comparison_product_opts DX_S3_OWNERS=1 DX_S4_CREATE=1" -- dry_card a7 $comparison_product_opts DX_S3_OWNERS=1 DX_S4_CREATE=1
  else server_env; run_step "EXTRA=$comparison_product_opts DX_S3_OWNERS=1 DX_S4_CREATE=1" -- bash -c "$(declare -f make_copy remove_copy copy_shape card_launch_args part card_parts need); set -e
      EXTRA='$comparison_product_opts DX_S3_OWNERS=1 DX_S4_CREATE=1' card_parts $OUT_ROOT/a7/card-m '1 2' 1B production-M server-32 300 tuned"; fi;;
a8)  # optional: the 1,024-seat step with the waiting-read bound off and at 128, tuned reader, 90 s cells
  if ((dry)); then run_step -- plan_dry lab/experiments/EXP-DX1/w3/threads-sampler.sh
  else server_env; run_step -- bash -c "$(declare -f make_copy remove_copy copy_shape card_launch_args part card_parts need); set -e
      for a in off on; do limit=; [[ \$a == on ]] && limit=DX_READ_WAIT_LIMIT=128
        bash lab/experiments/EXP-DX1/w3/threads-sampler.sh $OUT_ROOT/a8/rq-\$a-threads.jsonl & sampler=\$!
        EXTRA=\"DX_THREAD_COUNTERS=1 $(read_opts) \$limit\" card_parts $OUT_ROOT/a8/rq-\$a '1 2' 1B production-S-noburst server-32 90 tuned
        wait \$sampler; done"; fi;;
b8)  # optional: the card on the fresh database (430 million records), as A4
  if ((dry)); then run_step -- plan_dry lab/bin/scorecard.mjs
  else server_env; need FRESH_PGDATA_SOURCE; run_step "EXTRA=$comparison_product_opts $(read_opts)" -- bash -c "$(declare -f make_copy remove_copy copy_shape card_launch_args part card_parts need); set -e
      PART_SOURCE=$FRESH_PGDATA_SOURCE EXTRA='$comparison_product_opts $(read_opts)' card_parts $OUT_ROOT/b8/card '1 2 3' fresh production-S-noburst server-32 300 tuned
      env PATH=$BUILD/tools/bin:\$PATH $BUILD/tools/bin/node lab/bin/scorecard.mjs --assemble --commit $COMMIT --out $OUT_ROOT/b8/card"; fi;;
commits|removal|loss|catalogue-pair)
  [[ $SESSION == srv6 && $dry == 0 ]] || exit 2
  server_env
  case $step in
    commits)
      release_product_opts=$(node "$repo/profiles/v0.1.mjs" server-writer | paste -sd ' ' -)
      EXTRA="$release_product_opts $(read_opts)" run_step reader=tuned "permits=$CARD_PERMITS" "writer=$release_product_opts" tape=production-S-noburst scope=loaded-only -- \
        commits_card card_parts "$EVID/card";;
    removal)
      notices=off
      if [[ -n ${SRV6_NOTICES_REF:-} ]]; then
        [[ $SRV6_NOTICES_REF =~ ^[a-f0-9]{40}$ ]] && git merge-base --is-ancestor "$SRV6_NOTICES_REF" "$COMMIT" || exit 2
        notices=on
      fi
      run_step scope=per-account "notices=$notices" "TX2_PROTECTION_CHECK_STAGED_ROWS=$STAGED_ROW_LIMIT" -- \
        bash "$here/../srv6/removal.sh" "$EVID" "$notices" "$STAGED_ROW_LIMIT";;
    loss)
      need SRV6_LOSS_CONFIG
      role=a; [[ $MACHINE == A ]] || role=b
      run_step "role=$role" policy=B -- bash "$here/../srv6/loss.sh" "$role" "$SRV6_LOSS_CONFIG" "$AGE_HANDOFF_JSON" "$AGE_HANDOFF_SHA256";;
    catalogue-pair)
      [[ ${SRV6_CATALOGUE_REF:-} =~ ^[a-f0-9]{40}$ ]] && git merge-base --is-ancestor "$SRV6_CATALOGUE_REF" "$COMMIT" ||
        { echo '[srv6] save-path cost on an unadmitted copy: not measured; catalogue merge pin absent'; exit 2; }
      need SRV6_CATALOGUE_DRIVER SRV6_CATALOGUE_DRIVER_SHA256
      [[ $SRV6_CATALOGUE_DRIVER == /* && $SRV6_CATALOGUE_DRIVER_SHA256 =~ ^[a-f0-9]{64}$ &&
         $(sha256sum "$SRV6_CATALOGUE_DRIVER" | cut -d' ' -f1) == "$SRV6_CATALOGUE_DRIVER_SHA256" ]] || exit 2
      run_step 'label=save-path cost on an unadmitted copy' -- node "$here/../srv6/catalogue.mjs" "$COMMIT" "$settings" "$EVID" "$SRV6_CATALOGUE_DRIVER";;
  esac;;
finish)  # A10 / B10: archive the evidence, then hand the deletion to the driver
  run_step -- bash "$here/finish.sh" "$(root "$OUT_ROOT")" "$MACHINE";;
*) echo "session.sh: unknown step $step" >&2; exit 2;;
esac
