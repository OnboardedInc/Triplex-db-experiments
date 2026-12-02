#!/usr/bin/env bash
# [DX-RT2 review 2, question 6] Lane 2b, one heavy slot: the smallest reproduction (rt1r/patrepro.ts) on the one branch
# alone (TREES/base), every option off, under the server's and the client's record clock.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane2b.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane2b.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
for clock in server client; do
  bash "$here/tsrun.sh" "$out/repro-$clock" "$trees/base" patrepro.ts alloff "$clock" || status=1
  cut -c1-700 "$out/repro-$clock/alloff/work/out.log"
done
echo "RT2R2_LANE2B_EXIT $status $(date -u +%T)"
exit $status
