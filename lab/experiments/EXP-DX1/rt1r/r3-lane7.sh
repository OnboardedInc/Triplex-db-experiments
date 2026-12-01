#!/usr/bin/env bash
# [DX-RT2 review 2, question 9] Lane 7, one heavy slot: a trial of what merges next. TREES/ERAF is the removal line's
# head 360b71cad merged onto the one branch f3d229a76 (no conflict); TREES/E is the same with this pass (d2c37a899),
# storage requires removal-scope then journal-rule. The 70-key identities in 14 settings, ERAF against E; the review's
# journal cases (each with its removal after) on E, every option off.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r3-lane7.sh OUT TREES
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}
[[ $out == /Users/* && ! -e $out ]] || { echo "r3-lane7.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"; status=0
echo "RT2R2_STEP E-journal $(date -u +%T)"; RT1R_ONLY=journal,journal2,journal3,journal4,aged bash "$here/run.sh" "$out/E-journal" "$trees/E" attack alloff || status=1
echo "RT2R2_STEP idents14 $(date -u +%T)"
for t in ERAF E; do bash "$here/../rt1/idents14.sh" "$trees/$t/packages/datomic/gateway/src" "$out/idents-$t.jsonl" > "$out/idents-$t.out" 2>&1 || status=1; done
python3 "$here/../s3/compare-idents.py" "$out/idents-ERAF.jsonl" "$out/idents-E.jsonl" > "$out/idents-compare.txt" 2>&1 || status=1
echo "RT2R2_IDENTS E against ERAF: $(grep -c 'differ 0; missing 0; new keys 0' "$out/idents-compare.txt") settings equal; $(tail -1 "$out/idents-compare.txt")"
echo "RT2R2_LANE7_EXIT $status $(date -u +%T)"
exit $status
