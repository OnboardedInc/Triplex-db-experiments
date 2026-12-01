#!/usr/bin/env bash
# [DX-LR1R2] One case of the second review in a fresh JVM, on an image built from the commit under test, by image ID:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LR1R2 -- \
#     bash lab/experiments/EXP-DX1/lr1/review2/run.sh OUT_DIR IMAGE_ID NAME 'CLOJURE FORMS' [docker run args...]
# Mounts review1/ at /review, this folder at /review2 and, when LR2C_DIR is set, the pinned branch's lr1/lr2c at /lr2c.
# Container name: tx2-dxlr1r-<pid>-<NAME>, holder label DX-LR1R.
set -uo pipefail
out=${1:?out dir}; image=${2:?image id}; name=${3:?name}; form=${4:?forms}; shift 4
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
here=$(cd "$(dirname "$0")" && pwd)
[[ $image == sha256:* && $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "run.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out"
printf '%s\n' "$form" > "$out/$name.clj"
mounts=(-v "$here/../review1:/review:ro" -v "$here:/review2:ro" -v "$out/$name.clj:/opt/run.clj:ro")
[[ -n ${LR2C_DIR:-} ]] && mounts+=(-v "$LR2C_DIR:/lr2c:ro")
docker run --rm --pull never --name "tx2-dxlr1r-$$-$name" --label tx2.lab-holder=DX-LR1R --memory 3g --cpus 2 \
  "${mounts[@]}" -e TRIPLEX_ERASURE_DIRECTORY=/tmp/lr1r-authority -e DATOMIC_URI_TEMPLATE='datomic:mem://{db}' \
  -e DF01_RECORDED_PAGE=/tmp/recorded-page.json "$@" --entrypoint /bin/bash "$image" -c \
  'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
  > "$out/$name.log" 2>&1
code=$?
echo "$name exit=$code image=$image $(docker image inspect --format '{{index .Config.Labels "tx2.gateway-commit"}}' "$image")" >> "$out/ran.txt"
exit $code
