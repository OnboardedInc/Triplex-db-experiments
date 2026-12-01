#!/usr/bin/env bash
# [DX-S7R] The reviewer's in-memory runs on ANY gateway tree (the form of s7/clj-tree.sh, kept separate so the builder's
# checks stay as they are): the pinned lab runtime (tx2-datomic:dx-s4-runtime, by ID) with the tree's gateway sources and
# codec spec, and this checkout's lab tests, mounted read-only. One setting per JVM, the settings of s7/clj-tree.sh.
# Containers are named tx2-dxs7r-clj-<pid>-<setting>, 3 GiB, removed when the run ends.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/s7r/clj7r.sh OUT TREE MODE "SETTINGS"
# MODE: attack7 (s7r/attack7.clj), seventh (the builder's s7/seventh_gate.clj), attack6 (the sixth review's).
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; mode=${3:?mode}; wanted=${4:-accounts-on}
[[ $out == /Users/* && ! -e $out ]] || { echo "clj7r.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "clj7r.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
tests=$(git -C "$here" rev-parse --show-toplevel)
lab=$tests/lab/experiments/EXP-DX1
image=$(docker image inspect -f '{{.Id}}' tx2-datomic:dx-s4-runtime) || exit 2
mkdir -p "$out"
echo "DX-S7R_TREE image $image tree $tree tree-head $(git -C "$tree" rev-parse HEAD) tests-head $(git -C "$tests" rev-parse HEAD) mode $mode" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway > "$out/tree-dirty"
git -C "$tests" status --short -- lab/experiments/EXP-DX1 > "$out/tests-dirty"
base="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
settings=(
  "server:$base"
  "general:TX2_SUBJECT_SAVE=0"
  "alloff:"
  "accounts-on:$base TX2_ACCOUNT_CLAIMS=1"
  "accounts-on-serial:$base TX2_ACCOUNT_CLAIMS=1 TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1"
  "accounts-on-general:TX2_SUBJECT_SAVE=0 TX2_ACCOUNT_CLAIMS=1"
  "accounts-on-import:$base TX2_ACCOUNT_CLAIMS=1 TX2_IMPORT_PIPELINE=1"
  "group-accounts:$base TX2_ACCOUNT_CLAIMS=1 TX2_GROUP_COMMIT=1"
  "group-accounts-general:TX2_SUBJECT_SAVE=0 TX2_ACCOUNT_CLAIMS=1 TX2_GROUP_COMMIT=1"
)
pre="-i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj"
s5="$pre -i /exp/s5/fuzz.clj -i /exp/s5/attack3_gate.clj -i /exp/s5/attack4_gate.clj -i /exp/s5/attack5_gate.clj"
case $mode in
  attack7) files="$pre -i /exp/s5/fuzz.clj -i /exp/s5/attack3_gate.clj -i /exp/s7r/attack7.clj"; expr="(s7r-attack7/main)" ;;
  seventh) files="$s5 -i /exp/s5/attack6_gate.clj -i /exp/s7/seventh_gate.clj"; expr="(s7-seventh/main)" ;;
  attack6) files="$s5 -i /exp/s5/attack6_gate.clj"; expr="(s5-attack6/main)" ;;
  *) echo "mode $mode?" >&2; exit 2 ;;
esac
status=0
for entry in $wanted; do
  line=; found=0
  for s in "${settings[@]}"; do [[ ${s%%:*} == "$entry" ]] && { line=${s#*:}; found=1; }; done
  [[ $found == 1 ]] || { echo "unknown setting $entry" >&2; exit 2; }
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  defaults=(-e TX2_GROUP_COMMIT=0 -e TX2_LIVE_PRIORITY=0 -e TX2_PREDECESSOR_LOOKUP=1 -e TX2_LEAN_NATIVE_QUERY=1 -e TX2_LEAN_NATIVE_LOG=1)
  [[ $entry == alloff ]] && defaults=()
  cmd="mkdir -p /tmp/erasure && cd /opt/datomic && java -Xmx2g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp \"/opt/gateway/src:\$(bin/classpath)\" clojure.main $files -e '$expr'"
  docker run --rm --name "tx2-dxs7r-clj-$$-$entry" --label dx-s7r=clj --pull never --memory 3g \
    ${defaults[@]+"${defaults[@]}"} -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure -e PREP1_ATTEMPT=dx-s7r-clj \
    -e S7R_ONLY -e S7_ONLY -e S5_ONLY -e S6_PAIRS \
    ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
    -v "$lab:/exp:ro" --entrypoint /bin/bash "$image" -c "$cmd" > "$out/$mode-$entry.log" 2>&1 || status=1
  echo "$entry: $(grep -E '^DX-S[0-9]+R?[0-9]*_RESULT ' "$out/$mode-$entry.log" | cut -c1-300 || echo 'no summary')"
done
echo "DX-S7R_CLJ_EXIT $status"
exit "$status"
