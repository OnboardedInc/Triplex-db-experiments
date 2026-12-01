#!/usr/bin/env bash
# [DX-S6] F1 on the PostgreSQL stack (s6/stack-run.sh) in the lab VM, by image ID on the image s6/image.sh built from
# the committed head; only the bundled driver and the output directory are mounted. One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-S6-stack -- bash lab/experiments/EXP-DX1/s6/stack.sh OUT [SETTING]
# SETTING: server (every per-subject writer on, as the S5 stack) or general (every per-subject writer off).
# The standing gate is faulted: stack faults and proxy drops on. [TH3R-8, TH3R-2] Two group-commit runs:
#   TX2_GROUP_COMMIT=1 bash s6/stack.sh OUT general                           group commit under faults
#   S6_CLEAN_GROUP_CHECK=1 TX2_GROUP_COMMIT=1 bash s6/stack.sh OUT general    the clean group check (faults and drops off)
# Group commit runs only on the general setting (per-subject saves commit outside the group writer, so the server
# setting barely groups). S6_FAULTS=0 or S6_DROP=0 are refused unless S6_CLEAN_GROUP_CHECK=1, which sets both to 0.
# The settings in effect are in DX-S6_VERIFY, DX-S6_DONE and DX-S6_STACK_DONE.
# [DX-INT7] TRIPLEX_DATOMIC_FAST_PATHS reaches the SDK driver when set (the version 0.1 profile sets save-wire).
set -uo pipefail
out=${1:?absolute new output directory under /Users (the lab VM shares only that tree)}
setting=${2:-server}
[[ $out == /Users/* && ! -e $out ]] || { echo "stack.sh: give a new absolute output directory under /Users" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
head=$(git -C "$repo" rev-parse HEAD)
ref=${DX_S6_IMAGE:-tx2-dxs6:${head:0:12}}
image_id=$(docker image inspect -f '{{.Id}}' "$ref") || { echo "stack.sh: build $ref with s6/image.sh first" >&2; exit 2; }
source=$(docker image inspect -f '{{index .Config.Labels "tx2.dx-s6.source"}}' "$image_id")
mkdir -p "$out"
echo "DX-S6_IMAGE $ref $image_id source $source head $head" | tee "$out/image"
git -C "$repo" status --short > "$out/dirty"
esbuild="$repo/node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild"
(cd "$repo" && "$esbuild" lab/experiments/EXP-DX1/s6/sdk-stack.ts --bundle --platform=node --format=esm --log-level=warning \
  "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" --outfile="$out/sdk-stack.mjs") || exit 2
base="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TRIPLEX_TRACE_LEVEL=off"
case $setting in
  server) line=$base ;;
  general) line="TX2_SUBJECT_SAVE=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TRIPLEX_TRACE_LEVEL=off" ;;
  *) echo "setting $setting?" >&2; exit 2 ;;
esac
case ${TX2_GROUP_COMMIT:-0} in 0|1) ;; *) echo "TX2_GROUP_COMMIT must be 0 or 1" >&2; exit 2 ;; esac
case ${S6_CLEAN_GROUP_CHECK:-0} in 0|1) ;; *) echo "S6_CLEAN_GROUP_CHECK must be 0 or 1" >&2; exit 2 ;; esac
if [[ ${TX2_GROUP_COMMIT:-0} == 1 && $setting != general ]]; then
  echo "stack.sh: group commit runs on the general setting (per-subject saves bypass the group writer, TH3R-8)" >&2; exit 2
fi
if [[ ${S6_CLEAN_GROUP_CHECK:-0} == 1 ]]; then
  [[ ${TX2_GROUP_COMMIT:-0} == 1 ]] || { echo "stack.sh: S6_CLEAN_GROUP_CHECK=1 is the group check: set TX2_GROUP_COMMIT=1" >&2; exit 2; }
  export S6_FAULTS=0 S6_DROP=0
elif [[ ${S6_FAULTS:-1} == 0 || ${S6_DROP:-} == 0 ]]; then
  echo "stack.sh: the standing gate runs with faults; S6_FAULTS=0 or S6_DROP=0 needs S6_CLEAN_GROUP_CHECK=1 (TH3R-2)" >&2; exit 2
fi
export S6_SETTING=$setting
# [DX-TH3] Why: run the same verifier with group commit enabled. Rejected: editing the shipped setting for every run.
line=${line/TX2_GROUP_COMMIT=0/TX2_GROUP_COMMIT=${TX2_GROUP_COMMIT:-0}}
envs=(); for kv in $line; do envs+=(-e "$kv"); done
name=tx2-dxs6-stack-$$
docker run --rm --name "$name" --label dx-s6=stack --pull never --memory 3500m --entrypoint /bin/bash "${envs[@]}" \
  -e S6_SEED -e S6_SECONDS -e S6_SAVES -e S6_DROP -e S6_WORKERS -e S6_FAULTS -e S6_FAULT_MIN -e S6_FAULT_SPREAD -e TRIPLEX_DATOMIC_FAST_PATHS \
  -e S6_SETTING -e S6_CLEAN_GROUP_CHECK \
  -v "$here/stack-run.sh:/opt/s6/stack-run.sh:ro" -v "$out:/out" "$image_id" /opt/s6/stack-run.sh > "$out/stack.log" 2>&1
status=$?
grep -E '^DX-S6_(SQL|TX|GATEWAYS|QUIET|FAULTS|READY|FAULTED_PHASE|VERIFY|CONSTRAINTS|DONE|STACK)' "$out/stack.log" | cut -c1-4000
echo "DX-S6_STACK_EXIT $status"
exit "$status"
