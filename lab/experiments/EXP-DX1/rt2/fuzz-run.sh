#!/usr/bin/env bash
# [DX-RT2 second pass] The journal rule's SDK fuzz (rt2/journalfuzz.ts, bundled with esbuild): the product path against a
# real HTTP gateway on in-memory storage, one container per writer setting, a tree's gateway sources mounted read-only
# (as rt1r/gen-run.sh, from which this is adapted). Modes: the compact map, rows mode, the ordered frame, each under the
# server's and the client's record clock; fresh texts (server clock). Exit 0 only when every mode exits 0.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/rt2/fuzz-run.sh OUT TREE ["alloff server group"]
# RT2_FUZZ_ROWS (default 8000) is every mode's new-row target. RT2_NESTED (default 1, third pass): about 60% of the
# saves outside fresh mode are one withTransaction around two or three Triples.transact calls and SPI inserts.
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; wanted=${3:-alloff server}
[[ $out == /Users/* && ! -e $out ]] || { echo "gen-run.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "gen-run.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "RT2_FUZZ_RUN image $image tree-head $(git -C "$tree" rev-parse HEAD) tests-head $(git -C "$here" rev-parse HEAD)" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway > "$out/tree-dirty"
(cd "$repo" && node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild lab/experiments/EXP-DX1/rt2/journalfuzz.ts --bundle --platform=node \
  --format=esm --log-level=warning "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" \
  --outfile="$out/journalfuzz.mjs") || exit 2
card="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
n=${RT2_FUZZ_ROWS:-8000}
# The script that runs inside the container (no shell wrapper on the host side: it is a file the container's bash runs).
cat > "$out/inside.sh" <<INSIDE
set -uo pipefail
cd /opt/datomic
mkdir -p /tmp/erasure /out/work
export DATOMIC_URI_TEMPLATE='datomic:mem://{db}' TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure TRIPLEX_TRACE_LEVEL=off
export TRIPLEX_ERASURE_WRAPPING_KEY=\$(head -c 32 /dev/urandom | base64)
cp=\$(bin/classpath)
gateway() { java -Xmx2200m -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/tree/codec-spec.json -cp "/opt/tree/src:\$cp" clojure.main -m triplex.gateway.main "\$1" >> "/out/work/gw-\$1.log" 2>&1 & echo \$!; }
healthy() { for ((i=0; i<480; i++)); do node -e "fetch('http://127.0.0.1:\$1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && return 0; sleep .5; done; return 1; }
status=0
run() { local name=\$1 port=\$2 rows=\$3 seed=\$4 mode=\$5 prot=\$6 paths=\$7 clock=\$8
  mkdir -p "/out/work/\$name"
  RT2_NESTED=${RT2_NESTED:-1} RT2_CLOCK=\$clock TRIPLEX_DATOMIC_FAST_PATHS=\$paths timeout 1500 node /out/journalfuzz.mjs "http://127.0.0.1:\$port" "/out/work/\$name" "\$rows" "\$seed" "\$mode" "\$prot" > "/out/work/\$name/out.log" 2>&1
  local s=\$?; [[ \$s == 0 ]] || status=1
  echo "RT2_FUZZ_MODE \$name exit \$s \$(grep -h '^RT2_FUZZ_DONE' "/out/work/\$name/out.log" | cut -c1-2500)"
}
g=\$(gateway 18091); healthy 18091 || { echo "RT2_FUZZ gateway never healthy"; exit 1; }
run compact-server 18091 $n 21 compact sealed "" server
run compact-client 18091 $n 22 compact sealed "" client
run rows-server 18091 $n 23 rows plain "row,body" server
run rows-client 18091 $n 24 rows sealed "" client
run ordered-server 18091 $n 25 ordered sealed "save-wire" server
run ordered-client 18091 $n 26 ordered sealed "save-wire" client
run fresh-server 18091 $n 27 fresh sealed "fresh-texts" server
kill \$g; wait \$g 2>/dev/null
echo "RT2_FUZZ_EXIT \$status"
exit \$status
INSIDE
status=0
for entry in $wanted; do
  case $entry in alloff) line="" ;; server) line=$card ;; group) line="TX2_GROUP_COMMIT=1" ;; *) echo "setting $entry?" >&2; exit 2 ;; esac
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  mkdir -p "$out/$entry"
  cp "$out/journalfuzz.mjs" "$out/inside.sh" "$out/$entry/"
  docker run --rm --name "tx2-dxrt2-fuzz-$$-$entry" --label dx-rt2=fuzz --pull never --memory 3500m ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/tree/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/tree/codec-spec.json:ro" \
    -v "$out/$entry:/out" --entrypoint /bin/bash "$image" /out/inside.sh > "$out/$entry.log" 2>&1 || status=1
  echo "$entry: $(grep -E '^RT2_FUZZ_(MODE|EXIT)' "$out/$entry.log" | sed -E 's/"firstRequests":\[[^]]*\],//' | cut -c1-900)"
done
echo "RT2_FUZZ_RUN_EXIT $status"
exit "$status"
