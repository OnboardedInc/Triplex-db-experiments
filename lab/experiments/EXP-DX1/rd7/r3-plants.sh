#!/usr/bin/env bash
# [DX-RD7, third and fourth passes] The third review's plants (rd6/REVIEW-3.md R6-11 to R6-13, and its fourth review's)
# as proofs of the writers' audit gate. Each plant runs unchanged through the reviewer's runner (rd6/r3/clj-run.sh, one
# in-memory JVM on the head's image), and its audit line is then read by the gate itself (audit-gate.sh with that log as
# PRODUCTION_OUT and no memory settings), exactly as the review ran it. The proof passes only when every run named in
# the legitimate list (clean, and the fold of many-row owners) makes the gate exit 0 and every plant makes it exit 1.
# One ordinary heavy token per run, one at a time:
#   DOCKER_HOST=<lab VM socket> bash lab/experiments/EXP-DX1/rd7/r3-plants.sh OUT IMAGE [HEAD_CHECKOUT]
# HEAD_CHECKOUT (default: this checkout) supplies rd7/audit.clj and the S5 harness, so an older checkout gives the
# "before" codes on the same image. R3_PLANTS picks runs by name (default: all below).
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; image=${2:?image ID}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
head=${3:-$repo}
[[ $out == /* && ! -e $out ]] || { echo "r3-plants.sh: give a new absolute output directory" >&2; exit 2; }
mkdir -p "$out"
cd "$repo" || exit 2
# name -> runner mode, setting, R3_PLANT, expected gate exit
spec() {
  case $1 in
    clean|d-old-value|e-reset|born-rename|fold-other|fold-self|born-pre-datom|fold-retire)
      echo "plant server $1 $([[ $1 == clean ]] && echo 0 || echo 1)" ;;
    fold-mark-inline) echo "root-plant ownerhead fold-mark-inline 1" ;;
    root-clean) echo "root-plant ownerhead clean 0" ;;
    fold-gate) echo "fold-gate ownerhead - 0" ;;
    *) return 1 ;;
  esac
}
plants=${R3_PLANTS:-clean d-old-value e-reset born-rename fold-other fold-self born-pre-datom fold-retire fold-mark-inline root-clean fold-gate}
codes=(); ok=true
for p in $plants; do
  read -r mode setting plant expect < <(spec "$p") || { echo "unknown run $p" >&2; exit 2; }
  [[ $plant == - ]] && plant=
  node lab/bin/heavy.mjs --label "DX-RD7-r3-$p" -- bash lab/experiments/EXP-DX1/rd6/r3/clj-run.sh "$out/$p" "$head" "$image" "$mode" "$setting" $plant \
    > "$out/$p.out" 2>&1
  run=$?
  log=$out/$p/$mode-$setting${plant:+-$plant}.log
  RD7_PLANT=r3-$p RD7_SETTINGS=" " bash "$here/audit-gate.sh" "$out/$p-gate" "$log" > "$out/$p-gate.out" 2>&1
  gate=$?
  line=$(grep -h -E '^DX-RD6R3_(PLANT|FOLD_GATE) ' "$log" 2>/dev/null | head -1 | cut -c1-400)
  echo "$p run $run gate $gate expect $expect $line" | tee -a "$out/codes.txt"
  codes+=("$p:$gate")
  [[ $gate == "$expect" ]] || ok=false
done
echo "DX-RD7_R3_PLANTS $([[ $ok == true ]] && echo pass || echo fail) head $(git -C "$head" rev-parse --short HEAD) gate-exits ${codes[*]}" | tee "$out/summary.txt"
[[ $ok == true ]]
