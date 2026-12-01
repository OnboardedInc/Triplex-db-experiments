#!/usr/bin/env bash
# [DX-RT1 review] Lane g, one heavy slot: (1) rt1r/attack.clj "tails2" on TRIAL_TREE (the trial merge's gateway, an
# export), every option off, then the SDK's own decoder on every feed page it printed (rt1r/feed-decode.mjs, on the
# host); (2) lane f (rt1r/batch-f.sh) on LR2_TRIAL.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/batch-g.sh OUT TRIAL_TREE LR2_TRIAL
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?trial tree}; lr2=${3:?LR2 trial checkout}
[[ $out == /Users/* && ! -e $out ]] || { echo "batch-g.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
status=0
RT1R_ONLY=tails2 bash "$here/run.sh" "$out/tails2" "$tree" attack alloff || status=1
node "$here/feed-decode.mjs" "$out/tails2/attack-alloff.log" | tee "$out/feed-decode.txt"
bash "$here/batch-f.sh" "$out/lr2" "$lr2" 060ad0fdd || status=1
echo "RT1R_BATCH_G_EXIT $status $(date -u +%FT%TZ)"
exit "$status"
