#!/usr/bin/env bash
# [DX-LK1] The page's runs after the first (lk1/run.sh A on the one branch, file authority), in one heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LK1-batch -- \
#     bash lab/experiments/EXP-DX1/lk1/batch.sh NEW_ABSOLUTE_DIR ERA6_COMMIT [races]
# B: the one branch (this checkout's gateway sources), PostgreSQL authority: table and races in the four writer settings,
#    cost in server, general and grouped. C: the removal line at ERA6_COMMIT, PostgreSQL authority, database-wide
#    (every option off): table and races in server and general. D: the same commit guarded per account
#    (TX2_REMOVAL_PER_ACCOUNT=1, each database moved): table, cost and races in server, general and grouped.
set -uo pipefail
root=${1:?absolute new directory}; era6=${2:?removal line commit}
[[ $root == /* && ! -e $root ]] || { echo "batch.sh: give a new absolute directory" >&2; exit 2; }
mkdir -p "$root"
here=$(cd "$(dirname "$0")" && pwd)
status=0
run() { echo "$(date '+%F %T %Z') $*" >> "$root/batch.log"; bash "$here/run.sh" "$@" >> "$root/batch.log" 2>&1 || status=1; }
if [[ ${3:-all} == races ]]; then
  # [batch2] the races again on the PostgreSQL authority after the probe stopped racing threads inheriting the held
  # request's session (probe.clj, before hold-before-submit)
  run "$root/B-int1-pg-races" worktree pg "server general grouped group" '(lk1-probe/main)' "LK1_PARTS=race"
  run "$root/C-era6-pg-races" "$era6" pg "server general" '(lk1-probe/main)' "LK1_PARTS=race"
  run "$root/D-era6-pg-per-account-races" "$era6" pg "server general grouped" '(lk1-probe/main)' "LK1_PARTS=race" \
    TX2_REMOVAL_PER_ACCOUNT=1 LK1_PER_ACCOUNT=1
  echo "$(date '+%F %T %Z') batch status $status" >> "$root/batch.log"
  exit "$status"
fi
run "$root/B-int1-pg" worktree pg "server general grouped group" '(lk1-probe/main)' "LK1_PARTS=table race"
run "$root/B-int1-pg-cost" worktree pg "server general grouped" '(lk1-probe/main)' "LK1_PARTS=cost" LK1_SECONDS=3
run "$root/C-era6-pg" "$era6" pg "server general" '(lk1-probe/main)' "LK1_PARTS=table race"
run "$root/D-era6-pg-per-account" "$era6" pg "server general grouped" '(lk1-probe/main)' "LK1_PARTS=table cost race" \
  LK1_SECONDS=3 TX2_REMOVAL_PER_ACCOUNT=1 LK1_PER_ACCOUNT=1
echo "$(date '+%F %T %Z') batch status $status" >> "$root/batch.log"
exit "$status"
