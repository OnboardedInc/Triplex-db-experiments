#!/usr/bin/env bash
# [DX-TH3 review] s6/image.sh for a named commit with this review's own name prefix: the pinned lab runtime image with
# COMMIT's gateway sources and codec spec copied in (git archive, no checkout read), labelled tx2.dx-s6.source=COMMIT
# so s6/stack.sh prints it. Prints "DX-S6_IMAGE <tag> <id>".
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/th3r/image.sh COMMIT
set -euo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
head=$(git -C "$repo" rev-parse --verify "${1:?commit}^{commit}")
base=$(docker image inspect -f '{{.Id}}' "${DX_S6_BASE:-tx2-datomic:dx-s4-runtime}")
ctx=$(mktemp -d)
pin=tx2-dxth3r-base:${head:0:12}
docker tag "$base" "$pin"
trap 'rm -rf "$ctx"; docker rmi "$pin" >/dev/null 2>&1' EXIT
git -C "$repo" archive "$head" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$ctx"
cat > "$ctx/Dockerfile" <<DOCKER
FROM $pin
RUN rm -rf /opt/gateway/src
COPY packages/datomic/gateway/src /opt/gateway/src
COPY packages/datomic/src/codec-spec.json /opt/gateway/codec-spec.json
LABEL tx2.dx-s6.source=$head
DOCKER
tag=tx2-dxth3r:${head:0:12}
docker build -q -t "$tag" "$ctx" >/dev/null
echo "DX-S6_IMAGE $tag $(docker image inspect -f '{{.Id}}' "$tag") source $head base $base"
