#!/usr/bin/env bash
# [DX-LK1] The races again on the PostgreSQL authority, after probe.clj stopped its racing threads inheriting the held
# request's PostgreSQL session (a session-level advisory lock is reentrant, so in batch.sh's first runs the "lock held"
# arm on PostgreSQL let the racing removal or save take the lock again instead of waiting). One heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LK1-races -- \
#     bash lab/experiments/EXP-DX1/lk1/batch-races.sh NEW_ABSOLUTE_DIR ERA6_COMMIT
set -uo pipefail
root=${1:?absolute new directory}; era6=${2:?removal line commit}
[[ $root == /* && ! -e $root ]] || { echo "batch-races.sh: give a new absolute directory" >&2; exit 2; }
mkdir -p "$root"
here=$(cd "$(dirname "$0")" && pwd)
status=0
run() { echo "$(date '+%F %T %Z') $*" >> "$root/batch.log"; bash "$here/run.sh" "$@" >> "$root/batch.log" 2>&1 || status=1; }
run "$root/B-int1-pg-races" worktree pg "server general grouped group" '(lk1-probe/main)' "LK1_PARTS=race"
run "$root/C-era6-pg-races" "$era6" pg "server general" '(lk1-probe/main)' "LK1_PARTS=race"
run "$root/D-era6-pg-per-account-races" "$era6" pg "server general grouped" '(lk1-probe/main)' "LK1_PARTS=race" \
  TX2_REMOVAL_PER_ACCOUNT=1 LK1_PER_ACCOUNT=1
echo "$(date '+%F %T %Z') batch status $status" >> "$root/batch.log"
exit "$status"
