#!/usr/bin/env bash
# [DX-TH3 review] One heavy slot for the second lane: the grouped-members test on the pin and the base (skipped once
# its output exists), then lane-stacks.sh. Exit 75 from either step means a coordinator wait held: the slot is
# released and the lane is started again later.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/th3r/lane-two.sh EV
set -uo pipefail
ev=${1:?evidence directory}; here=$(cd "$(dirname "$0")" && pwd)
if ls "$ev"/group-receipts/group-*.log > /dev/null 2>&1 && grep -q '^TH3R_GROUP_RUN' "$ev/group-receipts.out" 2>/dev/null; then
  echo "TH3R_SKIP group-receipts (done)"
else
  rm -rf "$ev/group-receipts.partial"; [[ -d $ev/group-receipts ]] && mv "$ev/group-receipts" "$ev/group-receipts.partial"
  bash "$here/group-receipts-run.sh" "$ev/group-receipts" "$ev/trees/pin" "$ev/trees/base" > "$ev/group-receipts.out" 2>&1
  s=$?; cat "$ev/group-receipts.out"; [[ $s == 75 ]] && exit 75
fi
bash "$here/lane-stacks.sh" "$ev"
