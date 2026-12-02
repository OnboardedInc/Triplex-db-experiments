#!/usr/bin/env bash
# [DX-RD6, third review] The default flip as an operator meets it: r3/flip-start.sh in one container from IMAGE (built
# from the head under review). One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-RD6-r3-flip -- bash lab/experiments/EXP-DX1/rd6/r3/flip-run.sh OUT IMAGE
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; image=${2:?image ID}
[[ $out == /* && ! -e $out ]] || { echo "flip-run.sh: give a new absolute output directory" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out/out"
docker image inspect -f '{{.Id}}' "$image" > "$out/image" || exit 2
name=tx2-dxrd6r3-flip-$$
echo "$(date '+%F %T %Z') start $name" >> "$out/runs.log"
docker run --rm --name "$name" --label dx-rd6=r3 --pull never --memory 2g --cpus 2 -v "$here:/r3:ro" -v "$out/out:/out" \
  --entrypoint /bin/bash "$(cat "$out/image")" /r3/flip-start.sh > "$out/flip.log" 2>&1
status=$?
echo "$(date '+%F %T %Z') end $name status $status" >> "$out/runs.log"
grep -h '^DX-RD6R3_START' "$out/flip.log"
exit $status
