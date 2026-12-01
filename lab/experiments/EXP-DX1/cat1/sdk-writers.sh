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
git rev-parse HEAD > "$out/source"
sha256sum lab/experiments/EXP-DX1/cat1/{sdk-writers.ts,sdk_cuts.clj,native_oracle.clj} > "$out/tape.sha256"
docker inspect --format '{{.Id}} {{.Image}}' "$container" > "$out/container.txt"
port=$(jq -er --arg slot "$slot" '.slots.datomic[$slot].port' "$TX2_SLOTS_FILE")
export DATOMIC_URL=http://127.0.0.1:$port TRIPLEX_DATOMIC_LAYOUT=lean
node_modules/.bin/tsx lab/experiments/EXP-DX1/cat1/sdk-writers.ts "$DATOMIC_URL" "$trial" "$out/cuts.json" > "$out/sdk.log" 2>&1
docker cp "$out/cuts.json" "$container:/run/cat2-sdk-cuts.json"
docker cp lab/experiments/EXP-DX1/cat1/sdk_cuts.clj "$container:/run/cat2-sdk-cuts.clj"
docker cp lab/experiments/EXP-DX1/cat1/native_oracle.clj "$container:/run/cat2-oracle.clj"
docker exec -w /run "$container" /opt/datomic/bin/run -Xms96m -Xmx400m -XX:+UseSerialGC \
  -Dclojure.main.report=stderr -i /run/cat2-oracle.clj /run/cat2-sdk-cuts.clj > "$out/compare.log" 2>&1
