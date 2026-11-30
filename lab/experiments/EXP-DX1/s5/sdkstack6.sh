#!/usr/bin/env bash
# [DX-S5 sixth review] The SDK end to end under faults (s6/sdk-stack.ts on s6/stack-run.sh, unchanged) on the reviewer's
# image (s5/image3.sh), with the gateway of the build S5_GW names (default merged6: the trial merge onto the one branch)
# copied over /opt/gateway/src inside the container, and the driver bundled from the tree S5_SDK_TREE names (its SDK
# packages' dist, built there). TRIPLEX_DATOMIC_FAST_PATHS reaches the driver when set (save-wire).
#   DOCKER_HOST=<lab VM socket> DX_S5_IMAGE=<tag> S5_SDK_TREE=<tree> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/s5/sdkstack6.sh OUT [server|general]
set -uo pipefail
out=${1:?absolute new output directory under /Users}; setting=${2:-server}
[[ $out == /Users/* && ! -e $out ]] || { echo "sdkstack6.sh: give a new absolute output directory under /Users" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
tree=${S5_SDK_TREE:?the tree whose SDK the driver bundles}
gw=${S5_GW:-merged6}
here=$(cd "$(dirname "$0")" && pwd)
image_id=$(docker image inspect -f '{{.Id}}' "${DX_S5_IMAGE:?image tag}") || exit 2
mkdir -p "$out"
echo "DX-S5R6_SDKSTACK image $DX_S5_IMAGE $image_id gateway $gw sdk-tree-head $(git -C "$tree" rev-parse HEAD) fastPaths ${TRIPLEX_DATOMIC_FAST_PATHS:-none} setting $setting" | tee "$out/image"
git -C "$tree" status --short -- packages > "$out/sdk-tree-dirty"
(cd "$tree" && node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild lab/experiments/EXP-DX1/s6/sdk-stack.ts --bundle --platform=node --format=esm --log-level=warning \
  "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" --outfile="$out/sdk-stack.mjs") || exit 2
cp "$tree/lab/experiments/EXP-DX1/s6/stack-run.sh" "$out/stack-run.sh"
base="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TRIPLEX_TRACE_LEVEL=off"
case $setting in
  server) line=$base ;;
  general) line="TX2_SUBJECT_SAVE=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TRIPLEX_TRACE_LEVEL=off" ;;
  *) echo "setting $setting?" >&2; exit 2 ;;
esac
envs=(); for kv in $line; do envs+=(-e "$kv"); done
src=/opt/builds/$gw/packages/datomic
docker run --rm --name "tx2-dxs5r3-sdkstack-$$" --label dx-s5r3=stack --pull never --memory 3500m --entrypoint /bin/bash "${envs[@]}" \
  -e S6_SEED -e S6_SECONDS -e S6_SAVES -e S6_DROP -e S6_WORKERS -e S6_FAULT_MIN -e S6_FAULT_SPREAD -e TRIPLEX_DATOMIC_FAST_PATHS \
  -v "$out:/out" "$image_id" -c "rm -rf /opt/gateway/src && cp -R $src/gateway/src /opt/gateway/src && cp $src/src/codec-spec.json /opt/gateway/codec-spec.json && exec bash /out/stack-run.sh" > "$out/stack.log" 2>&1
status=$?
grep -E '^DX-S6_(SQL|TX|GATEWAYS|QUIET|FAULTS|READY|FAULTED_PHASE|VERIFY|CONSTRAINTS|DONE|STACK)' "$out/stack.log" | cut -c1-4000
echo "DX-S5R6_SDKSTACK_EXIT $status"
exit "$status"
