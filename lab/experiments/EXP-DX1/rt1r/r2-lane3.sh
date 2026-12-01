#!/usr/bin/env bash
# [DX-RT1 review 2] Lane 3, one heavy slot: the journal branch (TREES/B, f6f9c49dc), both branches merged (TREES/AB,
# local 488b27bf6) and that with the removal line (TREES/ABE, local, with a690a86db): the first review's journal cases
# and review 2's journal-rule shapes on B in three settings; every attack case on AB every option off; the journal,
# old-encoder and tail cases on ABE; RT2's own standing gate on B (from B's lab files, TREES/B-lab); the 14-setting
# identities of B and AB against b75d15488 and of ABE against a690a86db; the restart form on B and AB; the SDK's decoder
# on the old-encoder feed page, with and without the loader flag. First, the reviewer's generator on AB (every edge value,
# every wire form) every option off, on the card and with group commit.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r2-lane3.sh OUT TREES [STARTS]
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; trees=${2:?exported trees}; starts=${3:-100}
[[ $out == /Users/* && ! -e $out ]] || { echo "r2-lane3.sh: give a new absolute output directory under /Users" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd); repo=$(git -C "$here" rev-parse --show-toplevel)
mkdir -p "$out"; status=0
step() { echo "RT1R2_STEP $1 $(date -u +%T)"; }
echo "RT1R2_LANE3 tests $(git -C "$repo" rev-parse HEAD)"
step generator; bash "$here/gen-run.sh" "$out/gen" "$trees/AB" "alloff server group" || status=1
repo_tree=$(git -C "$here" rev-parse --show-toplevel)
# The race cases remove row-text's namespace; any class of it first used after that holds a new, unbound var, so they
# run alone (their own JVM), never beside the other cases (lane 1's mixed run showed rows-mode saves refused after them).
step A-attack; RT1R_ONLY=tails,tails2,spellings,other,journal,journal2,aged bash "$here/run.sh" "$out/A-attack" "$repo_tree" attack "alloff server group" || status=1
step A-race; RT1R_ONLY=race,race-route RT1R_RACE_ROUNDS=20 RT1R_RACE_ROUTE_ROUNDS=10 bash "$here/run.sh" "$out/A-race" "$repo_tree" attack alloff || status=1
step B-journal; RT1R_ONLY=journal,journal2 bash "$here/run.sh" "$out/B-journal" "$trees/B" attack "alloff server group" || status=1
step AB-attack; RT1R_ONLY=tails,tails2,spellings,other,journal,journal2,aged bash "$here/run.sh" "$out/AB-attack" "$trees/AB" attack alloff || status=1
step ABE-attack; RT1R_ONLY=journal,journal2,aged,tails,tails2 bash "$here/run.sh" "$out/ABE-attack" "$trees/ABE" attack alloff || status=1
for log in "$out/AB-attack/attack-alloff.log" "$out/ABE-attack/attack-alloff.log"; do
  node "$here/feed-decode.mjs" "$log" | sed "s|^|plain $(basename $(dirname $log)) |"
  TRIPLEX_DATOMIC_LOADER_POSITION_ROWS=1 node "$here/feed-decode.mjs" "$log" | sed "s|^|loader-flag $(basename $(dirname $log)) |"
done > "$out/feed-decode.txt"; cat "$out/feed-decode.txt" | cut -c1-300
step rt2gate; bash "$trees/B-lab/lab/experiments/EXP-DX1/rt2/gate.sh" "$out/rt2gate" "$trees/B" > "$out/rt2gate.out" 2>&1 || status=1; tail -4 "$out/rt2gate.out" | cut -c1-300
step idents14
for t in B AB base ABE ERA6; do bash "$here/../rt1/idents14.sh" "$trees/$t/packages/datomic/gateway/src" "$out/idents-$t.jsonl" > "$out/idents-$t.out" 2>&1 || status=1; done
for pair in "base B" "base AB" "ERA6 ABE"; do set -- $pair
  python3 "$here/../s3/compare-idents.py" "$out/idents-$1.jsonl" "$out/idents-$2.jsonl" > "$out/idents-compare-$2.txt" 2>&1 || status=1
  echo "RT1R2_IDENTS $2 against $1: $(grep -c 'differ 0; missing 0; new keys 0' "$out/idents-compare-$2.txt") settings equal; $(tail -1 "$out/idents-compare-$2.txt")"
done
step restart; bash "$here/../rt1/restart.sh" "$out/restart-AB" "$trees/AB" "$starts" 4 > "$out/restart-AB.out" 2>&1 || status=1; tail -3 "$out/restart-AB.out" | cut -c1-300
bash "$here/../rt1/restart.sh" "$out/restart-B" "$trees/B" "$starts" 4 > "$out/restart-B.out" 2>&1 || status=1; tail -3 "$out/restart-B.out" | cut -c1-300
echo "RT1R2_LANE3_EXIT $status $(date -u +%T)"
exit $status
