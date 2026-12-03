---
description: How to read the saves that changed a subject, page through them, and read every stored row of one field.
---

# Journal and field history

By the end of this page you will be able to answer "who changed this, when, and what was it before" for any subject, straight from the store. In most systems that answer is kept in an audit table that somebody has to remember to write to. Here every save is recorded as part of saving, so the log cannot fall behind the data.

## The journal

The **journal** is the store's record of commits. Each entry is one save: its position, when it was recorded, who made it, its command ID and its changes.

Start a new session. We give subject 1 a note and replace it twice, so there are three saves to look at. Each save names its command ID and an `actor`:

<<< @/snippets/guide/history.ts#saves

```text
[ 'Log-3' ]
```

The subject has one note, `Log-3`. A table would stop there. Ask for the saves that changed this subject with `transactionsForEntity`:

<<< @/snippets/guide/history.ts#journal

```text
3 note-3 docs
2 note-2 docs
1 note-1 docs
```

All three saves, newest first, each with the position it committed at, the command ID and the actor we gave it. This is where the `commandId` and `actor` from [Saves and receipts](/saves-and-receipts) become useful. You named each save when you made it, so now you can tell the entries apart.

An entry also carries its changes. Look inside the newest one:

<<< @/snippets/guide/history.ts#entry

```text
[
  { op: 'assert', attribute: ':person/note', value: 'Log-3' },
  { op: 'retract', attribute: ':person/note', value: 'Log-2' }
]
```

The third save added `Log-3` and withdrew `Log-2`. That is the whole edit, before and after, in one entry.

## Paging through the journal

A busy subject can have thousands of saves, so you read the journal a page at a time. Ask for two entries:

<<< @/snippets/guide/history.ts#page

```text
{ positions: [ 3, 2 ], snapshotPosition: 3, nextBeforePosition: 2 }
```

We got positions 3 and 2 and two extra fields. `snapshotPosition` is the position the scan is fixed at, and `nextBeforePosition` says where the next page starts.

Now suppose someone saves to the subject while you are between pages:

<<< @/snippets/guide/history.ts#later

With ordinary offset paging, a new row at the top shifts everything down and you read an entry twice. Send both fields back and see what the second page contains:

<<< @/snippets/guide/history.ts#next

```text
{ positions: [ 1 ], nextBeforePosition: undefined }
```

Position 1, and nothing else. The new save is not in the scan, because the scan is fixed at position 3. A missing `nextBeforePosition` means you have reached the end. To see the newer save, start a new scan.

## Stored rows

The journal lists saves. `history`, which we met on the last page, lists stored rows. Filter it to the note:

<<< @/snippets/guide/history.ts#rows

```text
Log-1 (retracted)
Log-2 (retracted)
Log-3 (live)
```

Three rows for one field: two retracted and one live. Journal entries tell you what each save did. Rows tell you what is stored for a field and whether it is still in force.

## The journal in the playground

The playground's subject 1 has a longer history. The `history` action returns its journal, and we can pull out the same three things, position, command and actor:

```console
$ api history "$S" | jq -c '.records[] | {position, commandId, actor}'
{"position":85,"commandId":"seed:edit-1581292800000:0","actor":"playground-seed"}
{"position":76,"commandId":"seed:edit-1580688000000:0","actor":"playground-seed"}
{"position":69,"commandId":"seed:edit-1580083200000:0","actor":"playground-seed"}
{"position":60,"commandId":"seed:edit-1579478400000:0","actor":"playground-seed"}
{"position":53,"commandId":"seed:edit-1578873600000:0","actor":"playground-seed"}
{"position":6,"commandId":"seed:deep-1:0","actor":"playground-seed"}
```

Six saves. The first, at position 6, created the subject, and five edits followed. Look inside the newest one, the save at position 85 that kept appearing on the earlier pages:

```console
$ api history "$S" \
    | jq -c '.records[0].changes[] | {op, attribute, value: .value.value, validFrom, validTo}'
{"op":"retract","attribute":":person/note","value":"Log-1ho9wmp","validFrom":1580688000000,"validTo":null}
{"op":"assert","attribute":":person/note","value":"Log-1ho9wmp","validFrom":1580688000000,"validTo":1581292800000}
{"op":"assert","attribute":":person/note","value":"Log-11a2vw8","validFrom":1581292800000,"validTo":null}
{"op":"retract","attribute":":person/status","value":"Review","validFrom":1578268800000,"validTo":null}
{"op":"assert","attribute":":person/status","value":"Review","validFrom":1578268800000,"validTo":1581292800000}
{"op":"assert","attribute":":person/status","value":"Active","validFrom":1581292800000,"validTo":null}
```

Six changes in one commit, and you can read the whole edit off them. For the status: the open-ended `Review` is withdrawn, `Review` is put back ending on February 10 (`1581292800000`), and `Active` starts that day. That is exactly the three-operation shape from [Valid time and record time](/valid-time-and-record-time), and the note got the same treatment in the same save.

Paging works the same way as in the SDK. The reply's `position` is the scan's `snapshotPosition`:

```console
$ api history "$S" | jq -c '{position, nextBeforePosition}'
{"position":89,"nextBeforePosition":null}
```

Six saves fit on one page, so `nextBeforePosition` is `null`. You can still page by hand. Ask for the saves before position 76, in the scan fixed at 89:

```console
$ api history '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","snapshotPosition":89,"beforePosition":76}' \
    | jq -c '[.records[].position]'
[69,60,53,6]
```

The mistake to expect here is sending the boundary without the scan it belongs to:

```console
$ api history '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","beforePosition":76}' \
    | jq -c '.error'
{"code":"MissingSnapshotPosition","message":"Pass snapshotPosition with beforePosition"}
```

That is HTTP status 400, and the message tells you which field to add.

## Field history

Often you want the history of one field, not of the whole subject. The Console tool `field_history` returns every stored row of one attribute, with both kinds of time on each row:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":person/status"}' \
    | jq -c '.rows[] | {value, validFrom: .validFrom[0:10], validTo: (.validTo // "open")[0:10], recordedPosition, retiredPosition, live}'
{"value":"Review","validFrom":"2020-01-06","validTo":"open","recordedPosition":6,"retiredPosition":85,"live":false}
{"value":"Review","validFrom":"2020-01-06","validTo":"2020-02-10","recordedPosition":85,"retiredPosition":null,"live":true}
{"value":"Active","validFrom":"2020-02-10","validTo":"open","recordedPosition":85,"retiredPosition":null,"live":true}
```

Three rows, and each one answers four questions at once: what the value was, which dates it covered, which save stored it, and which save withdrew it. The first row is the original open-ended `Review`, stored at position 6 and withdrawn at position 85. The other two were stored at position 85 and are live.

The note changed more often. Ask only for the count:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":person/note"}' \
    | jq -c '{totalRows, entityHistoryRows}'
{"totalRows":11,"entityHistoryRows":20}
```

Eleven rows for the note, out of twenty for the whole record. That second number matters for cost. `field_history` reads the record's whole history and then keeps the rows for your attribute, so a record that has been saved many times takes longer. If you only need the latest few rows, pass `limit`. The reply always reports `totalRows`, so you can tell when you have cut some off.

Every row and every journal entry on this page carried a position. Next we use a position to read the subject exactly as it stood at that save, in [Positions and pinned reads](/pinned-reads).
