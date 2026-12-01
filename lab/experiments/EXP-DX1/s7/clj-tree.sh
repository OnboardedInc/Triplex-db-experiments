#!/usr/bin/env bash
# [DX-S7] In-memory gates on ANY gateway tree without building an image (the form of s5/rawtext6-run.sh): the pinned lab
# runtime (tx2-datomic:dx-s4-runtime, by ID) with the tree's gateway sources and codec spec, and a lab tree's tests,
# mounted read-only over the image's /opt/gateway (the stored-ID gate reads that path). One writer setting per JVM, the settings of s5/clj-run3.sh. Development and the paired
# before-and-after runs of this branch; the tree and the tests tree are named in the output's `image` file.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/s7/clj-tree.sh OUT TREE MODE "SETTINGS"
# TREE: a checkout under /Users (the lab VM shares only that tree). S7_TESTS: the checkout whose lab tests are mounted
# (default this one). MODE: attack6, rawtext6, sixth, window, attack5, attack4, attack3, installs, ids, idents.
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; mode=${3:?mode}; wanted=${4:-server}
[[ $out == /Users/* && ! -e $out ]] || { echo "clj-tree.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "clj-tree.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
tests=${S7_TESTS:-$(git -C "$here" rev-parse --show-toplevel)}
lab=$tests/lab/experiments/EXP-DX1
image=$(docker image inspect -f '{{.Id}}' "${DX_S5_BASE:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "DX-S7_TREE image $image tree $tree tree-head $(git -C "$tree" rev-parse HEAD) tests $tests tests-head $(git -C "$tests" rev-parse HEAD) mode $mode" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway > "$out/tree-dirty"
git -C "$tests" status --short -- lab/experiments/EXP-DX1 > "$out/tests-dirty"
base="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
settings=(
  "server:$base"
  "general:TX2_SUBJECT_SAVE=0"
  "alloff:"
  "accounts-off:$base"
  "accounts-on:$base TX2_ACCOUNT_CLAIMS=1"
  "accounts-on-serial:$base TX2_ACCOUNT_CLAIMS=1 TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1"
  "accounts-on-general:TX2_SUBJECT_SAVE=0 TX2_ACCOUNT_CLAIMS=1"
  "accounts-on-nopred:$base TX2_ACCOUNT_CLAIMS=1 TX2_PREDECESSOR_LOOKUP=0 TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS=1"
  "accounts-on-general-nopred:TX2_SUBJECT_SAVE=0 TX2_ACCOUNT_CLAIMS=1 TX2_PREDECESSOR_LOOKUP=0 TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS=1"
  "accounts-on-import:$base TX2_ACCOUNT_CLAIMS=1 TX2_IMPORT_PIPELINE=1"
  "group-accounts:$base TX2_ACCOUNT_CLAIMS=1 TX2_GROUP_COMMIT=1"
  "group-accounts-general:TX2_SUBJECT_SAVE=0 TX2_ACCOUNT_CLAIMS=1 TX2_GROUP_COMMIT=1"
)
pre="-i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj"
fz="$pre -i /exp/s5/fuzz.clj"
s5="$pre -i /exp/s5/fuzz.clj -i /exp/s5/attack3_gate.clj -i /exp/s5/attack4_gate.clj -i /exp/s5/attack5_gate.clj"
case $mode in
  attack6) files="$s5 -i /exp/s5/attack6_gate.clj"; expr="(s5-attack6/main)" ;;
  rawtext6) files="$pre -i /exp/s5/fuzz.clj -i /exp/s5/rawtext6.clj"; expr="(s5-rawtext6/main)" ;;
  attack5) files="$s5"; expr="(s5-attack5/main)" ;;
  attack4) files="$pre -i /exp/s5/fuzz.clj -i /exp/s5/attack3_gate.clj -i /exp/s5/attack4_gate.clj"; expr="(s5-attack4/main)" ;;
  attack3) files="$pre -i /exp/s5/fuzz.clj -i /exp/s5/attack3_gate.clj"; expr="(s5-attack3/main)" ;;
  seventh) files="$s5 -i /exp/s5/attack6_gate.clj -i /exp/s7/seventh_gate.clj"; expr="(s7-seventh/main)" ;;
  sixth) files="$s5 -i /exp/s6/sixth_gate.clj"; expr="(s6-sixth/main)" ;;
  window) files="$fz -i /exp/s5/attack3_gate.clj -i /exp/s5/attack4_gate.clj -i /exp/s6/window_gate.clj"; expr="(s6-window/main)" ;;
  installs) files="$fz -i /exp/s6/installs_gate.clj"; expr="(s6-installs/main)" ;;
  ids) files="$fz -i /exp/s6/stored_ids_gate.clj"; expr="(s6-ids/main)" ;;
  accounts) files="$fz -i /exp/s6/accounts_gate.clj"; expr="(s6-accounts/main)" ;;
  fuzz6) files="$fz -i /exp/s6/fuzz6.clj"; expr="(s6-fuzz6/main)" ;;
  idents) files=""; expr="" ;;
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
  if [[ $mode == idents ]]; then
    cmd="cd /opt/datomic && java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp \"/opt/gateway/src:\$(bin/classpath)\" clojure.main /exp/s3/idents.clj"
  else
    cmd="mkdir -p /tmp/erasure && cd /opt/datomic && java -Xmx2g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp \"/opt/gateway/src:\$(bin/classpath)\" clojure.main $files -e '$expr'"
  fi
  docker run --rm --name "tx2-dxs7-clj-$$-$entry" --label dx-s7=clj --pull never --memory 3g \
    ${defaults[@]+"${defaults[@]}"} -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure -e PREP1_ATTEMPT=dx-s7-clj \
    -e S5_SEEDS -e S5_STEPS -e S5_ROUNDS -e S5_THREADS -e S5_PER_THREAD -e S5_ONLY -e S6_PAIRS -e S7_ONLY \
    ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
    -v "$lab:/exp:ro" --entrypoint /bin/bash "$image" -c "$cmd" > "$out/$mode-$entry.log" 2>&1 || status=1
  echo "$entry: $(grep -E '^DX-S[3567](R[0-9])?_(RESULT|IDENTS) ' "$out/$mode-$entry.log" | cut -c1-300 || echo 'no summary')"
done
echo "DX-S7_CLJ_EXIT $status"
exit "$status"
