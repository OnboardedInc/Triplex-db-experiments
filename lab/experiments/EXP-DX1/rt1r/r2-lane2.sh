#!/usr/bin/env bash
# [DX-RT1 review 2] Lane 2, one heavy slot: the reviewer's SDK generator (every value at its edges, every wire form) on
# both branches merged (TREES/AB) every option off, on the card and with group commit (rt1r/batch-b.sh, generator only);
# then the SDK suite, that commit's image and the SDK stacks plain and save-wire (rt1r/batch-e.sh).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r2-lane2.sh OUT TREES AB
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?}; ab=${3:?}
[[ $out == /Users/* && ! -e $out ]] || { echo "r2-lane2.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
RT1R_B_GEN_ONLY=1 RT1R_GEN_SETTINGS="alloff server group" bash "$here/batch-b.sh" "$out/gen" "$trees/AB" || status=1
bash "$here/batch-e.sh" "$out/stacks" "$ab" || status=1
echo "RT1R2_LANE2_EXIT $status $(date -u +%T)"
exit $status
