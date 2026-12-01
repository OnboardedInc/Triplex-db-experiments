#!/usr/bin/env python3
# [DX-S5 sixth review] Compares the stored-function identities (s3/idents.clj lines, DX-S3_IDENTS) of the head, the
# base, the one branch and the trial merge, setting by setting: keys only in one, keys whose value differs, keys equal.
#   python3 lab/experiments/EXP-DX1/s5/idents6.py RUNS_DIR
import json, sys, glob, os
runs = sys.argv[1]
def load(build):
    out = {}
    for f in sorted(glob.glob(f"{runs}/idents-{build}/idents-*.log")):
        setting = os.path.basename(f)[len("idents-"):-len(".log")]
        for line in open(f):
            if line.startswith("DX-S3_IDENTS "):
                out[setting] = json.loads(line[len("DX-S3_IDENTS "):])
    return out
b = {x: load(x) for x in ["head", "base", "int1", "merged6"]}
def compare(x, y):
    for setting in sorted(b[x]):
        if setting not in b[y]: print(f"  {setting}: {y} missing"); continue
        p, q = b[x][setting], b[y][setting]
        shared = set(p) & set(q)
        differ = sorted(k for k in shared if p[k] != q[k])
        print(f"  {setting}: {x} {len(p)} keys, {y} {len(q)} keys; shared {len(shared)}, equal {len(shared) - len(differ)}, differ {len(differ)}; only {x} {len(set(p) - set(q))}, only {y} {len(set(q) - set(p))}")
        for k in differ: print(f"    differs: {k}")
        for k in sorted(set(p) - set(q)): print(f"    only {x}: {k} = {p[k]}")
        for k in sorted(set(q) - set(p)): print(f"    only {y}: {k} = {q[k]}")
for x, y in [("merged6", "int1"), ("head", "int1"), ("head", "base"), ("int1", "base")]:
    print(f"DX-S5R6_IDENTS {x} against {y}")
    compare(x, y)
