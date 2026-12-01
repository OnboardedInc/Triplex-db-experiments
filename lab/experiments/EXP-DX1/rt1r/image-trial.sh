#!/usr/bin/env bash
# [DX-RT1 review] rt1/image.sh for another commit of this repository: the gateway sources, codec spec and lab gates
# (wfix1, w2, s5, s6, rt1) from COMMIT (git archive, so no checkout is read), and the SDK stack driver s6/sdk-stack.ts
# bundled from this checkout (its SDK and driver equal COMMIT's: the script refuses otherwise). Tag
# tx2-dxrt1r:<commit12>, label tx2.dx-rt1.source (what rt1/stack.sh prints). Prints the tag and image ID.
# With RT1R_IMAGE_RT2=1 (review 2) it also carries COMMIT's rt2 lab files and the driver at /opt/rt2, labelled
# tx2.dx-rt2.source, so RT2's own rt2/stack.sh (the stack with its journal audit) runs on it.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/image-trial.sh COMMIT
set -euo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
commit=${1:?a commit}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
head=$(git -C "$repo" rev-parse --verify "$commit^{commit}")
same=(packages/datomic/src packages/core/src lab/experiments/EXP-DX1/s6/sdk-stack.ts)
[[ -z $(git -C "$repo" diff --stat HEAD "$head" -- "${same[@]}") ]] || { echo "image-trial.sh: the SDK or the driver differs from $head" >&2; exit 2; }
base=$(docker image inspect -f '{{.Id}}' "${DX_RT1_RUNTIME:-tx2-datomic:dx-s4-runtime}")
ctx=$(mktemp -d)
pin=tx2-dxrt1r-base:${head:0:12}
docker tag "$base" "$pin"
trap 'rm -rf "$ctx"; docker rmi "$pin" >/dev/null 2>&1' EXIT
git -C "$repo" archive "$head" packages/datomic/gateway/src packages/datomic/src/codec-spec.json lab/experiments/EXP-DX1/wfix1 \
  lab/experiments/EXP-DX1/w2 lab/experiments/EXP-DX1/s5 lab/experiments/EXP-DX1/s6 lab/experiments/EXP-DX1/rt1 \
  ${RT1R_IMAGE_RT2:+lab/experiments/EXP-DX1/rt2} | tar -x -C "$ctx"
mkdir -p "$ctx/drivers"
(cd "$repo" && node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild lab/experiments/EXP-DX1/s6/sdk-stack.ts --bundle \
  --platform=node --format=esm --log-level=warning "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" \
  --outfile="$ctx/drivers/sdk-stack.mjs")
cat > "$ctx/Dockerfile" <<DOCKER
FROM $pin
RUN rm -rf /opt/gateway/src
COPY packages/datomic/gateway/src /opt/gateway/src
COPY packages/datomic/src/codec-spec.json /opt/gateway/codec-spec.json
COPY lab/experiments/EXP-DX1 /exp
COPY drivers /opt/rt1
LABEL tx2.dx-rt1.source=$head
DOCKER
[[ -z ${RT1R_IMAGE_RT2:-} ]] || printf 'COPY drivers /opt/rt2\nLABEL tx2.dx-rt2.source=%s\n' "$head" >> "$ctx/Dockerfile"
tag=tx2-dxrt1r:${head:0:12}
docker build -q -t "$tag" "$ctx" >/dev/null
echo "DX-RT1_IMAGE $tag $(docker image inspect -f '{{.Id}}' "$tag") source $head base $base"
