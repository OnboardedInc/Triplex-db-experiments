# [DX-ERA3, exit status added 2026-12-01 on the merge agent's reading] idents7.sh's verdict, from its own records (not
# from compare-idents.py's text): for every commit compared (OUT/<short>.jsonl against OUT/ref.jsonl), every listed
# setting present on both sides with identities (a setting whose run printed nothing fails), no identity that differs,
# none missing. New keys are printed and pass, unless IDENTS_NO_NEW_KEYS=1 (for a merge that must add none).
# Prints IDENTS7_VERDICT; exits 0 exactly when it is OK.
#   python3 -I idents7_cmp.py OUT_DIR SETTING...
import glob, json, os, sys

out, settings = sys.argv[1], sys.argv[2:]
no_new = os.environ.get("IDENTS_NO_NEW_KEYS") == "1"
def load(p):
    return {r["setting"]: r["idents"] for r in map(json.loads, open(p))}
ref = load(os.path.join(out, "ref.jsonl"))
problems, compared = [], 0
for p in sorted(glob.glob(os.path.join(out, "*.jsonl"))):
    if os.path.basename(p) == "ref.jsonl":
        continue
    commit, new_side = os.path.basename(p)[:-6], load(p)
    compared += 1
    for s in settings:
        old, new = ref.get(s), new_side.get(s)
        if not old or not new:
            problems.append(f"{commit} {s}: no identities ({'reference' if not old else 'this commit'})")
            continue
        differ = sorted(k for k in old if k in new and old[k] != new[k])
        missing = sorted(k for k in old if k not in new)
        added = sorted(k for k in new if k not in old)
        print(f"IDENTS7 {commit} {s}: {len(old)} before, {len(new)} after; differ {len(differ)}; missing {len(missing)}; new {added}")
        if differ or missing:
            problems.append(f"{commit} {s}: differ {differ} missing {missing}")
        if added and no_new:
            problems.append(f"{commit} {s}: new keys {added} (IDENTS_NO_NEW_KEYS=1)")
if compared == 0:
    problems.append("no commit compared")
print("IDENTS7_VERDICT", "OK" if not problems else "MISMATCH: " + "; ".join(problems[:20]))
sys.exit(0 if not problems else 1)
