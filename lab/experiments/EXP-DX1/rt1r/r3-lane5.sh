#!/usr/bin/env bash
# [DX-RT2 review 2, question 3] Lane 5, one heavy slot: two-gateway PostgreSQL stacks (rt1r/stack-off.sh), the one
# branch (TREES/base) and the journal branch's second pass (TREES/B2) side by side, for one PAIR:
#   server  every option off, the server's record clock      client  every option off, the client's record clock
#   group   group commit on, the client's record clock
# Small stacks (S6_SAVES, S6_SECONDS below), every /transact answer counted by status and code.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane5.sh OUT TREES PAIR
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}; pair=${3:?server, client or group}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane5.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
export S6_SAVES=${S6_SAVES:-3000} S6_SECONDS=${S6_SECONDS:-150}
case $pair in server) setting=off; export S6_CLOCK=server ;; client) setting=off; export S6_CLOCK=client ;; group) setting=group; export S6_CLOCK=client ;; *) exit 2 ;; esac
for t in base B2; do
  echo "RT2R2_STEP stack-$pair-$t $(date -u +%T)"
  bash "$here/stack-off.sh" "$out/stack-$pair-$t" "$trees/$t" "$setting" || status=1
done
echo "RT2R2_LANE5_EXIT $status $(date -u +%T)"
exit $status
