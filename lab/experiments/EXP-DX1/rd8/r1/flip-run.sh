#!/usr/bin/env bash
# [DX-RD6 review of DX-RD8] The start-up table and what each JVM holds: r1/flip-start.sh in one container from IMAGE
# (built from the head under review), started by ID. One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-RD6R-flip -- bash lab/experiments/EXP-DX1/rd8/r1/flip-run.sh OUT IMAGE
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; image=${2:?image ID}
[[ $out == /* && ! -e $out ]] || { echo "flip-run.sh: give a new absolute output directory" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out/out"
docker image inspect -f '{{.Id}}' "$image" > "$out/image" || exit 2
name=tx2-dxrd6r-flip-$$
echo "$(date '+%F %T %Z') start $name" >> "$out/runs.log"
docker run --rm --name "$name" --label dx-rd6=rd8r1 --pull never --memory 2g --cpus 2 -v "$here:/r1:ro" -v "$out/out:/out" \
  --entrypoint /bin/bash "$(cat "$out/image")" /r1/flip-start.sh > "$out/flip.log" 2>&1
status=$?
echo "$(date '+%F %T %Z') end $name status $status" >> "$out/runs.log"
grep -hE '^DX-RD8R1_(START|STATE)' "$out/flip.log"
exit $status
