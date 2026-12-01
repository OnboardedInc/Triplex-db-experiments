#!/usr/bin/env bash
# [DX-RT2 review 2, question 1] Lane 9, one heavy slot: every key of a change record (journal4) in every wire form
# (assert records: rows, compact, fresh, ordered; retire records: rows and compact) on the journal branch's second pass
# (TREES/B2) in three settings, and on the one branch (TREES/base) every option off.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane9.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane9.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
echo "RT2R2_STEP B2 $(date -u +%T)"; RT1R_ONLY=journal4 bash "$here/run.sh" "$out/B2" "$trees/B2" attack "alloff server group" || status=1
echo "RT2R2_STEP base $(date -u +%T)"; RT1R_ONLY=journal4 bash "$here/run.sh" "$out/base" "$trees/base" attack alloff || status=1
echo "RT2R2_LANE9_EXIT $status $(date -u +%T)"
exit $status
