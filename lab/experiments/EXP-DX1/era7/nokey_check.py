"""[DX-ERA7] era7/sdkdiff-wire.sh with SDK_KEY=0 (the SDK without the public key against gateways that require the
protected transport): what a caller sees may change only on the sealed database. Compares the step outcomes of the one
branch's SDK on the one branch's gateway with the head's SDK on the head's gateway, per variant, and passes only when
every changed step is in the "sealed" phase and is the head's 400 ProtectedWriteRequired, and the stability and
differential lines of compare.txt are all EQUAL. Prints NOKEY_CHECK lines.
Usage: python3 -I nokey_check.py OUT_DIR
"""
import json
import os
import sys

out = sys.argv[1]
ok = True


def outcomes(label):
    s = json.load(open(os.path.join(out, f"{label}.steps.json"), encoding="utf-8"))
    s = s if isinstance(s, list) else s.get("steps", [])
    return {x["label"]: (x["ok"], (x.get("error") or {}).get("code")) for x in s}


for v in ("plain", "save-wire"):
    a, b = outcomes(f"gw-one.{v}.sdk-one1"), outcomes(f"gw-head.{v}.sdk-head1")
    changed = [k for k in a if a.get(k) != b.get(k)] + [k for k in b if k not in a]
    allowed = [k for k in changed if k.startswith("sealed:") and b.get(k) == (False, "ProtectedWriteRequired")]
    other = [k for k in changed if k not in allowed]
    ok = ok and not other
    print(f"NOKEY_CHECK {v}: {len(a)} steps, {len(changed)} changed, all on the sealed database as ProtectedWriteRequired: "
          f"{'yes' if not other else 'NO'}")
    for k in allowed:
        print(f"  {k}: one branch {a.get(k)}, head {b.get(k)}")
    for k in other:
        print(f"  OTHER CHANGE {k}: one branch {a.get(k)}, head {b.get(k)}")
lines = [l.strip() for l in open(os.path.join(out, "compare.txt"), encoding="utf-8")
         if l.startswith("gw-") and ("stability" in l or "differential" in l or "step outcomes one/head" in l)]
same = all(l.endswith("EQUAL") or ": EQUAL (" in l for l in lines) and len(lines) == 20
ok = ok and same
print(f"NOKEY_CHECK stability and differential on each gateway: {'all EQUAL' if same else 'NOT ALL EQUAL'} ({len(lines)} lines)")
print(f"NOKEY_CHECK {'OK' if ok else 'FAILED'}")
sys.exit(0 if ok else 1)
