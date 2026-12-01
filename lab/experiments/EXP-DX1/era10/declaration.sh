#!/usr/bin/env bash
# [DX-ERA10, fix 2] era10/declaration.clj on two gateway sources (ONE_REF, HEAD_REF), one JVM per setting and source,
# in-memory Datomic, TX2_REMOVAL_PER_ACCOUNT=1, the PostgreSQL removal authority and key store (a postgres container by
# image ID on a network of its own, data on a tmpfs, a random password and wrapping key, never written). Settings
# (default all; SETTINGS="..." picks): <writer>-<group>: writer subject (TX2_SUBJECT_SAVE=1) or general
# (TX2_SUBJECT_SAVE=0); group commit off or on (TX2_GROUP_COMMIT). MEASURE=1 adds the history check's rate on the head
# (ERA10_SUBJECTS x ERA10_FACTS bulk-loaded, default 2000 x 40). Then era10/declaration_cmp.py, whose exit status is
# this script's. One ordinary heavy token (3 GB at most: postgres 1 GB, one JVM 1.5 GB at a time):
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA10-declaration -- \
#     bash lab/experiments/EXP-DX1/era10/declaration.sh NEW_ABSOLUTE_DIR ONE_REF HEAD_REF
set -uo pipefail
out=${1:?absolute new output directory}; one=${2:?one ref}; head=${3:?head ref}
[[ $out == /* && ! -e $out ]] || { echo "declaration.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd); x=$repo/lab/experiments/EXP-DX1
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
pgimage=${DX_ERA3_PG_ID:-sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32}
for i in "$image" "$pgimage"; do
  [[ $(docker image inspect --format '{{.Id}}' "$i") == "$i" ]] || { echo "declaration.sh: image $i not present" >&2; exit 2; }
done
settings=${SETTINGS:-subject-off subject-on general-off general-on}
mkdir -p "$out"
{ echo "one $(git -C "$repo" rev-parse "$one")"; echo "head $(git -C "$repo" rev-parse "$head")"; echo "tests $(git -C "$repo" rev-parse HEAD)"; echo "settings $settings"; } > "$out/refs"
tag=tx2-dxera10-decl-$$
cleanup() { docker rm -f "$tag-pg" > /dev/null 2>&1; docker network rm "$tag-net" > /dev/null 2>&1; rm -rf "$out/tree-one" "$out/tree-head"; }
trap cleanup EXIT
password=$(openssl rand -hex 16)
TRIPLEX_ERASURE_WRAPPING_KEY=$(openssl rand -base64 32)
TRIPLEX_ERASURE_JDBC="jdbc:postgresql://$tag-pg:5432/postgres?user=postgres&password=$password"
POSTGRES_PASSWORD=$password
export TRIPLEX_ERASURE_WRAPPING_KEY TRIPLEX_ERASURE_JDBC POSTGRES_PASSWORD
docker network create --label tx2.holder=DX-ERA10 "$tag-net" > /dev/null || exit 1
docker run -d --pull never --label tx2.holder=DX-ERA10 --name "$tag-pg" --network "$tag-net" -e POSTGRES_PASSWORD --memory 1g \
  --tmpfs /var/lib/postgresql/data:rw,size=512m "$pgimage" -c fsync=off -c full_page_writes=off > /dev/null || exit 1
for i in $(seq 1 60); do docker exec "$tag-pg" pg_isready -U postgres > /dev/null 2>&1 && break; sleep 1; done; sleep 2
docker inspect --format '{{.Image}}' "$tag-pg" > "$out/pg-image-ran"
for side in one head; do
  ref=$([[ $side == one ]] && echo "$one" || echo "$head"); mkdir -p "$out/tree-$side"
  git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tree-$side"
done
for s in $settings; do
  writer=${s%%-*}; group=${s#*-}
  env=(-e TX2_PREDECESSOR_LOOKUP=1 -e TRIPLEX_TRACE_LEVEL=off -e TX2_REMOVAL_PER_ACCOUNT=1 -e "ERA10_SETTING=$s"
       -e TRIPLEX_ERASURE_JDBC -e TRIPLEX_ERASURE_WRAPPING_KEY -e "ERA10_MEASURE=${MEASURE:-0}"
       -e "ERA10_SUBJECTS=${ERA10_SUBJECTS:-2000}" -e "ERA10_FACTS=${ERA10_FACTS:-40}")
  case $writer in
    subject) env+=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1) ;;
    general) env+=(-e TX2_SUBJECT_SAVE=0) ;;
    *) echo "declaration.sh: unknown writer $writer" >&2; exit 2 ;;
  esac
  case $group in on) env+=(-e TX2_GROUP_COMMIT=1) ;; off) env+=(-e TX2_GROUP_COMMIT=0) ;; *) echo "declaration.sh: unknown group $group" >&2; exit 2 ;; esac
  for side in one head; do
    echo "== $s $side $(date '+%H:%M:%S')"
    docker run --rm --name "$tag-$side-$s" --label tx2.holder=DX-ERA10 --pull never --memory 1500m --network "$tag-net" "${env[@]}" \
      -v "$out/tree-$side/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$out/tree-$side/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
      -v "$x/wfix1/regression.clj:/lab/regression.clj:ro" -v "$x/era10/declaration.clj:/era10/declaration.clj:ro" \
      --entrypoint /bin/bash "$image" -c \
      'cd /opt/datomic && java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "/opt/gateway/src:$(bin/classpath)" clojure.main -e "(load-file \"/lab/regression.clj\") (load-file \"/era10/declaration.clj\")" 2>&1' > "$out/$side-$s.log"
    grep -h '^ERA10_DECL_SUMMARY\|^ERA10_MEASURE' "$out/$side-$s.log" | cut -c1-400 || echo "declaration.sh: $side $s printed no summary"
  done
done
python3 -I "$x/era10/declaration_cmp.py" "$out" $settings
