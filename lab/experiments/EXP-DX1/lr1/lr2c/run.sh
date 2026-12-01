#!/usr/bin/env bash
# [DX-LR2C] One case in a fresh JVM, in process (datomic:mem), on an image built from the commit under test (the
# runtime image with /opt/gateway replaced by that commit's gateway directory, as review1/run.sh), started by image ID:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LR2C-<step> -- \
#     bash lab/experiments/EXP-DX1/lr1/lr2c/run.sh OUT_DIR IMAGE_ID NAME 'CLOJURE FORMS' [docker run args...]
# Mounts: review1/ at /review, lr2c/ at /lr2c, and at /entries the lab entry points entry-points.clj starts
# (erase1/erase1.clj, w1/group/seed-smoke.clj) and OUT_DIR/reader.clj (inventory.py writes it). Container name
# tx2-dxlr2c-<pid>-<NAME>, holder label DX-LR2C, removed when it ends (--rm).
set -uo pipefail
out=${1:?out dir}; image=${2:?image id}; name=${3:?name}; form=${4:?forms}; shift 4
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
here=$(cd "$(dirname "$0")" && pwd); x=$(cd "$here/../.." && pwd)
[[ $image == sha256:* && $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "run.sh: image $image not present" >&2; exit 2; }
[[ -f $out/reader.clj ]] || { echo "run.sh: run inventory.py into $out first" >&2; exit 2; }
printf '%s\n' "$form" > "$out/$name.clj"
docker run --rm --pull never --name "tx2-dxlr2c-$$-$name" --label tx2.lab-holder=DX-LR2C --memory 3g --cpus 2 \
  -v "$here/../review1:/review:ro" -v "$here:/lr2c:ro" -v "$out/$name.clj:/opt/run.clj:ro" \
  -v "$out/reader.clj:/entries/reader.clj:ro" -v "$x/erase1/erase1.clj:/entries/erase1.clj:ro" \
  -v "$x/w1/group/seed-smoke.clj:/entries/seed-smoke.clj:ro" \
  -e TRIPLEX_ERASURE_DIRECTORY=/tmp/lr2c-authority -e DATOMIC_URI_TEMPLATE='datomic:mem://{db}' "$@" \
  --entrypoint /bin/bash "$image" -c \
  'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
  > "$out/$name.log" 2>&1
code=$?
echo "$name exit=$code image=$image $(docker image inspect --format '{{index .Config.Labels "tx2.gateway-commit"}}' "$image") $(date '+%F %T %Z')" >> "$out/ran.txt"
exit $code
