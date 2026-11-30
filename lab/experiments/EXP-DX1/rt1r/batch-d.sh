#!/usr/bin/env bash
# [DX-RT1 review] Lane d, one heavy slot: the merge verdict's runs on the trial merge of the pin onto the moved one
# branch (TRIAL: a checkout of 09e7724ac merged onto 060ad0fdd, its one conflict resolved with the fix's request-json),
# in order: s5/rawtext6.clj (every option off, the card, group commit); s5/attack6_gate.clj with the trial's own lab
# files (every option off and the sixth review's five account settings); the reviewer's attacks (rt1r/attack.clj,
# every option off); the key gate (paired and suites) against 060ad0fdd; the stored-function identities of the trial
# and of 060ad0fdd in the 8 writer settings of s3/idents.sh.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/batch-d.sh OUT TRIAL
set -uo pipefail
out=${1:?new absolute output directory under /Users}; trial=${2:?trial merge checkout}; base=${3:-060ad0fdd}
[[ $out == /Users/* && ! -e $out ]] || { echo "batch-d.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
step() { echo "RT1R_STEP $1 $(date -u +%T)"; }
status=0
echo "RT1R_BATCH_D trial $(git -C "$trial" rev-parse HEAD) base $(git -C "$trial" rev-parse "$base") tests $(git -C "$here" rev-parse HEAD)"
step rawtext6; bash "$here/run.sh" "$out/rawtext6" "$trial" rawtext6 "alloff server group" || status=1
step attack6; RT1R_LAB="$trial/lab/experiments/EXP-DX1" bash "$here/run.sh" "$out/attack6" "$trial" attack6 \
  "alloff accounts-on accounts-on-nopred accounts-on-general accounts-on-serial group-accounts" || status=1
step attack; RT1R_RACE_ROUNDS=${RT1R_RACE_ROUNDS:-300} bash "$here/run.sh" "$out/attack" "$trial" attack alloff || status=1
step b2gate; B2_GATE_PHASES="paired suites" bash "$trial/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out/b2gate" "$base" > "$out/b2gate.out" 2>&1 || status=1
grep -E "B2_PAIRED_COMPARE|B2_SUITES (base|this)" "$out/b2gate.out"
step idents
mkdir -p "$out/base-tree"
git -C "$trial" archive "$base" packages/datomic/gateway/src | tar -x -C "$out/base-tree"
bash "$trial/lab/experiments/EXP-DX1/s3/idents.sh" "$trial/packages/datomic/gateway/src" "$out/idents-this.jsonl" || status=1
bash "$trial/lab/experiments/EXP-DX1/s3/idents.sh" "$out/base-tree/packages/datomic/gateway/src" "$out/idents-base.jsonl" || status=1
python3 "$trial/lab/experiments/EXP-DX1/s3/compare-idents.py" "$out/idents-base.jsonl" "$out/idents-this.jsonl" > "$out/idents-compare.txt" 2>&1 || status=1
tail -12 "$out/idents-compare.txt"
echo "RT1R_BATCH_D_EXIT $status $(date -u +%T)"
exit $status
