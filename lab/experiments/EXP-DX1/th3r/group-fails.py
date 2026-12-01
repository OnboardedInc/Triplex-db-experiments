#!/usr/bin/env python3
# [DX-TH3 review] Group the TH3R_FAIL lines of one suites log (th3r/suites-run.sh) by place and by what differs:
# the keys present only on the expected side and only on the observed side of clojure.data/diff (as printed EDN).
#   python3 group-fails.py suites-<arm>.log
import re, sys, collections
fails = [l.split(" ", 1)[1].strip() for l in open(sys.argv[1]) if l.startswith("TH3R_FAIL ")]
groups = collections.Counter()
examples = {}
for f in fails:
    place = re.search(r':file "([^"]*)", :line (\d+)', f)
    test = re.search(r':test "([^"]*)"', f)
    only_e = re.search(r':only-expected (.*?), :only-actual', f)
    only_a = re.search(r':only-actual (.*?), :compared', f)
    compared = re.search(r':compared (\d+)', f)
    key = (test.group(1) if test else "?", (place.group(1) + ":" + place.group(2)) if place else "?",
           "expected-only=" + (only_e.group(1) if only_e else "?"),
           "actual-only=" + re.sub(r'"_tx/[^"]*"', '"_tx/…"', only_a.group(1) if only_a else "?"),
           "compared=" + (compared.group(1) if compared else "?"))
    groups[key] += 1
    examples.setdefault(key, only_a.group(1) if only_a else "")
print(f"{len(fails)} failures")
for k, n in sorted(groups.items(), key=lambda kv: -kv[1]):
    print(n, " | ".join(k))
    print("    e.g. actual-only", examples[k][:160])
