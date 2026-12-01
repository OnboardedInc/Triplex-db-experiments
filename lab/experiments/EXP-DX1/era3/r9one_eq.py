# [DX-INT11] The r9one cases (review9one.clj) of the one branch's previous head against the head under test, once the
# one branch already carries the removal line: every case equal on both sides, field for field. The reviewer's
# r9one_cmp.py stays the control against f3d229a76 (rows 3 and 4 there); this is its equality half. Exits 0 exactly when
# both runs end with 0 violations, both ran the same cases, and every case's answers and stored outcomes are equal.
#   python3 -I r9one_eq.py PREVIOUS_HEAD_RUN_DIR HEAD_RUN_DIR file|pg
import json, sys

one_dir, head_dir, authority = sys.argv[1:4]

def cases(d):
    out, summary = {}, None
    for line in open(f"{d}/run.log", errors="replace"):
        if line.startswith("ERA3_R9 "):
            body = line.split(" ", 2)[2]
            v = json.loads(body)
            key = v["label"].replace("/one/", "/").replace("/head/", "/").replace("/one", "").replace("/head", "")
            out[key] = {k: x for k, x in v.items() if k != "label"}
        elif line.startswith("ERA3_SUMMARY"):
            summary = line.strip()
    return out, summary

a, sa = cases(one_dir)
b, sb = cases(head_dir)
ok = True
def report(good, text):
    global ok
    ok = ok and good
    print(("OK   " if good else "FAIL ") + text)

for s, name in ((sa, "previous head"), (sb, "head")):
    report(s is not None and ":violations 0" in s, f"{name} summary: {s}")
report(set(a) == set(b) and len(a) > 0, f"cases: previous head {sorted(a)} head {sorted(b)}")
for key in sorted(set(a) & set(b)):
    x, y = a[key], b[key]
    report(x == y, f"{key} equal" + ("" if x == y else f": previous head {json.dumps(x, sort_keys=True)} head {json.dumps(y, sort_keys=True)}"))
print("INT11_R9ONE_EQ", "OK" if ok else "DIFFER", authority, f"{len(set(a) & set(b))} cases")
sys.exit(0 if ok else 1)
