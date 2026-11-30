#!/usr/bin/env bash
# [DX-S5 sixth review] Every counted run of the sixth review, on the reviewer's image of the commit checked out
# (s5/image3.sh), by image ID, each step through lab/bin/heavy.mjs; at most two lanes at a time. Output under OUT.
#   DOCKER_HOST=<lab VM socket> DX_S5_IMAGE=<tag> S5_SDK_TREE=<trial merge tree> bash lab/experiments/EXP-DX1/s5/review6-runs.sh OUT LANE
# LANE a: attack6 and attack5 on the head; rawtext6 on the one branch, the trial merge and the head; the identities of
#         the head, the base, the one branch and the trial merge.
# LANE b: the window stack (window5) and the settings and unknown-outcome stack (q3) on the head.
# LANE c: the SDK end to end on the trial merge, plain and with TRIPLEX_DATOMIC_FAST_PATHS=save-wire; the live test
#         files, each on a fresh stack of the trial merge.
# (The paired gate of the one branch, b2-keys/gate.sh, ran from the trial merge's tree against 65a851d1b; the SDK suite
# ran with vitest in that tree's packages/datomic.)
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?output directory}; lane=${2:?lane a, b or c}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
cd "$repo"
mkdir -p "$out"
heavy() { local label=$1; shift; node lab/bin/heavy.mjs --label "DX-S5R6-$label" --poll-ms 250 -- "$@"; }
clj() { heavy "$1" bash lab/experiments/EXP-DX1/s5/clj-run3.sh "$out/$1" "$2" "$3"; }
step() { echo "DX-S5R6_STEP $1 $(date -u +%T)"; }
on="accounts-on accounts-on-nopred accounts-on-general accounts-on-serial group-accounts"
case $lane in
  a)
    step attack6; clj attack6 attack6 "$on"
    step attack5; clj attack5 attack5 "$on"
    step rawtext6
    for b in int1 merged6 head; do S5_BUILD=$b clj rawtext6-$b rawtext6 "alloff server"; done
    step idents
    for b in head base int1 merged6; do
      S5_BUILD=$b clj idents-$b idents "idents-base idents-server idents-server-wide idents-serial-retire idents-owner-head idents-load-profile"
    done ;;
  b)
    step stack-window5; heavy stack-window5 bash lab/experiments/EXP-DX1/s5/stack3.sh "$out/stack-window5" stack6-run.sh
    step stack-q3; heavy stack-q3 bash lab/experiments/EXP-DX1/s5/stack3.sh "$out/stack-q3" stack8-run.sh ;;
  c)
    : "${S5_SDK_TREE:?the tree of the trial merge}"
    step sdkstack-plain; heavy sdkstack-plain bash lab/experiments/EXP-DX1/s5/sdkstack6.sh "$out/sdkstack-plain" server
    step sdkstack-save-wire; TRIPLEX_DATOMIC_FAST_PATHS=save-wire heavy sdkstack-save-wire bash lab/experiments/EXP-DX1/s5/sdkstack6.sh "$out/sdkstack-save-wire" server
    step live; heavy live bash lab/experiments/EXP-DX1/s5/live6.sh "$out/live" ;;
esac
echo "DX-S5R6_LANE_DONE $lane $(date -u +%T)"
