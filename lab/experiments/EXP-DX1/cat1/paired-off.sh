#!/usr/bin/env bash
# [DX-CAT2] Why: use the existing paired native log/reply tape from two source trees in the same Datomic build.
# Rejected: comparing uncontrolled native timestamps or including the catalogue in either arm.
set -euo pipefail
out=${1:?new evidence directory}
slot=${2:?prechecked exclusive slot}
trial=${3:?fresh trial ID}
: "${DX_DATOMIC_IMAGE_RECEIPT:?verified builder image receipt}"
: "${TX2_SLOTS_FILE:?slot caps}"
[[ ! -e $out ]]
mkdir -p "$out/base"
git rev-parse a974a12b6 HEAD > "$out/refs"
git archive a974a12b6 packages/datomic/gateway/src | tar -x -C "$out/base"
export TX2_EXCLUSIVE_VOLUME_ID=$trial
container=tx2-dxcat2-$slot-$trial
gate=(--lane datomic --slot "$slot" --holder DX-CAT2 --catalogue-gate off)
node lab/bin/engine.mjs up "${gate[@]}" > "$out/up.log" 2>&1
trap 'node lab/bin/engine.mjs down "${gate[@]}" --remove-volume > "$out/down.log" 2>&1' EXIT
docker inspect --format '{{.Id}} {{.Image}}' "$container" > "$out/container.txt"
docker cp "$out/base/packages/datomic/gateway/src" "$container:/run/cat2-base-src"
docker cp lab/experiments/EXP-DX1/wfix1/regression.clj "$container:/run/cat2-regression.clj"
docker cp lab/experiments/EXP-DX1/era2/paired.clj "$container:/run/cat2-paired.clj"
printf '%s\n' '(era2-paired/main)' '(shutdown-agents)' '(System/exit 0)' > "$out/run.clj"
docker cp "$out/run.clj" "$container:/run/cat2-run.clj"
sha256sum lab/experiments/EXP-DX1/{wfix1/regression.clj,era2/paired.clj} > "$out/tape.sha256"
for side in base-a base-b head; do
  source=/opt/gateway/src
  if [[ $side != head ]]; then source=/run/cat2-base-src; fi
  docker exec "$container" mkdir -p "/run/cat2-paired-$side"
  docker exec -w /run -e "DATOMIC_EXT_CLASSPATH=$source" -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' \
    -e "TRIPLEX_ERASURE_DIRECTORY=/run/cat2-paired-$side" -e "DF01_RECORDED_PAGE=/run/cat2-paired-$side/recorded.json" \
    -e TX2_ATTRIBUTE_CATALOGUE=0 -e TX2_REMOVAL_PER_ACCOUNT=0 -e TX2_SUBJECT_SAVE=1 \
    -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 "$container" /opt/datomic/bin/run \
    -Xms128m -Xmx768m -XX:+UseSerialGC -Ddatomic.objectCacheMax=160m -Ddatomic.memoryIndexMax=160m \
    -i /run/cat2-regression.clj -i /run/cat2-paired.clj /run/cat2-run.clj > "$out/$side.log" 2>&1
  rg '^ERA2_PAIRED ' "$out/$side.log" > "$out/$side.native"
  rg '^ERA2_PAIRED_REPLIES ' "$out/$side.log" > "$out/$side.replies"
  [[ $(wc -l < "$out/$side.native") == 2 && $(wc -l < "$out/$side.replies") == 2 ]]
done
cmp "$out/base-a.native" "$out/base-b.native"
cmp "$out/base-a.replies" "$out/base-b.replies"
cmp "$out/base-a.native" "$out/head.native"
cmp "$out/base-a.replies" "$out/head.replies"
echo 'DX-CAT2 paired option-off: both native log summaries and reply streams byte-equal'
