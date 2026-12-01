#!/usr/bin/env bash
# [RT2 review 3] rt2r3/attack3.clj on a tree's gateway sources, in one container per setting from the pinned lab runtime
# image by its ID: the tree's sources and the lab helpers (wfix1, w2, s5, rt1r; RT2R3_LAB, default the tree's own
# lab/experiments/EXP-DX1) mounted read-only, this folder mounted beside them. Nothing written outside OUT.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/rt2r3/run3.sh OUT TREE ["alloff server group"]
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?checkout with gateway sources and lab helpers}; wanted=${3:-alloff server group}
[[ $out == /Users/* && ! -e $out ]] || { echo "run3.sh: give a new absolute output directory under /Users" >&2; exit 2; }
lab=${RT2R3_LAB:-$tree/lab/experiments/EXP-DX1}
[[ -d $tree/packages/datomic/gateway/src && -f $lab/rt1r/attack.clj ]] || { echo "run3.sh: $tree lacks sources or $lab helpers" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1R_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "RT2R3_RUN image $image tree-head $(git -C "$tree" rev-parse HEAD 2>/dev/null || cat "$tree/COMMIT") lab $(git -C "$lab" rev-parse HEAD) tests-head $(git -C "$here" rev-parse HEAD)" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway lab/experiments/EXP-DX1 > "$out/tree-dirty" 2>/dev/null
git -C "$here" status --short -- . > "$out/tests-dirty" 2>/dev/null
card="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
cmd="java -Xmx2g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/tree/codec-spec.json -cp \"/opt/tree/src:\$(bin/classpath)\" clojure.main -i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj -i /exp/s5/fuzz.clj -i /exp/rt1r/attack.clj -i /rt2r3/attack3.clj -e '(rt2r3-attack3/main)'"
status=0
for entry in $wanted; do
  base="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
  defaults="TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
  # accounts-on as rt1r/run.sh (the sixth review's account setting)
  case $entry in alloff) line="" ;; server) line=$card ;; group) line="TX2_GROUP_COMMIT=1" ;;
    accounts-on) line="$defaults $base TX2_ACCOUNT_CLAIMS=1" ;; *) echo "setting $entry?" >&2; exit 2 ;; esac
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  docker run --rm --name "tx2-dxrt2r3-attack3-$$-$entry" --label dx-rt2r3=clj --pull never --memory 3g \
    -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/tree/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/tree/codec-spec.json:ro" \
    -v "$lab:/exp:ro" -v "$here:/rt2r3:ro" --entrypoint /bin/bash "$image" \
    -c "mkdir -p /tmp/erasure && cd /opt/datomic && $cmd" > "$out/attack3-$entry.log" 2>&1 || status=1
  echo "$entry: $(grep -hE '^RT2R3_RESULT ' "$out/attack3-$entry.log" | cut -c1-300)"
done
exit "$status"
