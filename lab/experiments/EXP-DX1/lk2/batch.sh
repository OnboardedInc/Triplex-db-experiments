#!/usr/bin/env bash
# [DX-LK2] lk2/run.sh five times, one container at a time, under ONE ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LK2 -- \
#     bash lab/experiments/EXP-DX1/lk2/batch.sh NEW_ABSOLUTE_DIR COMMIT EVIDENCE_ROOT
# Before each container: wait (20 s polls, at most 30 minutes) while a scorecard step of the merge agent runs (a
# `heavy.mjs --label DX-INT...-card-...` process) or while the newest DX-INT* folder's gates/queue.log ends in a
# REFUSED-ROOM entry. EVIDENCE_ROOT is the private evidence folder that holds the DX-INT* folders.
set -uo pipefail
root=${1:?absolute new directory}; commit=${2:?commit}; evidence=${3:?evidence root}
[[ $root == /* && ! -e $root ]] || { echo "batch.sh: give a new absolute directory" >&2; exit 2; }
mkdir -p "$root"
here=$(cd "$(dirname "$0")" && pwd)
room() {
  local i card q last
  for i in $(seq 1 90); do
    card=$(ps -Ao command | grep -F 'heavy.mjs --label DX-INT' | grep -F -e '-card-' | grep -v -F 'grep' | head -1)
    q=$(ls -td "$evidence"/DX-INT* 2>/dev/null | head -1)
    last=
    [[ -n $q && -f $q/gates/queue.log ]] && last=$(tail -1 "$q/gates/queue.log")
    if [[ -z $card && $last != *REFUSED-ROOM* ]]; then return 0; fi
    echo "$(date '+%F %T %Z') waiting for room: card step ${card:+running} queue tail ${last:0:60}" >> "$root/batch.log"
    sleep 20
  done
  return 1
}
status=0
run() {
  if ! room; then echo "$(date '+%F %T %Z') gave up waiting for room: $1" >> "$root/batch.log"; status=1; return; fi
  echo "$(date '+%F %T %Z') run $*" >> "$root/batch.log"
  bash "$here/run.sh" "$@" >> "$root/batch.log" 2>&1 || status=1
}
run "$root/a-grouped-wide" "$commit" grouped "LK2_PARTS=g1 r8"
run "$root/b-grouped-acct" "$commit" grouped "LK2_PARTS=g1 r8" TX2_REMOVAL_PER_ACCOUNT=1 LK1_PER_ACCOUNT=1
run "$root/c-general-wide" "$commit" general "LK2_PARTS=r8 f1 m1"
run "$root/d-server-wide" "$commit" server "LK2_PARTS=r8"
run "$root/e-server-acct" "$commit" server "LK2_PARTS=r8" TX2_REMOVAL_PER_ACCOUNT=1 LK1_PER_ACCOUNT=1
echo "$(date '+%F %T %Z') batch status $status" >> "$root/batch.log"
exit "$status"
