#!/usr/bin/env bash
# [DX-RD7, third and fourth passes; R8-1] The reviews' plants (rd6/REVIEW-3.md R6-11 to R6-13 and its fourth and fifth
# reviews) as proofs of the writers' audit gate. Each run goes unchanged through the reviewer's runner (rd6/r3/clj-run.sh,
# one in-memory JVM on the head's image), and its audit line is then read by the gate itself (audit-gate.sh with that
# log as PRODUCTION_OUT and no memory settings), as the review ran it.
# [R8-1, rd8/REVIEW-1.md] The gate's exit code alone is not the verdict: the gate also exits 1 when a plant stopped
# before its audit ran ("0 audit lines"). A plant counts as caught only when
#   - its own result line is in its log (DX-RD6R3_PLANT with this plant's name), with planted true,
#   - the audit's failures are exactly the rule the plant targets (the table below), and
#   - the gate exits 1 with at least one failing database.
# A legitimate run (clean, root-clean, a real birth, a real fold) counts as passed only when its own result line is
# there, the audit ran (the gate read at least one database and one transaction), it reports no failure, and the gate
# exits 0. Anything else fails the proof, naming the run. One summary line per run (DX-RD7_R3_RUN) and a final verdict
# line (DX-RD7_R3_PLANTS pass|fail); the exit status is that verdict. One ordinary heavy token per run, one at a time:
#   DOCKER_HOST=<lab VM socket> bash lab/experiments/EXP-DX1/rd7/r3-plants.sh OUT IMAGE [HEAD_CHECKOUT]
# HEAD_CHECKOUT (default: this checkout) supplies rd7/audit.clj and the S5 harness. R3_PLANTS picks runs by name
# (default: all below). For the proof's own tests only: R3_DIR runs another copy of rd6/r3 (for example one with a
# plant's case renamed), and R3_TARGETS="name=rule ..." points a plant at another rule.
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}; image=${2:?image ID}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
head=${3:-$repo}
r3=${R3_DIR:-$repo/lab/experiments/EXP-DX1/rd6/r3}
[[ $out == /* && ! -e $out ]] || { echo "r3-plants.sh: give a new absolute output directory" >&2; exit 2; }
mkdir -p "$out"
cd "$repo" || exit 2
# run -> runner mode, setting, R3_PLANT (- for none), target: the audit rule the plant must break (a to e), or "pass"
spec() {
  case $1 in
    clean)             echo "plant server clean pass" ;;
    d-old-value)       echo "plant server d-old-value d" ;;      # an old row text again, revision unchanged
    e-reset)           echo "plant server e-reset e" ;;          # the revision set back to 1
    born-rename)       echo "plant server born-rename d" ;;      # a new ID and an old row text on an existing subject
    fold-other)        echo "plant server fold-other d" ;;       # a fold tag naming another subject
    fold-self)         echo "plant server fold-self d" ;;        # a fold tag naming this subject, its rows changed
    born-pre-datom)    echo "plant server born-pre-datom d" ;;   # an entity with an earlier datom given an ID and a row
    fold-retire)       echo "plant server fold-retire d" ;;      # a fold tag and a marker retiring a plain row
    birth-raw)         echo "plant server birth-raw pass" ;;     # legitimate: a real birth (ID, rows, marker at once)
    fold-mark-inline)  echo "root-plant ownerhead fold-mark-inline d" ;;   # a fold tag and a marker on an inline text
    mark-inline)       echo "root-plant ownerhead mark-inline d" ;;        # the same marker without the tag
    fold-swap-markers) echo "root-plant ownerhead fold-swap-markers d" ;;  # one fold retires one inline text, frees another
    fold-root-mask)    echo "root-plant ownerhead fold-root-mask d" ;;     # one fold adds an inline text's ID to the mask
    root-clean)        echo "root-plant ownerhead clean pass" ;;           # legitimate: the inline-root set-up alone
    fold-gate)         echo "fold-gate ownerhead - pass" ;;                # legitimate: real folds of four 40-row owners
    *) return 1 ;;
  esac
}
plants=${R3_PLANTS:-clean d-old-value e-reset born-rename fold-other fold-self born-pre-datom fold-retire birth-raw fold-mark-inline mark-inline fold-swap-markers fold-root-mask root-clean fold-gate}
for p in $plants; do spec "$p" > /dev/null || { echo "unknown run $p" >&2; exit 2; }; done
: > "$out/verdicts.txt"
for p in $plants; do
  read -r mode setting plant target < <(spec "$p")
  for kv in ${R3_TARGETS:-}; do [[ ${kv%%=*} == "$p" ]] && target=${kv#*=}; done
  [[ $plant == - ]] && plant=
  node lab/bin/heavy.mjs --label "DX-RD7-r3-$p" -- bash "$r3/clj-run.sh" "$out/$p" "$head" "$image" "$mode" "$setting" $plant \
    > "$out/$p.out" 2>&1
  run=$?
  log=$out/$p/$mode-$setting${plant:+-$plant}.log
  RD7_PLANT=r3-$p RD7_SETTINGS=" " bash "$here/audit-gate.sh" "$out/$p-gate" "$log" > "$out/$p-gate.out" 2>&1
  gate=$?
  python3 - "$p" "$mode" "${plant:-}" "$target" "$run" "$gate" "$log" "$out/$p-gate/summary.txt" >> "$out/verdicts.txt" <<'PY'
import json, os, sys
name, mode, plant, target, run, gate, log, summary = sys.argv[1:9]
gate = int(gate)
tag = "DX-RD6R3_FOLD_GATE" if mode == "fold-gate" else "DX-RD6R3_PLANT"
own = None
if os.path.exists(log):
    for line in open(log, errors="replace"):
        if line.startswith(tag + " "):
            j = json.loads(line.split(" ", 1)[1])
            if mode == "fold-gate" or j.get("plant") == (plant or "clean"):
                own = j
stack = {}
if os.path.exists(summary):
    body = open(summary).read().split(" ", 2)
    if len(body) == 3:
        stack = json.loads(body[2]).get("stack", {})
dbs, txs, failing = stack.get("databases") or 0, stack.get("transactions") or 0, stack.get("failing")
rules = sorted({r.split(":", 1)[0] for r in (own or {}).get("rules", [])})
why = []
if own is None:
    why.append(f"no {tag} line of its own (the run stopped before its result; runner exit {run})")
if not (dbs > 0 and txs > 0):
    why.append(f"the audit did not run (gate read {dbs} databases, {txs} transactions{': ' + stack['why'] if stack.get('why') else ''})")
if target == "pass":
    if own is not None and rules:
        why.append(f"a legitimate run broke rules {rules}")
    if failing not in (0,) or gate != 0:
        why.append(f"gate exit {gate}, failing databases {failing}")
    if own is not None and mode == "plant" and plant == "birth-raw" and own.get("planted") is not True:
        why.append("the birth was not written (planted false)")
    if own is not None and mode == "fold-gate" and not own.get("folds"):
        why.append("no fold was counted under the exception")
else:
    if own is not None and own.get("planted") is not True:
        why.append("planted false: the break was not written")
    if own is not None and rules != [target]:
        why.append(f"caught by rules {rules or 'none'}, not its target ({target})")
    if gate != 1 or not failing:
        why.append(f"gate exit {gate}, failing databases {failing}")
ok = not why
line = {"run": name, "target": target, "verdict": "pass" if ok else "fail", "gateExit": gate, "runnerExit": int(run),
        "planted": (own or {}).get("planted"), "rules": rules, "auditedDatabases": dbs, "auditedTransactions": txs,
        "failingDatabases": failing, "staleReads": (own or {}).get("reachCacheStale"), "why": why}
print("DX-RD7_R3_RUN " + json.dumps(line, separators=(",", ":")))
PY
  tail -1 "$out/verdicts.txt"
done
python3 - "$out/verdicts.txt" "$(git -C "$head" rev-parse --short HEAD)" <<'PY' | tee "$out/summary.txt"
import json, sys
runs = [json.loads(l.split(" ", 1)[1]) for l in open(sys.argv[1]) if l.startswith("DX-RD7_R3_RUN ")]
failed = [r["run"] for r in runs if r["verdict"] != "pass"]
ok = bool(runs) and not failed
print("DX-RD7_R3_PLANTS " + ("pass" if ok else "fail") + " " + json.dumps(
    {"head": sys.argv[2], "runs": len(runs), "caught": sorted(r["run"] for r in runs if r["target"] != "pass" and r["verdict"] == "pass"),
     "legitimatePassed": sorted(r["run"] for r in runs if r["target"] == "pass" and r["verdict"] == "pass"),
     "failed": failed}, separators=(",", ":")))
sys.exit(0 if ok else 1)
PY
exit "${PIPESTATUS[0]}"
