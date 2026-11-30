#!/usr/bin/env bash
# [DX-RT1] The row-text gates in process, on the pinned lab runtime with a tree's gateway sources mounted read-only
# (as s5/rawtext6-run.sh): no image build, nothing written outside OUT.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/rt1/run.sh OUT TREE WHAT ["alloff server group"]
# WHAT: neighbours (rt1/neighbours.clj with the audit), fuzz (rt1/sdk-fuzz.ts bodies through rt1/fuzz.clj: RT1_FUZZ_ROWS
# rows per wire form, default 20000, plain and with TRIPLEX_DATOMIC_FAST_PATHS=row,fresh-texts,body), cost (rt1/cost.clj).
# Settings: alloff (no TX2_ variable), server (the card), group (TX2_GROUP_COMMIT=1). TREE: a checkout under /Users.
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; what=${3:?neighbours, fuzz or cost}; wanted=${4:-alloff server group}
[[ $out == /Users/* && ! -e $out ]] || { echo "run.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "run.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
lab=$(cd "$here/.." && pwd)
repo=$(cd "$lab/../../.." && pwd)
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "DX-RT1_RUN $what image $image tree-head $(git -C "$tree" rev-parse HEAD 2>/dev/null) tests-head $(git -C "$here" rev-parse HEAD)" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway > "$out/tree-dirty" 2>/dev/null
card="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
java="java -Xmx2g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/tree/codec-spec.json -cp \"/opt/tree/src:/exp/rt1:\$(bin/classpath)\""
loads="-i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj -i /exp/s5/fuzz.clj -i /exp/rt1/audit.clj"
case $what in
  neighbours) cmd="$java clojure.main $loads -i /exp/rt1/neighbours.clj -e '(rt1-neighbours/main)'" ;;
  cost) cmd="$java clojure.main $loads -i /exp/rt1/cost.clj -e '(rt1-cost/main)'" ;;
  fuzz)
    (cd "$repo" && node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild lab/experiments/EXP-DX1/rt1/sdk-fuzz.ts --bundle --platform=node \
      --format=esm --log-level=warning "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" \
      --outfile="$out/sdk-fuzz.mjs") || exit 2
    rows=${RT1_FUZZ_ROWS:-20000}
    cmd="s=0; for paths in '' 'row,fresh-texts,body'; do TRIPLEX_DATOMIC_FAST_PATHS=\$paths node /out/sdk-fuzz.mjs $rows \$((\${#paths} + 11)) | $java clojure.main -i /exp/rt1/fuzz.clj -e '(rt1-fuzz/-main)' || s=1; done; exit \$s" ;;
  *) echo "run.sh: $what?" >&2; exit 2 ;;
esac
status=0
for entry in $wanted; do
  case $entry in alloff) line="" ;; server) line=$card ;; group) line="TX2_GROUP_COMMIT=1" ;; *) echo "setting $entry?" >&2; exit 2 ;; esac
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  docker run --rm --name "tx2-dxrt1-$what-$$-$entry" --label dx-rt1=clj --pull never --memory 3g \
    -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/tree/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/tree/codec-spec.json:ro" \
    -v "$lab:/exp:ro" -v "$out:/out" --entrypoint /bin/bash "$image" -c "mkdir -p /tmp/erasure && cd /opt/datomic && $cmd" > "$out/$what-$entry.log" 2>&1 || status=1
  echo "$entry: $(grep -hE '^DX-RT1_(NEIGHBOURS|FUZZ|COST) ' "$out/$what-$entry.log" | cut -c1-600 | tr '\n' ' ')"
done
exit "$status"
