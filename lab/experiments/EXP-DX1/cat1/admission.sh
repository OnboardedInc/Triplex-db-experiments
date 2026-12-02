#!/usr/bin/env bash
# [DX-CAT2] Why: the two writers must use independent JVM caches against one admitted native store.
# Rejected: mimicking independent peers with two connection values in one JVM.
set -euo pipefail
out=${1:?new evidence directory}
slot=${2:?prechecked exclusive slot}
trial=${3:?fresh trial ID}
mode=${4:-admission}
[[ $mode == admission || $mode == writers || $mode == cost || $mode == both || $mode == contention ]]
: "${DX_DATOMIC_IMAGE_RECEIPT:?verified builder image receipt}"
: "${TX2_SLOTS_FILE:?slot caps}"
[[ ! -e $out ]]
mkdir -p "$out"
export TX2_EXCLUSIVE_VOLUME_ID=$trial
container=tx2-dxcat2-$slot-$trial
gate=(--lane datomic --slot "$slot" --holder DX-CAT2 --catalogue-gate on)
node lab/bin/engine.mjs up "${gate[@]}" > "$out/up.log" 2>&1
function cleanup() {
  node lab/bin/engine.mjs logs "${gate[@]}" --tail 180 > "$out/engine.log" 2>&1 || true
  node lab/bin/engine.mjs down "${gate[@]}" --remove-volume > "$out/down.log" 2>&1
}
trap cleanup EXIT
docker inspect --format '{{.Id}} {{.Image}} {{json .Mounts}}' "$container" > "$out/container.txt"
git rev-parse HEAD > "$out/source"
docker cp lab/experiments/EXP-DX1/cat1/admission.clj "$container:/run/catalogue-admission.clj"
docker cp lab/experiments/EXP-DX1/wfix1/regression.clj "$container:/run/catalogue-fixture.clj"
docker cp lab/experiments/EXP-DX1/cat1/peer.sh "$container:/run/catalogue-peer.sh"
sha256sum lab/experiments/EXP-DX1/cat1/{admission.clj,admission.sh,peer.sh} lab/experiments/EXP-DX1/wfix1/regression.clj > "$out/source.sha256"
function start_peer() {
  local phase=$1
  local switches=(-w /run)
  if [[ $mode == contention ]]; then switches+=(-e TX2_GROUP_COMMIT=1); fi
  if [[ $phase == off-writer ]]; then switches+=(-e TX2_ATTRIBUTE_CATALOGUE=0); fi
  docker exec -d "${switches[@]}" "$container" bash /run/catalogue-peer.sh start "$phase"
  docker exec "$container" bash /run/catalogue-peer.sh wait
}
function run_phase() {
  local phase=$1
  local status=0
  docker exec -w /run -e "DX_CAT2_ADMISSION_PHASE=$phase" "$container" /opt/datomic/bin/run \
    -Xms128m -Xmx400m -XX:MaxMetaspaceSize=512m -XX:MaxDirectMemorySize=128m -XX:+UseSerialGC -Dclojure.main.report=stderr \
    -i /run/catalogue-fixture.clj /run/catalogue-admission.clj > "$out/$phase.log" 2>&1 || status=$?
  docker cp "$container:/run/catalogue-second-$phase.log" "$out/peer-$phase.log"
  printf '%s\n' "$status" > "$out/$phase.exit"
  return "$status"
}
start_peer first
peer_phase=first
if [[ $mode == admission || $mode == both ]]; then
  run_phase first
  docker exec "$container" bash /run/catalogue-peer.sh stop
  start_peer restart
  run_phase restart
  peer_phase=restart
  if [[ ${6:-} == profile-check ]]; then
    docker exec "$container" bash /run/catalogue-peer.sh stop
    start_peer off-writer
    run_phase off-writer
    docker exec "$container" bash /run/catalogue-peer.sh stop
    start_peer resume
    peer_phase=resume
  fi
fi
if [[ $mode != admission ]]; then
  docker cp lab/experiments/EXP-DX1/cat1/writers.clj "$container:/run/catalogue-writers.clj"
  docker cp lab/experiments/EXP-DX1/cat1/native_oracle.clj "$container:/run/catalogue-oracle.clj"
  sha256sum lab/experiments/EXP-DX1/cat1/{writers.clj,native_oracle.clj} >> "$out/source.sha256"
  status=0
  phase=cuts
  if [[ $mode == cost ]]; then phase=cost; fi
  if [[ $mode == contention ]]; then phase=contention; fi
  if [[ $mode == both ]]; then phase=restart-cuts; fi
  docker exec -w /run -e "DX_CAT2_WRITER_PHASE=$phase" "$container" /opt/datomic/bin/run \
    -Xms128m -Xmx400m -XX:MaxMetaspaceSize=512m -XX:MaxDirectMemorySize=128m -XX:+UseSerialGC -Dclojure.main.report=stderr \
    -i /run/catalogue-fixture.clj -i /run/catalogue-admission.clj -i /run/catalogue-oracle.clj \
    /run/catalogue-writers.clj > "$out/writers.log" 2>&1 || status=$?
  docker cp "$container:/run/catalogue-second-$peer_phase.log" "$out/peer.log"
  printf '%s\n' "$status" > "$out/writers.exit"
  if [[ $status != 0 ]]; then exit "$status"; fi
fi
if [[ ${5:-} == workflows ]]; then
  port=$(jq -er --arg slot "$slot" '.slots.datomic[$slot].port' "$TX2_SLOTS_FILE")
  source lab/experiments/EXP-DX1/cat1/sdk-write-cuts.sh
  status=0
  run_sdk_write_cuts "$out/workflows" "$container" "http://127.0.0.1:$port" "$trial" || status=$?
  printf '%s\n' "$status" > "$out/workflows.exit"
  exit "$status"
fi
