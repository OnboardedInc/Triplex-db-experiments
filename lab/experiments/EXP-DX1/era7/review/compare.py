# [DX-ERA7R] era7/review/review.clj's facts on the one branch (one-<setting>.log) against the head (head-<setting>.log).
# Exits 0 exactly when:
#   CASE     every answer, stored flag and clear flag is equal on both sources, except a plain save (P) of a database
#            declared sealed that the head refuses 400 ProtectedWriteRequired without storing it; and on the head every
#            plain save of a sealed database is refused 400 ProtectedWriteRequired, and none stores its value in clear;
#   HYGIENE  on the head every refused plain save of a sealed database left the native log, the key store, its claim
#            and its operation as they were, its reply names no value and no exception text, and the same operation
#            sent again over the protected transport is answered 200 and stored;
#   RACE     no round on the head ends with a sealed database holding the plain save (stored, or its value in clear);
#   and no ERA7R_ERROR line, and every setting printed its summary on both sources.
#   python3 -I compare.py RUN_DIR SETTING...
import json, sys, os

out, settings = sys.argv[1], sys.argv[2:]
RULE = [400, "ProtectedWriteRequired"]
ok = True
def bad(text):
    global ok
    ok = False
    print("FAIL", text)

def load(side, s):
    p = os.path.join(out, f"{side}-{s}.log")
    lines = {"CASE": {}, "HYGIENE": {}, "RACE": [], "ERROR": [], "SUMMARY": None}
    if not os.path.exists(p):
        return lines
    for line in open(p, errors="replace"):
        if not line.startswith("ERA7R_"):
            continue
        tag, _, body = line.partition(" ")
        tag = tag[len("ERA7R_"):]
        if tag not in lines and tag != "SETTINGS":
            continue
        v = json.loads(body)
        if tag == "CASE":
            lines["CASE"][(v["db"], v["case"], v["transport"])] = v
        elif tag == "HYGIENE":
            lines["HYGIENE"][(v["db"], v["case"])] = v
        elif tag == "RACE":
            lines["RACE"].append(v)
        elif tag == "ERROR":
            lines["ERROR"].append(v)
        elif tag == "SUMMARY":
            lines["SUMMARY"] = v
    return lines

totals = {"cases": 0, "changed": 0, "base_stored": 0, "hygiene": 0, "races": 0, "base_race_violations": 0}
for s in settings:
    one, head = load("one", s), load("head", s)
    for side, d in (("one", one), ("head", head)):
        if d["SUMMARY"] is None:
            bad(f"{s} {side}: no summary")
        for e in d["ERROR"]:
            bad(f"{s} {side}: {e}")
    keys = set(one["CASE"]) | set(head["CASE"])
    changed = []
    for k in sorted(keys):
        a, b = one["CASE"].get(k), head["CASE"].get(k)
        totals["cases"] += 1
        if a is None or b is None:
            bad(f"{s} {k}: present on one source only")
            continue
        fields = ("answer", "stored", "clear", "first")
        same = all(a.get(f) == b.get(f) for f in fields)
        sealed = b.get("declared") == "sealed" and a.get("declared") == "sealed"
        if b["transport"] == "P" and sealed:
            if b["answer"] != RULE:
                bad(f"{s} {k}: the head answered {b['answer']} to a plain save of a sealed database")
            if b.get("clear"):
                bad(f"{s} {k}: the head stored the value in clear")
            if k[1] != "plain-retry-of-stored" and b.get("stored"):
                bad(f"{s} {k}: the head stored a refused plain save")
        if same:
            continue
        if b["transport"] == "P" and sealed and b["answer"] == RULE and (k[1] == "plain-retry-of-stored" or not b.get("stored")):
            changed.append((k, a["answer"], a.get("stored")))
            totals["changed"] += 1
            if a.get("stored") and k[1] != "plain-retry-of-stored":
                totals["base_stored"] += 1
        else:
            bad(f"{s} {k}: differs outside the rule: one {a} head {b}")
    for k, answer, stored in changed:
        print(f"CHANGED {s} {k[0]} {k[1]}: one {answer} stored={stored} -> head {RULE}")
    for k, h in sorted(head["HYGIENE"].items()):
        if h.get("declared") != "sealed" or h.get("answer") != RULE:
            continue
        totals["hygiene"] += 1
        problems = [name for name, good in (("log or key store moved", h["unchanged"]), ("claim stored", not h["claimed"]),
                                            ("operation stored", not h["stored"] or k[1] == "plain-retry-of-stored"),
                                            ("reply leaks " + ",".join(h["leak"]), not h["leak"]),
                                            ("protected retry not 200", h["retryProtected"] == [200, None]),
                                            ("protected retry not stored", h["retryStored"])) if not good]
        if problems:
            bad(f"{s} hygiene {k}: {problems}")
    for side, d in (("one", one), ("head", head)):
        for r in d["RACE"]:
            totals["races"] += 1 if side == "head" else 0
            if r.get("violation"):
                if side == "head":
                    bad(f"{s} race on the head: {r}")
                else:
                    totals["base_race_violations"] += 1
                    print(f"BASE RACE VIOLATION {s}: {r}")
    print(f"SETTING {s}: {len(keys)} cases, {len(changed)} changed by the rule; races head "
          f"{sorted(set((r['race'], tuple(r['declaration']), tuple(r['save']), r['stored'], r['clear']) for r in head['RACE']))}")
print("ERA7R_COMPARE", "OK" if ok else "MISMATCH", json.dumps(totals))
sys.exit(0 if ok else 1)
