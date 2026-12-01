#!/usr/bin/env bash
# [DX-RT1 review] Lane b, one heavy slot, in order: the reviewer's SDK generator (rt1r/gen-run.sh, every option off and
# the card) against TREE's gateway (default this tree; the SDK is this tree's, which equals the one branch's); then,
# unless RT1R_B_GEN_ONLY=1, the SDK suite (rt1/sdk-suite.sh); this head's image (rt1/image.sh) and the SDK stack on
# PostgreSQL under faults, plain and with TRIPLEX_DATOMIC_FAST_PATHS=save-wire (rt1/stack.sh); then the image is
# removed by its ID. Prints RT1R_BATCH_B_EXIT (0 only when every part passed).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/batch-b.sh OUT [TREE]
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}
[[ $out == /Users/* && ! -e $out ]] || { echo "batch-b.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
tree=${2:-$(git -C "$here" rev-parse --show-toplevel)}
mkdir -p "$out"
status=0
echo "RT1R_BATCH_B head $(git -C "$tree" rev-parse HEAD) started $(date -u +%FT%TZ)"
bash "$here/gen-run.sh" "$out/gen" "$tree" "${RT1R_GEN_SETTINGS:-alloff server}" || status=1
echo "RT1R_BATCH_B gen done $(date -u +%FT%TZ)"
[[ ${RT1R_B_GEN_ONLY:-0} == 1 ]] && { echo "RT1R_BATCH_B_EXIT $status $(date -u +%FT%TZ)"; exit "$status"; }
bash "$here/../rt1/sdk-suite.sh" "$out/sdk-suite.log" || status=1
echo "RT1R_BATCH_B suite done $(date -u +%FT%TZ)"
built=$(bash "$here/../rt1/image.sh") || { echo "RT1R_BATCH_B image build failed"; echo "RT1R_BATCH_B_EXIT 1"; exit 1; }
echo "$built"
image=$(echo "$built" | awk '/^DX-RT1_IMAGE/ {print $3}')
bash "$here/../rt1/stack.sh" "$out/stack-plain" "$image" || status=1
echo "RT1R_BATCH_B stack plain done $(date -u +%FT%TZ)"
TRIPLEX_DATOMIC_FAST_PATHS=save-wire bash "$here/../rt1/stack.sh" "$out/stack-save-wire" "$image" || status=1
echo "RT1R_BATCH_B stack save-wire done $(date -u +%FT%TZ)"
docker rmi "$image" > "$out/image-removed" 2>&1 && echo "RT1R_BATCH_B image $image removed"
echo "RT1R_BATCH_B_EXIT $status $(date -u +%FT%TZ)"
exit "$status"
