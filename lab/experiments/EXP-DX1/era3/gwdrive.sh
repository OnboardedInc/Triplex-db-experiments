#!/usr/bin/env bash
# [DX-ERA3 ninth review, part B] One gateway served over HTTP from REF's source (in-memory Datomic, the file removal
# authority unless the environment says otherwise), started through ENTRY, and one TypeScript driver against it:
#   ENTRY=serve  era3/gwcount.clj (main/-main, so serve!: the key-shred and completion worker and the start check)
#   ENTRY=fleet  failover option B's fleet gateway (triplex.gateway.ha-observer with HA1_FLEET_HTTP=1: jetty only)
#   ENTRY=main   main/-main itself, nothing preloaded (what a gateway loads at start on its own; no call counts)
# One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA3-drive -- \
#     bash lab/experiments/EXP-DX1/era3/gwdrive.sh NEW_ABSOLUTE_DIR REF ENTRY "ENV ..." DRIVER.ts [DRIVER ARGS...]
# The driver gets the gateway URL and OUT as its first two arguments; the gateway's log is OUT/gateway.log and the
# authority.s file names are listed into OUT/authority.txt at the end (the files stay in the container).
set -uo pipefail
out=${1:?absolute new output directory}; ref=${2:?ref}; entry=${3:?serve or fleet}; extra=${4:-}; driver=${5:?driver}; shift 5
[[ $out == /* && ! -e $out ]] || { echo "gwdrive.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "gwdrive.sh: image $image not present" >&2; exit 2; }
port=${GWDRIVE_PORT:-19473}
if lsof -nP -iTCP:"$port" -sTCP:LISTEN > /dev/null 2>&1; then echo "port $port is in use" >&2; exit 2; fi
mkdir -p "$out/tmp" "$out/src" "$out/run"
git -C "$repo" rev-parse "$ref" > "$out/ref"
git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tmp"
cp -R "$out/tmp/packages/datomic/gateway/src/." "$out/src/"; cp "$out/tmp/packages/datomic/src/codec-spec.json" "$out/run/codec-spec.json"; rm -rf "$out/tmp"
cp "$x/era3/gwcount.clj" "$out/run/gwcount.clj"
printf '%s\n' '(require (quote triplex.gateway.ha-observer)) (triplex.gateway.ha-observer/-main)' > "$out/run/fleet.clj"
start=/opt/run/gwcount.clj; envs=(-e TRIPLEX_ERASURE_DIRECTORY=/tmp/era3-authority)
[[ $entry == fleet ]] && { start=/opt/run/fleet.clj; envs+=(-e HA1_FLEET_HTTP=1); }
printf '%s\n' '(require (quote triplex.gateway.main)) (triplex.gateway.main/-main)' > "$out/run/main.clj"
[[ $entry == main ]] && start=/opt/run/main.clj
for kv in $extra; do envs+=(-e "$kv"); done
name="tx2-dxera3-drive-$$"
cleanup() { docker logs "$name" > "$out/gateway.log" 2>&1; docker rm -f "$name" > /dev/null 2>&1; rm -rf "$out/src"; }
trap cleanup EXIT
docker run -d --pull never --name "$name" --label tx2.holder=DX-ERA3 --memory 2g --cpus 2 -p "127.0.0.1:$port:8080" \
  -v "$out/src:/opt/gateway/src:ro" -v "$out/run:/opt/run:ro" -v "$out/run:/out" \
  -e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' \
  -e DF01_RECORDED_PAGE=/tmp/recorded-page.json "${envs[@]}" --entrypoint /bin/bash "$image" -c \
  "cd /opt/datomic && exec java -Xmx1g -Ddatomic.objectCacheMax=128m -Ddatomic.memoryIndexMax=128m -Dtriplex.codec.spec=/opt/run/codec-spec.json -cp \"\$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)\" clojure.main $start" > /dev/null || exit 1
up=0; for i in $(seq 1 120); do curl -fsS "http://127.0.0.1:$port/health" > /dev/null 2>&1 && { up=1; break; }
  [[ $(docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null) == true ]] || { echo "the gateway stopped before answering /health (exit $(docker inspect -f '{{.State.ExitCode}}' "$name" 2>/dev/null))"; break; }
  sleep 1; done
[[ $up == 1 ]] || { echo "gateway did not answer /health" >&2; exit 1; }
echo "gateway up ($entry, $extra) $(date)"
"$repo/node_modules/.bin/tsx" "$driver" "http://127.0.0.1:$port" "$out" "$@" > "$out/driver.log" 2>&1; status=$?
grep -E "^ERA3_" "$out/driver.log" | cut -c1-2000
docker exec "$name" sh -c 'find /tmp/era3-authority -type f 2>/dev/null | sort' > "$out/authority.txt" 2>&1
exit "$status"
