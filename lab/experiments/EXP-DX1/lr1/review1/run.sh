#!/usr/bin/env bash
# [DX-LR1R] One review case in a fresh JVM, in process (datomic:mem), on an image built from the commit under test
# (images.sh: the runtime image with /opt/gateway replaced by that commit's gateway directory), started by image ID.
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LR1R -- \
#     bash lab/experiments/EXP-DX1/lr1/review1/run.sh OUT_DIR IMAGE_ID NAME 'CLOJURE FORMS' [docker run args...]
# The review's own files (this folder) are mounted at /review. Container name: tx2-dxlr1r-<pid>-<NAME>.
set -uo pipefail
out=${1:?out dir}; image=${2:?image id}; name=${3:?name}; form=${4:?forms}; shift 4
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
here=$(cd "$(dirname "$0")" && pwd)
[[ $image == sha256:* && $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "run.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out"
printf '%s\n' "$form" > "$out/$name.clj"
docker run --rm --pull never --name "tx2-dxlr1r-$$-$name" --label tx2.lab-holder=DX-LR1R --memory 3g --cpus 2 \
  -v "$here:/review:ro" -v "$out/$name.clj:/opt/run.clj:ro" \
  -e TRIPLEX_ERASURE_DIRECTORY=/tmp/lr1r-authority -e DATOMIC_URI_TEMPLATE='datomic:mem://{db}' "$@" \
  --entrypoint /bin/bash "$image" -c \
  'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
  > "$out/$name.log" 2>&1
code=$?
echo "$name exit=$code image=$image $(docker image inspect --format '{{index .Config.Labels "tx2.gateway-commit"}}' "$image")" >> "$out/ran.txt"
exit $code
