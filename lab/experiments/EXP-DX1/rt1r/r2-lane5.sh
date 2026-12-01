#!/usr/bin/env bash
# [DX-RT1 review 2] Lane 5, one heavy slot: review 2's retirement-record, client-clock and order shapes (journal3) on
# the journal branch (TREES/B), both branches merged (TREES/AB) and the row-text branch (this checkout), every option off;
# then both merged with the removal line's newer head (TREES/ABE2): the attack cases and the 14-setting identities.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r2-lane5.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r2-lane5.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd); repo=$(git -C "$here" rev-parse --show-toplevel)
mkdir -p "$out"; status=0
step() { echo "RT1R2_STEP $1 $(date -u +%T)"; }
echo "RT1R2_LANE5 tests $(git -C "$repo" rev-parse HEAD)"
step B-journal3; RT1R_ONLY=journal3 bash "$here/run.sh" "$out/B-journal3" "$trees/B" attack alloff || status=1
step AB-journal3; RT1R_ONLY=journal3 bash "$here/run.sh" "$out/AB-journal3" "$trees/AB" attack alloff || status=1
step A-journal3; RT1R_ONLY=journal3 bash "$here/run.sh" "$out/A-journal3" "$repo" attack alloff || status=1
# The removal line moved to 360b71cad (merged with b75d15488) after lane 3 merged a690a86db: TREES/ABE2 is A+B with
# 360b71cad (storage ns: removal-scope, row-text, journal-rule), TREES/ERA6b is 360b71cad itself.
step ABE2-attack; RT1R_ONLY=journal,journal2,journal3,aged,tails,tails2 bash "$here/run.sh" "$out/ABE2-attack" "$trees/ABE2" attack alloff || status=1
grep -h "^RT1R_CASE\|^RT1R_RESULT" "$out"/*/attack-alloff.log | cut -c1-400
step idents14
for t in ERA6b ABE2; do bash "$here/../rt1/idents14.sh" "$trees/$t/packages/datomic/gateway/src" "$out/idents-$t.jsonl" > "$out/idents-$t.out" 2>&1 || status=1; done
python3 "$here/../s3/compare-idents.py" "$out/idents-ERA6b.jsonl" "$out/idents-ABE2.jsonl" > "$out/idents-compare-ABE2.txt" 2>&1 || status=1
echo "RT1R2_IDENTS ABE2 against ERA6b: $(grep -c 'differ 0; missing 0; new keys 0' "$out/idents-compare-ABE2.txt") settings equal; $(tail -1 "$out/idents-compare-ABE2.txt")"
echo "RT1R2_LANE5_EXIT $status $(date -u +%T)"
exit $status
