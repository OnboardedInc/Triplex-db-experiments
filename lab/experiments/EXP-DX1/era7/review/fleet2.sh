#!/usr/bin/env bash
# [DX-ERA7R, review 2: V5 and question 3] Two failover option B fleet gateways (triplex.gateway.ha-observer with
# HA1_FLEET_HTTP=1), A and B, from REF's source, sharing one removal authority: the PostgreSQL authority and key store
# (STORE=shared: a postgres container by image ID on a network of its own, tmpfs, random password and wrapping key) or
# the file authority (STORE=file: one directory of this run bind-mounted into both). Each gateway has its own in-memory
# Datomic, so B cannot open A's database, as a fleet gateway of another cell cannot: its key-shred worker has only the
# authority. Every option off; the grace TRIPLEX_ERASURE_SHRED_GRACE_MS=4000. era7/review/fleet2.ts drives A
# (MODE=both: both gateways run throughout, with saves on A while the workers pass; MODE=b-only: A is stopped right
# after the removals, so only B's worker can delete their keys) and reads the key store at each point.
# One ordinary heavy token (memory: two gateways of 1500 MB and postgres 1 GB):
#   DOCKER_HOST=unix://<lab VM socket> ERA7R_IMAGE_ID=<image ID> node lab/bin/heavy.mjs --label DX-ERA7R-fleet2 -- \
#     bash lab/experiments/EXP-DX1/era7/review/fleet2.sh NEW_ABSOLUTE_DIR REF shared|file both|b-only
set -uo pipefail
out=${1:?absolute new output directory}; ref=${2:?ref}; store=${3:?shared or file}; mode=${4:?both or b-only}
[[ $out == /* && ! -e $out ]] || { echo "fleet2.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../../.." && pwd); x=$repo/lab/experiments/EXP-DX1
image=${ERA7R_IMAGE_ID:?the review image ID}
pgimage=${DX_ERA3_PG_ID:-sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32}
for i in "$image" "$pgimage"; do
  [[ $(docker image inspect --format '{{.Id}}' "$i") == "$i" ]] || { echo "fleet2.sh: image $i not present" >&2; exit 2; }
done
ports=(a:19475 b:19476)
for pr in "${ports[@]}"; do
  if lsof -nP -iTCP:"${pr##*:}" -sTCP:LISTEN > /dev/null 2>&1; then echo "port ${pr##*:} is in use" >&2; exit 2; fi
done
mkdir -p "$out/tmp" "$out/src" "$out/run" "$out/authority"
{ echo "ref $(git -C "$repo" rev-parse "$ref")"; echo "store $store"; echo "mode $mode"; } > "$out/refs"
git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tmp"
cp -R "$out/tmp/packages/datomic/gateway/src/." "$out/src/"; cp "$out/tmp/packages/datomic/src/codec-spec.json" "$out/run/codec-spec.json"; rm -rf "$out/tmp"
printf '%s\n' '(require (quote triplex.gateway.ha-observer)) (triplex.gateway.ha-observer/-main)' > "$out/run/fleet.clj"
tag=tx2-dxera7r-f2-$$
names=()
cleanup() {
  for n in ${names[@]+"${names[@]}"}; do docker logs "$n" > "$out/${n##*-}.gateway.log" 2>&1; docker rm -f "$n" > /dev/null 2>&1; done
  docker rm -f "$tag-pg" > /dev/null 2>&1; docker network rm "$tag-net" > /dev/null 2>&1
  rm -rf "$out/src"
}
trap cleanup EXIT
docker network create --label tx2.holder=DX-ERA7R "$tag-net" > /dev/null || exit 1
store_env=(-e TRIPLEX_ERASURE_DIRECTORY=/era7r-authority); store_mount=(-v "$out/authority:/era7r-authority")
if [[ $store == shared ]]; then
  password=$(openssl rand -hex 16)
  TRIPLEX_ERASURE_WRAPPING_KEY=$(openssl rand -base64 32)
  TRIPLEX_ERASURE_JDBC="jdbc:postgresql://$tag-pg:5432/postgres?user=postgres&password=$password"
  POSTGRES_PASSWORD=$password
  export TRIPLEX_ERASURE_WRAPPING_KEY TRIPLEX_ERASURE_JDBC POSTGRES_PASSWORD
  docker run -d --pull never --label tx2.holder=DX-ERA7R --name "$tag-pg" --network "$tag-net" -e POSTGRES_PASSWORD --memory 1g \
    --tmpfs /var/lib/postgresql/data:rw,size=512m "$pgimage" -c fsync=off -c full_page_writes=off > /dev/null || exit 1
  for i in $(seq 1 60); do docker exec "$tag-pg" pg_isready -U postgres > /dev/null 2>&1 && break; sleep 1; done; sleep 2
  store_env=(-e TRIPLEX_ERASURE_JDBC -e TRIPLEX_ERASURE_WRAPPING_KEY); store_mount=()
fi
for pr in "${ports[@]}"; do
  role=${pr%%:*}; port=${pr##*:}; name="$tag-$role"; names+=("$name")
  docker run -d --pull never --name "$name" --label tx2.holder=DX-ERA7R --memory 1500m --cpus 2 --network "$tag-net" -p "127.0.0.1:$port:8080" \
    -v "$out/src:/opt/gateway/src:ro" -v "$out/run:/opt/run:ro" ${store_mount[@]+"${store_mount[@]}"} \
    -e HA1_FLEET_HTTP=1 -e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 \
    -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' -e TRIPLEX_ERASURE_SHRED_GRACE_MS=4000 "${store_env[@]}" \
    --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && exec java -Xmx1g -Ddatomic.objectCacheMax=128m -Ddatomic.memoryIndexMax=128m -Dtriplex.codec.spec=/opt/run/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run/fleet.clj' > /dev/null || exit 1
  docker inspect --format '{{.Image}}' "$name" > "$out/image-ran-$role"
done
for pr in "${ports[@]}"; do
  port=${pr##*:}; up=0
  for i in $(seq 1 120); do curl -fsS "http://127.0.0.1:$port/health" > /dev/null 2>&1 && { up=1; break; }; sleep 1; done
  [[ $up == 1 ]] || { echo "gateway on $port did not answer /health" >&2; exit 1; }
done
echo "gateways up $(date)"
FLEET2_STORE=$store FLEET2_MODE=$mode FLEET2_AUTHORITY=$out/authority FLEET2_PG=$tag-pg FLEET2_A=$tag-a \
  "$repo/node_modules/.bin/tsx" "$x/era7/review/fleet2.ts" "http://127.0.0.1:19475" "$out" > "$out/driver.log" 2>&1; status=$?
grep -E "^ERA7R_" "$out/driver.log" | cut -c1-3000
exit "$status"
