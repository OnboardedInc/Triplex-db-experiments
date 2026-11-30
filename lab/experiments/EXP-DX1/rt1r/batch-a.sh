#!/usr/bin/env bash
# [DX-RT1 review] Lane a, in process, one heavy token: the review's three tests (s5/rawtext6.clj) and the reviewer's
# attacks (rt1r/attack.clj) on this tree, every option off, the card and group commit; the one branch's key gate
# (paired and suites phases) against 65a851d1b; the stored-function identities of this tree and of 65a851d1b in the 8
# writer settings of s3/idents.sh.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/batch-a.sh OUT
set -uo pipefail
out=${1:?new absolute output directory under /Users}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
mkdir -p "$out"
step() { echo "RT1R_STEP $1 $(date -u +%T)"; }
status=0
step rawtext6; bash "$here/run.sh" "$out/rawtext6" "$repo" rawtext6 "alloff server group" || status=1
step attack; RT1R_RACE_ROUNDS=${RT1R_RACE_ROUNDS:-300} bash "$here/run.sh" "$out/attack" "$repo" attack "alloff server group" || status=1
step b2gate; B2_GATE_PHASES="paired suites" bash "$repo/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out/b2gate" 65a851d1b > "$out/b2gate.out" 2>&1 || status=1
grep -E "B2_PAIRED_COMPARE|B2_SUITES (base|this)" "$out/b2gate.out"
step idents
mkdir -p "$out/base-tree"
git -C "$repo" archive 65a851d1b packages/datomic/gateway/src | tar -x -C "$out/base-tree"
bash "$repo/lab/experiments/EXP-DX1/s3/idents.sh" "$repo/packages/datomic/gateway/src" "$out/idents-this.jsonl" || status=1
bash "$repo/lab/experiments/EXP-DX1/s3/idents.sh" "$out/base-tree/packages/datomic/gateway/src" "$out/idents-base.jsonl" || status=1
python3 "$repo/lab/experiments/EXP-DX1/s3/compare-idents.py" "$out/idents-base.jsonl" "$out/idents-this.jsonl" > "$out/idents-compare.txt" 2>&1 || status=1
tail -12 "$out/idents-compare.txt"
echo "RT1R_BATCH_A_EXIT $status $(date -u +%T)"
exit $status
