#!/usr/bin/env bash
# [DX-RT2] The journal rule's gate in process, on the pinned lab runtime with a tree's gateway sources mounted read-only
# (as s5/rawtext6-run.sh): rt2/journal_gate.clj with the journal audit. Nothing written outside OUT.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/rt2/run.sh OUT TREE ["alloff server group"]
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; wanted=${3:-alloff server group}
[[ $out == /Users/* && ! -e $out ]] || { echo "run.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "run.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
lab=$(cd "$here/.." && pwd)
image=$(docker image inspect -f '{{.Id}}' "${DX_RT2_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "DX-RT2_RUN image $image tree-head $(git -C "$tree" rev-parse HEAD 2>/dev/null) tests-head $(git -C "$here" rev-parse HEAD)" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway > "$out/tree-dirty" 2>/dev/null
card="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
cmd="java -Xmx2g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/tree/codec-spec.json -cp \"/opt/tree/src:\$(bin/classpath)\" clojure.main -i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj -i /exp/s5/fuzz.clj -i /exp/rt2/journal_audit.clj -i /exp/rt1r/attack.clj -i /exp/rt2r3/attack3.clj -i /exp/rt2/journal_gate.clj -e '(rt2-journal-gate/main)'"
status=0
for entry in $wanted; do
  case $entry in alloff) line="" ;; server) line=$card ;; group) line="TX2_GROUP_COMMIT=1" ;; *) echo "setting $entry?" >&2; exit 2 ;; esac
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  docker run --rm --name "tx2-dxrt2-gate-$$-$entry" --label dx-rt2=clj --pull never --memory 3g \
    -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/tree/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/tree/codec-spec.json:ro" \
    -v "$lab:/exp:ro" --entrypoint /bin/bash "$image" -c "mkdir -p /tmp/erasure && cd /opt/datomic && $cmd" > "$out/gate-$entry.log" 2>&1 || status=1
  echo "$entry: $(grep -hE '^DX-RT2_RESULT ' "$out/gate-$entry.log" | cut -c1-300)"
done
exit "$status"
