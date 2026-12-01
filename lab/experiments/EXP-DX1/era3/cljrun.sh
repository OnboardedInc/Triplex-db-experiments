#!/usr/bin/env bash
# [DX-ERA3 ninth review, final head] One Clojure script against REF's gateway source in the review image (in-memory
# Datomic, nothing served). One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA3-clj -- \
#     bash lab/experiments/EXP-DX1/era3/cljrun.sh NEW_ABSOLUTE_DIR REF SCRIPT.clj "ENV ..."
# The script's output is OUT/out.log.
set -uo pipefail
out=${1:?absolute new output directory}; ref=${2:?ref}; script=${3:?script}; extra=${4:-}
[[ $out == /* && ! -e $out ]] || { echo "cljrun.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "cljrun.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out/tmp" "$out/src" "$out/run"
git -C "$repo" rev-parse "$ref" > "$out/ref"
git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tmp"
cp -R "$out/tmp/packages/datomic/gateway/src/." "$out/src/"; cp "$out/tmp/packages/datomic/src/codec-spec.json" "$out/run/codec-spec.json"; rm -rf "$out/tmp"
cp "$script" "$out/run/script.clj"
envs=(); for kv in $extra; do envs+=(-e "$kv"); done
docker run --rm --pull never --name "tx2-dxera3-clj-$$" --label tx2.holder=DX-ERA3 --memory 1500m \
  -v "$out/src:/opt/gateway/src:ro" -v "$out/run:/opt/run:ro" \
  -e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' \
  "${envs[@]}" --entrypoint /bin/bash "$image" -c \
  "cd /opt/datomic && exec java -Xmx1g -Dtriplex.codec.spec=/opt/run/codec-spec.json -cp \"\$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)\" clojure.main /opt/run/script.clj" \
  > "$out/out.log" 2>&1; status=$?
rm -rf "$out/src"
grep -E "^ERA[0-9]_" "$out/out.log" | cut -c1-2000
exit "$status"
