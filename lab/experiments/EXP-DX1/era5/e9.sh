#!/usr/bin/env bash
# [DX-ERA5, fourth review] The one era3 phase the derived line's gates list as an expected failure (era3e9-on: the second
# review's E9, a derived copy recorded in clear before a removal), run alone exactly as era2/gate.sh runs it (the same
# options: the per-account rule, no derived seal), so its failures can be named. One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA5-e9 -- bash lab/experiments/EXP-DX1/era5/e9.sh NEW_DIR
set -uo pipefail
out=${1:?absolute new output directory}
[[ $out == /* && ! -e $out ]] || { echo "e9.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
mkdir -p "$out/src" "$out/lab"
git -C "$repo" rev-parse HEAD > "$out/source"
cp -R "$repo/packages/datomic/gateway/src/." "$out/src/"
cp "$repo/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
cp "$x/wfix1/regression.clj" "$x/era2/gate.clj" "$x/era3/attack.clj" "$x/era3/attack2.clj" "$out/lab/"
image=sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be
printf '%s\n' '(load-file "/lab/regression.clj") (load-file "/lab/gate.clj") (load-file "/lab/attack.clj") (load-file "/lab/attack2.clj") (era3-attack2/main)' > "$out/run.clj"
name="tx2-dxera5-e9-$$"
docker run --rm --pull never --name "$name" --memory 3g --cpus 2 \
  -v "$out/src:/opt/gateway/src:ro" -v "$out/codec-spec.json:/opt/spec/codec-spec.json:ro" -v "$out/lab:/lab:ro" -v "$out/run.clj:/opt/run.clj:ro" \
  -e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 -e TRIPLEX_ERASURE_DIRECTORY=/tmp/era2-authority \
  -e DATOMIC_URI_TEMPLATE='datomic:mem://{db}' -e DF01_RECORDED_PAGE=/tmp/recorded-page.json -e TX2_REMOVAL_PER_ACCOUNT=1 \
  -e ERA3_PHASES=e9 --entrypoint /bin/bash "$image" -c \
  'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
  > "$out/run.log" 2>&1
echo "exit $?" > "$out/status"
rm -rf "$out/src"
grep -E "ERA3_SUMMARY|ERA3_VIOLATION" "$out/run.log" | cut -c1-600
