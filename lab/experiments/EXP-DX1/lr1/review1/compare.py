"""Compare fresh B2 gate output from the served baseline and candidate."""
import hashlib
import json
import re
import sys
from pathlib import Path

phase, directory, *settings = sys.argv[1:]
out = Path(directory)
digest = r"[0-9a-f]{64}"


def lines(name, prefix):
    with (out / f"{name}.log").open() as handle:
        return [line.rstrip("\n") for line in handle if line.startswith(prefix)]


def one(rows):
    if len(rows) != 1:
        raise ValueError(f"Expected one record, found {len(rows)}")
    return rows[0]


def paired(name):
    logs = lines(name, "B2_PAIRED ")
    replies = lines(name, "B2_PAIRED_REPLIES ")
    start = one(lines(name, "LR1R_SERVED_FIRST "))
    if ":not-bound 0}" not in start and "-this-" in name:
        raise ValueError(f"Candidate accepted before loading on {name}")
    if len(logs) != 2 or len(replies) != 2:
        raise ValueError(f"Missing unsealed or sealed output on {name}")

    def field(line, key, pattern):
        return one(re.findall(r":" + key + r" (" + pattern + r")(?=[, }])", line))

    rows = []
    for sealed, log, reply in zip(("false", "true"), logs, replies):
        assert field(log, "sealed", r"false|true") == sealed
        assert field(log, "removals", r"false|true") == ("false" if name.endswith("-none") else "true")
        assert reply.startswith(f"B2_PAIRED_REPLIES {sealed} [["), f"Missing replies on {name}"
        rows.append(
            {
                "datoms": int(field(log, "datoms", r"[1-9][0-9]*")),
                "sha256": field(log, "sha256", f'"{digest}"'),
                "reads": field(log, "reads", f'"{digest}"'),
                "keys": int(field(log, "keys", r"[0-9]+")),
                "keys-sha256": field(log, "keys-sha256", f'"{digest}"'),
                "replies-sha256": hashlib.sha256(reply.encode()).hexdigest(),
            }
        )
    return rows, replies


def idents(name):
    var_map = json.loads(one(lines(name, "DX-S3_IDENTS ")).split(" ", 1)[1])
    if not var_map:
        raise ValueError(f"No gateway identities in {name}")
    stored = {}
    for line in lines(name, "LR1R_STORED "):
        _, layout, values = line.split(" ", 2)
        if layout in stored:
            raise ValueError(f"Duplicate layout {layout} in {name}")
        stored[layout] = json.loads(values)
    if stored.keys() != {"lean", "legacy"} or not all(stored.values()):
        raise ValueError(f"Missing installed functions for lean or legacy in {name}")
    for funcs in stored.values():
        if not all(re.fullmatch(digest, value) for value in funcs.values()):
            raise ValueError(f"Unexpected function hash in {name}")
    replies = one(lines(name, "LR1R_REPLIES "))
    return {"vars": var_map, **stored}, replies


def compare_idents(setting):
    base_maps, base_replies = idents(f"lr1-idents-base-{setting}")
    this_maps, this_replies = idents(f"lr1-idents-this-{setting}")
    match = base_replies == this_replies
    for kind, base in base_maps.items():
        this = this_maps[kind]
        moved = sorted(k for k in base.keys() & this.keys() if base[k] != this[k])
        missing = sorted(base.keys() - this.keys())
        new = sorted(this.keys() - base.keys())
        print(
            "LR2_IDENTS", setting, kind, len(base), len(this),
            "moved", moved, "missing", missing, "new", new,
        )
        match = match and not (moved or missing or new)
    if base_replies != this_replies:
        print("LR2_IDENTS replies differ", base_replies, this_replies)
    return match


def compare_paired(variant):
    base_rows, base_replies = paired(f"paired-base-{variant}")
    this_rows, this_replies = paired(f"paired-this-{variant}")
    print("LR2_PAIRED", variant, "base", base_rows)
    print("LR2_PAIRED", variant, "this", this_rows)
    return base_rows == this_rows and base_replies == this_replies


try:
    if phase == "idents" and settings:
        # [DX-LR2] Why: an identity move invalidates the comparison. Rejected: accepting additional keys.
        passed = all(compare_idents(setting) for setting in settings)
    elif phase == "paired" and not settings:
        passed = all([compare_paired("removals"), compare_paired("none")])
    else:
        raise ValueError(f"Unknown comparison or missing settings: {phase}")
except (AssertionError, OSError, ValueError) as error:
    sys.exit(f"LR2_COMPARE {phase} invalid: {error}")
print("LR2_COMPARE", phase, "equal" if passed else "DIFFERENT")
sys.exit(0 if passed else 1)
