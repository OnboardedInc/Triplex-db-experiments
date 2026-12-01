#!/usr/bin/env bash
# [DX-LK2] The runs DX-LK1 did not make (lk2/probe2.clj), in process, in-memory Datomic, the FILE removal authority (no
# PostgreSQL container: one container of at most 3 GiB at a time). One ordinary heavy token per call:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LK2 -- \
#     bash lab/experiments/EXP-DX1/lk2/run.sh NEW_ABSOLUTE_DIR COMMIT "SETTINGS" [ENV=VALUE ...]
# COMMIT: the gateway sources and the wfix1, w2 and s5 harness of that commit (archived, mounted read-only on the shared
# runtime image by ID, as lk1/run.sh does); lk1/probe.clj and lk2/probe2.clj from this checkout. SETTINGS: any of
# server general grouped (lk1/run.sh's definitions). Every container is named tx2-dxlk2-*, labelled tx2.holder=DX-LK2,
# run with --rm.
set -uo pipefail
out=${1:?absolute new output directory}; ref=${2:?a commit}; wanted=${3:?settings}; shift 3
[[ $out == /* && ! -e $out ]] || { echo "run.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
mkdir -p "$out/src" "$out/lab" "$out/tmp"
harness=(wfix1/regression.clj w2/wide_gate.clj s5/fuzz.clj)
git -C "$repo" rev-parse "$ref" > "$out/source"
git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json \
  $(for f in "${harness[@]}"; do echo "lab/experiments/EXP-DX1/$f"; done) | tar -x -C "$out/tmp"
cp -R "$out/tmp/packages/datomic/gateway/src/." "$out/src/"; cp "$out/tmp/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
for f in "${harness[@]}"; do cp "$out/tmp/lab/experiments/EXP-DX1/$f" "$out/lab/"; done
rm -rf "$out/tmp"
cp "$x/lk1/probe.clj" "$x/lk2/probe2.clj" "$out/lab/"
image=${DX_LK2_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "run.sh: image $image not present" >&2; exit 2; }
echo "$image" > "$out/image"
tag=tx2-dxlk2-$$-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')
trap 'rm -rf "$out/src"' EXIT
common=(-e TRIPLEX_ERASURE_DIRECTORY=/tmp/lk2-authority -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}'
        -e TRIPLEX_ERASURE_SHRED_GRACE_MS=0 -e TRIPLEX_TRACE_LEVEL=off -e TX2_PREDECESSOR_LOOKUP=1
        -e TX2_LEAN_NATIVE_QUERY=1 -e TX2_LEAN_NATIVE_LOG=1 -e LK1_AUTHORITY=file)
for kv in "$@"; do common+=(-e "$kv"); done
server="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0"
grouped="TX2_SUBJECT_SAVE=0 TX2_GROUP_COMMIT=1 TX2_GROUP_STAGE_CLOCK=1 TX2_GROUP_FAST_REPLY=1 TX2_GROUP_REUSE_PREPARED=1 TX2_LIVE_PRIORITY=1 TX2_GROUP_MAX_MEMBERS=32 TX2_SMALL_ROWS=1 TX2_SAVE_LEDGER=1"
settings=("server:$server" "general:TX2_SUBJECT_SAVE=0 TX2_GROUP_COMMIT=0" "grouped:$grouped")
printf '(load-file "/lab/regression.clj") (load-file "/lab/wide_gate.clj") (load-file "/lab/fuzz.clj") (load-file "/lab/probe.clj") (load-file "/lab/probe2.clj") (lk2-probe/main)\n' > "$out/run.clj"
status=0
for entry in $wanted; do
  line=
  for s in "${settings[@]}"; do [[ ${s%%:*} == "$entry" ]] && line=${s#*:}; done
  [[ -n $line ]] || { echo "unknown setting $entry" >&2; exit 2; }
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  name=$tag-$entry
  echo "$(date '+%F %T %Z') start $name $(cut -c1-12 "$out/source") [$*]" >> "$out/runs.log"
  docker run --rm --pull never --label tx2.holder=DX-LK2 --name "$name" --network none --memory 3g --cpus 2 \
    --tmpfs /tmp/lk2-authority:rw,size=256m \
    -v "$out/src:/opt/gateway/src:ro" -v "$out/codec-spec.json:/opt/spec/codec-spec.json:ro" \
    -v "$out/lab:/lab:ro" -v "$out/run.clj:/opt/run.clj:ro" "${common[@]}" "${envs[@]}" --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
    > "$out/$entry.log" 2>&1 || status=1
  echo "$(date '+%F %T %Z') end $name status $status" >> "$out/runs.log"
  echo "$entry: $(grep -c '^DX-LK2_RACE' "$out/$entry.log") result lines; $(grep -c -E 'Exception|Error' "$out/$entry.log") exception lines"
done
exit "$status"
