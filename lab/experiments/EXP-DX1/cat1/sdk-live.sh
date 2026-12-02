#!/usr/bin/env bash
# [DX-CAT2] Why: run every live file and check the owned gateway/transactor after each one.
# Rejected: a package test count that includes disabled live suites or accepts results after a role has exited.
set -euo pipefail
out=${1:?new evidence directory}
slot=${2:?prechecked exclusive slot}
trial=${3:?fresh trial ID}
wire=${4:?plain, wire or both}
[[ $wire == plain || $wire == wire || $wire == both ]]
: "${DX_DATOMIC_IMAGE_RECEIPT:?verified builder image receipt}"
: "${TX2_SLOTS_FILE:?slot caps}"
[[ ! -e $out ]]
mkdir -p "$out"
git grep -l 'DATOMIC_INTEGRATION' -- packages/datomic/test | sort > "$out/inventory"
[[ -s $out/inventory ]]
if [[ -n ${DX_CAT2_SDK_FILES:-} ]]; then
  # [DX-CAT2] Why: isolate resource-heavy files while preserving the stock suite inventory.
  # Rejected: letting a resumed run silently include duplicates or untracked test paths.
  [[ -s $DX_CAT2_SDK_FILES ]]
  awk 'NR == FNR { known[$0] = 1; next } !($0 in known) || seen[$0]++ { exit 1 }' "$out/inventory" "$DX_CAT2_SDK_FILES"
  cp "$DX_CAT2_SDK_FILES" "$out/files"
else
  cp "$out/inventory" "$out/files"
fi
export TX2_EXCLUSIVE_VOLUME_ID=$trial
container=tx2-dxcat2-$slot-$trial
gate=(--lane datomic --slot "$slot" --holder DX-CAT2 --catalogue-gate on)
node lab/bin/engine.mjs up "${gate[@]}" > "$out/up.log" 2>&1
function cleanup() {
  docker inspect --format '{{json .State}}' "$container" > "$out/terminal-state.json" 2>&1 || true
  node lab/bin/engine.mjs logs "${gate[@]}" --tail 170 > "$out/terminal-engine.log" 2>&1 || true
  node lab/bin/engine.mjs down "${gate[@]}" --remove-volume > "$out/down.log" 2>&1
}
trap cleanup EXIT
git rev-parse HEAD > "$out/source"
stack=$(docker inspect --format '{{.Id}} {{.Image}}' "$container")
printf '%s\n' "$stack" > "$out/container.txt"
port=$(jq -er --arg slot "$slot" '.slots.datomic[$slot].port' "$TX2_SLOTS_FILE")
reader=$(jq -r --arg slot "$slot" '.slots.datomic[$slot].readerPort // empty' "$TX2_SLOTS_FILE")
export DATOMIC_INTEGRATION=1 DATOMIC_GATEWAY_URL=http://127.0.0.1:$port DATOMIC_URL=http://127.0.0.1:$port
if [[ -n $reader ]]; then export DATOMIC_READ_URLS=http://127.0.0.1:$reader; else unset DATOMIC_READ_URLS; fi
status=0
if [[ ${5:-} == workflows ]]; then
  source lab/experiments/EXP-DX1/cat1/sdk-write-cuts.sh
  workflow_status=0
  run_sdk_write_cuts "$out/workflows" "$container" "$DATOMIC_GATEWAY_URL" "$trial" || workflow_status=$?
  printf '%s\n' "$workflow_status" > "$out/workflows.exit"
  if [[ $workflow_status != 0 ]]; then status=1; fi
fi
modes=("$wire")
if [[ $wire == both ]]; then modes=(plain wire); fi
for mode in "${modes[@]}"; do
  if [[ $mode == wire ]]; then export TRIPLEX_DATOMIC_FAST_PATHS=save-wire; else unset TRIPLEX_DATOMIC_FAST_PATHS; fi
  arm="$out/$mode"
  mkdir "$arm"
  while IFS= read -r path; do
    stem=${path##*/}
    file_status=0
    (cd packages/datomic && ../../node_modules/.bin/vitest run "${path#packages/datomic/}" \
      --reporter=dot --reporter=json --outputFile.json="$arm/$stem.json") > "$arm/$stem.log" 2>&1 || file_status=$?
    printf '%s %s\n' "$file_status" "$path" >> "$arm/exits"
    if [[ $file_status != 0 ]]; then status=1; fi
    [[ $(docker inspect --format '{{.Id}} {{.Image}} {{.State.Running}}' "$container") == "$stack true" ]] || exit 2
    curl -fsS --max-time 4 "$DATOMIC_GATEWAY_URL/health" > "$arm/latest-health.json"
    node lab/bin/engine.mjs logs "${gate[@]}" --tail 100 > "$arm/latest-engine.log" 2>&1
    if rg -q 'java.lang.OutOfMemoryError|Cannot reserve .* direct buffer memory' "$arm/latest-engine.log"; then exit 2; fi
  done < "$out/files"
  jq -s '{files:length,filesSkipped:(map(select(.numPassedTests == 0 and .numFailedTests == 0 and .numPendingTests > 0))|length),tests:(map(.numTotalTests)|add),passed:(map(.numPassedTests)|add),failed:(map(.numFailedTests)|add),skipped:(map(.numPendingTests)|add)}' "$arm/"*.test.ts.json > "$arm/counts.json"
  printf '%s ' "$mode"
  jq -c . "$arm/counts.json"
done
exit "$status"
