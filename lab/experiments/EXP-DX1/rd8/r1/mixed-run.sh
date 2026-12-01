#!/usr/bin/env bash
# [DX-RD6 review of DX-RD8] The mixed fleet with off, on and unset readers, within 5 GiB of the lab's pool: one
# PostgreSQL database and transactor in one container of the lab runtime image (rd6/r3/mixed-f.sh, 2.5 GiB) and at
# most three gateways (800 MiB each) at a time, all on the storage container's network. Gateways run on HEAD_IMAGE
# (built from the head under review) with its own sources, or with BASE's or PREV's sources mounted over them:
#   8080 writer  BASE, the per-subject writer (the builder's settings), for the whole run
#   fleet A      8081 off (BASE, nothing set) and 8082 on (head, TX2_PINNED_SHORTCUT=1 TX2_PINNED_CUT_LOOKUP=1)
#   fleet B      8081 off and 8083 unset (head, nothing set); 8082 removed first
#   sweep unset  8084 BASE nothing set against 8085 head nothing set, fresh, over fleet B's database
#   sweep one    8086 PREV nothing set (the on-by-default rule) against 8087 head both 1, fresh, the same database
# PREV is the head's gateway sources with group_cut_guard.clj taken from PREV_GUARD_COMMIT (the branch ruled fit), so
# both sides of the "one" pair carry the same merge. One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-RD6R-mixed -- \
#     bash lab/experiments/EXP-DX1/rd8/r1/mixed-run.sh OUT HEAD_CHECKOUT HEAD_IMAGE BASE_COMMIT PREV_GUARD_COMMIT
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; head=${2:?head checkout}; head_image=${3:?head image}
base=${4:?base commit}; prev=${5:?commit whose group_cut_guard.clj PREV takes}
[[ $out == /* && ! -e $out ]] || { echo "mixed-run.sh: give a new absolute output directory" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
x=$head/lab/experiments/EXP-DX1; r3=$x/rd6/r3
store=${DX_RD6_STACK_IMAGE:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
guard=packages/datomic/gateway/src/triplex/gateway/group_cut_guard.clj
mkdir -p "$out/out" "$out/exp" "$out/base" "$out/prev"
for i in "$store" "$head_image"; do docker image inspect -f '{{.Id}}' "$i"; done > "$out/images" || exit 2
git -C "$head" rev-parse HEAD > "$out/head"; git -C "$head" status --porcelain -- packages/datomic lab/experiments/EXP-DX1 > "$out/head-dirty"
git -C "$head" rev-parse "$base" > "$out/base-commit" && git -C "$head" rev-parse "$prev" > "$out/prev-commit" || exit 2
git -C "$head" archive "$base" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/base" || exit 2
git -C "$head" archive HEAD packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/prev" || exit 2
git -C "$head" show "$prev:$guard" > "$out/prev/$guard" || exit 2
git -C "$head" diff --no-index --stat "$head/$guard" "$out/prev/$guard" > "$out/prev-guard.diffstat"
for d in wfix1 w2 s5 rd6 rd7; do cp -R "$x/$d" "$out/exp/"; done
p=tx2-dxrd6r-mixed-$$
echo "$(date '+%F %T %Z') start $p" >> "$out/runs.log"
cleanup() {
  touch "$out/out/stop"
  for c in 8080 8081 8082 8083 8084 8085 8086 8087; do docker rm -f "$p-gw$c" >/dev/null 2>&1; done
  for ((i=0; i<60; i++)); do docker container inspect "$p-f" >/dev/null 2>&1 || break; sleep 1; done
  docker rm -f "$p-f" >/dev/null 2>&1
  rm -rf "$out/exp" "$out/base/packages" "$out/prev/packages"
  echo "$(date '+%F %T %Z') end $p status ${status:-?}" >> "$out/runs.log"
}
trap cleanup EXIT
docker run -d --rm --name "$p-f" --label dx-rd6=rd8r1 --pull never --memory 2560m --cpus 3 \
  -v "$head/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$head/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
  -v "$out/exp:/exp:ro" -v "$r3:/r3:ro" -v "$here:/r1:ro" -v "$out/out:/out" --entrypoint /bin/bash "$store" /r3/mixed-f.sh > /dev/null || exit 2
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
  [[ $src != head ]] && mounts=(-v "$out/$src/packages/datomic/gateway/src:/opt/gateway/src:ro"
    -v "$out/$src/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro")
  echo "$port $src ${*:-nothing set}" >> "$out/gateways"
  docker run -d --rm --name "$p-gw$port" --label dx-rd6=rd8r1 --pull never --memory 800m --network "container:$p-f" \
    ${envs[@]+"${envs[@]}"} ${mounts[@]+"${mounts[@]}"} -v "$r3:/r3:ro" -v "$out/out:/out" --entrypoint /bin/bash "$head_image" /r3/gw.sh "$port" > /dev/null
}
drive() { docker exec -e RD6_SECONDS="${RD6_SECONDS:-60}" "$p-f" /bin/bash /r1/mixed-driver.sh "$@" >> "$out/driver.out" 2>&1; }
status=0
gw 8080 base "${writer[@]}"
gw 8081 base "${reader[@]}"
gw 8082 head "${reader[@]}" "${on[@]}"
drive fleet A off=8081,on=8082 || status=1
docker rm -f "$p-gw8082" >/dev/null 2>&1
gw 8083 head "${reader[@]}"
drive fleet B off=8081,unset=8083 || status=1
docker rm -f "$p-gw8081" "$p-gw8083" >/dev/null 2>&1
gw 8084 base "${reader[@]}"
gw 8085 head "${reader[@]}"
drive sweep unset 8084 8085 B || status=1
docker rm -f "$p-gw8084" "$p-gw8085" >/dev/null 2>&1
gw 8086 prev "${reader[@]}"
gw 8087 head "${reader[@]}" "${on[@]}"
drive sweep one 8086 8087 B || status=1
cp "$out"/out/gateway-*.log "$out/" 2>/dev/null
grep -E '^(DX-RD6_FLEET |DX-RD8R1_)' "$out/driver.out" | cut -c1-3000
exit $status
