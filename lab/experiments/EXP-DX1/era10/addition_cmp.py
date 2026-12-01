"""[DX-ERA10] era10/addition.sh's verdict. Passes only when, for every setting given:
- every CONTROL is stored on both sources (each shape is a valid save on its own);
- the head: no ERA10_VIOLATION, every raced shape's late transaction refused at the serial point and nothing stored,
  every addition answered 200;
- both sources printed their summary.
Prints the one branch's raced outcomes beside the head's (the one branch's violations are the fault reproduced).
Usage: python3 -I addition_cmp.py OUT_DIR SETTING...
"""
import json
import sys

out, settings = sys.argv[1], sys.argv[2:]
ok = True


def read(side, s):
    found = {"add": {}, "violations": [], "summary": None}
    try:
        lines = open(f"{out}/{side}-{s}.log", encoding="utf-8").read().splitlines()
    except OSError:
        return found
    for line in lines:
        tag, _, rest = line.partition(" ")
        if tag == "ERA10_ADD":
            m = json.loads(rest)
            found["add"][str(m["shape"])] = m
        elif tag == "ERA10_VIOLATION":
            found["violations"].append(json.loads(rest))
        elif tag == "ERA10_ADD_SUMMARY":
            found["summary"] = json.loads(rest)
    return found


for s in settings:
    one, head = read("one", s), read("head", s)
    print(f"== {s}: violations one {len(one['violations'])}, head {len(head['violations'])}")
    good = one["summary"] is not None and head["summary"] is not None and not head["violations"]
    for shape in ("plain", "derived", "replay", "delivery", "type"):
        a, b = one["add"].get(shape), head["add"].get(shape)
        fmt = lambda m: "missing" if m is None else (
            f"answer {m['answer']}, addition {m['addition']}, late {m['late']}, stored {m['stored']}"
            + (f", control {m['control']}" if "control" in m else "")
            + (f", later a {m['laterA']} b {m['laterB']}" if "laterA" in m else ""))
        print(f"  {shape:8} one:  {fmt(a)}")
        print(f"  {shape:8} head: {fmt(b)}")
        if b is None:
            good = False
            continue
        if "control" in b and (b["control"] != [200, None] or (a and a.get("control") != [200, None])):
            print(f"  FAILED: {shape}'s control was not stored")
            good = False
        if b["late"] == "committed" or b["stored"] != "absent" or b["addition"] != [200, None]:
            print(f"  FAILED: {shape} on the head (the late transaction must be refused and the addition stored)")
            good = False
    for v in head["violations"]:
        print(f"  HEAD VIOLATION {v}")
    ok = ok and good
    print(f"  {s}: {'OK' if good else 'FAILED'}")
print(f"ERA10_ADD_CMP {'OK' if ok else 'FAILED'}")
sys.exit(0 if ok else 1)
