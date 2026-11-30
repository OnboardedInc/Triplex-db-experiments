"""[DX-LR1R] Compare the pinned build with the base: identities (idents step) and the paired native log (paired step).
python3 -I compare.py OUT_DIR"""
import glob, json, os, re, sys, hashlib

out = sys.argv[1]
ok = True

def lines(path, prefix):
    return [l.rstrip("\n") for l in open(path, errors="replace") if l.startswith(prefix)]

# Q4: identities after a served start, per writer setting
for f in sorted(glob.glob(f"{out}/idents-base-*.log")):
    s = os.path.basename(f)[len("idents-base-"):-4]
    t = f"{out}/idents-pin-{s}.log"
    if not os.path.exists(t):
        print("LR1R_IDENTS", s, "pin run missing"); ok = False; continue
    b = lines(f, "DX-S3_IDENTS "); p = lines(t, "DX-S3_IDENTS ")
    if not b or not p:
        print("LR1R_IDENTS", s, "dump missing", len(b), len(p)); ok = False; continue
    b = json.loads(b[0].split(" ", 1)[1]); p = json.loads(p[0].split(" ", 1)[1])
    differ = [k for k in b if k in p and b[k] != p[k]]; missing = [k for k in b if k not in p]; new = [k for k in p if k not in b]
    sb = {l.split(" ")[1]: json.loads(l.split(" ", 2)[2]) for l in lines(f, "LR1R_STORED ")}
    sp = {l.split(" ")[1]: json.loads(l.split(" ", 2)[2]) for l in lines(t, "LR1R_STORED ")}
    stored = []
    for layout in sorted(set(sb) | set(sp)):
        x, y = sb.get(layout, {}), sp.get(layout, {})
        d = [k for k in set(x) | set(y) if x.get(k) != y.get(k)]
        stored.append(f"{layout} {len(x)}/{len(y)} differ {len(d)}" + (f" {sorted(d)[:3]}" if d else ""))
        ok = ok and not d and len(x) > 0
    rb = lines(f, "LR1R_REPLIES "); rp = lines(t, "LR1R_REPLIES ")
    print("LR1R_IDENTS", s, f"vars {len(b)} base, {len(p)} pin; equal {len(b) - len(differ) - len(missing)}; differ {len(differ)};"
          f" missing {len(missing)}; new {len(new)} {new[:4]} | stored: " + "; ".join(stored) +
          ("" if rb == rp else f" | replies differ {rb} {rp}"))
    ok = ok and not differ and not missing

# Q5: the paired workload after serve!
def paired(name):
    path = f"{out}/{name}.log"
    if not os.path.exists(path): return None
    text = open(path, errors="replace").read().splitlines()
    logs = [l for l in text if l.startswith("B2_PAIRED ")]
    replies = [l for l in text if l.startswith("B2_PAIRED_REPLIES")]
    served = [l for l in text if l.startswith("LR1R_SERVED_FIRST")]
    field = lambda l, k: (re.search(r':' + k + r' ("[^"]*"|[0-9]+|true|false)', l) or [None, None])[1]
    return ([{k: field(l, k) for k in ["sealed", "datoms", "sha256", "reads", "keys", "keys-sha256"]} for l in logs],
            hashlib.sha256("\n".join(replies).encode()).hexdigest()[:16], served)
for variant in ["removals", "none"]:
    b, p = paired(f"paired-base-{variant}"), paired(f"paired-pin-{variant}")
    if b is None or p is None: continue
    native = [(r["sealed"], r["datoms"], r["sha256"], r["reads"]) for r in b[0]] == [(r["sealed"], r["datoms"], r["sha256"], r["reads"]) for r in p[0]] and len(b[0]) == 2
    keys = [(r["keys"], r["keys-sha256"]) for r in b[0]] == [(r["keys"], r["keys-sha256"]) for r in p[0]]
    print("LR1R_PAIRED", variant, "native log", "identical" if native else "DIFFERENT", "| replies", "identical" if b[1] == p[1] else "DIFFERENT",
          "| key store after a shred pass", "identical" if keys else "DIFFERENT")
    for side, r in [("base", b), ("pin", p)]:
        print("   ", side, r[2][0][:160] if r[2] else "no serve line")
        for x in r[0]: print("     ", x)
    ok = ok and native and b[1] == p[1] and keys
print("LR1R_COMPARE", "OK" if ok else "MISMATCH")
sys.exit(0 if ok else 1)
