"""[DX-ERA7] era7/sdkdiff-wire.sh: in every recorded request (OUT/*.jsonl), the protected transport's sealed parts
(protectedWrite key, nonce and body: random per request) become placeholders, so era3/sdkdiff_cmp.py compares the
rest (path, outer IDs, headers, answers) as it compares plain requests. Prints how many requests were sealed per file.
Usage: python3 -I mask_wire.py OUT_DIR
"""
import glob
import json
import os
import sys

out = sys.argv[1]
for path in sorted(glob.glob(os.path.join(out, "*.jsonl"))):
    if os.path.basename(path).startswith("counts-"):
        continue
    rows, sealed = [], 0
    with open(path, encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            r = json.loads(line)
            body = r.get("body")
            if isinstance(body, dict) and isinstance(body.get("protectedWrite"), dict):
                body["protectedWrite"] = {k: "<sealed>" for k in body["protectedWrite"]}
                sealed += 1
            rows.append(r)
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"MASK_WIRE {os.path.basename(path)}: {len(rows)} requests, {sealed} sealed")
