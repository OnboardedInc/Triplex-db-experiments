#!/usr/bin/env bash
# [DX-RT2 review 2] Lane 4, one heavy slot: the 70-key identities in 14 settings (rt1/idents14.sh), the one branch
# (TREES/base) against the journal branch's second pass (TREES/B2); then the load fix's key gate from CHECKOUT (a scratch
# checkout at d2c37a899): paired (stored log, replies, key store), the suites, and lr1 without its race step (the
# served start's identities, 75 keys in 12 settings), against the one branch f3d229a76.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane4.sh OUT TREES CHECKOUT
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}; co=${3:?checkout}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane4.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
echo "RT2R2_STEP idents14 $(date -u +%T)"
for t in base B2; do bash "$here/../rt1/idents14.sh" "$trees/$t/packages/datomic/gateway/src" "$out/idents-$t.jsonl" > "$out/idents-$t.out" 2>&1 || status=1; done
python3 "$here/../s3/compare-idents.py" "$out/idents-base.jsonl" "$out/idents-B2.jsonl" > "$out/idents-compare.txt" 2>&1 || status=1
echo "RT2R2_IDENTS B2 against base: $(grep -c 'differ 0; missing 0; new keys 0' "$out/idents-compare.txt") settings equal; $(tail -1 "$out/idents-compare.txt")"
echo "RT2R2_STEP keygate $(git -C "$co" rev-parse HEAD) $(date -u +%T)"
B2_GATE_PHASES="paired suites lr1" LR1_STEPS="static inventory served entries hook2 throws idents" \
  bash "$co/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out/keygate" f3d229a76 > "$out/keygate.out" 2>&1 || status=1
grep -E "^(B2_PAIRED_COMPARE|B2_SUITES (base|this)|LR2C_INVENTORY|LR1R_SERVED_SUMMARY|LR1R_COMPARE|LR1_SUMMARY|LR1 |B2_GATE)" "$out/keygate.out" | cut -c1-300
echo "RT2R2_KEYGATE idents: $(grep -c 'LR1R_IDENTS .*equal 75; differ 0; missing 0; new 0' "$out/keygate.out") settings at 75 of 75"
echo "RT2R2_LANE4_EXIT $status $(date -u +%T)"
exit $status
