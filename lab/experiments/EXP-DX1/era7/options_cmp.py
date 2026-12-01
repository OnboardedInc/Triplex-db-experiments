"""[DX-ERA7] era7/options.sh's verdict. Passes only when:
- every option off (`off`): every ERA7_OPT line is the same on both sources, except V8's rule lookups (the one branch
  looks the rule up once on an unprotected database's frontier, the head never);
- the head: V3 refused by guard! first and nothing recorded, in both settings; V2 with the rule and the requirement on,
  a save stating frameSourceK neither counted nor refused, one stating neither counted and refused 409
  RemovalStampRequired, one stating removalSeen neither; V8 no rule lookup and the one branch's answer.
Prints the one branch's lines beside the head's, and ERA7_OPT_CMP OK or FAILED.
Usage: python3 -I options_cmp.py OUT_DIR
"""
import json
import sys

out = sys.argv[1]


def read(side, setting):
    found = {}
    for line in open(f"{out}/{side}-{setting}.log", encoding="utf-8"):
        if line.startswith("ERA7_OPT "):
            _, tag, rest = line.rstrip("\n").split(" ", 2)
            found[tag] = json.loads(rest)
    return found


ok = True
def check(cond, what):
    global ok
    ok = ok and cond
    print(f"  {'ok' if cond else 'FAILED'}: {what}")


for setting in ("off", "rule"):
    one, head = read("one", setting), read("head", setting)
    print(f"== {setting}")
    for tag in ("V3", "V2", "V8"):
        print(f"  {tag} one  {json.dumps(one.get(tag))}")
        print(f"  {tag} head {json.dumps(head.get(tag))}")
    check(all(t in head and t in one for t in ("V3", "V2", "V8")), "every case ran on both sources")
    if not ok:
        continue
    h3, h2, h8 = head["V3"], head["V2"], head["V8"]
    check(h3["answer"] == [409, "GuardMarker"] and h3["declinedRecorded"] == 0 and not h3["stored"],
          "V3: guard! refuses first, nothing recorded, nothing stored")
    check(h8["ruleLookups"] == 0 and h8["answer"] == one["V8"]["answer"] and h8["body"] == one["V8"]["body"],
          "V8: no rule lookup on an unprotected database's frontier, the same answer")
    if setting == "off":
        check(one["V3"] == h3 and one["V2"] == h2, "every option off: V3 and V2 the same on both sources")
    else:
        check(h2["frameSourceKOnly"] == {"answer": [200, None], "counted": 0},
              "V2: a save stating frameSourceK is neither counted nor refused")
        check(h2["neither"] == {"answer": [409, "RemovalStampRequired"], "counted": 1},
              "V2: a save stating neither is counted and refused")
        check(h2["removalSeen"] == {"answer": [200, None], "counted": 0}, "V2: a save stating removalSeen is stored")
print(f"ERA7_OPT_CMP {'OK' if ok else 'FAILED'}")
sys.exit(0 if ok else 1)
