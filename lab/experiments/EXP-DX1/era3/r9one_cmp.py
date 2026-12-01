# [DX-ERA3 ninth review, final head] The r9one cases (review9one.clj) of the one branch's source against the head's,
# with every option off, case for case. Exits 0 exactly when every listed expectation holds:
#   FAULT (every database kind): identical answers and stored outcomes on both sources (section 0 rows 1 and 2 withdrawn);
#   SRC: identical on the file authority; on PostgreSQL the one branch 503 OutcomeUnknown and the head 409
#        ErasureFrontierChanged, nothing stored on either (section 0 row 3);
#   F3: the one branch publishes the stale copy (the head's sequence moves back) and the head refuses it (row 4);
#   both runs end with 0 violations, and both ran the same cases.
#   python3 -I r9one_cmp.py ONE_RUN_DIR HEAD_RUN_DIR file|pg
import json, sys

one_dir, head_dir, authority = sys.argv[1:4]

def cases(d):
    out, summary = {}, None
    for line in open(f"{d}/run.log", errors="replace"):
        if line.startswith("ERA3_R9 "):
            tag, body = line.split(" ", 2)[1:]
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

for s, name in ((sa, "one"), (sb, "head")):
    report(s is not None and ":violations 0" in s, f"{name} summary: {s}")
report(set(a) == set(b) and len(a) > 0, f"cases: one {sorted(a)} head {sorted(b)}")
for key in sorted(set(a) & set(b)):
    x, y = a[key], b[key]
    if key.startswith("FAULT"):
        report(x == y, f"{key} identical" + ("" if x == y else f": one {x} head {y}"))
    elif key.startswith("SRC") and authority == "file":
        report(x == y, f"{key} identical (file authority)" + ("" if x == y else f": one {x} head {y}"))
    elif key.startswith("SRC"):
        good = (x.get("missing", [None])[:2] == [503, "OutcomeUnknown"] and x.get("unreachable", [None])[:2] == [503, "OutcomeUnknown"]
                and y.get("missing", [None])[:2] == [409, "ErasureFrontierChanged"] and y.get("unreachable", [None])[:2] == [409, "ErasureFrontierChanged"]
                and not any(v.get(k) for v in (x, y) for k in ("missing-stored", "unreachable-stored")))
        report(good, f"{key} row 3 (PostgreSQL): one {x.get('missing')} head {y.get('missing')}, nothing stored")
    elif key.startswith("F3"):
        good = (x.get("published") == "written" and x.get("head-seq-after", 0) < x.get("head-seq-before", 0)
                and y.get("published") != "written" and y.get("head-seq-after") == y.get("head-seq-before"))
        report(good, f"{key} row 4: one published {x.get('published')} (head {x.get('head-seq-before')} to {x.get('head-seq-after')}), "
                     f"head refused {y.get('published')} (head {y.get('head-seq-before')} to {y.get('head-seq-after')})")
    else:
        print(f"--   {key} not compared")
print("ERA3_R9ONE_CMP", "OK" if ok else "MISMATCH", authority)
sys.exit(0 if ok else 1)
