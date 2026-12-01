#!/usr/bin/env bash
# [DX-RT2] The standing gate of the journal rule: one command, one exit code (0 only when every part passes).
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/rt2/gate.sh OUT [TREE]
# TREE (default: this checkout) is the gateway tree under test; the tests are this checkout's. Parts, in order:
#   1. rt2/journal_gate.clj, every option off, the card and group commit: every journal shape that does not describe
#      its save's facts (R1-3 and the builder's 8b, sealed and unsealed) refused 400 with nothing stored and 0 plain
#      copies after the removal on request; the controls stored (the journal as the save line's frame writes it, an
#      update that retires, the SDK's number spelling of 2^69 in rows and texts, in rows mode, the compact map, the
#      ordered frame and fresh texts); the journal audit
#      (rt2/journal_audit.clj) reports each planted kind and nothing on the controls;
#   2. the first review's journal cases (rt1r/attack.clj `journal`, unchanged), every option off, the card and group
#      commit: each refused, with 0 plain copies and a feed that names no other account's entity.
# About 1 minute on the Mac under load (diagnostic).
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}
here=$(cd "$(dirname "$0")" && pwd)
tree=${2:-$(git -C "$here" rev-parse --show-toplevel)}
[[ $out == /Users/* && ! -e $out ]] || { echo "gate.sh: give a new absolute output directory under /Users" >&2; exit 2; }
mkdir -p "$out"
status=0
echo "DX-RT2_GATE tree $tree tree-head $(git -C "$tree" rev-parse HEAD 2>/dev/null) tests-head $(git -C "$here" rev-parse HEAD) started $(date -u +%FT%TZ)"
bash "$here/run.sh" "$out/journal" "$tree" "alloff server group" || { echo "DX-RT2_GATE part 1 (journal gate and audit) FAILED"; status=1; }
RT1R_ONLY=journal bash "$here/../rt1r/run.sh" "$out/review" "$tree" attack "alloff server group" \
  || { echo "DX-RT2_GATE part 2 (the first review's journal cases) FAILED"; status=1; }
# The review's journal cases print what happened and assert little (they were written to show the fault), so the gate
# reads their lines: 9 cases per setting, each refused 400, no plain copy, no feed naming another account's entity.
python3 -I - "$out/review" <<'PY2' || { echo "DX-RT2_GATE part 2 (the review's case lines) FAILED"; status=1; }
import glob, json, sys
bad = 0
for log in sorted(glob.glob(sys.argv[1] + "/attack-*.log")):
    cases = [json.loads(l.split(" ", 1)[1]) for l in open(log) if l.startswith("RT1R_CASE ")]
    wrong = [c["case"] for c in cases if c["save"][0] != 400 or c.get("after", {}).get("plainInStore", 0)
             or c.get("before", {}).get("plainInStore", 0) or c.get("feedNamesVictim") or c.get("feedHasFeedValue")]
    print(f"DX-RT2_GATE review {log.rsplit('/', 1)[1]}: {len(cases)} cases, {len(cases) - len(wrong)} refused clean, wrong {wrong}")
    bad += len(wrong) + (len(cases) != 9)
sys.exit(1 if bad else 0)
PY2
echo "DX-RT2_GATE_EXIT $status $(date -u +%FT%TZ)"
exit "$status"
