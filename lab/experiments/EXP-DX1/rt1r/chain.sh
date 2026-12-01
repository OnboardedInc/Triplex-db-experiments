#!/usr/bin/env bash
# [DX-RT2 review 2] Run lanes one after another, each under its own ordinary heavy token (lab/bin/heavy.mjs, default
# poll), and before each, wait while any DX-INT heavy job (the merge agents) waits for a slot (a heavy.mjs process labelled DX-INT whose
# pid owns no lab/locks/heavy/<n>/owner.json). Each argument is "LABEL OUTDIR SCRIPT ARGS..." as one word list.
#   DOCKER_HOST=<lab VM socket> bash lab/experiments/EXP-DX1/rt1r/chain.sh EVIDENCE "lane6 r3-lane6.sh" "lane3 r3-lane3.sh" ...
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
ev=${1:?evidence directory}; shift
here=$(cd "$(dirname "$0")" && pwd); repo=$(git -C "$here" rev-parse --show-toplevel)
locks=$(cd "$repo" && node -e "import('./lab/bin/lib.mjs').then(m=>console.log(m.LOCKS))")
waiting() {
  local owners pids p
  owners=$(cat "$locks"/heavy/*/owner.json 2>/dev/null | grep -o '"pid": *[0-9]*' | grep -o '[0-9]*' | tr '\n' ' ')
  pids=$(ps -axo pid=,command= | grep "heavy.mjs --label DX-INT" | grep -v grep | awk '{print $1}')
  for p in $pids; do [[ " $owners " == *" $p "* ]] || return 0; done
  return 1
}
for item in "$@"; do
  set -- $item; name=$1; script=$2; shift 2
  while waiting; do echo "RT2R2_CHAIN $name waits: a DX-INT job is waiting for a slot $(date -u +%T)"; sleep 30; done
  echo "RT2R2_CHAIN $name starts $(date -u +%T)"
  node "$repo/lab/bin/heavy.mjs" --label "DX-RT2R2-$name" -- bash "$here/$script" "$ev/$name" "$@" > "$ev/$name.out" 2>&1
  echo "RT2R2_CHAIN $name exit $? $(date -u +%T)"
done
