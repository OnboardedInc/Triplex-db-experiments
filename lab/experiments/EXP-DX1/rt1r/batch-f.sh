#!/usr/bin/env bash
# [DX-RT1 review] Lane f, one heavy slot: question 5 with LR2. TRIAL is a checkout of the trial merge (the pin on
# 060ad0fdd) with LR2 (f260936bb) merged and RT1's namespace added to LR2's hook and to its lazy-symbol list. Runs LR2's
# own standing gate there (its b2-keys/gate.sh, phases "paired lr1": the paired log, the load race, the inventory, the
# served start, every entry point, the hook's lock, the fixed last answer, and the identities after a served start in
# its eleven settings plus import), against BASE (default 060ad0fdd, the one branch without LR2).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/batch-f.sh OUT TRIAL [BASE]
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trial=${2:?trial checkout}; base=${3:-060ad0fdd}
[[ $out == /Users/* && ! -e $out ]] || { echo "batch-f.sh: give a new absolute output directory under /Users" >&2; exit 2; }
mkdir -p "$out"
echo "RT1R_BATCH_F trial $(git -C "$trial" rev-parse HEAD) base $(git -C "$trial" rev-parse "$base") started $(date -u +%FT%TZ)"
B2_GATE_PHASES="paired lr1" bash "$trial/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out/gate" "$base" > "$out/gate.out" 2>&1
status=$?
grep -E "^(B2_PAIRED_COMPARE|B2_GATE|LR1|LR2C|LR1R)" "$out/gate.out" | cut -c1-400 | head -80
echo "RT1R_BATCH_F_EXIT $status $(date -u +%FT%TZ)"
exit "$status"
