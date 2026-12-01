#!/usr/bin/env bash
# [DX-RT2 review 2, question 9] Lane 7b, one heavy slot: the trial merge of this pass onto the one branch's new head.
# TREES/base2 is 53f131393 (the removal line merged, every option and switch off); TREES/E2 is d2c37a899 merged onto it
# (one conflict, storage.clj's ns form: removal-scope then journal-rule). The review's journal cases (each with its
# removal after) and the old-encoder rows on E2, every option off; the 70-key identities in 14 settings, base2 against
# E2; the reviewer's generator on E2, every option off.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane7b.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane7b.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
echo "RT2R2_STEP E2-journal $(date -u +%T)"; RT1R_ONLY=journal,journal2,journal3,journal4,aged bash "$here/run.sh" "$out/E2-journal" "$trees/E2" attack alloff || status=1
echo "RT2R2_STEP base2-journal $(date -u +%T)"; RT1R_ONLY=journal4 bash "$here/run.sh" "$out/base2-journal" "$trees/base2" attack alloff || status=1
echo "RT2R2_STEP idents14 $(date -u +%T)"
for t in base2 E2; do bash "$here/../rt1/idents14.sh" "$trees/$t/packages/datomic/gateway/src" "$out/idents-$t.jsonl" > "$out/idents-$t.out" 2>&1 || status=1; done
python3 "$here/../s3/compare-idents.py" "$out/idents-base2.jsonl" "$out/idents-E2.jsonl" > "$out/idents-compare.txt" 2>&1 || status=1
echo "RT2R2_IDENTS E2 against base2: $(grep -c 'differ 0; missing 0; new keys 0' "$out/idents-compare.txt") settings equal; $(tail -1 "$out/idents-compare.txt")"
echo "RT2R2_STEP generator $(date -u +%T)"; bash "$here/gen-run.sh" "$out/gen" "$trees/E2" alloff || status=1
echo "RT2R2_LANE7B_EXIT $status $(date -u +%T)"
exit $status
