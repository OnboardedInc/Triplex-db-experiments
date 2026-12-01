#!/usr/bin/env bash
# [DX-RT1 review] Lane e, one heavy slot: the SDK suite (rt1/sdk-suite.sh, this checkout: its SDK equals the trial's);
# the trial merge's image (rt1r/image-trial.sh COMMIT) and the SDK stack on PostgreSQL under faults with the audit, plain
# and with TRIPLEX_DATOMIC_FAST_PATHS=save-wire (rt1/stack.sh); then the image is removed by its ID.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/batch-e.sh OUT COMMIT
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trial=${2:?trial commit}
[[ $out == /Users/* && ! -e $out ]] || { echo "batch-e.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
status=0
echo "RT1R_BATCH_E trial $(git -C "$here" rev-parse "$trial") tests $(git -C "$here" rev-parse HEAD) started $(date -u +%FT%TZ)"
bash "$here/../rt1/sdk-suite.sh" "$out/sdk-suite.log" || status=1
echo "RT1R_BATCH_E suite done $(date -u +%FT%TZ)"
built=$(bash "$here/image-trial.sh" "$trial") || { echo "RT1R_BATCH_E image build failed"; echo "RT1R_BATCH_E_EXIT 1"; exit 1; }
echo "$built"
image=$(echo "$built" | awk '/^DX-RT1_IMAGE/ {print $3}')
bash "$here/../rt1/stack.sh" "$out/stack-plain" "$image" || status=1
echo "RT1R_BATCH_E stack plain done $(date -u +%FT%TZ)"
TRIPLEX_DATOMIC_FAST_PATHS=save-wire bash "$here/../rt1/stack.sh" "$out/stack-save-wire" "$image" || status=1
echo "RT1R_BATCH_E stack save-wire done $(date -u +%FT%TZ)"
docker rmi "$image" > "$out/image-removed" 2>&1 && echo "RT1R_BATCH_E image $image removed"
echo "RT1R_BATCH_E_EXIT $status $(date -u +%FT%TZ)"
exit "$status"
