#!/usr/bin/env bash
# [DX-ERA3 ninth review, final head] The SDK suite (vitest, packages/datomic) and its type check on this worktree's
# HEAD, after the package's own build script; the one branch's SDK copy (packages/datomic/era3-sdk-one, untracked,
# sdkdiff.sh's) is left out. It calls the workspace's installed binaries directly (no pnpm call: pnpm's run and exec
# refuse --store-dir). Exits 0 exactly when the build, every test and the type check pass. One ordinary heavy token:
#   node lab/bin/heavy.mjs --label DX-ERA3-sdk-suite -- bash lab/experiments/EXP-DX1/era3/sdk-suite.sh
set -uo pipefail
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
bin=$repo/node_modules/.bin
cd "$repo/packages/datomic"
echo "head $(git rev-parse HEAD)"
{ "$bin/tsdown" && "$bin/tsc" --declaration --emitDeclarationOnly --rootDir src --outDir dist; } > /dev/null 2>&1; build=$?
echo "datomic build exit $build"
"$bin/vitest" run --exclude 'era3-sdk-one/**' 2>&1 | tail -40; tests=${PIPESTATUS[0]}; echo "vitest exit $tests"
"$bin/tsc" --noEmit -p tsconfig.json; types=$?; echo "tsc exit $types"
[[ $build == 0 && $tests == 0 && $types == 0 ]]
