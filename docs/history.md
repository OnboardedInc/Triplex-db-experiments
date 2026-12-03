---
description: How to read a subject's saves from the journal, how to page through them, and how to read one field's stored rows.
---

# Journal and field history

This page shows how to read the saves that changed a subject and the stored rows of one field. It follows [Corrections and retirements](/corrections-and-retirements), which showed that withdrawn values stay stored.

## The journal

The **journal** is the store's record of commits. Each journal entry describes one save. The entry contains the save's position, its record time, the name of whoever made it, its command ID and its changes.

`Triples.transactionsForEntity` returns the journal entries that changed one subject, newest first. The example makes three saves and reads them two at a time.

<<< @/snippets/guide/history.ts#page

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/history.ts
```

```text
{ positions: [ 3, 2 ], snapshotPosition: 3, nextBeforePosition: 2 }
{ positions: [ 1 ], nextBeforePosition: undefined }
```

The first page returns `snapshotPosition`, which is the position that the whole scan uses. Send `snapshotPosition` with every later request, and send the previous page's `nextBeforePosition` as `beforePosition`. Saves that commit after the first page do not change the later pages. The scan is complete when a page has no `nextBeforePosition`.

## Fields of a journal entry

An entry lists each change with its operation, attribute and value.

<<< @/snippets/guide/history.ts#entry

```text
{
  position: 3,
  commandId: 'note-3',
  actor: 'docs',
  changes: [
    { op: 'assert', attribute: ':person/note', value: 'Log-3' },
    { op: 'retract', attribute: ':person/note', value: 'Log-2' }
  ]
}
```

The `actor` field is the name that the save supplied for whoever made it. The third save withdrew `Log-2` and added `Log-3`, so the entry has one `retract` and one `assert`.

## The journal through the playground API

The `history` action returns the same entries for a playground subject.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001"}' \
  http://127.0.0.1:4186/api/history
```

The fresh small data set returns the following output, which is reformatted and trimmed to one change per save here.

```text
{
  "records": [
    { "txId": "_tx/01M8WVQVBGCXD2T517SDGJ55ES", "position": 85, "instant": 1581292800000,
      "actor": "playground-seed", "commandId": "seed:edit-1581292800000:0",
      "changes": [
        { "op": "assert", "attribute": ":person/status", "entityId": "acct/deep-1/pl:00000001",
          "value": { "type": "string", "value": "Active" }, "validFrom": 1581292800000,
          "recordedAt": 1581292800000, "tripleId": "01M8WVQVBHK0RG5QHRZR6KRRKR",
          "assertionTxId": "_tx/01M8WVQVBGCXD2T517SDGJ55ES" },
        ... (5 more changes)
      ] },
    { "txId": "_tx/01M8WVQV2G0ZGTE2NQHWRNM1TY", "position": 76, ... },
    { "position": 69, ... },
    { "position": 60, ... },
    { "position": 53, ... },
    { "position": 6, ... }
  ],
  "receipt": null,
  "position": 89,
  "nextBeforePosition": null,
  "ok": true
}
```

The subject has six saves. The reply's `position` is the scan's `snapshotPosition`. To request another page, send that value as `snapshotPosition` and send the reply's `nextBeforePosition` as `beforePosition`. A `nextBeforePosition` of `null` means that there are no more pages.

The `tripleId` field is the SDK's name for an assertion ID.

The API refuses a `beforePosition` without a `snapshotPosition` with HTTP status 400.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","beforePosition":50}' \
  http://127.0.0.1:4186/api/history
```

```text
{"records":[],"receipt":null,"position":null,"ok":false,"timings":{...},"error":{"code":"MissingSnapshotPosition","message":"Pass snapshotPosition with beforePosition"}}
```

## Field history

**Field history** is every stored row of one attribute on one record, including withdrawn rows. The Console tool `field_history` returns the field history.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"entity":"acct/deep-1/pl:00000001","attribute":":person/status"}' \
  http://127.0.0.1:4187/api/tools/field_history
```

The fresh small data set returns the following output, which is trimmed here.

```text
{
  "entity": "acct/deep-1/pl:00000001",
  "attribute": ":person/status",
  "totalRows": 3,
  "rows": [
    { "value": "Review", "validFrom": "2020-01-06T00:00:00.000Z", "validTo": null,
      "recordedAt": "2020-01-06T00:00:00.000Z", "recordedPosition": 6,
      "retiredAt": "2020-02-10T00:00:00.000Z", "retiredPosition": 85,
      "live": false, "id": "01M8WVQP9MVP69VADDF63B2CMB" },
    { "value": "Review", "validFrom": "2020-01-06T00:00:00.000Z", "validTo": "2020-02-10T00:00:00.000Z",
      "recordedAt": "2020-02-10T00:00:00.000Z", "recordedPosition": 85,
      "retiredAt": null, "retiredPosition": null,
      "live": true, "id": "01M8WVQVBHK0RG5QHRZR6KRRKQ" },
    { "value": "Active", "validFrom": "2020-02-10T00:00:00.000Z", "validTo": null,
      "recordedAt": "2020-02-10T00:00:00.000Z", "recordedPosition": 85,
      "retiredAt": null, "retiredPosition": null,
      "live": true, "id": "01M8WVQVBHK0RG5QHRZR6KRRKR" }
  ],
  "position": 89,
  ...
}
```

Each row contains both the valid interval and the record time. The first row was recorded at position 6 and withdrawn at position 85. The other two rows were recorded at position 85 and are live.

With the SDK, `Triples.history` returns the same rows for a whole record, as the last example in [Corrections and retirements](/corrections-and-retirements) shows.

## Cost of a field history read

`field_history` reads the record's whole history and then keeps the rows of one attribute. A record that has been saved many times takes longer to read. Use `limit` to set the maximum number of rows returned. The reply always reports `totalRows`.

## Next page

The next page is [Positions and pinned reads](/pinned-reads). It shows how to read a subject exactly as the store had recorded it at one of these positions.
