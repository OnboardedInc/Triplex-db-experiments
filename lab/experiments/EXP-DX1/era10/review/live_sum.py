"""[DX-ERA10R] Sum the SDK's live-file runs: every vitest-*.json under the directories given (live.sh's output).
Prints LIVE_FILE / LIVE_FAILED / LIVE_SKIPPED per file, then LIVE_FILES and LIVE_TESTS totals. With --expect N, exits 0
only when exactly N distinct files ran, none twice, every report is readable and no test failed; otherwise exits 1.
Usage: python3 -I live_sum.py [--expect N] DIR..."""
import json, pathlib, sys

args = sys.argv[1:]
expect = None
if args[:1] == ["--expect"]:
    expect, args = int(args[1]), args[2:]
reports, bad = [], 0
for d in args:
    for p in sorted(pathlib.Path(d).rglob("vitest-*.json")):
        try:
            reports.append((p, json.loads(p.read_text())))
        except Exception as e:
            print("LIVE_UNREADABLE", p, e)
            bad += 1
files, seen, dup = [], set(), 0
for p, r in reports:
    for f in r.get("testResults", []):
        name = f["name"].split("/packages/datomic/")[-1]
        if name in seen:
            dup += 1
            print("LIVE_TWICE", name, p)
        seen.add(name)
        files.append((name, f))
tests = passed = failed = skipped = 0
for name, f in sorted(files):
    a = f.get("assertionResults", [])
    fl = [x["fullName"] for x in a if x.get("status") == "failed"]
    sk = [x["fullName"] for x in a if x.get("status") in ("pending", "skipped", "todo")]
    ok = [x for x in a if x.get("status") == "passed"]
    tests += len(a); passed += len(ok); failed += len(fl); skipped += len(sk)
    # a file can fail without a failed test (an error while loading or in a hook): count it as failed
    if f.get("status") == "failed" and not fl:
        failed += 1
        fl = ["(the file itself) " + (f.get("message") or "")[:300].replace("\n", " ")]
    print("LIVE_FILE", name, f.get("status"), "tests", len(a), "passed", len(ok), "failed", len(fl), "skipped", len(sk))
    for s in fl: print("LIVE_FAILED", name, "::", s)
    for s in sk: print("LIVE_SKIPPED", name, "::", s)
nfail = sum(1 for _, f in files if f.get("status") == "failed")
print("LIVE_FILES", len(files), "passed", sum(1 for _, f in files if f.get("status") == "passed"), "failed", nfail,
      "other", len(files) - nfail - sum(1 for _, f in files if f.get("status") == "passed"))
print("LIVE_TESTS total", tests, "passed", passed, "failed", failed, "skipped", skipped)
ok = bad == 0 and dup == 0 and failed == 0 and nfail == 0 and (expect is None or len(seen) == expect)
print("LIVE_SUM", "OK" if ok else "NOT OK", "files", len(seen), "expected", expect)
sys.exit(0 if ok else 1)
