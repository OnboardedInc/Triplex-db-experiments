#!/usr/bin/env bash
# [DX-RT2 review 2] Lane 3, one heavy slot: the reviewer's generator at volume (rt1r/gen-run.sh: 8 wire forms, the
# edge values, a 409 counted as a refusal by its proxy) on the journal branch's second pass (TREES/B2), every option
# off, the card, and group commit.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane3.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane3.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
echo "RT2R2_STEP generator $(date -u +%T)"
bash "$here/gen-run.sh" "$out/gen" "$trees/B2" "alloff server group"; status=$?
echo "RT2R2_LANE3_EXIT $status $(date -u +%T)"
exit $status
