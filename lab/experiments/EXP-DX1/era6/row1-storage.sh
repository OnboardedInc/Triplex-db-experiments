#!/usr/bin/env bash
# [DX-ERA6, the ninth review's condition on row 1] era6/row1-storage.clj on the one branch's gateway source and on the
# head's, every option off, in-memory Datomic, the file removal authority; the answers must be equal. One ordinary
# heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA2-row1 -- \
#     bash lab/experiments/EXP-DX1/era6/row1-storage.sh NEW_ABSOLUTE_DIR ONE_REF HEAD_REF
set -uo pipefail
out=${1:?absolute new output directory}; one=${2:?one ref}; head=${3:?head ref}
[[ $out == /* && ! -e $out ]] || { echo "row1-storage.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd); x=$repo/lab/experiments/EXP-DX1
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "image $image not present" >&2; exit 2; }
mkdir -p "$out"
for side in one head; do
  ref=$([[ $side == one ]] && echo "$one" || echo "$head"); mkdir -p "$out/tree-$side"
  git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tree-$side"
  docker run --rm --name "tx2-dxera2-row1-$$-$side" --label tx2.holder=DX-ERA2 --pull never --memory 1500m \
    -e TX2_PREDECESSOR_LOOKUP=1 -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_DIRECTORY=/tmp/era6-authority \
    -v "$out/tree-$side/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$out/tree-$side/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
    -v "$x/wfix1/regression.clj:/lab/regression.clj:ro" -v "$x/era6/row1-storage.clj:/era6/row1-storage.clj:ro" --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "/opt/gateway/src:$(bin/classpath)" clojure.main /era6/row1-storage.clj 2>&1' > "$out/$side.log"
  rm -rf "$out/tree-$side"
done
a=$(grep -h "^ERA6_ROW1_STORAGE" "$out/one.log"); b=$(grep -h "^ERA6_ROW1_STORAGE" "$out/head.log")
echo "one  $a"; echo "head $b"
[[ -n $a && $a == "$b" ]] && echo "ERA6_ROW1_STORAGE_COMPARE identical" || { echo "ERA6_ROW1_STORAGE_COMPARE DIFFERENT"; exit 1; }
