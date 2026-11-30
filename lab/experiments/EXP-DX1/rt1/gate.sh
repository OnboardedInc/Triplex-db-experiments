#!/usr/bin/env bash
# [DX-RT1] The standing gate of the row-text check: one command, one exit code (0 only when every part passes).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1/gate.sh OUT [TREE]
# TREE (default: this checkout) is the gateway tree under test; the tests are this checkout's. Parts, in order:
#   1. the review's s5/rawtext6.clj (R6-1, R6-3, R6-4), unchanged, every option off and the card: every disagreeing
#      text refused 400 with nothing stored, the controls stored, every body that is not a JSON object 400;
#   2. rt1/neighbours.clj, every option off, the card and group commit: every wire form (rows mode, the compact map,
#      the ordered frame, fresh texts; the legacy layout; a staged read) refused when its text's header, position
#      frame or a column is not its row's, each form's control stored; after every case the read-only audit
#      (rt1/audit.clj) on that toy database finds 0 disagreeing rows; one planted row of each kind is reported, and
#      only it, with nothing written.
# About 4 minutes on the Mac under load (diagnostic).
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}
here=$(cd "$(dirname "$0")" && pwd)
tree=${2:-$(git -C "$here" rev-parse --show-toplevel)}
[[ $out == /Users/* && ! -e $out ]] || { echo "gate.sh: give a new absolute output directory under /Users" >&2; exit 2; }
mkdir -p "$out"
status=0
echo "DX-RT1_GATE tree $tree tree-head $(git -C "$tree" rev-parse HEAD 2>/dev/null) tests-head $(git -C "$here" rev-parse HEAD) started $(date -u +%FT%TZ)"
bash "$here/../s5/rawtext6-run.sh" "$out/rawtext6" "$tree" "alloff server" || { echo "DX-RT1_GATE part 1 (rawtext6) FAILED"; status=1; }
bash "$here/run.sh" "$out/neighbours" "$tree" neighbours "alloff server group" || { echo "DX-RT1_GATE part 2 (neighbours and audit) FAILED"; status=1; }
echo "DX-RT1_GATE_EXIT $status $(date -u +%FT%TZ)"
exit "$status"
