"""[DX-ERA7] era3/run.sh ERA3_MAIN=r9one on two sources that both hold removal on request (the one branch after its
merge, and a fix branch on it): every ERA3_R9 case line must be the same on both (the source's own label masked), and
both runs must end with 0 violations. era3/r9one_cmp.py is for the merge itself (rows 3 and 4 differ there by design).
Usage: python3 -I r9same.py ONE_RUN_DIR HEAD_RUN_DIR
"""
import re
import sys


def cases(d):
    lines, summary = [], None
    for line in open(f"{d}/run.log", encoding="utf-8"):
        if line.startswith("ERA3_R9 ") and not line.startswith("ERA3_R9 COST"):
            lines.append(re.sub(r"s2-[A-Za-z0-9_=-]+", "<db>", re.sub(r"(\\/|/)(one|head)(\\/|/|\")", r"\1<src>\3", line.rstrip("\n"))))
        elif line.startswith("ERA3_SUMMARY"):
            summary = line.strip()
    return lines, summary


(a, sa), (b, sb) = cases(sys.argv[1]), cases(sys.argv[2])
same = a == b and len(a) > 0
clean = all(s is not None and ":violations 0" in s for s in (sa, sb))
print(f"R9SAME cases {len(a)} and {len(b)}: {'identical' if same else 'DIFFERENT'}; summaries: {sa} | {sb}")
if not same:
    for x, y in zip(a, b):
        if x != y:
            print(f"  one  {x[:300]}\n  head {y[:300]}")
sys.exit(0 if same and clean else 1)
