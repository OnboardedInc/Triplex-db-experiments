"""Require new listener sites to be classified before the startup gate runs."""
import collections
import os
import re
import subprocess
import sys
from pathlib import Path

repo = Path(sys.argv[1])
gateway = "packages/datomic/gateway/src/triplex/gateway"
lab = "lab/experiments/EXP-DX1"

# [DX-LR2] Why: a new direct listener can bypass serve! even when all existing cases pass.
# Rejected: testing a closed list of launchers without watching the source for new listener sites.
listener = re.compile(r"\brun-jetty\b|\bHttpServer/create\b|\bServerSocket\.")
sites = {
    f"{gateway}/main.clj": 1,
    f"{gateway}/ha_observer.clj": 1,
    f"{gateway}/ha_shared.clj": 1,
    "lab/config/datomic/dedicated-reader.clj": 1,
    f"{lab}/erase1/erase1.clj": 1,
    f"{lab}/w1/group/seed-smoke.clj": 1,
    f"{lab}/thin1/slot.ts": 2,  # rebinds the port, then starts main/-main
    f"{lab}/lr1/race.clj": 1,
    f"{lab}/lr1/review1/entry-points.clj": 2,
    f"{lab}/lr1/review1/fleet.clj": 2,
    f"{lab}/n1-keys/replies2.clj": 1,
    f"{lab}/n1r/replies2.clj": 1,
}
for round_name, snapshots in [
    ("round2", ["candidate", "candidate-2", "candidate-3", "control"]),
    ("round3", ["candidate-1", "candidate-2", "control-1", "control-2"]),
]:
    for snapshot in snapshots:
        sites[f"lab/verify/DF01/{round_name}/{snapshot}/source/triplex/gateway/main.clj"] = 1

files = subprocess.check_output(
    ["git", "-C", str(repo), "ls-files", "-z", "--cached", "--others", "--exclude-standard",
     "--", "*.clj", "*.cljc", "*.mjs", "*.ts", "*.sh"]
)
found = collections.Counter()
for filename in set(filter(None, files.split(b"\0"))):
    name = os.fsdecode(filename)
    for line in (repo / name).read_text().splitlines():
        if not line.lstrip().startswith((";", "//", "#", "*")):
            found[name] += len(listener.findall(line))
found = +found
if found != sites:
    for name in sorted(found.keys() | sites.keys()):
        if found[name] != sites.get(name, 0):
            print(f"LR2 listener inventory drift: {name} expected {sites.get(name, 0)}, found {found[name]}")
    sys.exit(1)
print(f"LR2 listener inventory: {len(found)} files, {sum(found.values())} references")
