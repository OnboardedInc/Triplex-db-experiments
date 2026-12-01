#!/usr/bin/env bash
# [DX-TH3 review] One heavy slot: the four suites on the pin (every option off, the scorecard's options, group commit),
# on the one branch 53f131393 (off and scorecard) and on the base b022fcd96 with group commit (TREES/<name>, exported).
# Before each container it checks the coordinator's two waits (guard.sh) and exits 75, releasing the slot, when one
# holds; started again, it skips steps whose output already ends in TH3R_SUITES_RUN_EXIT.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/th3r/lane-suites.sh EV
set -uo pipefail
ev=${1:?evidence directory}; here=$(cd "$(dirname "$0")" && pwd)
TH3R_ROOT=$here; source "$here/guard.sh"
step() {  # name tree arms
  local out=$ev/suites-$1
  if grep -q '^TH3R_SUITES_RUN_EXIT' "$out.out" 2>/dev/null; then echo "TH3R_SKIP $1 (done)"; return 0; fi
  th3r_must_yield && exit 75
  rm -f "$out.out"; [[ -d $out ]] && mv "$out" "$out.partial-$(date +%s)"
  bash "$here/suites-run.sh" "$out" "$ev/trees/$2" "$3" > "$out.out" 2>&1
  echo "TH3R_STEP $1 exit $?"
}
step pin pin "alloff card group"
step one one "alloff card"
step base-group base "group"
echo "TH3R_LANE_SUITES_DONE $(date -u +%T)"
