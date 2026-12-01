#!/usr/bin/env bash
# [DX-RD6, third review] The smallest mixed fleet with a real older build: one PostgreSQL database and transactor (the
# lab runtime image), and gateways each in its own container from the image built from the base or from the head under
# review, all on the storage container's network:
#   8080 writer        base build, the per-subject writer (rd6/fleet-container.sh's settings)
#   8081 reader "off"  base build, nothing set (the base's default: both options off)
#   8082 reader "on"   head build, nothing set (the flipped default: both on, the guard installed)
#   8083 reader "zero" head build, TX2_PINNED_SHORTCUT=0 TX2_PINNED_CUT_LOOKUP=0
#   8084 / 8085        fresh readers for the byte-for-byte sweep: base build nothing set / head build both 0
# One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-RD6-r3-mixed -- \
#     bash lab/experiments/EXP-DX1/rd6/r3/mixed-run.sh OUT HEAD_CHECKOUT HEAD_IMAGE BASE_IMAGE
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; head=${2:?head checkout}; head_image=${3:?head image}; base_image=${4:?base image}
[[ $out == /* && ! -e $out ]] || { echo "mixed-run.sh: give a new absolute output directory" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
store=${DX_RD6_STACK_IMAGE:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
mkdir -p "$out/out" "$out/src" "$out/exp"
x=$head/lab/experiments/EXP-DX1
for i in "$store" "$head_image" "$base_image"; do docker image inspect -f '{{.Id}} {{index .Config.Labels "tx2.build-inputs-sha256"}}' "$i"; done > "$out/images" || exit 2
git -C "$head" rev-parse HEAD > "$out/head"; git -C "$here" rev-parse HEAD > "$out/harness"
cp -R "$head/packages/datomic/gateway/src/." "$out/src/"; cp "$head/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
for d in wfix1 w2 s5 rd6 rd7; do cp -R "$x/$d" "$out/exp/"; done
p=tx2-dxrd6r3-mixed-$$
echo "$(date '+%F %T %Z') start $p" >> "$out/runs.log"
cleanup() {
  touch "$out/out/stop"
  for c in gw8080 gw8081 gw8082 gw8083 gw8084 gw8085; do docker rm -f "$p-$c" >/dev/null 2>&1; done
  for ((i=0; i<60; i++)); do docker container inspect "$p-f" >/dev/null 2>&1 || break; sleep 1; done
  docker rm -f "$p-f" >/dev/null 2>&1
  rm -rf "$out/src" "$out/exp"
  echo "$(date '+%F %T %Z') end $p status ${status:-?}" >> "$out/runs.log"
}
trap cleanup EXIT
docker run -d --rm --name "$p-f" --label dx-rd6=r3 --pull never --memory 3g --cpus 3 \
  -v "$out/src:/opt/gateway/src:ro" -v "$out/codec-spec.json:/opt/gateway/codec-spec.json:ro" -v "$out/exp:/exp:ro" \
  -v "$here:/r3:ro" -v "$out/out:/out" --entrypoint /bin/bash "$store" /r3/mixed-f.sh > /dev/null || exit 2
for ((i=0; i<240; i++)); do [[ -f $out/out/env ]] && break; sleep .5; done
[[ -f $out/out/env ]] || { echo "storage never came up" >&2; docker logs "$p-f" 2>&1 | tail -20; status=2; exit 2; }
writer=(TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1
  TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1)
reader=(TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1)
gw() {  # port image assignments...
  local port=$1 image=$2; shift 2
  local envs=(); for kv in "$@"; do envs+=(-e "$kv"); done
  docker run -d --rm --name "$p-gw$port" --label dx-rd6=r3 --pull never --memory 1g --network "container:$p-f" \
    ${envs[@]+"${envs[@]}"} -v "$here:/r3:ro" -v "$out/out:/out" --entrypoint /bin/bash "$image" /r3/gw.sh "$port" > /dev/null
}
gw 8080 "$base_image" "${writer[@]}"
gw 8081 "$base_image" "${reader[@]}"
gw 8082 "$head_image" "${reader[@]}"
gw 8083 "$head_image" "${reader[@]}" TX2_PINNED_SHORTCUT=0 TX2_PINNED_CUT_LOOKUP=0
gw 8084 "$base_image" "${reader[@]}"
gw 8085 "$head_image" "${reader[@]}" TX2_PINNED_SHORTCUT=0 TX2_PINNED_CUT_LOOKUP=0
docker exec -e RD6_SECONDS="${RD6_SECONDS:-60}" "$p-f" /bin/bash /r3/mixed-driver.sh > "$out/driver.out" 2>&1
status=$?
cat "$out/driver.out" | cut -c1-3000
exit $status
