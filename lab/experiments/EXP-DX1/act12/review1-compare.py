"""[DX-ACT12R] Compares act12/review1-routes.ts runs (REVIEW-1.md section 4): each run's review1-norm.json holds, per
route, whether it answered, removed values in clear, the count of problems against the route's contract, and a
normalized answer with no random IDs. Prints one line per route that differs between runs (answered, problems or
normalized answer), and REVIEW1_COMPARE EQUAL or DIFFERENT; exits 0 exactly when every run gives every route the same
line. usage: python3 -I review1-compare.py LABEL=DIR/review1-norm.json ..."""
import json
import sys

runs = {}
for arg in sys.argv[1:]:
    label, path = arg.split("=", 1)
    runs[label] = {r["route"]: r for r in json.load(open(path))}
routes = []
for rows in runs.values():
    for name in rows:
        if name not in routes:
            routes.append(name)
different = 0
for name in routes:
    seen = {}
    for label, rows in runs.items():
        r = rows.get(name)
        key = json.dumps(None if r is None else [r["ok"], r["unsupported"], r["clear"], r["problems"], r.get("norm")], sort_keys=True)
        seen.setdefault(key, []).append(label)
    if len(seen) > 1:
        different += 1
        print("differs:", name)
        for key, labels in seen.items():
            print("   ", ",".join(labels), key[:300])
print(f"REVIEW1_COMPARE {'EQUAL' if different == 0 else 'DIFFERENT'} ({len(routes)} routes, {len(runs)} runs, {different} differ)")
sys.exit(0 if different == 0 else 1)
