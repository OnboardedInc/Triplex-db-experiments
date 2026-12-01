#!/usr/bin/env bash
# [DX-RD7] Standing gate G3 (rd6/REVIEW-2.md): with both pinned-read options set off explicitly on this tree, the
# stored native log, the replies and the key store after a shred pass are identical to the base's (b2-keys/gate.sh,
# phase paired, with removals and without, unsealed and sealed). One command, one exit code, one summary line
# (DX-RD7_G3 pass|fail). One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> DX_B2_IMAGE_ID=<image> node lab/bin/heavy.mjs --label DX-RD7-g3 -- bash lab/experiments/EXP-DX1/rd7/g3-paired.sh OUT BASE
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; base=${2:?base commit}
[[ $out == /* && ! -e $out ]] || { echo "g3-paired.sh: give a new absolute output directory" >&2; exit 2; }
mkdir -p "$out"; here=$(cd "$(dirname "$0")" && pwd)
B2_THIS_ENV='TX2_PINNED_SHORTCUT=0 TX2_PINNED_CUT_LOOKUP=0' B2_GATE_PHASES=paired bash "$here/../b2-keys/gate.sh" "$out/paired" "$base" > "$out/gate.log" 2>&1
status=$?
compares=$(grep -c '^B2_PAIRED_COMPARE' "$out/gate.log"); same=$(grep '^B2_PAIRED_COMPARE' "$out/gate.log" | grep -c 'native log identical | replies identical | key store after a shred pass identical')
[[ $compares -ge 2 && $same -eq $compares ]] || status=1
echo "DX-RD7_G3 $([[ $status == 0 ]] && echo pass || echo fail) {\"compares\":$compares,\"identical\":$same,\"base\":\"$base\",\"thisEnv\":\"TX2_PINNED_SHORTCUT=0 TX2_PINNED_CUT_LOOKUP=0\"}" | tee "$out/summary.txt"
exit $status
