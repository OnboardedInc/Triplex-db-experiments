#!/usr/bin/env bash
# [DX-RT2 review 2, question 3] The SDK end to end on PostgreSQL under faults with TWO write gateways (s6/stack-run.sh,
# mounted unchanged), on the lab runtime image started by its ID with a tree's gateway sources mounted read-only (no
# image is built), every option off (SETTING off) or only group commit on (SETTING group). The driver is
# rt1r/sdk-stack-count.ts (s6/sdk-stack.ts plus a count of the gateways' /transact answers by status and code, and each
# store's commitDiagnostics); S6_CLOCK=client opens the stores on the client's record clock.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/stack-off.sh OUT TREE [off|group]
set -uo pipefail
out=${1:?absolute new output directory under /Users}; tree=${2:?gateway tree}; setting=${3:-off}
[[ $out == /Users/* && ! -e $out ]] || { echo "stack-off.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "stack-off.sh: $tree has no gateway sources" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "RT2R2_STACK image $image setting $setting clock ${S6_CLOCK:-server} tests $(git -C "$repo" rev-parse HEAD)" | tee "$out/image"
(cd "$repo" && node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild lab/experiments/EXP-DX1/rt1r/sdk-stack-count.ts --bundle \
  --platform=node --format=esm --log-level=warning "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" \
  --outfile="$out/sdk-stack.mjs") || exit 2
# Every write option off; the two lean read routes the verifier reads (the native log and query; s6/stack.sh's
# "general" setting has them too) on, since with them off the log route answers 409 LayoutUnsupported.
reads="TX2_LEAN_NATIVE_LOG=1 TX2_LEAN_NATIVE_QUERY=1 TRIPLEX_TRACE_LEVEL=off"
case $setting in off) line=$reads ;; group) line="TX2_GROUP_COMMIT=1 $reads" ;; *) echo "setting $setting?" >&2; exit 2 ;; esac
envs=(); for kv in $line; do envs+=(-e "$kv"); done
docker run --rm --name "tx2-dxrt2r2-stack-$$" --label dx-rt2r2=stack --pull never --memory 3500m --entrypoint /bin/bash "${envs[@]}" \
  -e S6_SEED -e S6_SECONDS -e S6_SAVES -e S6_DROP -e S6_WORKERS -e S6_FAULT_MIN -e S6_FAULT_SPREAD -e S6_CLOCK \
  -v "$here/../s6/stack-run.sh:/opt/s6/stack-run.sh:ro" -v "$tree/packages/datomic/gateway/src:/opt/gateway/src:ro" \
  -v "$tree/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" -v "$out:/out" "$image" /opt/s6/stack-run.sh > "$out/stack.log" 2>&1
status=$?
grep -E '^DX-S6_(GATEWAYS|QUIET|FAULTS|FAULTED_PHASE|VERIFY|DONE|STACK)' "$out/stack.log" | cut -c1-1500
grep -hE '^DX-S6_ANSWERS' "$out/work/driver.log" | cut -c1-3000
echo "RT2R2_STACK_EXIT $status"
exit "$status"
