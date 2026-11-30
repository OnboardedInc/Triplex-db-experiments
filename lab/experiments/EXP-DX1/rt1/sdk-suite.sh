#!/usr/bin/env bash
# [DX-RT1] The SDK suite as the package runs it (vitest from packages/datomic), after building the core package it
# imports (tsdown; no pnpm call, so no store is touched). One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1/sdk-suite.sh LOG
set -uo pipefail
log=${1:?log file}
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
(cd "$repo/packages/core" && ./node_modules/.bin/tsdown > "$log.core-build" 2>&1) || { echo "core build failed (see $log.core-build)"; exit 2; }
cd "$repo/packages/datomic" && "$repo/node_modules/.bin/vitest" run > "$log" 2>&1
status=$?
grep -E "Test Files|Tests " "$log" | tail -2
echo "DX-RT1_SDK_SUITE exit $status head $(git -C "$repo" rev-parse HEAD)"
exit $status
