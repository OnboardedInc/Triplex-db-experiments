#!/usr/bin/env bash
# [DX-S5 sixth review] The SDK's live test files (packages/datomic/test files that read DATOMIC_INTEGRATION), each on a
# fresh stack (s5/live-run.sh in the reviewer's image: PostgreSQL, a transactor, one gateway of LIVE_GW, default
# merged6, every option off) published on 127.0.0.1:${LIVE_PORT:-18661}. vitest runs on the Mac in the tree S5_SDK_TREE
# names (the SDK and tests under test). reach.test.ts is left out unless LIVE_FILES names it. One heavy token for all:
#   DOCKER_HOST=<lab VM socket> DX_S5_IMAGE=<tag> S5_SDK_TREE=<tree> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/s5/live6.sh OUT
set -uo pipefail
out=${1:?absolute new output directory under /Users}
[[ $out == /Users/* && ! -e $out ]] || { echo "live6.sh: give a new absolute output directory under /Users" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
tree=${S5_SDK_TREE:?the tree whose SDK tests run}
port=${LIVE_PORT:-18661}
image_id=$(docker image inspect -f '{{.Id}}' "${DX_S5_IMAGE:?image tag}") || exit 2
mkdir -p "$out"
cd "$tree"
files=${LIVE_FILES:-$(grep -l -E 'DATOMIC_INTEGRATION|DATOMIC_GATEWAY_URL' packages/datomic/test/*.test.ts | grep -v '/reach.test.ts$' | tr '\n' ' ')}
echo "DX-S5R6_LIVE image $DX_S5_IMAGE $image_id gateway ${LIVE_GW:-merged6} tree-head $(git rev-parse HEAD) files $files" | tee "$out/image"
git status --short -- packages > "$out/tree-dirty"
status=0
for f in $files; do
  n=$(basename "$f" .test.ts); d="$out/$n"; mkdir -p "$d"
  name="tx2-dxs5r3-live-$$-$n"
  docker run -d --rm --name "$name" --label dx-s5r3=live --pull never --memory 3g -p "127.0.0.1:$port:18081" \
    -e LIVE_GW -v "$d:/out" --entrypoint /bin/bash "$image_id" /exp/s5/live-run.sh > "$d/container" 2>&1 || { echo "DX-S5R6_LIVE $n container failed"; status=1; continue; }
  ok=0
  for ((i=0; i<600; i++)); do curl -s -m 2 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health" 2>/dev/null | grep -q 200 && { ok=1; break; }; sleep 1; done
  if [[ $ok != 1 ]]; then echo "DX-S5R6_LIVE $n stack never healthy"; docker logs "$name" > "$d/stack.log" 2>&1; docker stop -t 5 "$name" >/dev/null 2>&1; status=1; continue; fi
  start=$(date +%s)
  DATOMIC_INTEGRATION=1 DATOMIC_GATEWAY_URL="http://127.0.0.1:$port" DATOMIC_URL="http://127.0.0.1:$port" \
    node_modules/.bin/vitest run --reporter verbose "$f" > "$d/vitest.log" 2>&1
  code=$?
  docker logs "$name" > "$d/stack.log" 2>&1
  touch "$d/stop"; docker stop -t 10 "$name" >/dev/null 2>&1
  for ((i=0; i<60; i++)); do docker inspect "$name" >/dev/null 2>&1 || break; sleep 1; done
  summary=$(grep -E '^ +Tests +' "$d/vitest.log" | tail -1 | sed 's/  */ /g')
  echo "DX-S5R6_LIVE $n exit $code $(( $(date +%s) - start ))s $summary"
  [[ $code == 0 ]] || status=1
done
echo "DX-S5R6_LIVE_EXIT $status"
exit $status
