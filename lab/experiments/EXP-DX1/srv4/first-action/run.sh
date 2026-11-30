#!/usr/bin/env bash
# [DX-SRV4] Every SRV4 step of srv2/session.sh in its SERVER mode, from the settings template, to its first real action,
# in a Linux container on the Mac (root, GNU tools, the pinned Node image the server build uses). The programs a step
# starts (node on a measuring program, the demo bring-up, the study, held and copy scripts) are stand-ins that record
# their arguments and environment and stop there; everything session.sh does before them is the real code: settings,
# guards, the server environment, folders, copies with their shape check and marker removal, the step's options.
#   DOCKER_HOST=<the lab VM's socket> bash lab/experiments/EXP-DX1/srv4/first-action/run.sh NEW_OUT
# Prints PASS or FAIL per check; inner.sh holds them.
set -uo pipefail
out=${1:?usage: run.sh NEW_OUT}
[[ ! -e $out && $out == /* ]] || { echo "run.sh: give a new absolute folder" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
repo=$(cd "$(dirname "$0")/../../../../.." && pwd)
[[ -z $(git -C "$repo" status --porcelain --untracked-files=no) ]] || { echo "run.sh: commit first (the steps check the checkout against COMMIT)" >&2; exit 2; }
mkdir -p "$out"
docker run --rm --network none --label tx2.holder=DX-SRV4 --name "tx2-dxsrv4-first-action-$$" \
  -e "COMMIT=$(git -C "$repo" rev-parse HEAD)" -v "$repo:/src:ro" -v "$out:/out" --tmpfs /mnt/wal:size=16m \
  --entrypoint /bin/bash node:22.23.2-bookworm-slim /src/lab/experiments/EXP-DX1/srv4/first-action/inner.sh 2>&1 | tee "$out/first-action.log"
exit "${PIPESTATUS[0]}"
