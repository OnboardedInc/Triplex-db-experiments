#!/usr/bin/env bash
# [DX-RD7, third pass] The third review's plants (rd6/REVIEW-3.md R6-11 to R6-13) as proofs of the writers' audit gate.
# Each plant runs unchanged through the reviewer's runner (rd6/r3/clj-run.sh, r3.clj plant-main, one in-memory JVM on
# the head's image), and its audit line is then read by the gate itself (audit-gate.sh with that log as PRODUCTION_OUT
# and no memory settings), exactly as the review ran it. The proof passes only when the clean run makes the gate exit 0
# and every plant makes it exit 1. One ordinary heavy token per plant, one at a time:
#   DOCKER_HOST=<lab VM socket> bash lab/experiments/EXP-DX1/rd7/r3-plants.sh OUT IMAGE [HEAD_CHECKOUT]
# HEAD_CHECKOUT (default: this checkout) supplies rd7/audit.clj and the S5 harness, so an older checkout gives the
# "before" codes on the same image.
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; image=${2:?image ID}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
head=${3:-$repo}
[[ $out == /* && ! -e $out ]] || { echo "r3-plants.sh: give a new absolute output directory" >&2; exit 2; }
mkdir -p "$out"
cd "$repo" || exit 2
plants=${R3_PLANTS:-clean d-old-value e-reset born-rename fold-other fold-self}
codes=()
for p in $plants; do
  node lab/bin/heavy.mjs --label "DX-RD7-r3-$p" -- bash lab/experiments/EXP-DX1/rd6/r3/clj-run.sh "$out/$p" "$head" "$image" plant server "$p" \
    > "$out/$p.out" 2>&1
  run=$?
  RD7_PLANT=r3-$p RD7_SETTINGS=" " bash "$here/audit-gate.sh" "$out/$p-gate" "$out/$p/plant-server-$p.log" > "$out/$p-gate.out" 2>&1
  gate=$?
  stale=$(grep -h '^DX-RD6R3_PLANT ' "$out/$p/plant-server-$p.log" 2>/dev/null | head -1 | cut -c1-400)
  echo "$p run $run gate $gate $stale" | tee -a "$out/codes.txt"
  codes+=("$p:$gate")
done
ok=true
for c in "${codes[@]}"; do
  p=${c%%:*}; g=${c#*:}
  if [[ $p == clean ]]; then [[ $g == 0 ]] || ok=false; else [[ $g == 1 ]] || ok=false; fi
done
echo "DX-RD7_R3_PLANTS $([[ $ok == true ]] && echo pass || echo fail) head $(git -C "$head" rev-parse --short HEAD) gate-exits ${codes[*]}" | tee "$out/summary.txt"
[[ $ok == true ]]
