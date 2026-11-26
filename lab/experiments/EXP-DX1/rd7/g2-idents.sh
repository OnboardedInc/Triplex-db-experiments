#!/usr/bin/env bash
# [DX-RD7] Standing gate G2 (rd6/REVIEW-2.md): the stored-function identities of this checkout against a base commit,
# in the 8 writer settings the one branch checks plus the pinned-read options unset, both 1 and both 0, and the base
# setting with both 0. One command, one exit code, one summary line (DX-RD7_G2 pass|fail). One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-RD7-g2 -- bash lab/experiments/EXP-DX1/rd7/g2-idents.sh OUT BASE [IMAGE]
# IMAGE: the image both trees run on (their gateway sources mounted; default int5/idents.sh's).
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; base=${2:?base commit}; image=${3:-}
[[ $out == /* && ! -e $out ]] || { echo "g2-idents.sh: give a new absolute output directory" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd); repo=$(git -C "$here" rev-parse --show-toplevel); x=$repo/lab/experiments/EXP-DX1
mkdir -p "$out/base"
git -C "$repo" archive "$base" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/base"
git -C "$repo" rev-parse HEAD > "$out/source"; git -C "$repo" rev-parse "$base" > "$out/base-commit"
git -C "$repo" status --porcelain -- packages/datomic > "$out/dirty"
s="TX2_SUBJECT_SAVE=1@TX2_SUBJECT_NUMERIC_OWNER=1@TX2_SUBJECT_ORDERED_IDS=1"
export INT5_EXTRA_SETTINGS="pinned-unset:$s pinned-on:$s@TX2_PINNED_SHORTCUT=1@TX2_PINNED_CUT_LOOKUP=1 pinned-off:$s@TX2_PINNED_SHORTCUT=0@TX2_PINNED_CUT_LOOKUP=0 base-off:TX2_SUBJECT_SAVE=0@TX2_PINNED_SHORTCUT=0@TX2_PINNED_CUT_LOOKUP=0"
export INT5_IDENTS_PREFIX=tx2-dxrd7-g2
status=0
bash "$x/int5/idents.sh" "$out/base" "$out/base.jsonl" ${image:+"$image"} > "$out/base.out" 2>&1 || status=1
bash "$x/int5/idents.sh" "$repo" "$out/this.jsonl" ${image:+"$image"} > "$out/this.out" 2>&1 || status=1
python3 -I "$x/int5/compare-idents.py" "$out/base.jsonl" "$out/this.jsonl" > "$out/compare.txt" 2>&1 || status=1
rm -rf "$out/base"
settings=$(grep -c ' before, ' "$out/compare.txt"); equal=$(grep -cE 'differ 0; missing 0' "$out/compare.txt")
keys=$(grep -m1 -oE '^[a-z-]+: [0-9]+ before' "$out/compare.txt" | grep -oE '[0-9]+')
[[ $settings -eq 12 && $equal -eq 12 && -z $(cat "$out/dirty") ]] || status=1
echo "DX-RD7_G2 $([[ $status == 0 ]] && echo pass || echo fail) {\"settings\":$settings,\"settingsEqual\":$equal,\"identities\":${keys:-0},\"base\":\"$(cat "$out/base-commit")\",\"source\":\"$(cat "$out/source")\"}" | tee "$out/summary.txt"
exit $status
