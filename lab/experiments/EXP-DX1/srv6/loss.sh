#!/usr/bin/env bash
# [DX-SRV6] Why: use the two-host driver with exactly its B case and the pinned aged handoff.
# Rejected: quoting a small-seed run or enabling a quicker one-copy reopening.
set -euo pipefail
describe=0
if [[ ${1:-} == --describe ]]; then describe=1; shift; fi
[[ $# == 4 && $1 =~ ^[ab]$ && $2 == /* && $3 == /* && $4 =~ ^[a-f0-9]{64}$ ]] || exit 2
if ((describe)); then printf '[srv6] parsed loss role %s, policy B, dated handoff pin\n' "$1"; exit 0; fi
role=$1 config=$2
export SRV6_AGED_HANDOFF=$3 SRV6_AGED_SHA256=$4 TX2_HA2_CASES=b-235 HA1_SUNDAY_FLOCK=1
node -e 'const c=require(process.argv[1]); if(c.facts!==1000251169 || c.commit!==process.argv[2] || c.lab) {
  console.error("loss: pair config must name this commit, the billion-record seal and server mode");
  process.exit(2);
}' "$config" "$COMMIT"
mkdir -p /var/tmp/triplex-bm1
exec 9>/var/tmp/triplex-bm1/dx-bm1-day.lock
flock -n 9 || { echo 'loss: could not acquire the bare-metal queue lock' >&2; exit 1; }
exec taskset -c 0-11 timeout --kill-after=30s 150m "$BUILD/tools/bin/node" --import tsx \
  lab/experiments/EXP-DX1/hasync1/sunday.ts "$role" "$config"
