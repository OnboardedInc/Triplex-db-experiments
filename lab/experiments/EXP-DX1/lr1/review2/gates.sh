#!/usr/bin/env bash
# [DX-LR1R2] The key gate's lr1 phase of the pinned branch, run from a detached checkout of it, as the merge agent would
# run it; then the same phase with `(load-answer-path!)` deleted from serve! (F2's counterfactual), restored after:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LR1R2-gate -- \
#     bash lab/experiments/EXP-DX1/lr1/review2/gates.sh clean|mutated PIN_CHECKOUT NEW_OUT_DIR
# clean:   B2_GATE_PHASES=lr1, steps static race inventory served entries hook2 throws (idents and paired run
#          separately, review1/steps.sh, on images built from each commit)
# mutated: steps static served entries, with the hook's call removed from serve! in PIN_CHECKOUT's main.clj
set -uo pipefail
mode=${1:?clean or mutated}; pin=${2:?checkout}; out=${3:?new output dir}
main=packages/datomic/gateway/src/triplex/gateway/main.clj
export B2_GATE_PHASES=lr1 B2_GATE_PREFIX=tx2-dxlr1r-gate B2_GATE_HOLDER=DX-LR1R
case $mode in
  clean)
    [[ -z $(git -C "$pin" status --porcelain -- packages) ]] || { echo "gates.sh: checkout not clean" >&2; exit 2; }
    LR1_STEPS="static race inventory served entries hook2 throws" bash "$pin/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out" 65a851d1b
    echo "LR1R2_GATE clean exit=$?" ;;
  mutated)
    python3 -I - "$pin/$main" <<'PY' || exit 2
import sys
p = sys.argv[1]; t = open(p).read()
old = "  ;; [DX-LR1] before the key-shred worker starts and before Jetty accepts a request\n  (load-answer-path!)\n  (envelope/start!)"
assert t.count(old) == 1, "serve! hook call not found once"
open(p, "w").write(t.replace(old, "  ;; [DX-LR1] before the key-shred worker starts and before Jetty accepts a request\n  (envelope/start!)"))
PY
    git -C "$pin" diff --stat -- "$main"
    LR1_STEPS="static served entries" bash "$pin/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out" 65a851d1b
    code=$?
    git -C "$pin" checkout -- "$main"
    echo "LR1R2_GATE mutated exit=$code restored=$([[ -z $(git -C "$pin" status --porcelain -- packages) ]] && echo yes || echo NO)" ;;
esac
