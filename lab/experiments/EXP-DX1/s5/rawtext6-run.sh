#!/usr/bin/env bash
# [DX-S5 sixth review] s5/rawtext6.clj (R6-1, R6-3, R6-4) on ANY gateway tree, without building an image: the pinned lab
# runtime with the tree's gateway sources and codec spec, and this branch's lab tests, mounted read-only. For a fix
# branch's development loop; the review's counted runs used s5/clj-run3.sh (mode rawtext6) on the review image.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/s5/rawtext6-run.sh OUT TREE ["alloff server"]
# TREE: a checkout under /Users (the lab VM shares only that tree), e.g. one of 65a851d1b or of the fix branch.
# Settings: alloff (no TX2_ variable at all: every option off) and server (the card). S5_ONLY narrows the tests:
# rows (R6-1), ref (R6-3), bodies (R6-4).
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; wanted=${3:-alloff server}
[[ $out == /Users/* && ! -e $out ]] || { echo "rawtext6-run.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "rawtext6-run.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
lab=$(cd "$here/.." && pwd)
image=$(docker image inspect -f '{{.Id}}' "${DX_S5_BASE:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "DX-S5R6_RAWRUN image $image tree $tree tree-head $(git -C "$tree" rev-parse HEAD) tests-head $(git -C "$here" rev-parse HEAD)" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway > "$out/tree-dirty"
card="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
status=0
for entry in $wanted; do
  case $entry in alloff) line="" ;; server) line=$card ;; *) echo "setting $entry?" >&2; exit 2 ;; esac
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  cmd="mkdir -p /tmp/erasure && cd /opt/datomic && java -Xmx2g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/tree/codec-spec.json -cp \"/opt/tree/src:\$(bin/classpath)\" clojure.main -i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj -i /exp/s5/fuzz.clj -i /exp/s5/rawtext6.clj -e '(s5-rawtext6/main)'"
  docker run --rm --name "tx2-dxs5r3-raw-$$-$entry" --label dx-s5r3=clj --pull never --memory 3g \
    -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure -e S5_ONLY ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/tree/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/tree/codec-spec.json:ro" \
    -v "$lab:/exp:ro" --entrypoint /bin/bash "$image" -c "$cmd" > "$out/rawtext6-$entry.log" 2>&1 || status=1
  echo "$entry: $(grep -E '^DX-S5R6_RESULT ' "$out/rawtext6-$entry.log" | cut -c1-200 || echo 'no summary')"
done
exit "$status"
