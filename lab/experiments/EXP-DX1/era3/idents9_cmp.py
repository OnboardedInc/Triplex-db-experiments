# [DX-ERA3 ninth review; exit status added 2026-12-01 on the merge agent's reading] idents9.sh's comparison: per
# setting, the variables and installed functions after a served start, one source against the other. Prints the
# IDENTS9 lines and IDENTS9_SUMMARY; exits 0 exactly when every setting's line is present and clean: no identity
# moved or missing, the installed functions equal on every layout, the replies equal. New keys are printed and pass,
# unless IDENTS_NO_NEW_KEYS=1 (for a merge that must add none).
#   python3 -I idents9_cmp.py OUT_DIR
import json, sys, os
no_new = os.environ.get("IDENTS_NO_NEW_KEYS") == "1"
out = sys.argv[1]
labels = ["base", "server", "server-wide", "server-wide-hints", "serial-retire", "owner-head", "several", "create", "questions", "index", "accounts", "import"]
def read(side, label):
    v, stored, replies, notloaded = None, {}, None, None
    for l in open(os.path.join(out, f"{side}-{label}.log"), errors="replace"):
        if l.startswith("DX-S3_IDENTS "): v = json.loads(l.split(" ", 1)[1])
        elif l.startswith("LR1R_STORED "): _, layout, j = l.split(" ", 2); stored[layout] = json.loads(j)
        elif l.startswith("LR1R_REPLIES "): replies = l.split(" ", 1)[1].strip()
        elif l.startswith("LR1R_NOT_LOADED "): notloaded = l.split(" ", 1)[1].strip()
    return v, stored, replies, notloaded
bad = 0
for label in labels:
    v1, s1, r1, n1 = read("one", label); v2, s2, r2, n2 = read("head", label)
    if v1 is None or v2 is None: print("IDENTS9", label, "missing output"); bad += 1; continue
    common = set(v1) & set(v2)
    moved = sorted(k for k in common if v1[k] != v2[k]); gone = sorted(set(v1) - set(v2)); new = sorted(set(v2) - set(v1))
    st = {lay: ("equal" if s1.get(lay) == s2.get(lay) else f"DIFFERENT one {len(s1.get(lay, {}))} head {len(s2.get(lay, {}))}: " +
               str(sorted(set((s1.get(lay) or {}).items()) ^ set((s2.get(lay) or {}).items())))[:300]) for lay in sorted(set(s1) | set(s2))}
    print("IDENTS9", label, f"variables one {len(v1)} head {len(v2)}, common {len(common)} equal {len(common) - len(moved)}, moved {moved}, missing {gone}, new {new}",
          "| installed", st, "| replies", "equal" if r1 == r2 else f"DIFFERENT {r1} | {r2}")
    if moved or gone or any(x != "equal" for x in st.values()) or r1 != r2 or not st or (no_new and new): bad += 1
print("IDENTS9_SUMMARY", "settings", len(labels), "with a moved, missing or differently installed identity:", bad)
print("IDENTS9_VERDICT", "OK" if bad == 0 else f"MISMATCH: {bad} settings not clean" + (" (new keys fail: IDENTS_NO_NEW_KEYS=1)" if no_new else ""))
sys.exit(0 if bad == 0 else 1)
