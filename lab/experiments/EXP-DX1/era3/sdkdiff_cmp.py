#!/usr/bin/env python3
# [DX-ERA3 ninth review] Compares era3/sdkdiff.sh's recordings: per gateway and variant, the one branch's SDK against
# itself (stability) and against the head's SDK (the differential), requests and answers; across gateways, the one
# branch's SDK on the one branch's gateway against the head's SDK on the head's gateway (what a caller sees); and the
# calls each request made on each gateway (era3/gwcount.clj), the one branch's SDK's requests on both gateways.
# Exit 0 when every request differential and every stability control is equal.
import json, os, re, sys
from collections import Counter, defaultdict

out = sys.argv[1]
REQ = ["method", "path", "body", "contentType", "contentEncoding", "sentHeaders", "injected"]
ANS = ["status", "answer", "erasureSeq", "removalStamp"]

# what is random per run beyond the driver's own masks: IDs inside row-text headers (a ULID right after the header,
# then the row's hex clock), database names in answers, epoch milliseconds inside JSON texts
ULID = re.compile(r"[0-9A-HJKMNP-TV-Z]{26}")
def norm_text(t):
    t = re.sub(r"s2-[A-Za-z0-9_-]{20,}", "<db>", t)
    t = ULID.sub("<ulid>", t)
    t = re.sub(r"<ulid>[0-9a-f]{16}", "<ulid><clock>", t)
    t = re.sub(r"\b1[6-9][0-9]{11}\b", "<ms>", t)
    return t
def norm(v):
    if isinstance(v, str): return norm_text(v)
    if isinstance(v, list): return [norm(x) for x in v]
    if isinstance(v, dict): return {norm_text(k): norm(x) for k, x in v.items()}
    return v

def load(label):
    p = os.path.join(out, label + ".jsonl")
    if not os.path.exists(p): return None
    return [norm(json.loads(l)) for l in open(p) if l.strip()]

def steps(label):
    p = os.path.join(out, label + ".steps.json")
    return json.load(open(p)) if os.path.exists(p) else None

import difflib
def diff(a, b, fields, limit=10):
    """Aligned (difflib on the compared fields), so one extra request shows as one insertion, not a shift."""
    if a is None or b is None: return ["missing recording"]
    ka = [json.dumps({k: x.get(k) for k in fields}, sort_keys=True) for x in a]
    kb = [json.dumps({k: y.get(k) for k in fields}, sort_keys=True) for y in b]
    d = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, ka, kb, autojunk=False).get_opcodes():
        if op == "equal": continue
        d.append(f"{op} one #{i1}-{i2 - 1} / head #{j1}-{j2 - 1}:")
        for x in a[i1:i2]: d.append(f"      one : {x.get('method')} {x.get('path')} " + json.dumps({k: x.get(k) for k in fields if k not in ('method', 'path')})[:500])
        for y in b[j1:j2]: d.append(f"      head: {y.get('method')} {y.get('path')} " + json.dumps({k: y.get(k) for k in fields if k not in ('method', 'path')})[:500])
        if len(d) >= limit * 3: d.append("..."); break
    return d

def diff_positional(a, b, fields, limit=6):
    if a is None or b is None: return ["missing recording"]
    d = []
    if len(a) != len(b): d.append(f"request counts differ: {len(a)} and {len(b)}")
    for i, (x, y) in enumerate(zip(a, b)):
        fx = {k: x.get(k) for k in fields}; fy = {k: y.get(k) for k in fields}
        if fx != fy:
            keys = [k for k in fields if fx[k] != fy[k]]
            d.append(f"#{i} {x.get('method')} {x.get('path')} differs in {keys}: " +
                     "; ".join(f"{k}: {json.dumps(fx[k])[:300]} | {json.dumps(fy[k])[:300]}" for k in keys))
            if len(d) >= limit: d.append("..."); break
    return d

def step_diff(a, b):
    if a is None or b is None: return ["missing steps"]
    d = []
    for x, y in zip(a, b):
        fx = {k: x.get(k) for k in ("label", "ok", "error", "requests")}; fy = {k: y.get(k) for k in ("label", "ok", "error", "requests")}
        if fx != fy: d.append(f"{x['label']}: {json.dumps(fx)[:300]} | {json.dumps(fy)[:300]}")
    if len(a) != len(b): d.append(f"step counts differ {len(a)} {len(b)}")
    return d

bad = False
print("== requests and answers, per gateway and variant")
for gw in ("one", "head"):
    for v in ("plain", "save-wire"):
        base = f"gw-{gw}.{v}"
        o1, h1, o2 = load(base + ".sdk-one1"), load(base + ".sdk-head1"), load(base + ".sdk-one2")
        for name, a, b, fields in (("stability one/one requests", o1, o2, REQ), ("differential one/head requests", o1, h1, REQ),
                                   ("stability one/one answers", o1, o2, ANS), ("differential one/head answers", o1, h1, ANS)):
            d = diff(a, b, fields)
            if d and "requests" in name: bad = True
            print(f"{base} {name}: {'EQUAL' if not d else 'DIFFERENT'} ({len(a or [])} requests)")
            for line in d: print("   ", line)
        sd = step_diff(steps(base + ".sdk-one1"), steps(base + ".sdk-head1"))
        print(f"{base} step outcomes one/head: {'EQUAL' if not sd else 'DIFFERENT'}")
        for line in sd[:8]: print("   ", line)
        if gw == "one" and v == "plain":
            print("   step outcomes (one branch's SDK on the one branch's gateway):")
            for s in steps(base + ".sdk-one1") or []:
                print("     ", s["label"], "ok" if s["ok"] else "REFUSED " + json.dumps(s.get("error")), f"({s['requests']} requests)")

print("== what a caller sees: the one branch's SDK on its gateway against the head's SDK on the head's gateway")
for v in ("plain", "save-wire"):
    a, b = load(f"gw-one.{v}.sdk-one1"), load(f"gw-head.{v}.sdk-head1")
    for name, fields in (("requests", REQ), ("answers", ANS)):
        d = diff(a, b, fields, limit=12)
        if d and name == "requests": bad = True
        print(f"{v} {name}: {'EQUAL' if not d else 'DIFFERENT'}")
        for line in d: print("   ", line)
    sd = step_diff(steps(f"gw-one.{v}.sdk-one1"), steps(f"gw-head.{v}.sdk-head1"))
    print(f"{v} step outcomes: {'EQUAL' if not sd else 'DIFFERENT'}")
    for line in sd[:8]: print("   ", line)

print("== calls per request on each gateway (the one branch's SDK, first run), head minus one branch")
def counts(role):
    p = os.path.join(out, f"counts-{role}.jsonl")
    runs, cur = {}, None
    for l in open(p):
        r = json.loads(l)
        if "mark" in r: cur = r["mark"].replace(f"gw-{role}.", ""); runs[cur] = []
        elif cur is not None and r.get("uri") != "/health": runs[cur].append(r)
    return runs
co, ch = counts("one"), counts("head")
kind = lambda uri: re.sub(r"/db/[^/]+/", "/db/<db>/", uri)
for v in ("plain", "save-wire"):
    for sdk in ("sdk-one1", "sdk-head1"):
        a, b = co.get(f"{v}.{sdk}"), ch.get(f"{v}.{sdk}")
        if a is None or b is None: print(v, sdk, "missing"); continue
        print(f"{v} {sdk}: {len(a)} requests on the one branch's gateway, {len(b)} on the head's")
        if len(a) != len(b): print("   request counts differ; aligned by position up to the shorter")
        extra = defaultdict(Counter); total_a, total_b = Counter(), Counter(); nreq = Counter()
        for x, y in zip(a, b):
            k = f"{x['method'].upper()} {kind(x['uri'])}"
            nreq[k] += 1
            for f in set(x["counts"]) | set(y["counts"]):
                ca, cb = x["counts"].get(f, 0), y["counts"].get(f, 0)
                total_a[f] += ca; total_b[f] += cb
                if ca != cb: extra[k][f] += cb - ca
        dapi = {f: (total_a[f], total_b[f]) for f in set(total_a) | set(total_b) if f.startswith("datomic.api/") and total_a[f] != total_b[f]}
        print("   datomic.api calls that differ in total (one branch, head):", json.dumps(dict(sorted(dapi.items()))))
        for k in sorted(extra):
            items = {f: n for f, n in extra[k].items() if n}
            if items: print(f"   {k} ({nreq[k]} requests): head minus one branch, summed:", json.dumps(dict(sorted(items.items())))[:900])
sys.exit(1 if bad else 0)
