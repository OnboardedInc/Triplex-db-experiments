#!/usr/bin/env bash
# [DX-RT1] The standing gate of the row-text check: one command, one exit code (0 only when every part passes).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1/gate.sh OUT [TREE]
# TREE (default: this checkout) is the gateway tree under test; the tests are this checkout's. Parts, in order:
#   1. the review's s5/rawtext6.clj (R6-1, R6-3, R6-4), unchanged, every option off, the card and group commit (through
#      the first review's runner, rt1r/run.sh): every disagreeing text refused 400 with nothing stored, the controls
#      stored, every body that is not a JSON object 400;
#   2. rt1/neighbours.clj, every option off, the card and group commit: every wire form (rows mode, the compact map,
#      the ordered frame, fresh texts; the legacy layout; a staged read) refused when its text's header, position
#      frame or a column is not its row's, each form's control stored; after every case the read-only audit
#      (rt1/audit.clj) on that toy database finds 0 disagreeing rows; one planted row of each kind is reported, and
#      only it, with nothing written;
#   3. [review R1-2, R1-6] the first review's rt1r/attack.clj, unchanged, narrowed to its row-text cases (tails,
#      tails2, spellings, other), every option off, the card and group commit: a text carrying more than its row (bytes
#      or a row after the array, an 18th column, another marker; business and journal rows, sealed tails) refused with
#      nothing stored and no plain copy; a long integer beside its double refused in rows mode.
#      Not its `race` and `race-route` cases (R1-1): they remove the check's namespace before each round, a state no
#      product path reaches (the gateway has no remove-ns; LR2's inventory counts every unload) and in which, with the
#      check required by storage, nothing reloads it. R1-1's check is rt1/restart.sh (fresh JVMs, simultaneous first
#      saves) and LR2's gate (rt1/ROW-TEXT.md, second pass).
# About 10 minutes on the Mac under load (diagnostic).
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}
here=$(cd "$(dirname "$0")" && pwd)
tree=${2:-$(git -C "$here" rev-parse --show-toplevel)}
[[ $out == /Users/* && ! -e $out ]] || { echo "gate.sh: give a new absolute output directory under /Users" >&2; exit 2; }
mkdir -p "$out"
status=0
echo "DX-RT1_GATE tree $tree tree-head $(git -C "$tree" rev-parse HEAD 2>/dev/null) tests-head $(git -C "$here" rev-parse HEAD) started $(date -u +%FT%TZ)"
bash "$here/../rt1r/run.sh" "$out/rawtext6" "$tree" rawtext6 "alloff server group" || { echo "DX-RT1_GATE part 1 (rawtext6) FAILED"; status=1; }
bash "$here/run.sh" "$out/neighbours" "$tree" neighbours "alloff server group" || { echo "DX-RT1_GATE part 2 (neighbours and audit) FAILED"; status=1; }
RT1R_ONLY=tails,tails2,spellings,other bash "$here/../rt1r/run.sh" "$out/review" "$tree" attack "alloff server group" \
  || { echo "DX-RT1_GATE part 3 (the first review's R1-2 and R1-6 cases) FAILED"; status=1; }
echo "DX-RT1_GATE_EXIT $status $(date -u +%FT%TZ)"
exit "$status"
