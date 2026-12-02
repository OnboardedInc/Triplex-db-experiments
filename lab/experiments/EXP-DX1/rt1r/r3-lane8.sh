#!/usr/bin/env bash
# [DX-RT2 review 2, questions 6 and 7] Lane 8, one heavy slot: SDK saves with retract patterns (born-retired rows: an
# assert record and a retract record for the same new row) under this pass's rule. The pattern fuzz (rt1r/patfuzz.ts,
# the same seeds as on the one branch in lane 2) and the smallest reproduction (rt1r/patrepro.ts) on TREES/B2, every
# option off; any refusal other than the one branch's own 409s is a refused SDK-built save.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane8.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane8.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
n=${PATFUZZ_ROWS:-4000}
bash "$here/tsrun.sh" "$out/pat-compact-client" "$trees/B2" patfuzz.ts alloff "$n" 22 compact plain client 1 || status=1
bash "$here/tsrun.sh" "$out/pat-rows-server" "$trees/B2" patfuzz.ts alloff "$n" 23 rows plain server 1 || status=1
for clock in server client; do bash "$here/tsrun.sh" "$out/repro-$clock" "$trees/B2" patrepro.ts alloff "$clock" || status=1; done
for d in pat-compact-client pat-rows-server; do echo "$d $(grep -h '^RT2_FUZZ_DONE' "$out/$d/alloff/work/out.log" | cut -c1-200)"; done
echo "RT2R2_LANE8_EXIT $status $(date -u +%T)"
exit $status
