#!/usr/bin/env bash
# [DX-ERA7, the ninth review's V6] era7/transport.clj on two gateway sources (the one branch's ONE_REF and the head's
# HEAD_REF), one JVM per setting and source, in-memory Datomic, the protected transport required (a fresh RSA key pair,
# generated here and never written: the gateway's private key in its environment, the public key for the test's
# protected saves). Settings (default all; SETTINGS="..." picks):
#   <writer>-<store>-<per-account>: writer subject (TX2_SUBJECT_SAVE=1, the per-subject path), general
#   (TX2_SUBJECT_SAVE=0) or group (TX2_SUBJECT_SAVE=0, TX2_GROUP_COMMIT=1); store shared (the PostgreSQL authority and
#   key store: a postgres container by image ID on a network of its own, data on a tmpfs, a random password and
#   wrapping key) or file (the file authority, keys on the gateway's disk); per account off or on
#   (TX2_REMOVAL_PER_ACCOUNT=1, each protected database moved per account).
# Then era7/compare.py: every ERA7_PAIRED and ERA7_REPLIES line equal on both sources, every ERA7_PROBE equal except a
# plain save the one branch stored that the head refuses 400 ProtectedWriteRequired, the head's violations 0. One
# ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA7-transport -- \
#     bash lab/experiments/EXP-DX1/era7/transport.sh NEW_ABSOLUTE_DIR ONE_REF HEAD_REF
set -uo pipefail
out=${1:?absolute new output directory}; one=${2:?one ref}; head=${3:?head ref}
[[ $out == /* && ! -e $out ]] || { echo "transport.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd); x=$repo/lab/experiments/EXP-DX1
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
pgimage=${DX_ERA3_PG_ID:-sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32}
for i in "$image" "$pgimage"; do
  [[ $(docker image inspect --format '{{.Id}}' "$i") == "$i" ]] || { echo "transport.sh: image $i not present" >&2; exit 2; }
done
settings=${SETTINGS:-subject-shared-off subject-shared-on general-shared-off general-shared-on group-shared-off group-shared-on subject-file-off subject-file-on general-file-off general-file-on}
mkdir -p "$out"
{ echo "one $(git -C "$repo" rev-parse "$one")"; echo "head $(git -C "$repo" rev-parse "$head")"; echo "tests $(git -C "$repo" rev-parse HEAD)"; echo "settings $settings"; } > "$out/refs"
tag=tx2-dxera7-$$
cleanup() {
  docker rm -f "$tag-pg" > /dev/null 2>&1; docker network rm "$tag-net" > /dev/null 2>&1
  rm -rf "$out/tree-one" "$out/tree-head"
}
trap cleanup EXIT
# the transport's key pair and the store's secrets: in this process's environment only
priv_pem=$(openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 2> /dev/null)
TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY=$(printf '%s\n' "$priv_pem" | openssl pkey -outform DER 2> /dev/null | base64 | tr -d '\n')
ERA7_WRITE_PUBLIC_KEY=$(printf '%s\n' "$priv_pem" | openssl pkey -pubout -outform DER 2> /dev/null | base64 | tr -d '\n')
unset priv_pem
[[ -n $TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY && -n $ERA7_WRITE_PUBLIC_KEY ]] || { echo "transport.sh: no key pair" >&2; exit 2; }
password=$(openssl rand -hex 16)
TRIPLEX_ERASURE_WRAPPING_KEY=$(openssl rand -base64 32)
TRIPLEX_ERASURE_JDBC="jdbc:postgresql://$tag-pg:5432/postgres?user=postgres&password=$password"
export TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY ERA7_WRITE_PUBLIC_KEY TRIPLEX_ERASURE_WRAPPING_KEY TRIPLEX_ERASURE_JDBC
POSTGRES_PASSWORD=$password; export POSTGRES_PASSWORD
docker network create --label tx2.holder=DX-ERA7 "$tag-net" > /dev/null || exit 1
docker run -d --pull never --label tx2.holder=DX-ERA7 --name "$tag-pg" --network "$tag-net" -e POSTGRES_PASSWORD --memory 1g \
  --tmpfs /var/lib/postgresql/data:rw,size=512m "$pgimage" -c fsync=off -c full_page_writes=off > /dev/null || exit 1
for i in $(seq 1 60); do docker exec "$tag-pg" pg_isready -U postgres > /dev/null 2>&1 && break; sleep 1; done; sleep 2
docker inspect --format '{{.Image}}' "$tag-pg" > "$out/pg-image-ran"
for side in one head; do
  ref=$([[ $side == one ]] && echo "$one" || echo "$head"); mkdir -p "$out/tree-$side"
  git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tree-$side"
done
status=0
for s in $settings; do
  writer=${s%%-*}; rest=${s#*-}; store=${rest%%-*}; account=${rest#*-}
  env=(-e TX2_PREDECESSOR_LOOKUP=1 -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_SHRED_GRACE_MS=0 -e "ERA7_SETTING=$s"
       -e TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY -e ERA7_WRITE_PUBLIC_KEY)
  case $writer in
    subject) env+=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1) ;;
    general) env+=(-e TX2_SUBJECT_SAVE=0 -e TX2_GROUP_COMMIT=0) ;;
    group) env+=(-e TX2_SUBJECT_SAVE=0 -e TX2_GROUP_COMMIT=1) ;;
    *) echo "transport.sh: unknown writer $writer" >&2; exit 2 ;;
  esac
  case $store in
    shared) env+=(-e TRIPLEX_ERASURE_JDBC -e TRIPLEX_ERASURE_WRAPPING_KEY) ;;
    file) env+=(-e TRIPLEX_ERASURE_DIRECTORY=/tmp/era7-authority) ;;
    *) echo "transport.sh: unknown store $store" >&2; exit 2 ;;
  esac
  [[ $account == on ]] && env+=(-e TX2_REMOVAL_PER_ACCOUNT=1)
  for side in one head; do
    echo "== $s $side $(date '+%H:%M:%S')"
    docker run --rm --name "$tag-$side-$s" --label tx2.holder=DX-ERA7 --pull never --memory 1500m --network "$tag-net" "${env[@]}" \
      -v "$out/tree-$side/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$out/tree-$side/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
      -v "$x/wfix1/regression.clj:/lab/regression.clj:ro" -v "$x/b2-keys/paired.clj:/lab/paired.clj:ro" -v "$x/era7/transport.clj:/era7/transport.clj:ro" \
      --entrypoint /bin/bash "$image" -c \
      'cd /opt/datomic && java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "/opt/gateway/src:$(bin/classpath)" clojure.main -e "(load-file \"/lab/regression.clj\") (load-file \"/lab/paired.clj\") (load-file \"/era7/transport.clj\")" 2>&1' > "$out/$side-$s.log"
    grep -h '^ERA7_SUMMARY' "$out/$side-$s.log" || { echo "transport.sh: $side $s printed no summary"; status=1; }
  done
done
python3 -I "$x/era7/compare.py" "$out" $settings || status=1
exit $status
