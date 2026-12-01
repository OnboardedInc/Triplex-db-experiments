#!/usr/bin/env bash
# [DX-ERA10R] era10/review/review10.clj on two gateway sources (ONE_REF, HEAD_REF), one JVM per setting and source,
# in-memory Datomic, TX2_REMOVAL_PER_ACCOUNT=1, the PostgreSQL removal authority and key store (a postgres container by
# image ID on a network of its own, data on a tmpfs, a random password and wrapping key, never written). Settings
# (SETTINGS="..." picks): subject-off subject-on general-off general-on (writer, group commit), wide (the one-owner
# writer with TX2_SUBJECT_WIDE=1, which takes first writes), packed (the small-row
# writer, TX2_SMALL_ROWS=1, general writer) and slim (compressed rows, TX2_SLIM_ROWS=1, general writer); packed and slim
# run the encoding cases only. REVIEW10_CASES picks cases everywhere. The image is the review's own (ERA10R_IMAGE_ID,
# required), each side's source mounted over it. Pass mark: every JVM prints ERA10R_SUMMARY, the head shows 0
# violations, and the script exits 0 only then (the one branch's violations are printed, not failed: it carries the
# faults). One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA10R-review -- \
#     bash lab/experiments/EXP-DX1/era10/review/review10.sh NEW_ABSOLUTE_DIR ONE_REF HEAD_REF
set -uo pipefail
out=${1:?absolute new output directory}; one=${2:?one ref}; head=${3:?head ref}
[[ $out == /* && ! -e $out ]] || { echo "review10.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../../.." && pwd); x=$repo/lab/experiments/EXP-DX1
image=${ERA10R_IMAGE_ID:?the review image ID}
pgimage=${DX_ERA3_PG_ID:-sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32}
for i in "$image" "$pgimage"; do
  [[ $(docker image inspect --format '{{.Id}}' "$i") == "$i" ]] || { echo "review10.sh: image $i not present" >&2; exit 2; }
done
settings=${SETTINGS:-subject-off subject-on wide general-off general-on packed slim}
mkdir -p "$out"
{ echo "one $(git -C "$repo" rev-parse "$one")"; echo "head $(git -C "$repo" rev-parse "$head")"; echo "tests $(git -C "$repo" rev-parse HEAD)"; echo "settings $settings"; echo "image $image"; } > "$out/refs"
tag=tx2-dxera10r-$$
cleanup() { docker rm -f "$tag-pg" > /dev/null 2>&1; docker network rm "$tag-net" > /dev/null 2>&1; rm -rf "$out/tree-one" "$out/tree-head"; }
trap cleanup EXIT
password=$(openssl rand -hex 16)
TRIPLEX_ERASURE_WRAPPING_KEY=$(openssl rand -base64 32)
TRIPLEX_ERASURE_JDBC="jdbc:postgresql://$tag-pg:5432/postgres?user=postgres&password=$password"
POSTGRES_PASSWORD=$password
export TRIPLEX_ERASURE_WRAPPING_KEY TRIPLEX_ERASURE_JDBC POSTGRES_PASSWORD
docker network create --label tx2.holder=DX-ERA10R "$tag-net" > /dev/null || exit 1
docker run -d --pull never --label tx2.holder=DX-ERA10R --name "$tag-pg" --network "$tag-net" -e POSTGRES_PASSWORD --memory 1g \
  --tmpfs /var/lib/postgresql/data:rw,size=512m "$pgimage" -c fsync=off -c full_page_writes=off > /dev/null || exit 1
for i in $(seq 1 60); do docker exec "$tag-pg" pg_isready -U postgres > /dev/null 2>&1 && break; sleep 1; done; sleep 2
docker inspect --format '{{.Image}}' "$tag-pg" > "$out/pg-image-ran"
for side in one head; do
  ref=$([[ $side == one ]] && echo "$one" || echo "$head"); mkdir -p "$out/tree-$side"
  git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tree-$side"
done
status=0
for s in $settings; do
  env=(-e TX2_PREDECESSOR_LOOKUP=1 -e TRIPLEX_TRACE_LEVEL=off -e TX2_REMOVAL_PER_ACCOUNT=1 -e "ERA10R_SETTING=$s"
       -e TX2_PROTECTION_UNSEALED_FOR_TESTS=1 -e TRIPLEX_ERASURE_JDBC -e TRIPLEX_ERASURE_WRAPPING_KEY)
  cases=${REVIEW10_CASES:-}
  case $s in
    subject-off) env+=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 -e TX2_GROUP_COMMIT=0) ;;
    subject-on) env+=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 -e TX2_GROUP_COMMIT=1) ;;
    wide) env+=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 -e TX2_SUBJECT_WIDE=1 -e TX2_GROUP_COMMIT=0) ;;
    general-off) env+=(-e TX2_SUBJECT_SAVE=0 -e TX2_GROUP_COMMIT=0) ;;
    general-on) env+=(-e TX2_SUBJECT_SAVE=0 -e TX2_GROUP_COMMIT=1) ;;
    packed) env+=(-e TX2_SUBJECT_SAVE=0 -e TX2_GROUP_COMMIT=0 -e TX2_SMALL_ROWS=1); cases=${cases:-f2-enc-pure f2-enc-db} ;;
    slim) env+=(-e TX2_SUBJECT_SAVE=0 -e TX2_GROUP_COMMIT=0 -e TX2_SLIM_ROWS=1); cases=${cases:-f2-enc-db} ;;
    *) echo "review10.sh: unknown setting $s" >&2; exit 2 ;;
  esac
  [[ -n $cases ]] && env+=(-e "REVIEW10_CASES=$cases")
  for side in one head; do
    echo "== $s $side $(date '+%H:%M:%S')"
    docker run --rm --name "$tag-$side-$s" --label tx2.holder=DX-ERA10R --pull never --memory 1500m --network "$tag-net" "${env[@]}" \
      -v "$out/tree-$side/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$out/tree-$side/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
      -v "$x/wfix1/regression.clj:/lab/regression.clj:ro" -v "$x/era10/review/review10.clj:/era10r/review10.clj:ro" \
      --entrypoint /bin/bash "$image" -c \
      'cd /opt/datomic && java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "/opt/gateway/src:$(bin/classpath)" clojure.main -e "(load-file \"/lab/regression.clj\") (load-file \"/era10r/review10.clj\")" 2>&1' > "$out/$side-$s.log"
    summary=$(grep -h '^ERA10R_SUMMARY' "$out/$side-$s.log")
    echo "${summary:-review10.sh: $side $s printed no summary}"
    [[ -n $summary ]] || status=1
    [[ $side == head && -n $summary && $summary != *'"violations":0}'* ]] && status=1
  done
done
echo "REVIEW10_EXIT $status"
exit $status
