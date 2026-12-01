#!/usr/bin/env bash
# [DX-RT1 review 2] Lane 1, one heavy slot: the row-text fix's second pass (this checkout: 271964ce6 merged into the
# review branch, its packages equal to 271964ce6's). s5/rawtext6.clj and rt1r/attack.clj (every case, the race cases
# with few rounds) in three settings; the fix's own standing gate; the 14-setting identities against b75d15488; the load
# fix's gate (paired, suites, lr1) against BASEA (b75d15488 with this fix's fixture encoder), then its race step against
# RACEA (060ad0fdd with the same encoder).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r2-lane1.sh OUT TREES BASEA RACEA
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}; basea=${3:?}; racea=${4:?}
[[ $out == /Users/* && ! -e $out ]] || { echo "r2-lane1.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd); repo=$(git -C "$here" rev-parse --show-toplevel)
mkdir -p "$out"; status=0
step() { echo "RT1R2_STEP $1 $(date -u +%T)"; }
echo "RT1R2_LANE1 head $(git -C "$repo" rev-parse HEAD)"
step rawtext6; bash "$here/run.sh" "$out/rawtext6" "$repo" rawtext6 "alloff server group" || status=1
step attack; RT1R_RACE_ROUNDS=20 RT1R_RACE_ROUTE_ROUNDS=10 bash "$here/run.sh" "$out/attack" "$repo" attack "alloff server group" || status=1
step rt1gate; bash "$here/../rt1/gate.sh" "$out/rt1gate" "$repo" > "$out/rt1gate.out" 2>&1 || status=1; tail -3 "$out/rt1gate.out"
step idents14
bash "$here/../rt1/idents14.sh" "$repo/packages/datomic/gateway/src" "$out/idents-A.jsonl" > "$out/idents-A.out" 2>&1 || status=1
bash "$here/../rt1/idents14.sh" "$trees/base/packages/datomic/gateway/src" "$out/idents-base.jsonl" > "$out/idents-base.out" 2>&1 || status=1
python3 "$here/../s3/compare-idents.py" "$out/idents-base.jsonl" "$out/idents-A.jsonl" > "$out/idents-compare.txt" 2>&1 || status=1
grep -E "before|COMPARE" "$out/idents-compare.txt" | tail -16
step lr2gate; B2_GATE_PHASES="paired suites lr1" bash "$repo/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out/lr2gate" "$basea" > "$out/lr2gate.out" 2>&1 || echo "RT1R2 lr2gate exit nonzero (the base side's race cases are expected to fail against a base with the load fix)"
grep -E "^(B2_PAIRED_COMPARE|B2_SUITES (base|this)|LR2C_INVENTORY|LR1R_SERVED_SUMMARY|LR1R_IDENTS|LR1R_COMPARE|LR1_SUMMARY|LR1 )" "$out/lr2gate.out" | cut -c1-300
step lr2race; B2_GATE_PHASES=lr1 LR1_STEPS=race bash "$repo/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out/lr2race" "$racea" > "$out/lr2race.out" 2>&1 || status=1
grep -E "^(LR1_SUMMARY|LR1 )" "$out/lr2race.out" | cut -c1-200
echo "RT1R2_LANE1_EXIT $status $(date -u +%T)"
exit $status
