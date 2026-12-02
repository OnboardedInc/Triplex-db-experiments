#!/usr/bin/env bash
# [DX-RD8] The mixed fleet for both pinned-read options off by default (the third review's r3/mixed-run.sh, with the
# readers its "If the owner keeps both options off by default" section names). One PostgreSQL database and transactor
# (the lab runtime image, r3/mixed-f.sh), and gateways each in its own container, all on the storage container's
# network. Every gateway runs on the image built from this head; the base and previous builds are that image with
# their commit's gateway sources mounted over its own (the image recipe and runtime are the same on those commits; the
# image holds only the gateway sources and codec-spec.json from the tree):
#   8080 writer         BASE sources, the per-subject writer (r3's settings)
#   8081 reader "off"   BASE sources, nothing set (the reference of rd6/fleet.clj)
#   8082 reader "on"    this head, TX2_PINNED_SHORTCUT=1 TX2_PINNED_CUT_LOOKUP=1 (explicit, the guard installed)
#   8083 reader "unset" this head, nothing set (both off now)
#   then 8081 to 8083 are removed, and four fresh readers start, compared byte for byte by rd8/sweep.clj:
#   8084 / 8085         BASE nothing set / this head nothing set
#   8086 / 8087         PREV nothing set (both on there) / this head both 1
# One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-RD8-mixed -- \
#     bash lab/experiments/EXP-DX1/rd8/mixed-run.sh OUT HEAD_IMAGE BASE_COMMIT PREV_COMMIT
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; head_image=${2:?head image}; base=${3:?base commit}; prev=${4:?previous commit}
[[ $out == /* && ! -e $out ]] || { echo "mixed-run.sh: give a new absolute output directory" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd); r3=$(cd "$here/../rd6/r3" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel); x=$repo/lab/experiments/EXP-DX1
store=${DX_RD6_STACK_IMAGE:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
mkdir -p "$out/out" "$out/src" "$out/exp" "$out/base/src" "$out/prev/src"
for i in "$store" "$head_image"; do docker image inspect -f '{{.Id}} {{index .Config.Labels "tx2.build-inputs-sha256"}}' "$i"; done > "$out/images" || exit 2
git -C "$repo" rev-parse HEAD > "$out/head"; git -C "$repo" status --porcelain -- packages/datomic lab/experiments/EXP-DX1/rd8 > "$out/head-dirty"
git -C "$repo" rev-parse "$base" > "$out/base-commit" && git -C "$repo" rev-parse "$prev" > "$out/prev-commit" || exit 2
for s in base prev; do
  git -C "$repo" archive "$(cat "$out/$s-commit")" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/$s/src" || exit 2
  [[ -f $out/$s/src/packages/datomic/src/codec-spec.json && -d $out/$s/src/packages/datomic/gateway/src ]] || { echo "no $s sources" >&2; exit 2; }
done
cp -R "$repo/packages/datomic/gateway/src/." "$out/src/"; cp "$repo/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
for d in wfix1 w2 s5 rd6 rd7; do cp -R "$x/$d" "$out/exp/"; done
p=tx2-dxrd8-mixed-$$
echo "$(date '+%F %T %Z') start $p" >> "$out/runs.log"
cleanup() {
  touch "$out/out/stop"
  for c in 8080 8081 8082 8083 8084 8085 8086 8087; do docker rm -f "$p-gw$c" >/dev/null 2>&1; done
  for ((i=0; i<60; i++)); do docker container inspect "$p-f" >/dev/null 2>&1 || break; sleep 1; done
  docker rm -f "$p-f" >/dev/null 2>&1
  rm -rf "$out/src" "$out/exp" "$out/base/src" "$out/prev/src"
  echo "$(date '+%F %T %Z') end $p status ${status:-?}" >> "$out/runs.log"
}
trap cleanup EXIT
docker run -d --rm --name "$p-f" --label dx-rd8=mixed --pull never --memory 3g --cpus 3 \
  -v "$out/src:/opt/gateway/src:ro" -v "$out/codec-spec.json:/opt/gateway/codec-spec.json:ro" -v "$out/exp:/exp:ro" \
  -v "$r3:/r3:ro" -v "$here:/rd8:ro" -v "$out/out:/out" --entrypoint /bin/bash "$store" /r3/mixed-f.sh > /dev/null || exit 2
for ((i=0; i<240; i++)); do [[ -f $out/out/env ]] && break; sleep .5; done
[[ -f $out/out/env ]] || { echo "storage never came up" >&2; docker logs "$p-f" 2>&1 | tail -20; status=2; exit 2; }
writer=(TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1
  TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1)
reader=(TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1)
on=(TX2_PINNED_SHORTCUT=1 TX2_PINNED_CUT_LOOKUP=1)
gw() {  # port sources(head|base|prev) assignments...
  local port=$1 src=$2; shift 2
  local envs=(); for kv in "$@"; do envs+=(-e "$kv"); done
  local mounts=()
  [[ $src != head ]] && mounts=(-v "$out/$src/src/packages/datomic/gateway/src:/opt/gateway/src:ro"
    -v "$out/$src/src/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro")
  echo "$port $src ${*:-nothing set}" >> "$out/gateways"
  docker run -d --rm --name "$p-gw$port" --label dx-rd8=mixed --pull never --memory 1g --network "container:$p-f" \
    ${envs[@]+"${envs[@]}"} ${mounts[@]+"${mounts[@]}"} -v "$r3:/r3:ro" -v "$out/out:/out" --entrypoint /bin/bash "$head_image" /r3/gw.sh "$port" > /dev/null
}
# Two phases, so the fleet never holds more than five gateways at once (the lab's memory pool): the writes with the
# three comparison readers, then those three removed and the four fresh readers started for the sweep.
gw 8080 base "${writer[@]}"
gw 8081 base "${reader[@]}"
gw 8082 head "${reader[@]}" "${on[@]}"
gw 8083 head "${reader[@]}"
docker exec -e RD6_SECONDS="${RD6_SECONDS:-60}" "$p-f" /bin/bash /rd8/mixed-driver.sh fleet > "$out/driver.out" 2>&1
status=$?
for c in 8081 8082 8083; do docker rm -f "$p-gw$c" >/dev/null 2>&1; done
if [[ $status == 0 ]]; then
  gw 8084 base "${reader[@]}"
  gw 8085 head "${reader[@]}"
  gw 8086 prev "${reader[@]}"
  gw 8087 head "${reader[@]}" "${on[@]}"
  docker exec "$p-f" /bin/bash /rd8/mixed-driver.sh sweep >> "$out/driver.out" 2>&1
  status=$?
fi
cp "$out"/out/gateway-*.log "$out/" 2>/dev/null
cut -c1-3000 "$out/driver.out"
exit $status
