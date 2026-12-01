#!/usr/bin/env bash
# [DX-CAT2] Why: run every live file and check the owned gateway/transactor after each one.
# Rejected: a package test count that includes disabled live suites or accepts results after a role has exited.
set -euo pipefail
out=${1:?new evidence directory}
slot=${2:?prechecked exclusive slot}
trial=${3:?fresh trial ID}
wire=${4:?plain or wire}
[[ $wire == plain || $wire == wire ]]
: "${DX_DATOMIC_IMAGE_RECEIPT:?verified builder image receipt}"
: "${TX2_SLOTS_FILE:?slot caps}"
[[ ! -e $out ]]
mkdir -p "$out"
export TX2_EXCLUSIVE_VOLUME_ID=$trial
container=tx2-dxcat2-$slot-$trial
gate=(--lane datomic --slot "$slot" --holder DX-CAT2 --catalogue-gate on)
node lab/bin/engine.mjs up "${gate[@]}" > "$out/up.log" 2>&1
trap 'node lab/bin/engine.mjs down "${gate[@]}" --remove-volume > "$out/down.log" 2>&1' EXIT
git rev-parse HEAD > "$out/source"
docker inspect --format '{{.Id}} {{.Image}}' "$container" > "$out/container.txt"
port=$(jq -er --arg slot "$slot" '.slots.datomic[$slot].port' "$TX2_SLOTS_FILE")
reader=$(jq -r --arg slot "$slot" '.slots.datomic[$slot].readerPort // empty' "$TX2_SLOTS_FILE")
export DATOMIC_INTEGRATION=1 DATOMIC_GATEWAY_URL=http://127.0.0.1:$port DATOMIC_URL=http://127.0.0.1:$port
if [[ -n $reader ]]; then export DATOMIC_READ_URLS=http://127.0.0.1:$reader; else unset DATOMIC_READ_URLS; fi
if [[ $wire == wire ]]; then export TRIPLEX_DATOMIC_FAST_PATHS=save-wire; else unset TRIPLEX_DATOMIC_FAST_PATHS; fi
git grep -l 'DATOMIC_INTEGRATION' -- packages/datomic/test | sort > "$out/files"
[[ -s $out/files ]]
status=0
while IFS= read -r path; do
  stem=${path##*/}
  file_status=0
  (cd packages/datomic && ../../node_modules/.bin/vitest run "${path#packages/datomic/}" \
    --reporter=dot --reporter=json --outputFile.json="$out/$stem.json") > "$out/$stem.log" 2>&1 || file_status=$?
  printf '%s %s\n' "$file_status" "$path" >> "$out/exits"
  if [[ $file_status != 0 ]]; then status=1; fi
  [[ $(docker inspect --format '{{.State.Running}}' "$container") == true ]] || exit 2
  node lab/bin/engine.mjs logs "${gate[@]}" --tail 100 > "$out/latest-engine.log" 2>&1
  if rg -q 'java.lang.OutOfMemoryError|Cannot reserve .* direct buffer memory' "$out/latest-engine.log"; then exit 2; fi
done < "$out/files"
jq -s '{files:length,tests:(map(.numTotalTests)|add),passed:(map(.numPassedTests)|add),failed:(map(.numFailedTests)|add),skipped:(map(.numPendingTests)|add)}' "$out/"*.test.ts.json > "$out/counts.json"
cat "$out/counts.json"
exit "$status"
