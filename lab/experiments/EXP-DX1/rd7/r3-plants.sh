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
# Both kinds of run must match the gate's audit of the run's own database. Legitimate runs (clean, root-clean,
# a real birth, a real fold) must report no failure and exit 0. One summary line per run (DX-RD7_R3_RUN), and one
# final line (DX-RD7_R3_PLANTS for the standing proof, DX-RD7_R3_DIAGNOSTIC for an override), with its own exit status.
# One ordinary heavy token per run, one at a time:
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
default_plants='clean d-old-value e-reset born-rename fold-other fold-self born-pre-datom fold-retire birth-raw fold-mark-inline mark-inline fold-swap-markers fold-root-mask root-clean fold-gate'
selection=${R3_PLANTS-$default_plants}
read -r -a plants <<< "${selection//$'\n'/ }"
read -r -a targets <<< "${R3_TARGETS:-}"
for p in ${plants[@]+"${plants[@]}"}; do spec "$p" > /dev/null || { echo "unknown run $p" >&2; exit 2; }; done
: > "$out/verdicts.txt"
for p in ${plants[@]+"${plants[@]}"}; do
  read -r mode setting plant expected_target < <(spec "$p")
  target=$expected_target
  for kv in ${targets[@]+"${targets[@]}"}; do [[ ${kv%%=*} == "$p" ]] && target=${kv#*=}; done
  [[ $plant == - ]] && plant=
  node lab/bin/heavy.mjs --label "DX-RD7-r3-$p" -- bash "$r3/clj-run.sh" "$out/$p" "$head" "$image" "$mode" "$setting" $plant \
    > "$out/$p.out" 2>&1
  run=$?
  log=$out/$p/$mode-$setting${plant:+-$plant}.log
  RD7_PLANT=r3-$p RD7_SETTINGS=" " bash "$here/audit-gate.sh" "$out/$p-gate" "$log" > "$out/$p-gate.out" 2>&1
  gate=$?
  python3 - "$p" "$mode" "$plant" "$target" "$expected_target" "$run" "$gate" "$log" "$out/$p-gate/summary.txt" <<'PY' | tee -a "$out/verdicts.txt"
import json, os, sys
name, mode, plant, target, expected_target, run, gate, log, summary = sys.argv[1:]
run, gate = int(run), int(gate)
tag = "DX-RD6R3_FOLD_GATE" if mode == "fold-gate" else "DX-RD6R3_PLANT"
own_lines = []
if os.path.exists(log):
    for line in open(log, errors="replace"):
        if line.startswith(tag + " "):
            j = json.loads(line.split(" ", 1)[1])
            if mode == "fold-gate" or j.get("plant") == (plant or "clean"):
                own_lines.append(j)
own = own_lines[0] if len(own_lines) == 1 else None
stack = {}
if os.path.exists(summary):
    body = open(summary).read().split(" ", 2)
    if len(body) == 3:
        stack = json.loads(body[2]).get("stack", {})
dbs, txs, failing = stack.get("databases") or 0, stack.get("transactions") or 0, stack.get("failing")
own = own or {}
own_rules = own.get("rules")
rules = sorted({r.split(":", 1)[0] for r in own_rules or []})
why = []
if len(own_lines) != 1:
    why.append(f"expected one {tag} line of its own, found {len(own_lines)} (runner exit {run})")
if not (dbs > 0 and txs > 0):
    why.append(f"the audit did not run (gate read {dbs} databases, {txs} transactions{': ' + stack['why'] if stack.get('why') else ''})")
database, transactions = own.get("database"), own.get("transactions")
matches = [d for d in stack.get("databaseAudits", []) if d.get("database") == database]
# [DX-TH3] Why: the audited database must be the one this fixture ran. Rejected: any nonempty audit or matching totals.
if not isinstance(database, str) or not database or type(transactions) is not int or transactions <= 0:
    why.append("the run did not report its database and a positive transaction count")
elif len(matches) != 1 or type(matches[0].get("transactions")) is not int or matches[0]["transactions"] != transactions:
    why.append(f"expected one gate audit of {database} with {transactions} transactions, got {matches}")
elif not isinstance(own_rules, list) or matches[0].get("rules") != own_rules:
    why.append(f"the gate's rules for {database} differ from the run's rules")
if expected_target != "pass" and target == "pass":
    why.append(f"cannot reclassify a plant targeting ({expected_target}) as a legitimate run")
if target == "pass":
    if rules:
        why.append(f"a legitimate run broke rules {rules}")
    if failing != 0 or gate != 0 or run != 0:
        why.append(f"runner exit {run}, gate exit {gate}, failing databases {failing}")
    if mode == "plant" and plant == "birth-raw" and own.get("planted") is not True:
        why.append("the birth was not written (planted false)")
    if mode == "fold-gate" and not own.get("folds"):
        why.append("no fold was counted under the exception")
else:
    if own.get("planted") is not True:
        why.append("planted false: the break was not written")
    if rules != [target]:
        why.append(f"caught by rules {rules or 'none'}, not its target ({target})")
    if gate != 1 or run != 1 or not failing:
        why.append(f"runner exit {run}, gate exit {gate}, failing databases {failing}")
ok = not why
line = {"run": name, "target": target, "verdict": "pass" if ok else "fail", "gateExit": gate, "runnerExit": run,
        "database": database, "transactions": transactions, "planted": own.get("planted"), "rules": rules,
        "auditedDatabases": dbs, "auditedTransactions": txs, "failingDatabases": failing,
        "staleReads": own.get("reachCacheStale"), "why": why}
print("DX-RD7_R3_RUN " + json.dumps(line, separators=(",", ":")))
PY
done
python3 - "$out/verdicts.txt" "$(git -C "$head" rev-parse HEAD)" ${plants[@]+"${plants[@]}"} <<'PY' | tee "$out/summary.txt"
import json, os, sys
runs = [json.loads(l.split(" ", 1)[1]) for l in open(sys.argv[1]) if l.startswith("DX-RD7_R3_RUN ")]
requested = sys.argv[3:]
reported = [r["run"] for r in runs]
failed = [r["run"] for r in runs if r["verdict"] != "pass"]
ok = (bool(sys.argv[2]) and bool(requested) and len(set(requested)) == len(requested)
      and requested == reported and not failed)
# [DX-TH3] Why: a proof self-test cannot stand in for the unmodified matrix.
# Rejected: labeling selected cases or replacement fixtures as the standing proof.
overrides = {k: os.environ[k] for k in ("R3_DIR", "R3_TARGETS", "R3_PLANTS", "R3_SRC") if k in os.environ}
tag = "DX-RD7_R3_DIAGNOSTIC" if overrides else "DX-RD7_R3_PLANTS"
print(tag + " " + ("pass" if ok else "fail") + " " + json.dumps(
    {"head": sys.argv[2], "runs": len(runs), "requested": requested, "missing": sorted(set(requested) - set(reported)),
     "missingControls": sorted({"clean", "root-clean"} - set(reported)), **overrides,
     "caught": sorted(r["run"] for r in runs if r["target"] != "pass" and r["verdict"] == "pass"),
     "legitimatePassed": sorted(r["run"] for r in runs if r["target"] == "pass" and r["verdict"] == "pass"),
     "failed": failed}, separators=(",", ":")))
sys.exit(0 if ok else 1)
PY
exit "${PIPESTATUS[0]}"
