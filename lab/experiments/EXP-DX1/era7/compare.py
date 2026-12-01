"""[DX-ERA7, the ninth review's V6] Compares era7/transport.clj's lines from the one branch's source and the head's.

Passes only when, for every setting given:
- every ERA7_PAIRED line (native log digest, key store, reads) and every ERA7_REPLIES line is equal on both sources:
  the saves that meet the transport rule are answered and stored alike;
- every ERA7_PROBE is equal on both sources, except a plain save the one branch answered 200 and stored that the head
  refuses 400 ProtectedWriteRequired and does not store (listed as a changed answer);
- the head's run has no ERA7_VIOLATION and printed its ERA7_SUMMARY.
The one branch's violations are printed: they are the fault reproduced.
Usage: python3 -I compare.py OUT_DIR SETTING...
"""
import json
import sys

out, settings = sys.argv[1], sys.argv[2:]
ok = True


def lines(side, setting):
    found = {"paired": {}, "replies": {}, "probe": {}, "violations": [], "summary": None}
    try:
        text = open(f"{out}/{side}-{setting}.log", encoding="utf-8").read().splitlines()
    except OSError:
        return None
    for line in text:
        tag, _, rest = line.partition(" ")
        if tag == "ERA7_PAIRED":
            m = json.loads(rest)
            found["paired"][(m["layout"], m["strictClocks"], m["protection"])] = m
        elif tag == "ERA7_REPLIES":
            label, _, replies = rest.partition(" ")
            m = json.loads(label)
            found["replies"][(m["layout"], m["strictClocks"], m["protection"])] = json.loads(replies)
        elif tag == "ERA7_PROBE":
            m = json.loads(rest)
            found["probe"][(m["layout"], m["strictClocks"], m["protection"], m["probe"])] = m
        elif tag == "ERA7_VIOLATION":
            found["violations"].append(json.loads(rest))
        elif tag == "ERA7_SUMMARY":
            found["summary"] = json.loads(rest)
    return found


changed_total = 0
for s in settings:
    one, head = lines("one", s), lines("head", s)
    if one is None or head is None or one["summary"] is None or head["summary"] is None:
        print(f"ERA7_COMPARE {s}: a run printed no summary")
        ok = False
        continue
    paired_equal = one["paired"] == head["paired"] and len(one["paired"]) == 9
    replies_equal = one["replies"] == head["replies"] and len(one["replies"]) == 9
    changed, other = [], []
    for k in sorted(set(one["probe"]) | set(head["probe"]), key=str):
        a, b = one["probe"].get(k), head["probe"].get(k)
        if a == b:
            continue
        if (a and b and a["answer"] == [200, None] and a["stored"] is True
                and b["answer"] == [400, "ProtectedWriteRequired"] and b["stored"] is False):
            changed.append(k)
        else:
            other.append((k, a and (a["answer"], a["stored"]), b and (b["answer"], b["stored"])))
    changed_total += len(changed)
    head_violations = len(head["violations"])
    setting_ok = paired_equal and replies_equal and not other and head_violations == 0
    ok = ok and setting_ok
    print(f"ERA7_COMPARE {s}: paired {'equal' if paired_equal else 'DIFFERENT'} ({len(one['paired'])} databases), "
          f"replies {'equal' if replies_equal else 'DIFFERENT'}, probes {len(head['probe'])}, "
          f"refused now {len(changed)}, other differences {len(other)}, "
          f"violations one {len(one['violations'])} head {head_violations}: {'OK' if setting_ok else 'FAILED'}")
    for k in changed:
        print(f"  refused now: {k[0]} strict={k[1]} {k[2]} {k[3]} (one branch: 200, stored)")
    for k, a, b in other:
        print(f"  OTHER DIFFERENCE: {k} one {a} head {b}")
    if not paired_equal:
        for k in sorted(set(one["paired"]) | set(head["paired"]), key=str):
            if one["paired"].get(k) != head["paired"].get(k):
                print(f"  paired differs {k}: one {one['paired'].get(k)} head {head['paired'].get(k)}")
    if not replies_equal:
        for k in sorted(set(one["replies"]) | set(head["replies"]), key=str):
            if one["replies"].get(k) != head["replies"].get(k):
                print(f"  replies differ {k}: one {one['replies'].get(k)} head {head['replies'].get(k)}")
    for v in head["violations"]:
        print(f"  HEAD VIOLATION {v}")
print(f"ERA7_COMPARE_SUMMARY {'OK' if ok else 'FAILED'}: {len(settings)} settings, {changed_total} plain saves refused now")
sys.exit(0 if ok else 1)
