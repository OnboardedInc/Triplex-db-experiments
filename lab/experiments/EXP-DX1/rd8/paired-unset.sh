#!/usr/bin/env bash
# [DX-RD8] G3 with both pinned-read options left unset on this tree (off by default here): the stored native log, the
# replies and the key store after a shred pass against the base's (b2-keys/gate.sh, phase paired, with removals and
# without, unsealed and sealed; both trees' gateway sources on one image). One summary line (DX-RD8_PAIRED pass|fail).
# One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> DX_B2_IMAGE_ID=<image> node lab/bin/heavy.mjs --label DX-RD8-paired -- \
#     bash lab/experiments/EXP-DX1/rd8/paired-unset.sh OUT BASE
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; base=${2:?base commit}
[[ $out == /* && ! -e $out ]] || { echo "paired-unset.sh: give a new absolute output directory" >&2; exit 2; }
mkdir -p "$out"; here=$(cd "$(dirname "$0")" && pwd)
env -u B2_THIS_ENV -u TX2_PINNED_SHORTCUT -u TX2_PINNED_CUT_LOOKUP B2_GATE_PHASES=paired \
  bash "$here/../b2-keys/gate.sh" "$out/paired" "$base" > "$out/gate.log" 2>&1
status=$?
compares=$(grep -c '^B2_PAIRED_COMPARE' "$out/gate.log"); same=$(grep '^B2_PAIRED_COMPARE' "$out/gate.log" | grep -c 'native log identical | replies identical | key store after a shred pass identical')
[[ $compares -ge 2 && $same -eq $compares ]] || status=1
echo "DX-RD8_PAIRED $([[ $status == 0 ]] && echo pass || echo fail) {\"compares\":$compares,\"identical\":$same,\"base\":\"$base\",\"thisEnv\":\"(pinned-read options unset)\"}" | tee "$out/summary.txt"
exit $status
