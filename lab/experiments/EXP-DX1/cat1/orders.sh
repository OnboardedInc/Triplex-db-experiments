#!/usr/bin/env bash
# [DX-CAT2] Why: use separate native peers for the two orders and leave a surviving gateway for recovery.
# Rejected: expecting a caller to finish a stopped declaration on its next request.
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
function cleanup() {
  node lab/bin/engine.mjs logs "${gate[@]}" --tail 180 > "$out/engine.log" 2>&1 || true
  node lab/bin/engine.mjs down "${gate[@]}" --remove-volume > "$out/down.log" 2>&1
}
trap cleanup EXIT
docker inspect --format '{{.Id}} {{.Image}} {{json .Mounts}}' "$container" > "$out/container.txt"
git rev-parse HEAD > "$out/source"
fixtures=lab/experiments/EXP-DX1
sha256sum "$fixtures/cat1"/{admission.clj,native_oracle.clj,writers.clj,orders.clj,orders-peer.clj,peer.sh,orders.sh} \
  "$fixtures/wfix1/regression.clj" > "$out/source.sha256"
for file in admission.clj native_oracle.clj writers.clj orders.clj orders-peer.clj peer.sh; do
  docker cp "$fixtures/cat1/$file" "$container:/run/catalogue-$file"
done
docker cp "$fixtures/wfix1/regression.clj" "$container:/run/catalogue-fixture.clj"
for phase in orders stop-clean stop-mixed stop-copy; do
  docker exec -d -w /run -e "DX_CAT2_ORDERS_PHASE=$phase" "$container" bash /run/catalogue-peer.sh start "$phase" /run/catalogue-orders-peer.clj
  docker exec "$container" bash /run/catalogue-peer.sh wait
  status=0
  docker exec -w /run -e "DX_CAT2_ORDERS_PHASE=$phase" "$container" /opt/datomic/bin/run \
    -Xms128m -Xmx400m -XX:MaxMetaspaceSize=512m -XX:MaxDirectMemorySize=128m -XX:+UseSerialGC -Dclojure.main.report=stderr \
    -i /run/catalogue-fixture.clj -i /run/catalogue-admission.clj -i /run/catalogue-native_oracle.clj \
    -i /run/catalogue-writers.clj /run/catalogue-orders.clj > "$out/$phase.log" 2>&1 || status=$?
  docker cp "$container:/run/catalogue-second-$phase.log" "$out/peer-$phase.log"
  printf '%s\n' "$status" > "$out/$phase.exit"
  (( status == 0 )) || exit "$status"
  if [[ $phase == orders ]]; then docker exec "$container" bash /run/catalogue-peer.sh stop; fi
done
