"""[DX-S3, copied by DX-XQ10 and DX-INT5] Compare two s3/idents.sh outputs setting by setting.
usage: python3 -I compare-idents.py <before.jsonl> <after.jsonl>
Every identity and code hash present before must be equal after, in every setting. Keys only in the after tree are
listed (new stored functions); with the option off ("several" settings excluded) there must be none that differ.
Exit 1 if any key present in both differs, or if a key present before is missing after.
Exit 2 for a missing, empty, or invalid input, or if the setting sets differ."""
import json
import sys


def load_idents(side, path):
    settings = {}
    try:
        with open(path, encoding="utf-8") as source:
            for line in source:
                if not line.strip():
                    continue
                row = json.loads(line)
                setting, idents = row["setting"], row["idents"]
                if not isinstance(setting, str) or not setting or setting in settings:
                    raise ValueError(f"invalid or duplicate setting {setting!r}")
                if not isinstance(idents, dict) or not idents:
                    raise ValueError(f"missing or empty identities for {setting}")
                settings[setting] = idents
        if not settings:
            raise ValueError("no settings in input")
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"compare-idents: {side} input {path}: {error}", file=sys.stderr)
        sys.exit(2)
    return settings


# [DX-TH2] Why: equality needs an identity map on both sides of every setting.
# Rejected: iterating the base alone (an empty base vacuously reports equal).
if len(sys.argv) != 3:
    print("usage: compare-idents.py <before.jsonl> <after.jsonl>", file=sys.stderr)
    sys.exit(2)
before = load_idents("before", sys.argv[1])
after = load_idents("after", sys.argv[2])
if before.keys() != after.keys():
    print(f"compare-idents: settings differ; before-only {sorted(before.keys() - after.keys())}; "
          f"after-only {sorted(after.keys() - before.keys())}", file=sys.stderr)
    sys.exit(2)
bad = 0
for setting, old in before.items():
    new = after[setting]
    differ = sorted(k for k in old if k in new and old[k] != new[k])
    missing = sorted(k for k in old if k not in new)
    added = sorted(k for k in new if k not in old)
    changed_values = sorted({new[k] for k in added} - set(old.values()))
    print(f"{setting}: {len(old)} before, {len(new)} after; equal {len(old) - len(differ) - len(missing)}; "
          f"differ {len(differ)}; missing {len(missing)}; new keys {len(added)}")
    for k in differ:
        print(f"  DIFFER {k}: {old[k]} -> {new[k]}")
    for k in missing:
        print(f"  MISSING {k}")
    for k in added:
        print(f"  NEW {k}: {new[k]}")
    bad += len(differ) + len(missing)
    subject_ident = new.get("triplex.gateway.subject-save/ident")
    print(f"  one-owner function: {old.get('triplex.gateway.subject-save/ident')} -> {subject_ident}")
print("DX-XQ10_IDENTS_COMPARE", "equal" if bad == 0 else f"{bad} differences")
sys.exit(1 if bad else 0)
