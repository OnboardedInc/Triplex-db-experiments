#!/usr/bin/env bash
# [DX-SRV6] Why: keep the archive stopped and make the one removal on its own copy.
# Rejected: reusing the Publish, query or failover working copy.
set -euo pipefail
describe=0
if [[ ${1:-} == --describe ]]; then describe=1; shift; fi
[[ $# == 3 && $2 =~ ^(on|off)$ && $3 =~ ^[1-9][0-9]{0,11}$ ]] ||
  { echo 'usage: removal.sh [--describe] OUT on|off STAGED_ROW_LIMIT' >&2; exit 2; }
if ((describe)); then
  printf '[srv6] parsed per-account removal, notices %s, staged row limit %s\n' "$2" "$3"
  if [[ $2 == on ]]; then printf '[srv6] earlier settled pages expect ErasureFrontierChanged and zero page loads\n'; fi
  exit 0
fi
out=$1 notices=$2
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../srv2/lib.sh"
staged_rows=$3
copy=$SCRATCH/removal-$$
make_copy "$copy"
# [DX-SRV9] Why: an incomplete cleanup can leave a container using this PGDATA.
# Rejected: deleting the mounted copy on every exit.
discard_copy() {
  local stack=$out/removal/stack
  if [[ -e $stack/attempt.json && ! -f $stack/cleanup/inventory.json ]]; then
    echo "removal: keeping $copy because stack cleanup is unconfirmed" >&2
    return 1
  fi
  remove_copy "$copy"
}
trap discard_copy EXIT
export SRV6_REMOVAL=1 SRV6_NOTICES=$notices
"$BUILD/tools/bin/node" --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv4/protect/stack.ts \
  --commit "$COMMIT" --pgdata "$copy" --aged-bundle "$AGE_HANDOFF_JSON" --aged-bundle-sha256 "$AGE_HANDOFF_SHA256" \
  --writer per-person-ordered --removal on --rates 235 --seconds 300 --seats 256 --read-seconds 60 \
  --fields :form/srv6-document-code,:form/srv6-document-date --staged-rows "$staged_rows" --out "$out/removal"
if [[ $notices == off ]]; then
  printf 'not measured: notices continuation has no release-candidate merge pin\n' > "$out/notices-status.txt"
fi
