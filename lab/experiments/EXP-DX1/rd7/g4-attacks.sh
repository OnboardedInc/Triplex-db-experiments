#!/usr/bin/env bash
# [DX-RD7] Standing gate G4 (rd6/REVIEW-2.md): the review's attacks (rd6/attacks.clj) under the default (both
# pinned-read options on, the guard installed) in its 9 writer settings, every scope audited. Fails on any failed or
# erroring test, on a planted break whose scope passes the audit, and on a product-writer scope that fails it. One
# command, one exit code, one summary line (DX-RD7_G4 pass|fail). One ordinary heavy token:
#   DOCKER_HOST=<lab VM socket> DX_RD7_IMAGE=<the head's image ID> node lab/bin/heavy.mjs --label DX-RD7-g4 -- bash lab/experiments/EXP-DX1/rd7/g4-attacks.sh OUT
# Run it on any change to pinned.clj, group_cut.clj, group_cut_guard.clj, the short-cut's rule in cross_index.clj, or
# the pinned paths of lean.clj and reach.clj.
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory}
[[ $out == /* && ! -e $out ]] || { echo "g4-attacks.sh: give a new absolute output directory" >&2; exit 2; }
mkdir -p "$out"; here=$(cd "$(dirname "$0")" && pwd)
settings=${G4_SETTINGS:-server grouped ownerhead serial general index import hints accounts}
bash "$here/clj-run.sh" "$out/attack" attack "$settings" > "$out/run.log" 2>&1
status=$?
python3 - "$out" "$status" "$settings" <<'PY'
import glob, json, os, sys
out, status, settings = sys.argv[1], int(sys.argv[2]), sys.argv[3].split()
# The review's tests that plant a break on purpose: their scope must fail the audit. Every other scope must pass it.
planted = {"a-retraction-without-an-assertion", "a-retraction-then-reassertion-and-a-moved-datom", "grouped-saves-and-the-cut-lookup"}
ok, per, problems = status == 0, {}, []
for s in settings:
    p = os.path.join(out, "attack", f"attack-{s}.log")
    res, tests = None, {}
    for line in open(p, errors="replace") if os.path.exists(p) else []:
        tag, _, body = line.partition(" ")
        if tag == "DX-RD6_RESULT": res = json.loads(body)
        if tag == "DX-RD7_AUDIT_TEST":
            j = json.loads(body); tests[j["test"]] = j
    if not res or res["fail"] or res["error"]:
        problems.append(f"{s}: tests {res and (res['fail'], res['error'])}"); ok = False
    # [R8-1, the same weakness] a planted test that never opened its scope prints no audit line, and a missing line was
    # not a failure: each planted test must be present and failing, and at least one product scope must be audited
    need = {"a-retraction-without-an-assertion", "a-retraction-then-reassertion-and-a-moved-datom"} | (
        {"grouped-saves-and-the-cut-lookup"} if s == "grouped" else set())
    missing = sorted(t for t in need if tests.get(t, {}).get("failingScopes", 0) == 0)
    if missing:
        problems.append(f"{s}: planted tests not caught or not run: {missing}"); ok = False
    if sum(j.get("scopes", 0) for t, j in tests.items() if t not in planted) == 0:
        problems.append(f"{s}: no product-writer scope was audited"); ok = False
    for t, j in tests.items():
        failing = j.get("failingScopes", 0) > 0
        if (t in planted) != failing:
            problems.append(f"{s}: {t} failingScopes {j.get('failingScopes')}"); ok = False
    per[s] = {"tests": res and res["test"], "fail": res and res["fail"], "error": res and res["error"],
              "plantedFailing": sorted(t for t in tests if t in planted and tests[t].get("failingScopes", 0) > 0),
              "productScopes": sum(j["scopes"] for t, j in tests.items() if t not in planted)}
line = "DX-RD7_G4 " + ("pass " if ok else "fail ") + json.dumps({"settings": per, "problems": problems}, separators=(",", ":"))
open(os.path.join(out, "summary.txt"), "w").write(line + "\n"); print(line)
sys.exit(0 if ok else 1)
PY
