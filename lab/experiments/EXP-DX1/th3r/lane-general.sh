#!/usr/bin/env bash
# [DX-TH3 review] One heavy slot: the pin's s6/stack.sh with its `general` setting (every per-subject writer off), so
# that every save goes through the group writer, on this review's image (lane-stacks.sh built it), 3,000 saves each:
#   general-group-clean   TX2_GROUP_COMMIT=1 S6_FAULTS=0 S6_DROP=0
#   general-group-faults  TX2_GROUP_COMMIT=1 (faults and drops)
#   general-off-faults    group commit off (faults and drops), as the RT2 review's every-option-off stacks
# Checks the coordinator's two waits (guard.sh) before each stack and exits 75 when one holds; started again, it skips
# the stacks already done.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/th3r/lane-general.sh EV ["runs"]
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
ev=${1:?evidence directory}; runs=${2:-general-group-clean general-group-faults general-off-faults}
here=$(cd "$(dirname "$0")" && pwd)
TH3R_ROOT=$here; source "$here/guard.sh"
export DX_S6_IMAGE=tx2-dxth3r:cb6806a8a1f0 S6_SAVES=3000
echo "TH3R_AMBIENT $(env | grep -E '^(TX2|S6)_' | sort | tr '\n' ' ')"
for r in $runs; do
  out=$ev/stack-$r
  if grep -q '^DX-S6_STACK_DONE' "$out/stack.log" 2>/dev/null; then echo "TH3R_SKIP $r (done)"; continue; fi
  th3r_must_yield && exit 75
  [[ -d $out ]] && mv "$out" "$out.partial-$(date +%s)"
  echo "TH3R_STACK $r $(date -u +%T)"
  case $r in
    general-group-clean) TX2_GROUP_COMMIT=1 S6_FAULTS=0 S6_DROP=0 bash "$here/../s6/stack.sh" "$out" general ;;
    general-group-faults) TX2_GROUP_COMMIT=1 bash "$here/../s6/stack.sh" "$out" general ;;
    general-off-faults) bash "$here/../s6/stack.sh" "$out" general ;;
    *) echo "run $r?"; exit 2 ;;
  esac
  echo "TH3R_STACK_EXIT $r $? $(date -u +%T)"
done
echo "TH3R_LANE_GENERAL_DONE $(date -u +%T)"
