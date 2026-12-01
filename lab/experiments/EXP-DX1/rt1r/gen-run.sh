#!/usr/bin/env bash
# [DX-RT1 review] The reviewer's SDK generator (rt1r/sdkgen.ts, bundled with esbuild) through the product path against
# a real HTTP gateway on in-memory storage, inside one container per writer setting, with a tree's gateway sources
# mounted read-only (as rt1/run.sh). Every wire form, each in its own process because the SDK reads its fast paths at
# load: compact map (sealed; and plain protection with the fast row and body encoders), rows mode (also with the fast
# encoders), ordered frame
# (save-wire), fresh texts (fresh-texts), the import write class, and the protected-write envelope (a second gateway
# with a write key pair made inside the container and never written down). Sealed values use a random wrapping key.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/rt1r/gen-run.sh OUT TREE ["alloff server"]
# RT1R_GEN_SCALE (default 1) multiplies every mode's row target (compact 30000, compact-fast 10000, rows 20000,
# ordered 20000, fresh 20000, import 10000, envelope 10000); RT1R_GEN_ROWS, when set, is every mode's target (a smoke run).
# Exit 0 only when every mode exits 0.
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; wanted=${3:-alloff server}
[[ $out == /Users/* && ! -e $out ]] || { echo "gen-run.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "gen-run.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "RT1R_GEN_RUN image $image tree-head $(git -C "$tree" rev-parse HEAD) tests-head $(git -C "$here" rev-parse HEAD)" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway > "$out/tree-dirty"
(cd "$repo" && node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild lab/experiments/EXP-DX1/rt1r/sdkgen.ts --bundle --platform=node \
  --format=esm --log-level=warning "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" \
  --outfile="$out/sdkgen.mjs") || exit 2
card="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
k=${RT1R_GEN_SCALE:-1}
rows() { if [[ -n ${RT1R_GEN_ROWS:-} ]]; then echo "$RT1R_GEN_ROWS"; else echo $(($1 * k)); fi; }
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
run() { local name=\$1 port=\$2 rows=\$3 seed=\$4 mode=\$5 prot=\$6 paths=\$7
  mkdir -p "/out/work/\$name"
  TRIPLEX_DATOMIC_FAST_PATHS=\$paths timeout 1500 node /out/sdkgen.mjs "http://127.0.0.1:\$port" "/out/work/\$name" "\$rows" "\$seed" "\$mode" "\$prot" > "/out/work/\$name/out.log" 2>&1
  local s=\$?; [[ \$s == 0 ]] || status=1
  echo "RT1R_GEN_MODE \$name exit \$s \$(grep -h '^RT1R_GEN_DONE' "/out/work/\$name/out.log" | cut -c1-2500)"
}
g=\$(gateway 18091); healthy 18091 || { echo "RT1R_GEN gateway never healthy"; exit 1; }
run compact 18091 $(rows 30000) 11 compact sealed ""
run compact-fast 18091 $(rows 10000) 12 compact plain "row,body"
run rows 18091 $(rows 20000) 13 rows sealed ""
run rows-fast 18091 $(rows 10000) 18 rows plain "row,body"
run ordered 18091 $(rows 20000) 14 ordered sealed "save-wire"
run fresh 18091 $(rows 20000) 15 fresh sealed "fresh-texts"
run import 18091 $(rows 10000) 16 import plain ""
kill \$g; wait \$g 2>/dev/null
keys=\$(node -e "const k=require('node:crypto').generateKeyPairSync('rsa',{modulusLength:2048});console.log(k.privateKey.export({type:'pkcs8',format:'der'}).toString('base64'));console.log(Buffer.from(k.publicKey.export({type:'spki',format:'pem'})).toString('base64'))")
export TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY=\$(echo "\$keys" | sed -n 1p)
g=\$(gateway 18092); healthy 18092 || { echo "RT1R_GEN envelope gateway never healthy"; exit 1; }
unset TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY
export TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY="\$(echo "\$keys" | sed -n 2p | base64 -d)"
run envelope 18092 $(rows 10000) 17 compact sealed ""
kill \$g; wait \$g 2>/dev/null
echo "RT1R_GEN_EXIT \$status"
exit \$status
INSIDE
status=0
for entry in $wanted; do
  case $entry in alloff) line="" ;; server) line=$card ;; group) line="TX2_GROUP_COMMIT=1" ;; *) echo "setting $entry?" >&2; exit 2 ;; esac
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  mkdir -p "$out/$entry"
  cp "$out/sdkgen.mjs" "$out/inside.sh" "$out/$entry/"
  docker run --rm --name "tx2-dxrt1r-gen-$$-$entry" --label dx-rt1r=gen --pull never --memory 3500m ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/tree/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/tree/codec-spec.json:ro" \
    -v "$out/$entry:/out" --entrypoint /bin/bash "$image" /out/inside.sh > "$out/$entry.log" 2>&1 || status=1
  echo "$entry: $(grep -E '^RT1R_GEN_(MODE|EXIT)' "$out/$entry.log" | sed -E 's/"firstRequests":\[[^]]*\],//' | cut -c1-900)"
done
echo "RT1R_GEN_RUN_EXIT $status"
exit "$status"
