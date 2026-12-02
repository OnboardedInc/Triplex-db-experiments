#!/usr/bin/env bash
# [DX-CAT2] Why: compare the native row bytes produced by the actual SDK and workflow code at each named cut.
# Rejected: substituting a gateway-frame generator for the SDK's transaction and Publish entry points.
set -euo pipefail
out=${1:?new evidence directory}
slot=${2:?prechecked exclusive slot}
trial=${3:?fresh trial ID}
: "${DX_DATOMIC_IMAGE_RECEIPT:?verified builder image receipt}"
: "${TX2_SLOTS_FILE:?slot caps}"
[[ ! -e $out ]]
mkdir -p "$out"
export TX2_EXCLUSIVE_VOLUME_ID=$trial
container=tx2-dxcat2-$slot-$trial
gate=(--lane datomic --slot "$slot" --holder DX-CAT2 --catalogue-gate on)
node lab/bin/engine.mjs up "${gate[@]}" > "$out/up.log" 2>&1
trap 'node lab/bin/engine.mjs down "${gate[@]}" --remove-volume > "$out/down.log" 2>&1' EXIT
port=$(jq -er --arg slot "$slot" '.slots.datomic[$slot].port' "$TX2_SLOTS_FILE")
source lab/experiments/EXP-DX1/cat1/sdk-write-cuts.sh
run_sdk_write_cuts "$out/cuts" "$container" "http://127.0.0.1:$port" "$trial"
