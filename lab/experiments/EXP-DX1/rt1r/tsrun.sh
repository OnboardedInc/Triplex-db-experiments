#!/usr/bin/env bash
# [DX-RT2 review 2] One lab TypeScript script (bundled with esbuild) through the product path against a real HTTP gateway
# on in-memory storage, in one container per writer setting, a tree's gateway sources mounted read-only (as
# rt1r/gen-run.sh). The script gets the gateway URL and its own work directory first, then ARGS.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/rt1r/tsrun.sh OUT TREE SCRIPT.ts "alloff server group" [ARGS...]
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; script=${3:?script under rt1r/}; wanted=${4:-alloff}
shift 4; args=("$@")
[[ $out == /Users/* && ! -e $out ]] || { echo "tsrun.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "tsrun.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "RT2R2_TSRUN $script image $image tests-head $(git -C "$here" rev-parse HEAD) args ${args[*]:-}" | tee "$out/image"
(cd "$repo" && node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild "lab/experiments/EXP-DX1/rt1r/$script" --bundle --platform=node \
  --format=esm --log-level=warning "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" \
  --outfile="$out/script.mjs") || exit 2
card="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
printf '%s\n' "${args[@]:-}" > "$out/args"
# The script that runs inside the container (a file the container's bash runs; no shell wrapper on the host side).
cat > "$out/inside.sh" <<'INSIDE'
set -uo pipefail
cd /opt/datomic
mkdir -p /tmp/erasure /out/work
export DATOMIC_URI_TEMPLATE='datomic:mem://{db}' TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure TRIPLEX_TRACE_LEVEL=off
export TRIPLEX_ERASURE_WRAPPING_KEY=$(head -c 32 /dev/urandom | base64)
cp=$(bin/classpath)
java -Xmx2200m -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/tree/codec-spec.json -cp "/opt/tree/src:$cp" clojure.main -m triplex.gateway.main 18091 >> /out/work/gw-18091.log 2>&1 &
g=$!
for ((i=0; i<480; i++)); do node -e "fetch('http://127.0.0.1:18091/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && break; sleep .5; done
mapfile -t args < /out/args
timeout 1500 node /out/script.mjs http://127.0.0.1:18091 /out/work "${args[@]}" > /out/work/out.log 2>&1
s=$?
kill $g; wait $g 2>/dev/null
echo "RT2R2_TSRUN_EXIT $s"
exit $s
INSIDE
status=0
for entry in $wanted; do
  case $entry in alloff) line="" ;; server) line=$card ;; group) line="TX2_GROUP_COMMIT=1" ;; *) echo "setting $entry?" >&2; exit 2 ;; esac
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  mkdir -p "$out/$entry"
  cp "$out/script.mjs" "$out/inside.sh" "$out/args" "$out/$entry/"
  docker run --rm --name "tx2-dxrt2r2-ts-$$-$entry" --label dx-rt2r2=ts --pull never --memory 3000m ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/tree/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/tree/codec-spec.json:ro" \
    -v "$out/$entry:/out" --entrypoint /bin/bash "$image" /out/inside.sh > "$out/$entry.log" 2>&1 || status=1
  echo "$entry: $(tail -1 "$out/$entry.log") $(grep -c . "$out/$entry/work/out.log") lines"
done
echo "RT2R2_TSRUN_RUN_EXIT $status"
exit "$status"
