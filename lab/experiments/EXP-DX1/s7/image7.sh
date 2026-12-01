#!/usr/bin/env bash
# [DX-S7] This branch's stack image (the form of s5/image3.sh), built from the committed head on the pinned lab runtime,
# everything a run needs copied in (runs mount nothing but an output directory):
#   /opt/gateway/src          the head's gateway and its codec spec (also /opt/builds/head, for s5/live-run.sh)
#   /opt/builds/<name>        other builds' gateways: base = 23b7df344 (an older build, q3's GB), s6a = a6d02225c,
#                             one = S7_ONE (default 53f131393, the one branch this branch starts from)
#   /exp                      the lab tests (wfix1, w2, s3, s4, s5, s6, s7)
#   /opt/s5                   the bundled SDK drivers (s5 window, window5, restart-read, mixed-fleet, transition, q3;
#                             s6/transition4)
# Tag tx2-dxs7:<head12>, label tx2.dx-s7.source. Refuses a dirty tree for everything it copies.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-S7-image -- bash lab/experiments/EXP-DX1/s7/image7.sh
set -euo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
paths=(packages/datomic/gateway/src packages/datomic/src packages/core/src lab/experiments/EXP-DX1/wfix1 lab/experiments/EXP-DX1/w2
       lab/experiments/EXP-DX1/s3 lab/experiments/EXP-DX1/s4 lab/experiments/EXP-DX1/s5 lab/experiments/EXP-DX1/s6 lab/experiments/EXP-DX1/s7)
[[ -z $(git -C "$repo" status --short -- "${paths[@]}") ]] || { echo "image7.sh: commit the copied files first" >&2; exit 2; }
head=$(git -C "$repo" rev-parse HEAD)
one=${S7_ONE:-53f131393}
base=$(docker image inspect -f '{{.Id}}' "${DX_S5_BASE:-tx2-datomic:dx-s4-runtime}")
ctx=$(mktemp -d)
pin=tx2-dxs7-base:${head:0:12}
docker tag "$base" "$pin"
trap 'rm -rf "$ctx"; docker rmi "$pin" >/dev/null 2>&1' EXIT
git -C "$repo" archive "$head" packages/datomic/gateway/src packages/datomic/src/codec-spec.json \
  lab/experiments/EXP-DX1/wfix1 lab/experiments/EXP-DX1/w2 lab/experiments/EXP-DX1/s3 lab/experiments/EXP-DX1/s4 \
  lab/experiments/EXP-DX1/s5 lab/experiments/EXP-DX1/s6 lab/experiments/EXP-DX1/s7 | tar -x -C "$ctx"
for b in s6a:a6d02225c base:23b7df344 one:$one head:$head; do
  name=${b%%:*} commit=${b#*:}
  mkdir -p "$ctx/builds/$name"
  git -C "$repo" archive "$commit" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$ctx/builds/$name"
  git -C "$repo" rev-parse "$commit" > "$ctx/builds/$name/commit"
done
esbuild="$repo/node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild"
mkdir -p "$ctx/drivers"
for d in mixed-fleet transition u1 window window5 restart-read q3 ../s6/transition4; do
  [[ -f "$repo/lab/experiments/EXP-DX1/s5/$d.ts" ]] || continue
  (cd "$repo" && "$esbuild" "lab/experiments/EXP-DX1/s5/$d.ts" --bundle --platform=node --format=esm --log-level=warning \
    "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" --outfile="$ctx/drivers/$(basename $d).mjs")
done
cat > "$ctx/Dockerfile" <<DOCKER
FROM $pin
RUN rm -rf /opt/gateway/src
COPY packages/datomic/gateway/src /opt/gateway/src
COPY packages/datomic/src/codec-spec.json /opt/gateway/codec-spec.json
COPY builds /opt/builds
COPY lab/experiments/EXP-DX1 /exp
COPY drivers /opt/s5
LABEL tx2.dx-s7.source=$head
LABEL tx2.dx-s5r3.source=$head
DOCKER
tag=tx2-dxs7:${head:0:12}
docker build -q -t "$tag" "$ctx" >/dev/null
echo "DX-S7_IMAGE $tag $(docker image inspect -f '{{.Id}}' "$tag") source $head one $one base $base"
