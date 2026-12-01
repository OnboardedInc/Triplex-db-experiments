#!/usr/bin/env bash
# [DX-RD6, third review] One in-memory JVM on an image built from the head under review (its gateway sources are the
# image's own), with that head's S5 harness, rd7/audit.clj and rd6/attacks.clj, and this folder's r3.clj. One ordinary
# heavy token per call:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-RD6-r3 -- \
#     bash lab/experiments/EXP-DX1/rd6/r3/clj-run.sh OUT HEAD_CHECKOUT IMAGE MODE SETTING [R3_PLANT]
# MODE: plant (r3.clj plant-main) or fold (fold-main). SETTING: server or ownerhead (rd7/clj-run.sh's lines).
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; head=${2:?checkout of the head under review}; image=${3:?image ID}
mode=${4:?plant or fold}; setting=${5:?server or ownerhead}; plant=${6:-}
[[ $out == /* && ! -e $out ]] || { echo "clj-run.sh: give a new absolute output directory" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
x=$head/lab/experiments/EXP-DX1
git -C "$head" rev-parse HEAD > "$out/head"; git -C "$here" rev-parse HEAD > "$out/harness"
git -C "$head" status --porcelain -- packages/datomic lab/experiments/EXP-DX1 > "$out/head-dirty"
docker image inspect -f '{{.Id}}' "$image" > "$out/image" || exit 2
common="TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1 TRIPLEX_TRACE_LEVEL=off TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure"
case $setting in
  server) line="$common TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0" ;;
  ownerhead) line="$common TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_OWNER_HEAD=1 TX2_GROUP_COMMIT=0" ;;
  *) echo "setting $setting?" >&2; exit 2 ;;
esac
case $mode in plant) expr="(rd6-r3/plant-main)" ;; fold) expr="(rd6-r3/fold-main)" ;; fold-gate) expr="(rd6-r3/fold-gate-main)" ;; root-plant) expr="(rd6-r3/root-plant-main)" ;; *) echo "mode $mode?" >&2; exit 2 ;; esac
# [fourth review] R3_SRC=<checkout>: that checkout's gateway sources mounted over the image's (the lab runtime image, no build)
mounts=()
if [[ -n ${R3_SRC:-} ]]; then
  mounts=(-v "$R3_SRC/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$R3_SRC/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro")
  git -C "$R3_SRC" rev-parse HEAD > "$out/gateway-sources"
fi
envs=(); for kv in $line; do envs+=(-e "$kv"); done
[[ -n $plant ]] && envs+=(-e "R3_PLANT=$plant")
name=tx2-dxrd6r3-clj-$$
echo "$(date '+%F %T %Z') start $name $mode $setting $plant" >> "$out/runs.log"
docker run --rm --name "$name" --label dx-rd6=r3 --pull never --memory 3g --cpus 2 "${envs[@]}" \
  ${mounts[@]+"${mounts[@]}"} -v "$x:/exp:ro" -v "$x/rd7:/rd7:ro" -v "$x/rd6:/rd6:ro" -v "$here:/r3:ro" \
  --entrypoint /bin/bash "$(cat "$out/image")" /r3/jvm.sh "$expr" > "$out/$mode-$setting${plant:+-$plant}.log" 2>&1
status=$?
echo "$(date '+%F %T %Z') end $name status $status" >> "$out/runs.log"
grep -hE '^(DX-RD6R3_|DX-RD7_AUDIT )' "$out/$mode-$setting${plant:+-$plant}.log" | cut -c1-900
echo "DX-RD6R3_EXIT $status"
exit $status
