#!/usr/bin/env bash
# [DX-SRV5] Why: a private copy and out directory bind every probe to one attempt.
# Rejected: adding measurements to the backfilled copy or reusing evidence on retry.
set -euo pipefail
step=${1:?frame or declaration}
limit=${2:?staged row limit}
[[ $step == frame || $step == declaration ]] || exit 2
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../srv2/lib.sh"
tag=$(date -u +%Y%m%dT%H%M%SZ)-$$
copy=$SCRATCH/srv5-$step-$tag
out=$OUT_ROOT/$step/$tag
make_copy "$copy"
args=(--commit "$COMMIT" --pgdata "$copy" --aged-bundle "$AGE_HANDOFF_JSON" --aged-bundle-sha256 "$AGE_HANDOFF_SHA256"
      --writer per-person-ordered --probe "$step" --out "$out" --staged-rows "$limit")
code=0
"$BUILD/tools/bin/node" --no-warnings --experimental-transform-types "$here/../srv4/protect/stack.ts" "${args[@]}" || code=$?
# A successful stack cleanup has inspected the owned slot and found no remaining children.
if [[ -f $out/stack/cleanup/inventory.json ]]; then
  remove_copy "$copy"
else
  echo "[srv5] copy retained pending slot cleanup: $copy" >&2
fi
exit "$code"
