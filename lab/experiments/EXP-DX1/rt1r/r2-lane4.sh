#!/usr/bin/env bash
# [DX-RT1 review 2] Lane 4, one heavy slot: the load fix's gate (paired, suites, lr1) on the journal branch and on both
# branches merged, each from CHECKOUT (a scratch checkout this lane moves: first to f6f9c49dc, then to AB): B against
# b75d15488 and its race step against 060ad0fdd; AB against BASEA and its race step against RACEA.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt1r/r2-lane4.sh OUT CHECKOUT AB BASEA RACEA
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; co=${2:?checkout}; ab=${3:?}; basea=${4:?}; racea=${5:?}
[[ $out == /Users/* && ! -e $out ]] || { echo "r2-lane4.sh: give a new absolute output directory under /Users" >&2; exit 2; }
mkdir -p "$out"; status=0
run() { # name base race-base
  echo "RT1R2_STEP $1 $(git -C "$co" rev-parse HEAD) $(date -u +%T)"
  B2_GATE_PHASES="paired suites lr1" bash "$co/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out/$1-gate" "$2" > "$out/$1-gate.out" 2>&1 || echo "RT1R2 $1 gate exit nonzero (base-side race cases expected to fail against a base with the load fix)"
  grep -E "^(B2_PAIRED_COMPARE|B2_SUITES (base|this)|LR2C_INVENTORY|LR1R_SERVED_SUMMARY|LR1R_IDENTS|LR1R_COMPARE|LR1_SUMMARY|LR1 )" "$out/$1-gate.out" | cut -c1-300
  B2_GATE_PHASES=lr1 LR1_STEPS=race bash "$co/lab/experiments/EXP-DX1/b2-keys/gate.sh" "$out/$1-race" "$3" > "$out/$1-race.out" 2>&1 || status=1
  grep -E "^(LR1_SUMMARY|LR1 )" "$out/$1-race.out" | cut -c1-200
}
git -C "$co" checkout -q --detach f6f9c49dc && run B b75d15488 060ad0fdd
git -C "$co" checkout -q --detach "$ab" && run AB "$basea" "$racea"
echo "RT1R2_LANE4_EXIT $status $(date -u +%T)"
exit $status
