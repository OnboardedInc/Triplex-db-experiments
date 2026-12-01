#!/usr/bin/env bash
# [DX-CAT2] Why: the two writers must use independent JVM caches against one admitted native store.
# Rejected: mimicking independent peers with two connection values in one JVM.
set -euo pipefail
out=${1:?new evidence directory}
slot=${2:?prechecked exclusive slot}
trial=${3:?fresh trial ID}
mode=${4:-admission}
[[ $mode == admission || $mode == writers ]]
: "${DX_DATOMIC_IMAGE_RECEIPT:?verified builder image receipt}"
: "${TX2_SLOTS_FILE:?slot caps}"
[[ ! -e $out ]]
mkdir -p "$out"
export TX2_EXCLUSIVE_VOLUME_ID=$trial
container=tx2-dxcat2-$slot-$trial
gate=(--lane datomic --slot "$slot" --holder DX-CAT2 --catalogue-gate on)
node lab/bin/engine.mjs up "${gate[@]}" > "$out/up.log" 2>&1
trap 'node lab/bin/engine.mjs down "${gate[@]}" --remove-volume > "$out/down.log" 2>&1' EXIT
docker inspect --format '{{.Id}} {{.Image}} {{json .Mounts}}' "$container" > "$out/container.txt"
docker cp lab/experiments/EXP-DX1/cat1/admission.clj "$container:/run/catalogue-admission.clj"
docker cp lab/experiments/EXP-DX1/wfix1/regression.clj "$container:/run/catalogue-fixture.clj"
docker cp lab/experiments/EXP-DX1/cat1/peer.sh "$container:/run/catalogue-peer.sh"
sha256sum lab/experiments/EXP-DX1/cat1/{admission.clj,admission.sh,peer.sh} lab/experiments/EXP-DX1/wfix1/regression.clj > "$out/source.sha256"
function start_peer() {
  local phase=$1
  docker exec -d -w /run "$container" bash /run/catalogue-peer.sh start "$phase"
  docker exec "$container" bash /run/catalogue-peer.sh wait
}
function run_phase() {
  local phase=$1
  local status=0
  docker exec -w /run -e "DX_CAT2_ADMISSION_PHASE=$phase" "$container" /opt/datomic/bin/run \
    -Xms128m -Xmx400m -XX:MaxMetaspaceSize=512m -XX:MaxDirectMemorySize=128m -XX:+UseSerialGC \
    -i /run/catalogue-fixture.clj /run/catalogue-admission.clj > "$out/$phase.log" 2>&1 || status=$?
  docker cp "$container:/run/catalogue-second-$phase.log" "$out/peer-$phase.log"
  printf '%s\n' "$status" > "$out/$phase.exit"
  return "$status"
}
start_peer first
if [[ $mode == admission ]]; then
  run_phase first
  docker exec "$container" bash /run/catalogue-peer.sh stop
  start_peer restart
  run_phase restart
else
  docker cp lab/experiments/EXP-DX1/cat1/writers.clj "$container:/run/catalogue-writers.clj"
  docker cp lab/experiments/EXP-DX1/cat1/native_oracle.clj "$container:/run/catalogue-oracle.clj"
  sha256sum lab/experiments/EXP-DX1/cat1/{writers.clj,native_oracle.clj} >> "$out/source.sha256"
  status=0
  docker exec -w /run -e DX_CAT2_WRITER_PHASE=cuts "$container" /opt/datomic/bin/run \
    -Xms128m -Xmx400m -XX:MaxMetaspaceSize=512m -XX:MaxDirectMemorySize=128m -XX:+UseSerialGC \
    -i /run/catalogue-fixture.clj -i /run/catalogue-admission.clj -i /run/catalogue-oracle.clj \
    /run/catalogue-writers.clj > "$out/writers.log" 2>&1 || status=$?
  docker cp "$container:/run/catalogue-second-first.log" "$out/peer.log"
  printf '%s\n' "$status" > "$out/writers.exit"
  exit "$status"
fi
