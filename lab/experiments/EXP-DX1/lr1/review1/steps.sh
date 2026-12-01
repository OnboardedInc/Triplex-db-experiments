#!/usr/bin/env bash
# [DX-LR1R] The review's multi-JVM steps, one ordinary heavy token each:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LR1R-<step> -- \
#     bash lab/experiments/EXP-DX1/lr1/review1/steps.sh STEP OUT_DIR IMAGE_ID SIDE [N]
# STEP idents: idents-served.clj in b2-keys/gate.sh's eleven writer settings plus import (Q4);
#      paired: b2-keys/paired.clj after serve-first.clj, with removals and with none (Q5);
#      served: N fresh-JVM trials of served.clj (Q2, Q6).
set -uo pipefail
step=${1:?step}; out=${2:?out}; image=${3:?image}; side=${4:?side}; n=${5:-4}
here=$(cd "$(dirname "$0")" && pwd); x=$(cd "$here/../.." && pwd)
run() { bash "$here/run.sh" "$out" "$image" "$@"; }
case $step in
  idents)
    server="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1"
    settings=("base:TX2_SUBJECT_SAVE=0" "server:$server" "server-wide:$server TX2_SUBJECT_WIDE=1"
      "server-wide-hints:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_HINTS=1 TX2_GENERAL_PREFETCH=1"
      "serial-retire:$server TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1"
      "owner-head:$server TX2_SUBJECT_OWNER_HEAD=1" "several:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1"
      "create:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
      "questions:$server TX2_ID_LISTS=1 TX2_SWEEP=1" "index:$server TX2_CROSS_INDEX=1"
      "accounts:$server TX2_SUBJECT_WIDE=1 TX2_ACCOUNT_CLAIMS=1"
      "import:$server TX2_IMPORT_WHOLE_SUBJECT=1 TX2_READ_SET_BOUND=1")
    for entry in "${settings[@]}"; do
      envs=(); for kv in ${entry#*:}; do envs+=(-e "$kv"); done
      run "idents-$side-${entry%%:*}" '(load-file "/review/idents-served.clj")' "${envs[@]}"
    done ;;
  paired)
    form='(load-file "/review/serve-first.clj") (load-file "/lab/regression.clj") (load-file "/lab/paired.clj") (b2-paired/main)'
    mounts=(-v "$x/wfix1/regression.clj:/lab/regression.clj:ro" -v "$x/b2-keys/paired.clj:/lab/paired.clj:ro" -e TRIPLEX_ERASURE_SHRED_GRACE_MS=0)
    run "paired-$side-removals" "$form" "${mounts[@]}"
    run "paired-$side-none" "$form" "${mounts[@]}" -e PAIRED_NO_REMOVALS=1 ;;
  served)
    for i in $(seq 1 "$n"); do run "served-$side-$i" '(load-file "/review/served.clj")'; done ;;
  rest)
    bash "$0" paired "$out" "$image" "$side"; bash "$0" served "$out" "$image" "$side" "$n" ;;
  *) echo "steps.sh: unknown step $step" >&2; exit 2 ;;
esac
