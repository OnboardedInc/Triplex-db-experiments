#!/usr/bin/env bash
# [DX-TH3 review] One heavy slot, in order: the two packages the SDK driver imports built in this checkout (equal to the
# pin cb6806a8a apart from th3r/), this review's image from the pin (th3r/image.sh), then the pin's own s6/stack.sh and
# verifier on that image:
#   group-clean   TX2_GROUP_COMMIT=1 S6_FAULTS=0 S6_DROP=0 S6_SAVES=3000   (as the RT2 review's group runs, without faults)
#   group-faults  TX2_GROUP_COMMIT=1 S6_SAVES=3000                         (faults and drops; the RT2 review's 725 and 876)
#   off-faults    the defaults (group commit off, faults and drops, 12,000 saves), as the standing gate and the RT1
#                 review's plain runs on the row-text head ran it
# Before each step it checks the coordinator's two waits (guard.sh) and exits 75, releasing the slot, when one holds;
# started again, it skips the steps already done (built packages, the image tag, stacks whose stack.log ends in
# DX-S6_STACK_DONE).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/th3r/lane-stacks.sh EV "group-clean ..."
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
ev=${1:?evidence directory}; runs=${2:-group-clean group-faults off-faults}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
TH3R_ROOT=$here; source "$here/guard.sh"
pin=cb6806a8a1f00369d9976db5b737f06b5ccf67aa
tag=tx2-dxth3r:${pin:0:12}
if [[ -f $repo/packages/core/dist/index.js && -f $repo/packages/datomic/dist/index.js && -f $ev/built ]]; then
  echo "TH3R_SKIP build (done)"
else
  th3r_must_yield && exit 75
  echo "TH3R_BUILD $(date -u +%T)"
  (cd "$repo" && pnpm --filter @triplex-build/triplex --filter @triplex-build/triplex-datomic build) > "$ev/build.log" 2>&1 \
    || { echo "TH3R_BUILD failed (build.log)"; exit 2; }
  date -u +%T > "$ev/built"
fi
if docker image inspect "$tag" > /dev/null 2>&1; then
  echo "TH3R_SKIP image (done)"
else
  th3r_must_yield && exit 75
  bash "$here/image.sh" "$pin" | tee "$ev/image.txt" || exit 2
fi
export DX_S6_IMAGE=$tag
echo "TH3R_AMBIENT $(env | grep -E '^(TX2|S6)_' | sort | tr '\n' ' ')"
for r in $runs; do
  out=$ev/stack-$r
  if grep -q '^DX-S6_STACK_DONE' "$out/stack.log" 2>/dev/null; then echo "TH3R_SKIP $r (done)"; continue; fi
  th3r_must_yield && exit 75
  [[ -d $out ]] && mv "$out" "$out.partial-$(date +%s)"
  echo "TH3R_STACK $r $(date -u +%T)"
  case $r in
    group-clean) TX2_GROUP_COMMIT=1 S6_FAULTS=0 S6_DROP=0 S6_SAVES=3000 bash "$here/../s6/stack.sh" "$out" ;;
    group-faults) TX2_GROUP_COMMIT=1 S6_SAVES=3000 bash "$here/../s6/stack.sh" "$out" ;;
    off-faults) bash "$here/../s6/stack.sh" "$out" ;;
    *) echo "run $r?"; exit 2 ;;
  esac
  echo "TH3R_STACK_EXIT $r $? $(date -u +%T)"
done
echo "TH3R_LANE_STACKS_DONE $(date -u +%T)"
