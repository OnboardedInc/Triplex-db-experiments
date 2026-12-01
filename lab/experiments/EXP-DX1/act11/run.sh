#!/usr/bin/env bash
# [DX-ACT11] The notices-after-removal driver (act11/notices.ts) against this checkout's gateway on an in-memory Datomic:
# one container from a pinned runtime image (by ID), the file removal authority, shred grace 0; the client on the Mac.
# Adapted from the sixth review's era5/run.sh (exp/DX-ERA5-derived-copies-review-6 64d656ad4), without its derived arm.
# One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ACT11 -- \
#     bash lab/experiments/EXP-DX1/act11/run.sh NEW_ABSOLUTE_DIR wide|account
# RULE: wide (the database-wide removal rule; every TX2_ variable empty on both sides) or account (the gateway runs
# TX2_REMOVAL_PER_ACCOUNT=1 and the driver moves its database to the per-account rule before its first save; every
# other TX2_ variable empty). Diagnostic times only; the counts and the verdict lines are the result.
set -uo pipefail
out=${1:?absolute new output directory}; rule=${2:?wide or account}
[[ $out == /* && ! -e $out ]] || { echo "run.sh: give a new absolute output directory" >&2; exit 2; }
[[ $rule == wide || $rule == account ]] || exit 2
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
mkdir -p "$out/src" "$out/run.out"
git -C "$repo" rev-parse HEAD > "$out/source"
git -C "$repo" status --porcelain -- packages lab/experiments/EXP-DX1/act11 lab/experiments/EXP-DX1/actv-lazy \
  lab/experiments/EXP-DX1/notify1 lab/bench/lib > "$out/dirty"
cp -R "$repo/packages/datomic/gateway/src/." "$out/src/"
(cd "$out/src" && find . -type f -name '*.clj' | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256 | cut -c1-64) > "$out/gateway-source-sha"
cp "$repo/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
cp "$x/act11/serve.clj" "$out/serve.clj"
image=${DX_ACT11_RUNTIME_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
port=${DX_ACT11_PORT:-18976}
[[ $image =~ ^sha256:[a-f0-9]{64}$ ]] || { echo "run.sh: DX_ACT11_RUNTIME_ID must be an image ID" >&2; exit 2; }
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "run.sh: image $image not present" >&2; exit 2; }
env=(-e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' -e TRIPLEX_ERASURE_DIRECTORY=/out/authority
     -e TRIPLEX_ERASURE_SHRED_GRACE_MS=0)
client=(DATOMIC_URL="http://127.0.0.1:$port")
# Every TX2_ variable of this shell is emptied for the client (the driver checks it), so no option leaks in.
for kv in $(env | grep -E '^TX2_' | cut -d= -f1); do client+=("$kv="); done
# ACT11_CLIENT_ENV: client-side settings a measuring driver runs under (act11/price.ts: the Publish line's two switches),
# set after the emptying above; notices.ts and storm.ts refuse any.
for kv in ${ACT11_CLIENT_ENV:-}; do client+=("$kv"); done
if [[ $rule == account ]]; then env+=(-e TX2_REMOVAL_PER_ACCOUNT=1); fi
name="tx2-dxact11-$$-$rule"
cleanup() {
  touch "$out/run.out/stop"
  docker logs "$name" > "$out/gateway.log" 2>&1 || true
  docker rm -f "$name" > /dev/null 2>&1 || true
  # Throwaway test keys of an in-memory database: keep the listing, never the key bytes.
  if [[ -d $out/run.out/authority ]]; then
    (cd "$out/run.out/authority" && find . -type f | LC_ALL=C sort) > "$out/authority-files-at-end"
    rm -rf "$out/run.out/authority"
  fi
  rm -rf "$out/src"
}
trap cleanup EXIT
started=$(date +%s)
docker run -d --pull never --name "$name" --memory 3g --cpus 2 -p "127.0.0.1:$port:8080" -v "$out/run.out:/out" \
  -v "$out/src:/opt/gateway/src:ro" -v "$out/codec-spec.json:/opt/spec/codec-spec.json:ro" \
  -v "$out/serve.clj:/opt/serve.clj:ro" "${env[@]}" --entrypoint /bin/bash "$image" -c \
  'cd /opt/datomic && exec java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/serve.clj' > "$out/container" || exit 1
docker inspect --format '{{.Image}}' "$name" > "$out/image-ran"
[[ $(cat "$out/image-ran") == "$image" ]] || { echo "run.sh: the container ran $(cat "$out/image-ran"), not $image" >&2; exit 3; }
for i in $(seq 1 240); do
  [[ $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health") == 200 ]] && break
  sleep 1
done
[[ $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health") == 200 ]] || { echo "run.sh: gateway did not start" >&2; exit 4; }
cd "$repo"
env "${client[@]}" ACT11_RULE="$rule" node --no-warnings --experimental-transform-types \
  "lab/experiments/EXP-DX1/act11/${ACT11_DRIVER:-notices.ts}" "$out" "$out/run.out" > "$out/driver.log" 2>&1
status=$?
echo "$(( $(date +%s) - started ))" > "$out/seconds"
grep -E '^(ACT11|OFFSEQ)' "$out/driver.log" | cut -c1-3000 | tail -60
exit "$status"
