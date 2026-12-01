"""[RT2 review 3] Every save in a recording (rec-proxy.mjs JSON lines: method, path, req, status, res) classified by the
shape the journal rule judges. Each POST .../transact body is decoded into rows in every wire form the SDK sends:
legacy tagged rows (`rows` + `newIds`), compact (`rowMode` texts: retirement columns in `rows`, new rows in a `rowTexts`
map, `rowOrder`), ordered (`rowOrder` "assertions-first-v1", `rowTexts` array), fresh texts (`freshTexts`). A row text
(packages/datomic/src/rowText.ts, versions 1 and 2) is decoded from its JSON column array.

Per save: the form; journals (new rows of entity type _Transaction, by entity); business rows new and retired; which
of them have a change record; changed-entity rows per journal; entities named in more than one journal; rows born
retired (new and retired in the save), and those whose assert and retract records are in different journals;
claims; account; record clock; write class; the removal stamp a save states (`removalSeen`); a replay's first source
(`frameSourceK`); status and answer code. Prints one JSON line per shape
signature with its count and statuses, then totals.
  python3 -I shapes.py requests.jsonl [more.jsonl ...]
"""
import json
import sys
from collections import Counter, defaultdict

TEXT_COLUMNS_V2 = ["recorded_position", "id", "entity_id", "attribute", "value_type", "value_string", "value_number",
                   "value_boolean", "value_datetime", "value_json", "recorded_at", "valid_from", "valid_to",
                   "created_by", "entity_type", "schema_version", "tx_id"]
TEXT_COLUMNS_V1 = ["id", "entity_id", "attribute", "value_type", "value_string", "value_number", "value_boolean",
                   "value_datetime", "value_json", "recorded_at", "recorded_position", "valid_from", "valid_to",
                   "created_by", "entity_type", "schema_version", "tx_id"]


def untag(v):
    return v["v"] if isinstance(v, dict) and set(v) == {"t", "v"} else v


def decode_text(text):
    version = text[0]
    i = 1
    idlen = int(text[i:i + 4], 16); i += 4 + idlen
    i += 32
    reflen = int(text[i:i + 4], 16); i += 4 + reflen
    if version == "2":
        i += 1
    values = json.loads(text[i:])
    cols = TEXT_COLUMNS_V2 if version == "2" else TEXT_COLUMNS_V1
    row = dict(zip(cols, values))
    row.update(retracted_at=None, retracted_position=None, retract_tx_id=None)
    return row


def rows_of(body):
    """(rows by id, new ids, form)"""
    rows = {}
    if "freshTexts" in body:
        for t in body["freshTexts"]:
            r = decode_text(t); rows[r["id"]] = r
        return rows, set(rows), "fresh"
    retired = [{k: untag(v) for k, v in r.items()} for r in body.get("rows", [])]
    texts = body.get("rowTexts")
    if body.get("rowMode") == "texts":
        form = "ordered" if body.get("rowOrder") == "assertions-first-v1" else "compact"
        new = []
        if isinstance(texts, list):
            new = [decode_text(t) for t in texts]
        elif isinstance(texts, dict):
            new = [decode_text(t) for t in texts.values()]
        for r in new:
            rows[r["id"]] = r
        for r in retired:
            rows.setdefault(r["id"], {}).update({k: v for k, v in r.items()})
        newids = set(body["newIds"]) if "newIds" in body else {r["id"] for r in new}
        return rows, newids, form
    for r in retired:
        rows[r["id"]] = r
    return rows, set(body.get("newIds", [])), "legacy"


def classify(body):
    rows, new, form = rows_of(body)
    journal = {i: r for i, r in rows.items() if r.get("entity_type") == "_Transaction" and i in new}
    business = {i: r for i, r in rows.items() if r.get("entity_type") != "_Transaction"}
    biz_new = {i for i in business if i in new}
    biz_retired = {i for i, r in business.items() if r.get("retracted_at") is not None}
    old_journal_retired = sum(1 for i, r in rows.items() if r.get("entity_type") == "_Transaction" and i not in new
                              and r.get("retracted_at") is not None)
    journals = defaultdict(list)
    for r in journal.values():
        journals[r["entity_id"]].append(r)
    records = []  # (journal, op, tripleId, entityId)
    changed = defaultdict(set)
    bad_records = 0
    for jid, js in journals.items():
        for r in js:
            if r.get("attribute") == ":_tx/change":
                try:
                    c = json.loads(r["value_json"])
                    records.append((jid, c.get("op"), c.get("tripleId"), c.get("entityId")))
                except Exception:
                    bad_records += 1
            elif r.get("attribute") == ":_tx/changed-entity":
                changed[jid].add(r.get("value_string"))
    asserted = {t for _, op, t, _ in records if op == "assert"}
    retracted = {t for _, op, t, _ in records if op == "retract"}
    unrecorded_new = len([i for i in biz_new if i not in asserted])
    unrecorded_retired = len([i for i in biz_retired if i not in retracted])
    ents = Counter()
    for jid, es in changed.items():
        for e in es:
            ents[e] += 1
    own = defaultdict(set)
    for jid, _, _, e in records:
        own[jid].add(e)
    beyond_own = sum(1 for jid in changed if changed[jid] - own[jid])
    born = biz_new & biz_retired
    rec_journal = {(op, t): j for j, op, t, _ in records}
    cross = sum(1 for t in born if ("assert", t) in rec_journal and ("retract", t) in rec_journal
                and rec_journal[("assert", t)] != rec_journal[("retract", t)])
    claims = body.get("claims") or []
    return {
        "form": form,
        "journals": min(len(journals), 3) if len(journals) < 3 else "3+",
        "bizNew": "0" if not biz_new else "1+",
        "bizRetired": "0" if not biz_retired else "1+",
        "unrecordedNew": "0" if unrecorded_new == 0 else "1+",
        "unrecordedRetired": "0" if unrecorded_retired == 0 else "1+",
        "entityInSeveralJournals": any(n > 1 for n in ents.values()),
        "bornRetired": bool(born),
        "bornRetiredAcrossJournals": cross > 0,
        "changedBeyondOwn": beyond_own > 0,
        "oldJournalRowRetired": old_journal_retired > 0,
        "claims": min(len(claims), 2),
        "account": "account" in body,
        "serverClock": body.get("assignRecordTime") is True,
        "writeClass": body.get("writeClass"),
        "removalSeen": "removalSeen" in body,
        "replay": "frameSourceK" in body,
        "optimistic": "handle" not in body,
        "badRecords": bad_records > 0,
    }


def main(paths):
    shapes = defaultdict(Counter)
    total = Counter()
    for path in paths:
        for line in open(path, errors="replace"):
            try:
                x = json.loads(line)
            except Exception:
                total["unreadable line"] += 1
                continue
            if x.get("method") != "POST" or not str(x.get("path", "")).endswith("/transact"):
                continue
            if x.get("req") is None:
                total["body over the proxy's cap, not recorded"] += 1
                continue
            try:
                body = json.loads(x["req"])
                sig = classify(body)
            except Exception as e:  # noqa: BLE001
                total["undecoded: " + type(e).__name__] += 1
                continue
            code = ""
            if x.get("status") != 200:
                try:
                    res = json.loads(x.get("res") or "{}")
                    code = " " + str(res.get("code"))
                    if x.get("status") == 400:  # a refusal: its message too (the journal rule's starts "A journal record")
                        code += " (" + str(res.get("message"))[:70] + ")"
                except Exception:
                    code = " ?"
            shapes[json.dumps(sig, sort_keys=True)][f'{x.get("status")}{code}'] += 1
            total["saves"] += 1
            total[f'status {x.get("status")}{code}'] += 1
    for sig, statuses in sorted(shapes.items(), key=lambda kv: -sum(kv[1].values())):
        print("SHAPE " + json.dumps({"n": sum(statuses.values()), "statuses": dict(statuses), **json.loads(sig)}, sort_keys=True))
    print("TOTALS " + json.dumps(dict(total), sort_keys=True))


if __name__ == "__main__":
    main(sys.argv[1:])
