# [DX-ERA7R, review 2] era7/review/options2.clj's lines on the one branch (one-<setting>.log) and the head
# (head-<setting>.log), side by side. Exits 0 exactly when every expectation of review 2 holds:
#   rule off (no permission): every line the same on both sources except V8's unprotected frontier, which reads the
#     stored rule once on the one branch and never on the head, with the same answer;
#   rule on: V3-ORDER calls guard before the decline check on the head, the decline check first on the one branch;
#     V3-MARKER the head answers 409 GuardMarker and records no declined command (the one branch the decline, one
#     recorded); V2 on the head: frameSourceK only 200, stored, not counted; neither 409 RemovalStampRequired,
#     counted once, not stored; removalSeen 200, not counted; a late frameSourceK 409 ErasureReplayDeclined, not
#     stored; V8 as with the rule off.
#   python3 -I options2_cmp.py RUN_DIR SETTING...
import json, os, sys

out, settings = sys.argv[1], sys.argv[2:]
ok = True
def check(good, text):
    global ok
    ok = ok and good
    print(("OK   " if good else "FAIL ") + text)

def load(side, s):
    lines = {}
    p = os.path.join(out, f"{side}-{s}.log")
    for line in open(p, errors="replace") if os.path.exists(p) else []:
        if line.startswith("ERA7R_OPT "):
            v = json.loads(line.split(" ", 1)[1])
            key = v["case"] + ("/" + v["protection"] if v["case"] == "V8" else "")
            lines[key] = {k: x for k, x in v.items() if k not in ("setting",)}
    return lines

for s in settings:
    a, b = load("one", s), load("head", s)
    check("ERROR" not in a and "ERROR" not in b, f"{s}: no ERROR line ({a.get('ERROR')} {b.get('ERROR')})")
    rule = b.get("SETTINGS", {}).get("rulePermitted")
    print(f"== {s} (rule permitted: {rule})")
    for k in sorted(set(a) | set(b)):
        if k == "SETTINGS":
            continue
        print(f"   {k}\n     one  {json.dumps(a.get(k), sort_keys=True)}\n     head {json.dumps(b.get(k), sort_keys=True)}")
    v8n_a, v8n_b = a.get("V8/none", {}), b.get("V8/none", {})
    check(v8n_a.get("answer") == v8n_b.get("answer") and v8n_a.get("body") == v8n_b.get("body"), f"{s} V8 unprotected: same answer")
    check(v8n_b.get("ruleReads") == 0, f"{s} V8 unprotected: the head reads no rule ({v8n_b.get('ruleReads')}; one branch {v8n_a.get('ruleReads')})")
    check(a.get("V8/unsealed") == b.get("V8/unsealed"), f"{s} V8 protected: the same on both")
    if not rule:
        for k in ("V3-ORDER", "V3-MARKER", "V2"):
            check(a.get(k) == b.get(k), f"{s} {k}: the same on both sources with the rule off")
        continue
    order = b.get("V3-ORDER", {}).get("calls", [])
    first = lambda calls, c: calls.index(c) if c in calls else 99
    check(first(order, "guard") < first(order, "decline"),
          f"{s} V3 order on the head: the save's guard! before the decline check: {order} (one branch {a.get('V3-ORDER', {}).get('calls')})")
    m = b.get("V3-MARKER", {})
    check(m.get("answer") == [409, "GuardMarker"] and m.get("declinedRecorded") == 0 and not m.get("stored"),
          f"{s} V3 marker on the head: {m.get('answer')}, declined recorded {m.get('declinedRecorded')}")
    v2 = b.get("V2", {})
    expect = {"frameSourceKOnly": ([200, None], True, 0), "neither": ([409, "RemovalStampRequired"], False, 1),
              "removalSeen": ([200, None], True, 0), "lateFrameSourceK": ([409, "ErasureReplayDeclined"], False, None)}
    for k, (answer, stored, counted) in expect.items():
        got = v2.get(k, {})
        good = got.get("answer") == answer and got.get("stored") == stored and (counted is None or got.get("counted") == counted)
        check(good, f"{s} V2 {k} on the head: {got} (expected {answer}, stored {stored}, counted {counted})")
print("ERA7R_OPT_CMP", "OK" if ok else "MISMATCH")
sys.exit(0 if ok else 1)
