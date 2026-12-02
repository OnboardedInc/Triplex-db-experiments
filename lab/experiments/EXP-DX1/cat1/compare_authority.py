"""Compare the authority artifacts retained by the three fixed option-off runs."""

from hashlib import sha256
import json
from pathlib import Path
import re
import sys


def require(condition, message):
    if not condition:
        raise ValueError(message)


def authority(directory, controlled):
    arms = {}
    for path in sorted(directory.glob("*/head.json")):
        head = json.loads(path.read_bytes())
        sealed = head["sealed"]
        require(isinstance(sealed, bool) and sealed not in arms, "duplicate or invalid authority arm")
        require(head["seq"] == 2 and head["attributes"] == [":v"], "wrong authority tape")
        predecessor = "0" * 64
        records = []
        for sequence in (1, 2):
            raw = (path.parent / f"erase-{sequence}.json").read_bytes()
            entry = json.loads(raw)
            require(entry.pop("database") == head["database"], "authority database binding differed")
            require(entry.pop("previous") == predecessor and entry["seq"] == sequence, "broken authority chain")
            require(isinstance(entry.pop("erasedAt"), (int, float)), "missing record time")
            predecessor = sha256(raw).hexdigest()
            if controlled:
                # [DX-CAT2] Why: the erase entry allocates a fresh UUID per run. Rejected: exact comparison of generated IDs.
                require(re.fullmatch(r"_tx/erase-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}",
                                     entry.pop("txId")), "malformed generated erase transaction ID")
            records.append(entry)
        require(head.pop("seal") == predecessor, "authority head did not seal the last record")
        del head["database"]
        keys = {key.name: key.read_bytes() for key in path.parent.glob("*.key")}
        require(len(keys) == (9 if sealed else 0), "wrong retained key count")
        require(all(len(key) == 32 for key in keys.values()), "wrong retained key length")
        require(len(set(keys.values())) == len(keys), "key material was reused")
        arms[sealed] = {"head": head, "records": records, "keyNames": sorted(keys)}
    require(set(arms) == {False, True}, "both authority arms are required")
    return json.dumps(arms, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()


if __name__ == "__main__":
    root = Path(sys.argv[1])
    require(sys.argv[2:] in ([], ["--controlled"]), "unexpected authority comparison mode")
    controlled = sys.argv[2:] == ["--controlled"]
    baseline = authority(root / "authority-base-a", controlled)
    require(authority(root / "authority-base-b", controlled) == baseline, "the two base authority records differed")
    require(authority(root / "authority-head", controlled) == baseline, "the head authority records differed from base")
    print("DX-CAT2 authority: controlled records byte-equal, seal chains and retained key inventory match")
