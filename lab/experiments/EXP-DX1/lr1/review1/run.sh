#!/usr/bin/env bash
# [DX-LR2] The engine gives these private in-memory runs a holder, exact name and pool cap.
set -euo pipefail
out=${1:?new absolute output directory}; image=${2:?image id}; name=${3:?case name}; form=${4:?forms}; shift 4
: "${DOCKER_HOST:?set the lab Docker socket}"
: "${DX_LR2_CONTAINER:?use engine.mjs lr2-gate}"
: "${DX_LR2_HOLDER:?use engine.mjs lr2-gate}"
here=$(cd "$(dirname "$0")" && pwd)
x=$(cd "$here/../.." && pwd)
[[ $image == sha256:* && $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || exit 2
mkdir -p "$out"
printf '%s\n' "$form" > "$out/$name.clj"
status=0
docker run --rm --pull never --name "$DX_LR2_CONTAINER" --label "tx2.lab-holder=$DX_LR2_HOLDER" --memory 2g --cpus 2 \
  -v "$here:/review:ro" -v "$out/$name.clj:/opt/run.clj:ro" \
  -v "$x/erase1/erase1.clj:/entries/erase1/erase1.clj:ro" -v "$x/w1/group/seed-smoke.clj:/entries/w1/group/seed-smoke.clj:ro" \
  -e TRIPLEX_ERASURE_DIRECTORY=/tmp/lr2-authority -e DATOMIC_URI_TEMPLATE='datomic:mem://{db}' "$@" \
  --entrypoint /bin/bash "$image" -c \
  'cd /opt/datomic && java -Xmx1152m -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
  > "$out/$name.log" 2>&1 || status=$?
printf '%s %s %s %s\n' "$name" "$status" "$image" "$DX_LR2_CONTAINER" >> "$out/ran.txt"
grep -E '^LR(1R|2)_' "$out/$name.log" || tail -n 18 "$out/$name.log"
exit "$status"
