#!/usr/bin/env bash
# [DX-RT2 review 2] Lane 1, one heavy slot: the review's journal cases (journal, journal2, journal3 with the corrected
# client clock, journal4: every key of a change record) on the journal branch's second pass (TREES/B2, d2c37a899) in
# three settings, on the one branch (TREES/base, f3d229a76) every option off, and the row-text and journal cases with
# the spellings on both branches merged (TREES/AB2) every option off.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane1.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane1.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd); repo=$(git -C "$here" rev-parse --show-toplevel)
mkdir -p "$out"; status=0
step() { echo "RT2R2_STEP $1 $(date -u +%T)"; }
echo "RT2R2_LANE1 tests $(git -C "$repo" rev-parse HEAD)"
step B2-journal; RT1R_ONLY=journal,journal2,journal3,journal4 bash "$here/run.sh" "$out/B2-journal" "$trees/B2" attack "alloff server group" || status=1
step base-journal; RT1R_ONLY=journal,journal2,journal3,journal4 bash "$here/run.sh" "$out/base-journal" "$trees/base" attack alloff || status=1
step AB2-attack; RT1R_ONLY=tails,tails2,spellings,other,journal,journal2,journal3,journal4,aged bash "$here/run.sh" "$out/AB2-attack" "$trees/AB2" attack alloff || status=1
echo "RT2R2_LANE1_EXIT $status $(date -u +%T)"
exit $status
