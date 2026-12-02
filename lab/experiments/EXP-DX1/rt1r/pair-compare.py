#!/usr/bin/env python3
# [DX-RT2 review 2, question 2] Compare the change records two trees stored for the same SDK-built saves
# (rt1r/retirepair.ts output, pairs.jsonl per run): per case, the assert and the retire record of the one branch against
# the journal branch's, key order and every value as written (number spellings kept), with only what differs between
# runs by design masked: the record times (recordedAt, retractedAt), the transaction IDs, the triple ID (also inside a
# sealed value's token). Also, within each run, that the retire record carries the asserted row's own keys.
#   python3 pair-compare.py BASE_PAIRS.jsonl B2_PAIRS.jsonl
import json, re, sys

MASK = {"recordedAt", "retractedAt", "assertionTxId", "retractionTxId", "tripleId"}

def load(path):
    out = {}
    for line in open(path):
        m = json.loads(line.split(" ", 1)[1])
        if "k" in m:
            out[(m["label"], m["sealed"], m["shape"])] = m
    return out

def literal(text):
    return json.loads(text, object_pairs_hook=lambda kv: [list(p) for p in kv],
                      parse_float=lambda s: "F:" + s, parse_int=lambda s: "I:" + s)

def masked(text):
    rec = literal(text)
    ids = {v for k, v in rec if k in ("tripleId",)}
    def scrub(x):
        if isinstance(x, str):
            for i in ids: x = x.replace(i, "<ID>")
            return x
        if isinstance(x, list): return [scrub(y) for y in x]
        return x
    # a masked number keeps how it is spelled (I: an integer, F: a decimal or exponent), not its digits
    return [[k, (v[:2] + "<masked>" if isinstance(v, str) and v[:2] in ("I:", "F:") else "<masked>") if k in MASK else scrub(v)] for k, v in rec]

def as_dict(text):
    return json.loads(text)

base, b2 = load(sys.argv[1]), load(sys.argv[2])
same = differ = refused_both = 0
for key in sorted(base, key=str):
    a, b = base[key], b2.get(key)
    if "first" in a and "first" in (b or {}) and "ProtectedTypeUnsupported" in a["first"] and "ProtectedTypeUnsupported" in b["first"]:
        refused_both += 1; continue  # a sealed scope takes string values only: refused on both trees before any journal
    if b is None or "retractStored" not in a or "retractStored" not in b:
        print("MISSING", key, {k: a.get(k) for k in ("first", "second")}, b and {k: b.get(k) for k in ("first", "second")}); differ += 1; continue
    rows = []
    for kind in ("assertStored", "retractStored"):
        ma = [masked(t) for t in a[kind]]; mb = [masked(t) for t in b[kind]]
        if ma != mb: rows.append((kind, ma, mb))
    # within each run: the retire record's row keys are the asserted row's
    for name, run in (("base", a), ("B2", b)):
        ar, rr = as_dict(run["assertStored"][0]), as_dict(run["retractStored"][0])
        for k in ("value", "validFrom", "validTo", "entityType", "assertionTxId", "recordedAt", "entityId", "attribute"):
            if ar.get(k) != rr.get(k): rows.append((f"{name}: retire record's {k} is not the asserted row's", ar.get(k), rr.get(k)))
    if rows:
        differ += 1
        values_equal = all(json.loads(x) == json.loads(y) or (json.loads(x).keys() == json.loads(y).keys() and all(
            json.loads(x)[k] == json.loads(y)[k] for k in json.loads(x) if k not in MASK)) for kind in ("assertStored", "retractStored")
            for x, y in zip(a[kind], b[kind]))
        print("   parsed values equal outside the masked keys:", values_equal)
        print("DIFFER", key, a["clock"], a["mode"])
        for r in rows: print("   ", json.dumps(r)[:900])
    else:
        same += 1
print(f"RT2R2_PAIR_COMPARE {sys.argv[1].split('/')[-4]} vs {sys.argv[2].split('/')[-4]}: {same} cases identical, {differ} differ, {refused_both} refused on both (sealed non-string)")
