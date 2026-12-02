import json
from pathlib import Path
import sys


def collect(path, prefix):
    lines = [line[len(prefix):] for line in path.read_text().splitlines() if line.startswith(prefix)]
    if len(lines) != 1:
        raise ValueError(f"{path.name}: expected one {prefix} line, got {len(lines)}")
    return json.loads(lines[0])


def changes(base, candidate):
    return {
        "added": sorted(candidate.keys() - base.keys()),
        "removed": sorted(base.keys() - candidate.keys()),
        "moved": sorted(k for k in base.keys() & candidate.keys() if base[k] != candidate[k]),
    }


root = Path(sys.argv[1])
settings = (root / "settings").read_text().splitlines()
if not settings or len(settings) != len(set(settings)):
    raise ValueError("need distinct setting labels")
same = True
for setting in settings:
    base, off, on = [collect(root / f"{setting}-{side}.log", "DX-TH1_IDENTS ") for side in ("base", "off", "on")]
    off_delta, on_delta = changes(base, off), changes(base, on)
    off_ns = collect(root / f"{setting}-off.log", "DX-TH1_NAMESPACES ")
    on_ns = collect(root / f"{setting}-on.log", "DX-TH1_NAMESPACES ")
    catalogue = {"triplex.gateway.attribute-catalogue", "triplex.gateway.catalogue-write"}
    cold, loaded = not catalogue.intersection(off_ns), catalogue.issubset(on_ns)
    same &= len(base) == 80 and not any(off_delta.values()) and cold and loaded and not on_delta["removed"] and not on_delta["moved"]
    print(setting, "keys", len(base), len(off), len(on), "off", off_delta, "on", on_delta, "namespace checks", cold and loaded)
sys.exit(0 if same else 1)
