#!/usr/bin/env bash
# [DX-RT2, copied from rt1/sdk-suite.sh] The SDK suite as the package runs it (vitest from packages/datomic), after building the packages it
# imports (tsdown; no pnpm call, so no store is touched). One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt2/sdk-suite.sh LOG
set -uo pipefail
log=${1:?log file}
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
# The suite imports these packages' dist (the datomic package's own dist too, for its worker and memory tests).
: > "$log.build"
for p in core testkit datomic qualification; do
  (cd "$repo/packages/$p" && "$repo/node_modules/.bin/tsdown" >> "$log.build" 2>&1) || { echo "build of $p failed (see $log.build)"; exit 2; }
done
(cd "$repo/packages/w0" && "$repo/node_modules/.bin/tsc" -p tsconfig.json >> "$log.build" 2>&1) || { echo "build of w0 failed (see $log.build)"; exit 2; }
cd "$repo/packages/datomic" && "$repo/node_modules/.bin/vitest" run > "$log" 2>&1
status=$?
grep -E "Test Files|Tests " "$log" | tail -2
echo "DX-RT2_SDK_SUITE exit $status head $(git -C "$repo" rev-parse HEAD)"
exit $status
