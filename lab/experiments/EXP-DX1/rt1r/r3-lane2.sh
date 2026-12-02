#!/usr/bin/env bash
# [DX-RT2 review 2] Lane 2, one heavy slot: question 2's retire-record pair (rt1r/retirepair.ts: SDK-built saves, each
# fact saved then retired by ID; the records sent beside the records stored) on the one branch (TREES/base) and the
# journal branch's second pass (TREES/B2), server and client clock, compact map and rows mode, every option off; then
# question 6: the journal builder's pattern fuzz (rt1r/patfuzz.ts) on the one branch alone, plain protection, its two
# pattern modes (compact under the client's clock, rows under the server's) with patterns and without (the control).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane2.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane2.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
step() { echo "RT2R2_STEP $1 $(date -u +%T)"; }
for t in base B2; do for clock in server client; do for mode in compact rows; do
  step "pair-$t-$clock-$mode"; bash "$here/tsrun.sh" "$out/pair-$t-$clock-$mode" "$trees/$t" retirepair.ts alloff "$clock" "$mode" || status=1
done; done; done
n=${PATFUZZ_ROWS:-4000}
step patfuzz; bash "$here/tsrun.sh" "$out/pat-compact-client" "$trees/base" patfuzz.ts alloff "$n" 22 compact plain client 1 || status=1
bash "$here/tsrun.sh" "$out/pat-rows-server" "$trees/base" patfuzz.ts alloff "$n" 23 rows plain server 1 || status=1
bash "$here/tsrun.sh" "$out/nopat-compact-client" "$trees/base" patfuzz.ts alloff "$n" 22 compact plain client 0 || status=1
bash "$here/tsrun.sh" "$out/nopat-rows-server" "$trees/base" patfuzz.ts alloff "$n" 23 rows plain server 0 || status=1
for d in pat-compact-client pat-rows-server nopat-compact-client nopat-rows-server; do
  echo "$d $(grep -h '^RT2_FUZZ_DONE' "$out/$d/alloff/work/out.log" | cut -c1-200)"
done
echo "RT2R2_LANE2_EXIT $status $(date -u +%T)"
exit $status
