#!/usr/bin/env bash
# [DX-RT1 review 2] Lane 6, one heavy slot: RT2's own stack (rt2/stack.sh, from TREES/B-lab: the SDK on PostgreSQL under
# faults, then RT2's journal audit over every database) plain and save-wire, on an image of both branches merged (AB,
# rt1r/image-trial.sh with RT1R_IMAGE_RT2=1); then the image is removed by its ID.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r2-lane6.sh OUT TREES AB
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}; ab=${3:?the A+B merge commit}
[[ $out == /Users/* && ! -e $out ]] || { echo "r2-lane6.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
echo "RT1R2_LANE6 ab $ab tests $(git -C "$here" rev-parse HEAD) $(date -u +%T)"
built=$(RT1R_IMAGE_RT2=1 bash "$here/image-trial.sh" "$ab") || { echo "RT1R2_LANE6 image build failed"; exit 1; }
echo "$built"
image=$(echo "$built" | awk '/^DX-RT1_IMAGE/ {print $3}')
bash "$trees/B-lab/lab/experiments/EXP-DX1/rt2/stack.sh" "$out/stack-plain" "$image" || status=1
echo "RT1R2_LANE6 plain done $(date -u +%T)"
TRIPLEX_DATOMIC_FAST_PATHS=save-wire bash "$trees/B-lab/lab/experiments/EXP-DX1/rt2/stack.sh" "$out/stack-save-wire" "$image" || status=1
docker rmi "$image" > "$out/image-removed" 2>&1 && echo "RT1R2_LANE6 image $image removed"
echo "RT1R2_LANE6_EXIT $status $(date -u +%T)"
exit $status
