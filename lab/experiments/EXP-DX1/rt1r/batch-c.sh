#!/usr/bin/env bash
# [DX-RT1 review] Lane c, one heavy slot, in order: (1) the attacks added after lane a (rt1r/attack.clj "tails2": journal
# texts the SDK's feed reader refuses, a same-entity tail carrying a sealed value in plain, through removal; and
# "race-route": eight first saves at once through the transact route), every option off, on this tree; (2) the trial
# merge of the pin and LR2 (f260936bb) on the one branch with RT1's namespace added to LR2's hook (TRIAL: a local
# checkout), LR2's own standing gate there (b2-keys/gate.sh phases "paired lr1") against 65a851d1b.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/batch-c.sh OUT TRIAL
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trial=${2:?trial merge checkout}
[[ $out == /Users/* && ! -e $out ]] || { echo "batch-c.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
tree=$(git -C "$here" rev-parse --show-toplevel)
mkdir -p "$out"
status=0
echo "RT1R_BATCH_C head $(git -C "$tree" rev-parse HEAD) trial $(git -C "$trial" rev-parse HEAD) started $(date -u +%FT%TZ)"
RT1R_ONLY=tails2,race-route RT1R_RACE_ROUTE_ROUNDS=${RT1R_RACE_ROUTE_ROUNDS:-100} bash "$here/run.sh" "$out/attack2" "$tree" attack alloff || status=1
echo "RT1R_BATCH_C attack done $(date -u +%FT%TZ)"
B2_GATE_PHASES="paired lr1" bash "$trial/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out/lr2-trial-gate" 65a851d1b > "$out/lr2-trial-gate.out" 2>&1 || status=1
grep -E "^(B2_PAIRED_COMPARE|B2_GATE|LR1|LR2C|LR1R)" "$out/lr2-trial-gate.out" | cut -c1-400 | head -80
echo "RT1R_BATCH_C_EXIT $status $(date -u +%FT%TZ)"
exit "$status"
