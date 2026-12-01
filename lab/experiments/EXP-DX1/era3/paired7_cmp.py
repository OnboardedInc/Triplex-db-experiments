# [DX-ERA3, seventh review; exit status added 2026-12-01 on the merge agent's finding] paired7.sh's comparison: prints
# the PAIRED7_ lines and exits 0 exactly when every expected line is there and says identical, else 1 (a missing arm,
# a missing line or a DIFFERENT): one stable (2 lines per arm), a-off and b-off every datom and the replies identical,
# the four per-account arms identical without the decline datoms and the replies identical, the two source-less arms
# every datom and the replies identical and the case answered as on the one branch.
#   python3 -I paired7_cmp.py OUT_DIR
import re, sys, hashlib
out = sys.argv[1]
def f(l, k):
    m = re.search(r':' + k + r' ("[^"]*"|[0-9]+|true|false)', l)
    return m.group(1) if m else None
def arm(name):
    text = open(f"{out}/{name}.log").read().splitlines()
    logs = [l for l in text if l.startswith("ERA2_PAIRED ")]
    reps = [l for l in text if l.startswith("ERA2_PAIRED_REPLIES")]
    return logs, hashlib.md5("\n".join(reps).encode()).hexdigest()[:12], reps
arms = ["one-1", "one-2", "a-off", "a-subject", "a-commit", "b-off", "b-subject", "b-commit", "sl-one", "sl-a", "sl-b"]
data = {a: arm(a) for a in arms}
for a in arms:
    logs, md5, _ = data[a]
    print("PAIRED7", a, "replies-md5", md5)
    for l in logs:
        print("   ", " ".join(f"{k}={f(l, k)}" for k in ["sealed", "datoms", "sha256", "r22-datoms", "sha256-without-r22", "reads"]))
full = lambda a: [(f(l, "sealed"), f(l, "datoms"), f(l, "sha256")) for l in data[a][0]]
wo = lambda a: [(f(l, "sealed"), f(l, "sha256-without-r22"), f(l, "reads"), int(f(l, "datoms") or 0) - int(f(l, "r22-datoms") or 0)) for l in data[a][0]]
ref = full("one-1")
print("PAIRED7_ONE_STABLE", full("one-2") == ref and len(ref) == 2)
for a in ["a-off", "b-off"]:
    print("PAIRED7_EVERY_DATOM", a, "vs one:", "identical" if full(a) == ref else "DIFFERENT", "| replies", "identical" if data[a][1] == data["one-1"][1] else "DIFFERENT")
for a in ["a-subject", "a-commit", "b-subject", "b-commit"]:
    print("PAIRED7_WITHOUT_DECLINE", a, "vs one:", "identical" if wo(a) == wo("one-1") else "DIFFERENT", "| decline datoms", [f(l, "r22-datoms") for l in data[a][0]],
          "| replies", "identical" if data[a][1] == data["one-1"][1] else "DIFFERENT")
case = lambda reps: [re.search(r'\["sourceless-removed" ([0-9]+) ([^\]]*)\]', r).groups() if re.search(r'\["sourceless-removed" ([0-9]+) ([^\]]*)\]', r) else None for r in reps]
for a in ["sl-a", "sl-b"]:
    print("PAIRED7_SOURCELESS", a, "vs one: every datom", "identical" if full(a) == full("sl-one") else "DIFFERENT",
          "| replies", "identical" if data[a][1] == data["sl-one"][1] else "DIFFERENT", "| the case", case(data[a][2]), "one:", case(data["sl-one"][2]))

problems = []
for a in arms:
    if len(data[a][0]) != 2 or not data[a][2]:
        problems.append(f"{a}: {len(data[a][0])} ERA2_PAIRED lines, {len(data[a][2])} reply lines")
if not (full("one-2") == ref and len(ref) == 2):
    problems.append("one not stable")
for a in ["a-off", "b-off"]:
    if full(a) != ref or data[a][1] != data["one-1"][1]:
        problems.append(f"{a} differs from one")
for a in ["a-subject", "a-commit", "b-subject", "b-commit"]:
    if wo(a) != wo("one-1") or data[a][1] != data["one-1"][1]:
        problems.append(f"{a} differs from one without the decline datoms")
for a in ["sl-a", "sl-b"]:
    if full(a) != full("sl-one") or data[a][1] != data["sl-one"][1] or case(data[a][2]) != case(data["sl-one"][2]):
        problems.append(f"{a} differs from sl-one")
print("PAIRED7_VERDICT", "OK" if not problems else "MISMATCH: " + "; ".join(problems))
sys.exit(0 if not problems else 1)
