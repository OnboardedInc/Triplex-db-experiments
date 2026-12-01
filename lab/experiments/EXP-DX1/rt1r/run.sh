#!/usr/bin/env bash
# [DX-RT1 review] The reviewer's in-process tests on a tree's gateway sources (pinned lab runtime, the tree's sources and
# this branch's lab tests mounted read-only; nothing written outside OUT):
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/rt1r/run.sh OUT TREE WHAT ["alloff server group"]
# WHAT: attack (rt1r/attack.clj; RT1R_ONLY=tails,spellings,other,journal,tails2,race,race-route narrows it), rawtext6
# (s5/rawtext6.clj), attack6 (s5/attack6_gate.clj after attack3 to attack5, whose helpers it uses; needs the save line's
# code in TREE and its lab files: set RT1R_LAB to that tree's lab/experiments/EXP-DX1).
# Settings: alloff (no TX2_ variable), server (the card), group (TX2_GROUP_COMMIT=1), and the sixth review's account
# settings (s5/clj-run3.sh at 28bfa1dea: its defaults, then the setting's values): accounts-on, accounts-on-nopred,
# accounts-on-general, accounts-on-serial, group-accounts.
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; what=${3:?attack or rawtext6}; wanted=${4:-alloff server group}
[[ $out == /Users/* && ! -e $out ]] || { echo "run.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "run.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
lab=${RT1R_LAB:-$(cd "$here/.." && pwd)}
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1R_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "RT1R_RUN $what image $image tree-head $(git -C "$tree" rev-parse HEAD 2>/dev/null) tests-head $(git -C "$here" rev-parse HEAD)" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway > "$out/tree-dirty" 2>/dev/null
git -C "$here" status --short -- . ../s5 ../s6 > "$out/tests-dirty" 2>/dev/null
card="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1 TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
java="java -Xmx2g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/tree/codec-spec.json -cp \"/opt/tree/src:\$(bin/classpath)\""
loads="-i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj -i /exp/s5/fuzz.clj"
case $what in
  attack) cmd="$java clojure.main $loads -i /exp/rt1r/attack.clj -e '(rt1r-attack/main)'" ;;
  rawtext6) cmd="$java clojure.main $loads -i /exp/s5/rawtext6.clj -e '(s5-rawtext6/main)'" ;;
  attack6) cmd="$java clojure.main $loads -i /exp/s5/attack3_gate.clj -i /exp/s5/attack4_gate.clj -i /exp/s5/attack5_gate.clj -i /exp/s5/attack6_gate.clj -e '(s5-attack6/main)'" ;;
  *) echo "run.sh: $what?" >&2; exit 2 ;;
esac
status=0
for entry in $wanted; do
  base="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 TX2_SUBJECT_PREFETCH=0 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
  defaults="TX2_GROUP_COMMIT=0 TX2_LIVE_PRIORITY=0 TX2_PREDECESSOR_LOOKUP=1 TX2_LEAN_NATIVE_QUERY=1 TX2_LEAN_NATIVE_LOG=1"
  case $entry in alloff) line="" ;; server) line=$card ;; group) line="TX2_GROUP_COMMIT=1" ;;
    accounts-on) line="$defaults $base TX2_ACCOUNT_CLAIMS=1" ;;
    accounts-on-nopred) line="$defaults $base TX2_ACCOUNT_CLAIMS=1 TX2_PREDECESSOR_LOOKUP=0 TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS=1" ;;
    accounts-on-general) line="$defaults TX2_SUBJECT_SAVE=0 TX2_ACCOUNT_CLAIMS=1" ;;
    accounts-on-serial) line="$defaults $base TX2_ACCOUNT_CLAIMS=1 TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1" ;;
    group-accounts) line="$defaults $base TX2_ACCOUNT_CLAIMS=1 TX2_GROUP_COMMIT=1" ;;
    *) echo "setting $entry?" >&2; exit 2 ;; esac
  envs=(); for kv in $line; do envs+=(-e "$kv"); done
  docker run --rm --name "tx2-dxrt1r-$what-$$-$entry" --label dx-rt1r=clj --pull never --memory 3g \
    -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure -e RT1R_ONLY -e RT1R_RACE_ROUNDS -e RT1R_RACE_ROUTE_ROUNDS -e S5_ONLY ${envs[@]+"${envs[@]}"} \
    -v "$tree/packages/datomic/gateway/src:/opt/tree/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/tree/codec-spec.json:ro" \
    -v "$lab:/exp:ro" --entrypoint /bin/bash "$image" -c "mkdir -p /tmp/erasure && cd /opt/datomic && $cmd" > "$out/$what-$entry.log" 2>&1 || status=1
  echo "$entry: $(grep -hE '^(RT1R|DX-S5R6)_RESULT ' "$out/$what-$entry.log" | cut -c1-300)"
done
exit "$status"
