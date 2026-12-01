"""[DX-S7] R6-4's answer table on two trees: every DX-S7_ANSWER line (route x body x setting on and off, in each writer
setting) of a base run and a head run of s7/seventh_gate.clj (mode seventh, S7_ONLY=bodies), compared case by case.
Prints every difference; exits 0 only when the differences are exactly R6-4's: a transact, fence or settings body that
is JSON but not an object (a number, a string, true, false) answered 400 InvalidValue on the head.
    python3 -I lab/experiments/EXP-DX1/s7/answers.py BASE_RUN_DIR HEAD_RUN_DIR
"""
import glob, json, os, sys

SCALARS = {"a number", "a negative decimal", "a string", "an empty string", "true", "false"}
WRITE = {"v1/transact", "v1/fence", "v1/settings"}


def table(folder):
    out = {}
    for f in sorted(glob.glob(os.path.join(folder, "seventh-*.log"))):
        setting = os.path.basename(f)[len("seventh-"):-len(".log")]
        for line in open(f, errors="replace"):
            if line.startswith("DX-S7_ANSWER "):
                r = json.loads(line[len("DX-S7_ANSWER "):])
                out[(setting, r["settingOn"], r["route"], r["body"])] = tuple(r["answer"])
    return out


base, head = table(sys.argv[1]), table(sys.argv[2])
ok = set(base) == set(head) and len(base) > 0
print(f"DX-S7_ANSWERS cases base {len(base)} head {len(head)} same keys {set(base) == set(head)}")
expected = unexpected = 0
for k in sorted(set(base) | set(head), key=str):
    b, h = base.get(k), head.get(k)
    if b == h:
        continue
    setting, on, route, body = k
    if route in WRITE and body in SCALARS and h == (400, "InvalidValue"):
        expected += 1
        print("DX-S7_ANSWERS R6-4", json.dumps({"setting": setting, "settingOn": on, "route": route, "body": body, "base": b, "head": h}))
    else:
        unexpected += 1
        ok = False
        print("DX-S7_ANSWERS UNEXPECTED", json.dumps({"setting": setting, "settingOn": on, "route": route, "body": body, "base": b, "head": h}))
print(f"DX-S7_ANSWERS changed {expected} as R6-4, {unexpected} other; {'OK' if ok else 'FAIL'}")
sys.exit(0 if ok else 1)
