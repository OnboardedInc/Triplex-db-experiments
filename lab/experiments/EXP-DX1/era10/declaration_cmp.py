"""[DX-ERA10, fix 2] era10/declaration.sh's verdict. Passes only when, for every setting given:
- both sources printed their summary, and the head says it has the check (fixed true);
- the head: no ERA10_VIOLATION, and every case listed below printed;
- the one branch: the fault reproduced, for its stated reason: staged-holds and addition-holds each carry the
  violation "a declaration over an attribute that holds values is refused", and staged-holds also "no read answers
  503" (the 503 the server session's preparation found).
Prints each case's observation on both sources side by side. Exit status 0 only on ERA10_DECL_CMP OK.
Usage: python3 -I declaration_cmp.py OUT_DIR SETTING...
"""
import json
import sys

out, settings = sys.argv[1], sys.argv[2:]
EVERY = ["staged-holds", "staged-history", "staged-clean", "staged-race-after", "addition-holds", "addition-history",
         "addition-number", "replay-control"]
FIXED = ["staged-bound", "staged-race-during", "pending", "race-before", "crash", "crash-holds", "concurrent",
         "concurrent-holds", "addition-bound"]
HOLDS = "a declaration over an attribute that holds values is refused (409 ProtectedAttributeHoldsValues)"
READ = "no read answers 503 after a declaration"
ok = True


def read(side, s):
    found = {"decl": {}, "violations": [], "summary": None, "measure": None}
    try:
        lines = open(f"{out}/{side}-{s}.log", encoding="utf-8").read().splitlines()
    except OSError:
        return found
    for line in lines:
        tag, _, rest = line.partition(" ")
        if tag == "ERA10_DECL":
            m = json.loads(rest)
            found["decl"][m["case"]] = m
        elif tag == "ERA10_VIOLATION":
            found["violations"].append(json.loads(rest))
        elif tag == "ERA10_DECL_SUMMARY":
            found["summary"] = json.loads(rest)
        elif tag == "ERA10_MEASURE":
            found["measure"] = json.loads(rest)
    return found


def brief(m):
    if m is None:
        return "missing"
    return json.dumps({k: v for k, v in m.items() if k not in ("setting", "case")}, sort_keys=True)


for s in settings:
    one, head = read("one", s), read("head", s)
    print(f"== {s}: violations one {len(one['violations'])}, head {len(head['violations'])}")
    good = one["summary"] is not None and head["summary"] is not None and head["summary"].get("fixed") is True
    if not good:
        print("  FAILED: a summary is missing, or the head has no check")
    good = good and not head["violations"]
    for case in EVERY + FIXED:
        print(f"  {case:18} one:  {brief(one['decl'].get(case)) if case in EVERY else 'n/a (no check on this source)'}")
        print(f"  {case:18} head: {brief(head['decl'].get(case))}")
        if case not in head["decl"]:
            print(f"  FAILED: {case} did not print on the head")
            good = False
    for case, rules in (("staged-holds", [HOLDS, READ]), ("addition-holds", [HOLDS])):
        seen = {v.get("rule") for v in one["violations"] if v.get("case") == case}
        for rule in rules:
            if rule not in seen:
                print(f"  FAILED: the one branch's {case} does not reproduce: {rule}")
                good = False
    for v in head["violations"]:
        print(f"  HEAD VIOLATION {json.dumps(v, sort_keys=True)}")
    if head["measure"]:
        print(f"  MEASURE {json.dumps(head['measure'], sort_keys=True)}")
    ok = ok and good
    print(f"  {s}: {'OK' if good else 'FAILED'}")
print(f"ERA10_DECL_CMP {'OK' if ok else 'FAILED'}")
sys.exit(0 if ok else 1)
