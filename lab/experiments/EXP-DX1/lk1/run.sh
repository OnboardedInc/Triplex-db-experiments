#!/usr/bin/env bash
# [DX-LK1] In-process probes of the database-wide lock on protected saves (lk1/probe.clj), one JVM per writer setting,
# on the file or the PostgreSQL removal authority. One ordinary heavy token per call:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LK1 -- \
#     bash lab/experiments/EXP-DX1/lk1/run.sh NEW_ABSOLUTE_DIR REF file|pg "SETTINGS" 'FORM' [ENV=VALUE ...]
# REF: `worktree` (this checkout's gateway sources and S5 harness) or a commit (that commit's gateway sources and its own
# wfix1, w2 and s5 harness files; probe.clj always from this checkout). The sources are mounted read-only on the shared
# runtime image by ID, as n1-keys/run.sh and b2r/run.sh do; no transactor or storage stack is started (in-memory
# Datomic). SETTINGS: any of server general grouped group. FORM: (lk1-probe/table-main), (lk1-probe/cost-main) or
# (lk1-probe/race-main). The PostgreSQL authority is one postgres container (image by ID) on a network of its own, data
# on a tmpfs, fsync off (the lock's round trips are real; its durability is not measured), a throwaway password and
# wrapping key never written to disk. Every container is named tx2-dxlk1-* and labelled tx2.holder=DX-LK1.
set -uo pipefail
out=${1:?absolute new output directory}; ref=${2:?worktree or a commit}; authority=${3:?file or pg}
wanted=${4:?settings}; form=${5:?form to evaluate}; shift 5
[[ $out == /* && ! -e $out ]] || { echo "run.sh: give a new absolute output directory" >&2; exit 2; }
[[ $authority == file || $authority == pg ]] || { echo "run.sh: authority is file or pg" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
mkdir -p "$out/src" "$out/lab"
harness=(wfix1/regression.clj w2/wide_gate.clj s5/fuzz.clj)
if [[ $ref == worktree ]]; then
  git -C "$repo" rev-parse HEAD > "$out/source"
  git -C "$repo" status --porcelain -- packages/datomic/gateway > "$out/dirty"
  cp -R "$repo/packages/datomic/gateway/src/." "$out/src/"; cp "$repo/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
  for f in "${harness[@]}"; do cp "$x/$f" "$out/lab/"; done
else
  git -C "$repo" rev-parse "$ref" > "$out/source"
  mkdir -p "$out/tmp"
  git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json \
    $(for f in "${harness[@]}"; do echo "lab/experiments/EXP-DX1/$f"; done) | tar -x -C "$out/tmp"
  cp -R "$out/tmp/packages/datomic/gateway/src/." "$out/src/"; cp "$out/tmp/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
  for f in "${harness[@]}"; do cp "$out/tmp/lab/experiments/EXP-DX1/$f" "$out/lab/"; done
  rm -rf "$out/tmp"
fi
cp "$x/lk1/probe.clj" "$out/lab/"
image=${DX_LK1_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
pgimage=${DX_LK1_PG_ID:-sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "run.sh: image $image not present" >&2; exit 2; }
echo "$image" > "$out/image"
label=(--label "tx2.holder=DX-LK1")
tag=tx2-dxlk1-$$-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')
net=; pg=
cleanup() {
  [[ -n $pg ]] && docker rm -f "$pg" > /dev/null 2>&1
  [[ -n $net ]] && docker network rm "$net" > /dev/null 2>&1
  rm -rf "$out/src"
}
trap cleanup EXIT
common=(-e TRIPLEX_ERASURE_DIRECTORY=/tmp/lk1-authority -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}'
        -e TRIPLEX_ERASURE_SHRED_GRACE_MS=0 -e TRIPLEX_TRACE_LEVEL=off -e TX2_PREDECESSOR_LOOKUP=1
        -e TX2_LEAN_NATIVE_QUERY=1 -e TX2_LEAN_NATIVE_LOG=1 -e "LK1_AUTHORITY=$authority")
for kv in "$@"; do common+=(-e "$kv"); done
netargs=()
if [[ $authority == pg ]]; then
  [[ $(docker image inspect --format '{{.Id}}' "$pgimage") == "$pgimage" ]] || { echo "run.sh: image $pgimage not present" >&2; exit 2; }
  net=$tag-net; pg=$tag-pg; password=$(openssl rand -hex 16)
  docker network create "${label[@]}" "$net" > /dev/null || exit 1
  docker run -d --pull never "${label[@]}" --name "$pg" --network "$net" -e "POSTGRES_PASSWORD=$password" --memory 1g \
    --tmpfs /var/lib/postgresql/data:rw,size=512m "$pgimage" -c fsync=off -c full_page_writes=off -c max_connections=200 > /dev/null || exit 1
  docker inspect --format '{{.Image}}' "$pg" > "$out/pg-image-ran"
  for i in $(seq 1 60); do docker exec "$pg" pg_isready -U postgres > /dev/null 2>&1 && break; sleep 1; done
  sleep 2
  common+=(-e "TRIPLEX_ERASURE_JDBC=jdbc:postgresql://$pg:5432/postgres?user=postgres&password=$password"
           -e "TRIPLEX_ERASURE_WRAPPING_KEY=$(openssl rand -base64 32)")
  netargs=(--network "$net")
fi
server="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0"
grouped="TX2_SUBJECT_SAVE=0 TX2_GROUP_COMMIT=1 TX2_GROUP_STAGE_CLOCK=1 TX2_GROUP_FAST_REPLY=1 TX2_GROUP_REUSE_PREPARED=1 TX2_LIVE_PRIORITY=1 TX2_GROUP_MAX_MEMBERS=32 TX2_SMALL_ROWS=1 TX2_SAVE_LEDGER=1"
settings=(
  "server:$server"
  "general:TX2_SUBJECT_SAVE=0 TX2_GROUP_COMMIT=0"
  "grouped:$grouped"
  "group:${server/TX2_GROUP_COMMIT=0/TX2_GROUP_COMMIT=1} TX2_GROUP_STAGE_CLOCK=1"
)
printf '(load-file "/lab/regression.clj") (load-file "/lab/wide_gate.clj") (load-file "/lab/fuzz.clj") (load-file "/lab/probe.clj") %s\n' "$form" > "$out/run.clj"
status=0
for entry in $wanted; do
  line=
  for s in "${settings[@]}"; do [[ ${s%%:*} == "$entry" ]] && line=${s#*:}; done
  [[ -n $line ]] || { echo "unknown setting $entry" >&2; exit 2; }
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  name=$tag-$entry
  echo "$(date '+%F %T %Z') start $name $authority $(cut -c1-12 "$out/source") [$*]" >> "$out/runs.log"
  docker run --rm --pull never "${label[@]}" --name "$name" ${netargs[@]+"${netargs[@]}"} --memory 3g --cpus 2 \
    --tmpfs /tmp/lk1-authority:rw,size=256m \
    -v "$out/src:/opt/gateway/src:ro" -v "$out/codec-spec.json:/opt/spec/codec-spec.json:ro" \
    -v "$out/lab:/lab:ro" -v "$out/run.clj:/opt/run.clj:ro" "${common[@]}" "${envs[@]}" --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
    > "$out/$entry.log" 2>&1 || status=1
  echo "$(date '+%F %T %Z') end $name status $status" >> "$out/runs.log"
  echo "$entry: $(grep -c '^DX-LK1_' "$out/$entry.log") result lines; $(grep -c -E 'Exception|Error' "$out/$entry.log") exception lines"
done
exit "$status"
