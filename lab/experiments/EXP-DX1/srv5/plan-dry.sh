#!/usr/bin/env bash
# [DX-SRV5] Why: dry-check the booked commands and stop rules with synthetic settings and no engine.
# Rejected: claiming the old toy timings qualify the refreshed server build.
set -euo pipefail
out=${1:?new absolute evidence directory}
[[ $out == /* && ! -e $out ]] || exit 2
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
cd "$repo"
head=$(git rev-parse HEAD)
[[ -z $(git status --porcelain) ]]
mkdir -p "$out"
printf '%s\n' "$head" > "$out/source"
sha=$(git rev-parse HEAD:lab/experiments/EXP-DX1/srv5/SESSION-PLAN-3.md)
printf '%s\n' "$sha" > "$out/plan-blob"
session=$here/../srv2/session.sh
. "$here/../srv2/lib.sh"
settings() {
  cat > "$out/$1.settings" <<SETTINGS
SESSION=srv4
MACHINE=A
COMMIT=$head
OUT_ROOT=/toy
DRY_ROOT=$out/$1
PRICE_PER_HOUR=1.09
SPEND_BEFORE=0
STOP_NEW_STEP=17
DELETE_AT=19
CLEANUP_MINUTES=30
MACHINE_A_STARTED=$2
CARD_PARTS=2
PUBLISH_BESIDE=1
SETTINGS
}
settings fresh "$(date +%s)"
bash "$session" check --dry-run --settings "$out/fresh.settings" > "$out/check.log"
grep -F "page scripts present at ${head:0:9}" "$out/check.log"
for step in q3 frame declaration; do
  bash "$session" "$step" --dry-run --settings "$out/fresh.settings" > "$out/$step.log"
  grep -F "step $step exit 0" "$out/$step.log"
done
for module in "$here/frame.ts" "$here/declaration.ts" "$here/../srv4/protect/stack.ts"; do
  node --experimental-transform-types --check "$module"
done
for scheduled in stage:40 q1:100 q2:130 q3:170 p1:100 frame:75 declaration:135 finish:30; do
  [[ $(step_high_minutes "${scheduled%:*}") == "${scheduled#*:}" ]]
done
settings new-step-stop "$(( $(date +%s) - 55_500 ))"
code=0
bash "$session" q3 --dry-run --settings "$out/new-step-stop.settings" > "$out/admission.log" 2>&1 || code=$?
[[ $code == 98 && ! -e $out/new-step-stop/toy/q3/run-record.json ]]
grep -F 'REFUSED: step q3' "$out/admission.log"
settings hard-stop "$(( $(date +%s) - 63_000 ))"
code=0
bash "$here/../srv2/run.sh" --detached q3 "$out/hard-stop.settings" --dry-run > "$out/hard-stop.log" 2>&1 || code=$?
[[ $code == 99 && -s $out/hard-stop/toy/STOP-DELETE-NOW ]]
grep -F '[run] exit 99 ' "$out/hard-stop.log"
node "$here/frame-matrix-test.mjs"
echo "SRV5 PLAN DRY PASS"
