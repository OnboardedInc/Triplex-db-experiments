#!/usr/bin/env bash
# [DX-CAT2] Why: collect all installer namespaces in one fresh JVM per source and setting, with the same runtime.
# Rejected: a masked comparison of generated symbols or an inventory from an earlier head.
set -euo pipefail
out=${1:?new evidence directory}
slot=${2:?prechecked exclusive slot}
trial=${3:?fresh trial ID}
: "${DX_DATOMIC_IMAGE_RECEIPT:?verified builder image receipt}"
: "${TX2_SLOTS_FILE:?slot caps}"
[[ ! -e $out ]]
mkdir -p "$out/base"
base=a974a12b6
git rev-parse "$base" HEAD > "$out/refs"
git archive "$base" packages/datomic/gateway/src | tar -x -C "$out/base"
export TX2_EXCLUSIVE_VOLUME_ID=$trial
container=tx2-dxcat2-$slot-$trial
gate=(--lane datomic --slot "$slot" --holder DX-CAT2 --catalogue-gate off)
node lab/bin/engine.mjs up "${gate[@]}" > "$out/up.log" 2>&1
trap 'node lab/bin/engine.mjs down "${gate[@]}" --remove-volume > "$out/down.log" 2>&1' EXIT
docker inspect --format '{{.Id}} {{.Image}}' "$container" > "$out/container.txt"
docker cp "$out/base/packages/datomic/gateway/src" "$container:/run/cat2-base-src"
# Keep the canonical collector and the common namespace load order. In the enabled arm load the optional
# namespace after the existing installers so discovery also covers its vars.
awk '/^\(let \[gateway-ns/ {print "(when (= \"1\" (System/getenv \"TX2_ATTRIBUTE_CATALOGUE\")) (require (quote triplex.gateway.catalogue-write)))"} {print}' \
  lab/experiments/EXP-DX1/th1/full-idents.clj > "$out/collector.clj"
docker cp "$out/collector.clj" "$container:/run/cat2-full-idents.clj"
sha256sum lab/experiments/EXP-DX1/th1/full-idents.clj "$out/collector.clj" > "$out/collector.sha256"
server="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1"
settings=(
  "off:TX2_PREDECESSOR_LOOKUP=0 TX2_SUBJECT_SAVE=0"
  "base:TX2_SUBJECT_SAVE=0"
  "server:$server"
  "server-wide:$server TX2_SUBJECT_WIDE=1"
  "server-wide-hints:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_HINTS=1 TX2_GENERAL_PREFETCH=1"
  "serial-retire:$server TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1"
  "owner-head:$server TX2_SUBJECT_OWNER_HEAD=1"
  "questions:$server TX2_ID_LISTS=1 TX2_SWEEP=1"
  "prefetch:$server TX2_READ_PREFETCH=1"
  "several:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1"
  "create:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
  "index:$server TX2_CROSS_INDEX=1 TX2_INDEX_HINTS=1"
  "accounts:$server TX2_ACCOUNT_CLAIMS=1"
  "import:$server TX2_IMPORT_WHOLE_SUBJECT=1 TX2_IMPORT_PIPELINE=1"
)
for arm in "${settings[@]}"; do
  name=${arm%%:*}
  if [[ -n ${DX_CAT2_ID_SETTINGS:-} && " $DX_CAT2_ID_SETTINGS " != *" $name "* ]]; then continue; fi
  opts=(-e TX2_PREDECESSOR_LOOKUP=1 -e TX2_REMOVAL_PER_ACCOUNT=0 -e TRIPLEX_TRACE_LEVEL=off)
  for env in ${arm#*:}; do opts+=(-e "$env"); done
  printf '%s\n' "$name" >> "$out/settings"
  for side in base off on; do
    path=/opt/gateway/src
    switch=0
    if [[ $side == base ]]; then path=/run/cat2-base-src; fi
    if [[ $side == on ]]; then switch=1; fi
    docker exec -w /run "${opts[@]}" -e "DATOMIC_EXT_CLASSPATH=$path" -e "TX2_ATTRIBUTE_CATALOGUE=$switch" \
      "$container" /opt/datomic/bin/run -Xms96m -Xmx400m -XX:+UseSerialGC \
      /run/cat2-full-idents.clj > "$out/$name-$side.log" 2>&1
  done
done
python3 -I lab/experiments/EXP-DX1/cat1/compare_identities.py "$out"
