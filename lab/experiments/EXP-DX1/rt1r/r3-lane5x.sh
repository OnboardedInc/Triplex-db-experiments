#!/usr/bin/env bash
# [DX-RT2 review 2, question 3] Lane 5x, one heavy slot. (1) The journal branch's second pass (TREES/B2) on the
# two-gateway stack under the client's record clock, every write option off, stopped (its container, by name) once the
# faulted phase is verified: with four client-clock writers the stack's later constraint phase does not finish on the
# one branch either (lane 5c2, stopped the same way), so only the faulted phase is compared. (2) Group commit on, the
# server's clock, the one branch (TREES/base) against B2.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane5x.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane5x.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
export S6_SAVES=${S6_SAVES:-3000} S6_SECONDS=${S6_SECONDS:-150}
echo "RT2R2_STEP stack-client-B2 $(date -u +%T)"
S6_CLOCK=client bash "$here/stack-off.sh" "$out/stack-client-B2" "$trees/B2" off > "$out/stack-client-B2.out" 2>&1 &
pid=$!
for ((i=0; i<120; i++)); do grep -q '^DX-S6_VERIFY' "$out/stack-client-B2/work/driver.log" 2>/dev/null && break; kill -0 $pid 2>/dev/null || break; sleep 5; done
sleep 5; docker stop "tx2-dxrt2r2-stack-$pid" > /dev/null 2>&1; wait $pid
grep -hE '^DX-S6_(FAULTED_PHASE|ANSWERS_FAULTED|VERIFY)' "$out/stack-client-B2/work/driver.log" | cut -c1-1500
for t in base B2; do
  echo "RT2R2_STEP stack-group-server-$t $(date -u +%T)"
  S6_CLOCK=server bash "$here/stack-off.sh" "$out/stack-group-server-$t" "$trees/$t" group || status=1
done
echo "RT2R2_LANE5X_EXIT $status $(date -u +%T)"
exit $status
