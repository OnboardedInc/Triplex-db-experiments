#!/usr/bin/env bash
# [DX-ACT12R] Runs act12/review1-routes.ts (REVIEW-1.md section 4) against this checkout's gateway on an in-memory
# Datomic: one container from a pinned runtime image (by ID), the file removal authority, shred grace 0; the client on
# the Mac, once plain and once with TRIPLEX_DATOMIC_FAST_PATHS=save-wire (MODES), each on its own new database.
# Adapted from act12/run.sh (the builder's), with a smaller container and the writer switch. One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ACT12R -- \
#     bash lab/experiments/EXP-DX1/act12/review1-run.sh NEW_ABSOLUTE_DIR wide|account general|subject [MODES]
# RULE: wide (database-wide removal rule) or account (TX2_REMOVAL_PER_ACCOUNT=1 on the gateway; the driver moves its
# database to the per-account rule before its first save). WRITER: general (no writer switch: the general writer takes
# every save) or subject (TX2_SUBJECT_SAVE=1 and TX2_SUBJECT_WIDE=1: the per-subject writer takes the saves it can).
# Every TX2_ variable is empty on the client. Exit 0 exactly when every mode's driver printed ACT12R_VERDICT PASS.
set -uo pipefail
out=${1:?absolute new output directory}; rule=${2:?wide or account}; writer=${3:?general or subject}
modes=${4:-plain save-wire}
[[ $out == /* && ! -e $out ]] || { echo "review1-run.sh: give a new absolute output directory" >&2; exit 2; }
[[ $rule == wide || $rule == account ]] || exit 2
[[ $writer == general || $writer == subject ]] || exit 2
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
mkdir -p "$out/src" "$out/run.out"
git -C "$repo" rev-parse HEAD > "$out/source"
git -C "$repo" status --porcelain -- packages > "$out/dirty"
cp -R "$repo/packages/datomic/gateway/src/." "$out/src/"
cp "$repo/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
cp "$x/act12/review1-serve.clj" "$out/serve.clj"
image=${DX_ACT12R_RUNTIME_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
port=${DX_ACT12R_PORT:-18978}
[[ $image =~ ^sha256:[a-f0-9]{64}$ ]] || { echo "review1-run.sh: DX_ACT12R_RUNTIME_ID must be an image ID" >&2; exit 2; }
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "review1-run.sh: image $image not present" >&2; exit 2; }
env=(-e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' -e TRIPLEX_ERASURE_DIRECTORY=/out/authority
     -e TRIPLEX_ERASURE_SHRED_GRACE_MS=0)
if [[ $rule == account ]]; then env+=(-e TX2_REMOVAL_PER_ACCOUNT=1); fi
if [[ $writer == subject ]]; then env+=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_WIDE=1); fi
client=(DATOMIC_URL="http://127.0.0.1:$port")
for kv in $(env | grep -E '^TX2_' | cut -d= -f1); do client+=("$kv="); done
name="tx2-dxact12r-$$-$rule-$writer"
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
docker run -d --pull never --name "$name" --memory 2g --cpus 2 -p "127.0.0.1:$port:8080" -v "$out/run.out:/out" \
  -v "$out/src:/opt/gateway/src:ro" -v "$out/codec-spec.json:/opt/spec/codec-spec.json:ro" \
  -v "$out/serve.clj:/opt/serve.clj:ro" "${env[@]}" --entrypoint /bin/bash "$image" -c \
  'cd /opt/datomic && exec java -Xmx1200m -Ddatomic.objectCacheMax=128m -Ddatomic.memoryIndexMax=128m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/serve.clj' > "$out/container" || exit 1
[[ $(docker inspect --format '{{.Image}}' "$name") == "$image" ]] || { echo "review1-run.sh: the container ran another image" >&2; exit 3; }
for i in $(seq 1 240); do
  [[ $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health") == 200 ]] && break
  sleep 1
done
[[ $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health") == 200 ]] || { echo "review1-run.sh: gateway did not start" >&2; exit 4; }
cd "$repo"
status=0
for mode in $modes; do
  mkdir -p "$out/$mode"
  fast=""; [[ $mode == save-wire ]] && fast=save-wire
  env "${client[@]}" ACT12R_RULE="$rule" ACT12R_WRITER="$writer" TRIPLEX_DATOMIC_FAST_PATHS="$fast" \
    node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/act12/review1-routes.ts "$out/$mode" \
    > "$out/$mode/driver.log" 2>&1
  s=$?
  echo "$rule $writer $mode exit $s"
  grep -E '^ACT12R_(SUMMARY|VERDICT)|^ACT12R (setup|setup-done|replica-before-removal|datalog)' "$out/$mode/driver.log" | cut -c1-2000
  [[ $s -eq 0 ]] || status=1
done
exit "$status"
