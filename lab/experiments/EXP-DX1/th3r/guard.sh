# [DX-TH3 review] Sourced by the th3r lanes before every container: the coordinator's two waits.
#   th3r_must_yield: true while a heavy.mjs --label DX-INT process holds no slot (a merge step is waiting), or while
#   a DX-INT scorecard step (a heavy.mjs --label DX-INT...-card- process) exists. The lanes then exit 75 so their
#   slot is released, and are started again later; each step skips work whose output is already complete.
th3r_locks() {
  local common
  common=$(git -C "$1" rev-parse --path-format=absolute --git-common-dir) || return 1
  echo "$(dirname "$common")/lab/locks/heavy"
}
th3r_int_waiting() {
  local locks owners q n
  locks=$(th3r_locks "$TH3R_ROOT") || return 0
  owners=" "
  for n in 1 2 3 4; do
    owners+="$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1])).get("pid",""))' "$locks/$n/owner.json" 2>/dev/null) "
  done
  for q in $(ps -Ao pid,command | awk '/heavy\.mjs --label DX-INT/ && !/awk/ {print $1}'); do
    [[ $owners == *" $q "* ]] || return 0
  done
  return 1
}
th3r_card_running() { ps -Ao pid,command | awk '/heavy\.mjs --label DX-INT[^ ]*-card-/ && !/awk/ {f=1} END {exit !f}'; }
th3r_must_yield() {
  if th3r_int_waiting; then echo "TH3R_YIELD $(date -u +%T) a DX-INT heavy step is waiting for a slot"; return 0; fi
  if th3r_card_running; then echo "TH3R_YIELD $(date -u +%T) a DX-INT scorecard step exists"; return 0; fi
  return 1
}
