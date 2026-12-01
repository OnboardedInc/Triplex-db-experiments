#!/usr/bin/env bash
# [DX-RT2 review 2, question 5] Lane 6, one heavy slot: the review's journal cases after its own corrections (N1
# recorded, not asserted; the client clock as the SDK sends it; review 1's helper kept as a named case) on the journal
# branch's second pass (TREES/B2) in three settings and on the one branch (TREES/base) every option off.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane6.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane6.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
echo "RT2R2_STEP B2 $(date -u +%T)"; RT1R_ONLY=journal,journal2,journal3 bash "$here/run.sh" "$out/B2" "$trees/B2" attack "alloff server group" || status=1
echo "RT2R2_STEP base $(date -u +%T)"; RT1R_ONLY=journal,journal2,journal3 bash "$here/run.sh" "$out/base" "$trees/base" attack alloff || status=1
echo "RT2R2_LANE6_EXIT $status $(date -u +%T)"
exit $status
