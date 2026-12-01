#!/usr/bin/env bash
# [DX-ERA7, the ninth review's V6] The reviewer's era3/sdkdiff.sh (copied unchanged but for what follows) in the
# configuration where the transport check moved: the protected transport required (TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY,
# a fresh RSA key pair generated here and never written), the PostgreSQL removal authority and key store (a postgres
# container by image ID on a network of its own, data on a tmpfs, a random password and wrapping key), the per-subject
# writer (TX2_SUBJECT_SAVE=1), every removal option off. So a sealed database's saves take the unlocked path.
#   SDK_KEY=1 (default): the SDK sends every save over the protected transport (TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY set),
#     as a deployment that requires it configures the SDK; every requests/answers/step outcomes line must be EQUAL.
#     The sealed bodies are random per request, so each request's protectedWrite key, nonce and body are masked before
#     era3/sdkdiff_cmp.py compares (the clear request is the same SDK code's on both sides).
#   SDK_KEY=0: the SDK left without the public key against gateways that require the transport (a configuration
#     mismatch): "what a caller sees" lists every answer the fix changes for the SDK's own workload.
# Gateways 1500 MB each (with postgres 1 GB: 4 GB of the lab's memory at most). One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA7-sdkdiff-wire -- \
#     bash lab/experiments/EXP-DX1/era7/sdkdiff-wire.sh NEW_ABSOLUTE_DIR ONE_REF HEAD_REF ONE_SDK_DIR
# ONE_SDK_DIR: the one branch's packages/datomic/src placed inside packages/datomic (so its imports resolve). The head's
# SDK is this checkout's packages/datomic/src, which must be HEAD_REF's (checked).
set -uo pipefail
out=${1:?absolute new output directory}; one_ref=${2:?one branch ref}; head_ref=${3:?head ref}; one_sdk=${4:?one branch SDK source}
[[ $out == /* && ! -e $out ]] || { echo "sdkdiff.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
head_sdk=$repo/packages/datomic/src
[[ -z $(git -C "$repo" diff --name-only "$head_ref" -- packages/datomic/src) ]] || { echo "sdkdiff.sh: this checkout's SDK is not $head_ref's" >&2; exit 2; }
[[ -z $(git -C "$repo" status --porcelain -- packages/datomic/src) ]] || { echo "sdkdiff.sh: this checkout's SDK has changes" >&2; exit 2; }
[[ $(cat "$one_sdk/../SOURCE") == "$(git -C "$repo" rev-parse --short=9 "$one_ref")" ]] || { echo "sdkdiff.sh: $one_sdk is not $one_ref's" >&2; exit 2; }
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "sdkdiff.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out"
{ echo "one $(git -C "$repo" rev-parse "$one_ref")"; echo "one-gateway $(git -C "$repo" rev-parse "${ONE_GW_REF:-$one_ref}")"; echo "head $(git -C "$repo" rev-parse "$head_ref")"; echo "tests $(git -C "$repo" rev-parse HEAD)"; } > "$out/refs"
ports=(one:19473 head:19474)
names=()
tag=tx2-dxera7-sdkwire-$$
cleanup() {
  for n in ${names[@]+"${names[@]}"}; do docker logs "$n" > "$out/${n##*-}.gateway.log" 2>&1; docker rm -f "$n" > /dev/null 2>&1; done
  docker rm -f "$tag-pg" > /dev/null 2>&1; docker network rm "$tag-net" > /dev/null 2>&1
  rm -rf "$out/src-one" "$out/src-head" "$out/tmp"
}
trap cleanup EXIT
pgimage=${DX_ERA3_PG_ID:-sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32}
[[ $(docker image inspect --format '{{.Id}}' "$pgimage") == "$pgimage" ]] || { echo "sdkdiff-wire.sh: image $pgimage not present" >&2; exit 2; }
priv_pem=$(openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 2> /dev/null)
TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY=$(printf '%s\n' "$priv_pem" | openssl pkey -outform DER 2> /dev/null | base64 | tr -d '\n')
public_pem=$(printf '%s\n' "$priv_pem" | openssl pkey -pubout 2> /dev/null)
unset priv_pem
[[ -n $TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY && -n $public_pem ]] || { echo "sdkdiff-wire.sh: no key pair" >&2; exit 2; }
password=$(openssl rand -hex 16)
TRIPLEX_ERASURE_WRAPPING_KEY=$(openssl rand -base64 32)
TRIPLEX_ERASURE_JDBC="jdbc:postgresql://$tag-pg:5432/postgres?user=postgres&password=$password"
POSTGRES_PASSWORD=$password
export TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY TRIPLEX_ERASURE_WRAPPING_KEY TRIPLEX_ERASURE_JDBC POSTGRES_PASSWORD
docker network create --label tx2.holder=DX-ERA7 "$tag-net" > /dev/null || exit 1
docker run -d --pull never --label tx2.holder=DX-ERA7 --name "$tag-pg" --network "$tag-net" -e POSTGRES_PASSWORD --memory 1g \
  --tmpfs /var/lib/postgresql/data:rw,size=512m "$pgimage" -c fsync=off -c full_page_writes=off > /dev/null || exit 1
for i in $(seq 1 60); do docker exec "$tag-pg" pg_isready -U postgres > /dev/null 2>&1 && break; sleep 1; done; sleep 2
echo "sdk key ${SDK_KEY:-1}" >> "$out/refs"
for pr in "${ports[@]}"; do
  role=${pr%%:*}; port=${pr##*:}
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN > /dev/null 2>&1; then echo "port $port is in use" >&2; exit 2; fi
  # ONE_GW_REF: the one branch's gateway from another commit than its SDK (the head's own base, say); default ONE_REF
  ref=${ONE_GW_REF:-$one_ref}; [[ $role == head ]] && ref=$head_ref
  mkdir -p "$out/tmp" "$out/src-$role" "$out/run-$role"
  git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tmp"
  cp -R "$out/tmp/packages/datomic/gateway/src/." "$out/src-$role/"; cp "$out/tmp/packages/datomic/src/codec-spec.json" "$out/run-$role/codec-spec.json"
  rm -rf "$out/tmp"; cp "$x/era3/gwcount.clj" "$out/run-$role/gwcount.clj"
  name="$tag-$role"; names+=("$name")
  docker run -d --pull never --name "$name" --label tx2.holder=DX-ERA7 --memory 1500m --cpus 2 --network "$tag-net" -p "127.0.0.1:$port:8080" \
    -v "$out/src-$role:/opt/gateway/src:ro" -v "$out/run-$role:/opt/run:ro" -v "$out/run-$role:/out" \
    -e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' \
    -e DF01_RECORDED_PAGE=/tmp/recorded-page.json -e TRIPLEX_ERASURE_JDBC -e TRIPLEX_ERASURE_WRAPPING_KEY -e TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY \
    --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && exec java -Xmx1g -Ddatomic.objectCacheMax=128m -Ddatomic.memoryIndexMax=128m -Dtriplex.codec.spec=/opt/run/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run/gwcount.clj' > /dev/null || exit 1
  docker inspect --format '{{.Image}}' "$name" > "$out/image-ran-$role"
done
for pr in "${ports[@]}"; do
  port=${pr##*:}; up=0
  for i in $(seq 1 120); do curl -fsS "http://127.0.0.1:$port/health" > /dev/null 2>&1 && { up=1; break; }; sleep 1; done
  [[ $up == 1 ]] || { echo "gateway on $port did not answer /health" >&2; exit 1; }
done
echo "gateways up $(date)"
tsx=$repo/node_modules/.bin/tsx
status=0
variants="plain save-wire"; runs="one:1 head:1 one:2"
[[ ${SDK_KEY:-1} == 1 ]] && { TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY=$public_pem; export TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY; }
# SDKDIFF_QUICK=1: one run only (the one branch's SDK, plain, on both gateways), for the review's own diagnosis
[[ ${SDKDIFF_QUICK:-0} == 1 ]] && { variants=plain; runs=one:1; }
for variant in $variants; do
  fp=""; [[ $variant == save-wire ]] && fp=save-wire
  for pr in "${ports[@]}"; do
    role=${pr%%:*}; port=${pr##*:}
    for run in $runs; do
      sdk=${run%%:*}; k=${run##*:}; dir=$one_sdk; [[ $sdk == head ]] && dir=$head_sdk
      label="gw-$role.$variant.sdk-$sdk$k"
      curl -fsS "http://127.0.0.1:$port/era3-count-mark?$label" > /dev/null
      TRIPLEX_DATOMIC_FAST_PATHS=$fp "$tsx" "$x/era3/sdkdiff.ts" "$dir" "http://127.0.0.1:$port" "$out/$label.jsonl" "r$RANDOM$RANDOM" > "$out/$label.log" 2>&1 || status=1
      grep ERA3_SDKDIFF "$out/$label.log" | cut -c1-600 | sed "s/^/$label /"
    done
  done
done
for pr in "${ports[@]}"; do role=${pr%%:*}; cp "$out/run-$role/counts.jsonl" "$out/counts-$role.jsonl"; done
python3 -I "$x/era7/mask_wire.py" "$out" || status=1
python3 "$x/era3/sdkdiff_cmp.py" "$out" > "$out/compare.txt"; cmp_status=$?
cat "$out/compare.txt" | cut -c1-400 | head -80
if [[ ${SDK_KEY:-1} == 1 ]]; then
  [[ $cmp_status == 0 ]] || status=1
else
  # without the key what a caller sees changes on the sealed database by design; era7/nokey_check.py is the mark
  python3 -I "$x/era7/nokey_check.py" "$out" || status=1
fi
exit "$status"
