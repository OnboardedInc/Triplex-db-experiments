#!/usr/bin/env bash
# [DX-SRV6] Why: keep the archive stopped and make the one removal on its own copy.
# Rejected: reusing the Publish, query or failover working copy.
set -euo pipefail
[[ $# == 2 && $2 =~ ^(on|off)$ ]] || exit 2
out=$1 notices=$2
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../srv2/lib.sh"
copy=$SCRATCH/removal-$$
make_copy "$copy"
trap 'remove_copy "$copy"' EXIT
export SRV6_REMOVAL=1
"$BUILD/tools/bin/node" --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv4/protect/stack.ts \
  --commit "$COMMIT" --pgdata "$copy" --aged-bundle "$AGE_HANDOFF_JSON" --aged-bundle-sha256 "$AGE_HANDOFF_SHA256" \
  --writer per-person-ordered --removal on --rates 235 --seconds 300 --seats 256 --read-seconds 60 \
  --fields :form/srv6-document-code,:form/srv6-document-date --out "$out/removal"
if [[ $notices == on ]]; then
  # The merge supplies a driver for the aged copy and exact notices oracle.
  test -f lab/experiments/EXP-DX1/act11/aged-removal.sh
  bash lab/experiments/EXP-DX1/act11/aged-removal.sh "$COMMIT" "$AGE_HANDOFF_JSON" "$AGE_HANDOFF_SHA256" "$out/notices"
else
  printf 'not measured: notices continuation has no release-candidate merge pin\n' > "$out/notices-status.txt"
fi
