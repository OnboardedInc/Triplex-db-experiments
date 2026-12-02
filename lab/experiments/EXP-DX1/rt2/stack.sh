#!/usr/bin/env bash
# [DX-RT2] The SDK end to end on PostgreSQL under faults (s6/sdk-stack.ts on rt2/stack-run.sh: s6/stack-run.sh plus
# the journal audit at the end), on this branch's image (rt2/image.sh), started by image ID, the card's options.
# TRIPLEX_DATOMIC_FAST_PATHS reaches the driver when set (save-wire).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt2/stack.sh OUT IMAGE_ID
set -uo pipefail
out=${1:?absolute new output directory under /Users}; image=${2:?image ID}
[[ $out == /Users/* && ! -e $out ]] || { echo "stack.sh: give a new absolute output directory under /Users" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
[[ $(docker image inspect -f '{{.Id}}' "$image") == "$image" ]] || { echo "stack.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out"
echo "DX-RT2_STACK image $image source $(docker image inspect -f '{{index .Config.Labels "tx2.dx-rt2.source"}}' "$image") fastPaths ${TRIPLEX_DATOMIC_FAST_PATHS:-none}" | tee "$out/image"
line="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TRIPLEX_TRACE_LEVEL=off"
envs=(); for kv in $line; do envs+=(-e "$kv"); done
docker run --rm --name "tx2-dxrt2-stack-$$" --label dx-rt2=stack --pull never --memory 3500m --entrypoint /bin/bash "${envs[@]}" \
  -e S6_SEED -e S6_SECONDS -e S6_SAVES -e S6_DROP -e S6_WORKERS -e S6_FAULT_MIN -e S6_FAULT_SPREAD -e TRIPLEX_DATOMIC_FAST_PATHS \
  -v "$out:/out" "$image" -c "cp /opt/rt2/sdk-stack.mjs /out/sdk-stack.mjs && exec bash /exp/rt2/stack-run.sh" > "$out/stack.log" 2>&1
status=$?
grep -E '^DX-S6_(SQL|TX|GATEWAYS|QUIET|FAULTS|READY|FAULTED_PHASE|VERIFY|CONSTRAINTS|DONE|STACK)|^DX-RT2_JOURNAL_AUDIT' "$out/stack.log" | cut -c1-3000
echo "DX-RT2_STACK_EXIT $status"
exit "$status"
