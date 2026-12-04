---
description: How to read the saves that changed a subject, follow a value back to the save that wrote it, page through the journal, and read every stored row of one field.
---

# Journal and field history

By the end of this page you will be able to answer "who changed this, when, and what was it before" for any subject or any single field, straight from the store. In most systems that answer lives in an audit table that somebody has to remember to write to, and it drifts from the data the first time someone forgets. In Triplex the record of each save is written by the save itself, in the same commit, so it cannot fall behind.

There are two ways to look at that record, and we use both. The **journal** lists the saves that changed a subject. **Field history** lists every value one field has ever held. We start with the journal, in a new in-memory session.

## The journal

Every save the store accepts becomes one entry in its journal. An entry carries the save's position, the time it was recorded, the command ID and actor you gave it, and the list of changes it made.

We give subject 1 a note and then replace it twice, so there are three saves to look at. Each save gets its own command ID and the actor `docs`, the same two labels you met in [Saves and receipts](/saves-and-receipts):

<<< @/snippets/guide/history.ts#saves

```text
[ 'Log-3' ]
```

The subject has one note, `Log-3`. In a table that would be the end of it: the row says `Log-3`, and `Log-1` and `Log-2` are gone. Ask the store for the saves that changed this subject with `transactionsForEntity`:

<<< @/snippets/guide/history.ts#journal

```text
3 note-3 docs
2 note-2 docs
1 note-1 docs
```

All three saves are there, newest first, each with the position it committed at, the command ID and the actor. We wrote no logging code for this: each save wrote its own entry when it committed. The command ID and the actor are the parts of an entry that come from you rather than from the store, so they decide how readable the journal is later. Give every save in your application a command ID that means something to whoever reads the journal, and an actor that says who or what made it. Further down this page you will see what the journal shows for a save that has neither.

## Changes in a journal entry

An entry also lists exactly what the save changed. Look inside the newest one:

<<< @/snippets/guide/history.ts#entry

```text
[
  { op: 'assert', attribute: ':subject/note', value: 'Log-3' },
  { op: 'retract', attribute: ':subject/note', value: 'Log-2' }
]
```

The third save added `Log-3` and withdrew `Log-2`. That is the whole edit, the value before and the value after, in one entry. A retract change carries the full value it withdrew, so you do not need a second read to find out what was there. The one exception is a protected value removed on request: from then on, the journal shows a removal marker in its place, in old entries as well as new ones.

You might want to go one step further back and ask who set `Log-2` in the first place. Each retract change records the ID of the save that asserted the value, in `assertionTxId`. Match it against the journal:

<<< @/snippets/guide/history.ts#source

```text
{ withdrawn: 'Log-2', writtenBy: 'note-2', withdrawnBy: 'note-3' }
```

`Log-2` was written by `note-2` and withdrawn by `note-3`. So from a withdrawn value you can name the save that wrote it and the save that replaced it, and the actor of each when that save gave one. Two things can leave a gap: a row brought in by an import can lack `assertionTxId`, and a save made without an actor has none to show, as you will see further down.

The map in that example only knows the saves on the journal page we loaded. A value written a thousand saves earlier would not be on it. For that case, `transaction` takes a save's ID and returns its entry directly, wherever it sits in the journal:

<<< @/snippets/guide/history.ts#lookup

```text
{
  position: 2,
  commandId: 'note-2',
  changes: [ 'assert Log-2', 'retract Log-1' ]
}
```

This is the save that wrote `Log-2`. Look at what it does not say: its changes still read `assert Log-2`, with nothing about the third save withdrawing that value. You might expect the store to go back and mark the old entry as superseded. It does not. An entry is written once, by its own save, and never edited afterwards, so the withdrawal is recorded where it happened, in the third save's entry. What an entry said the day it was written is what it says today, which is the property you want from an audit record. The deliberate exception is the one above: a protected value removed on request reads as a marker in every entry that carried it.

The `op` field has a third possible value, `erase`, which only a removal on request produces. We come back to it in [Protected fields and removal on request](/removal).

## Stored rows

The journal has one entry per save. You can also read the same record one stored row at a time. `history`, which you used in [Corrections and retirements](/corrections-and-retirements), returns every row stored for the subject, live and withdrawn. Each row carries the ID of the save that stored it in `txId`, and the ID of the save that withdrew it in `retractTxId`. Both are `Option` values, empty when the store has no such save to name, as for a row that has not been withdrawn. Look up both in the journal for the note:

<<< @/snippets/guide/history.ts#rows

```text
Log-1 stored by note-1 withdrawn by note-2
Log-2 stored by note-2 withdrawn by note-3
Log-3 stored by note-3 live
```

Three rows for one field, each linked to the save that stored it and, once it was withdrawn, to the save that withdrew it. The journal and the rows describe the same events from two directions: the journal answers "what did this save do", and the rows answer "where did this value come from and where did it go".

## Saves that change several subjects

So far each save touched one subject. A save can change several subjects at once, for example when one approval updates a group of records together. Save a status for subjects 1 and 2 in a single `transact`, then read the newest entry of each subject's journal:

<<< @/snippets/guide/history.ts#shared

```text
{ position: 4, newestForSubject1: 4, newestForSubject2: 4 }
[ 'acct/deep-1/pl:00000001', 'acct/deep-1/pl:00000002' ]
```

The save committed at position 4, and it is the newest entry in both journals: one save, listed once under each subject it changed, not two copies. The second line shows the entity of each change in that entry, and both subjects are there, even though we asked for subject 1's journal. This is the part that usually surprises readers. When you look at one subject's history you also see what else changed in the same commit, so you can tell an edit made to one record from a bulk change that included many.

When you only want this subject's lines, filter the changes by `entityId`:

<<< @/snippets/guide/history.ts#own

```text
1 of 2
```

One of the two changes belongs to subject 1. Keep that filter in mind for the playground, because its `history` action applies it for you.

## Paging through the journal

A busy subject can have thousands of saves, so the journal comes back a page at a time. `transactionsForEntity` returns 100 entries by default, and you can ask for between 1 and 1,000. Ask for two:

<<< @/snippets/guide/history.ts#page

```text
{ positions: [ 4, 3 ], snapshotPosition: 4, nextBeforePosition: 3 }
```

We got positions 4 and 3, and two more fields. `snapshotPosition` is the position the whole scan is fixed at. `nextBeforePosition` is where the next page starts: the next page holds entries before position 3.

Now suppose a save lands on the subject while you are between pages:

<<< @/snippets/guide/history.ts#later

```text
5
```

The subject now has a save at position 5. Ask for the second page, sending back both fields from the first:

<<< @/snippets/guide/history.ts#next

```text
{ positions: [ 2, 1 ], nextBeforePosition: undefined }
```

Positions 2 and 1, and no `nextBeforePosition`, which means you have reached the end. Two things kept the new save from disturbing the scan. Pages are cut at a position, not counted off by row, so a new save cannot push an entry from page one onto page two, the way a new row shifts the pages of a SQL query that pages with `OFFSET`. And the scan is fixed at position 4, so every page is read from that one state of the database. Taken together, the two pages are the journal exactly as it stood at position 4, and position 5 belongs to the next scan.

<svg role="img" viewBox="0 0 640 200" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>A two-page scan of the journal fixed at position 4, with the save at position 5 outside it</title>
<path d="M180 44 V36 H380 V44" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="280" y="28" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">first page: limit 2</text>
<path d="M400 44 V36 H600 V44" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="500" y="28" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">second page: before 3</text>
<rect x="60" y="56" width="90" height="44" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-dasharray:5 4"/>
<text x="105" y="83" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">position 5</text>
<rect x="180" y="56" width="90" height="44" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="225" y="83" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">position 4</text>
<rect x="290" y="56" width="90" height="44" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="335" y="83" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">position 3</text>
<rect x="400" y="56" width="90" height="44" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="445" y="83" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">position 2</text>
<rect x="510" y="56" width="90" height="44" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="555" y="83" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">position 1</text>
<text x="105" y="124" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">saved between</text>
<text x="105" y="142" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">the two pages</text>
<text x="225" y="124" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">batch-review</text>
<text x="335" y="124" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">note-3</text>
<text x="445" y="124" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">note-2</text>
<text x="555" y="124" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">note-1</text>
<line x1="165" y1="44" x2="165" y2="166" style="stroke:var(--vp-c-text-1);stroke-width:1.5;stroke-dasharray:4 3"/>
<text x="165" y="186" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">snapshotPosition: 4</text>
</svg>

New saves are added on the left, and you page from left to right. The dashed line is the snapshot: both pages come from the entries to its right, and position 5, saved after the scan began, sits outside it.

To see the newer save, start a new scan by leaving both fields out. This time we print the snapshot and then each entry's labels:

<<< @/snippets/guide/history.ts#fresh

```text
5
5 undefined undefined
4 batch-review docs
```

The new scan is fixed at position 5 and starts with the save we made between pages. The old scan was not wrong: it described the journal at position 4, and this one describes it at position 5.

Look at the labels on position 5. We called `transact` for that save without a command ID or an actor, so the journal has neither. The store recorded the change all the same, and the entry still lists it, but anyone reading this journal later can only tell that something changed the role at position 5. Compare it with the line below, where `batch-review` by `docs` says what the save was for and who made it. That difference is the reason to label every save.

The first mistake to expect with the SDK is a page size outside the allowed range:

<<< @/snippets/guide/history.ts#limit

```text
ReadError Entity transaction page limit must be between 1 and 1000
```

The read fails with `ReadError` before it touches the journal. A `limit` of 0 fails with the same message. If you need more than 1,000 entries, read several pages.

The second mistake gives you no error at all. Here we ask for the journal of `acct/deep-1/pl:1`, a shortened form of subject 1's ID:

<<< @/snippets/guide/history.ts#missing

```text
{ transactions: [], snapshotPosition: 5 }
```

We get an empty page and a valid snapshot, and no error. `transactionsForEntity` does not check that a subject exists. It looks for saves that changed the ID you gave it, and no save ever changed `acct/deep-1/pl:1`, so the answer is an empty journal, the same answer a real subject with no saves would get. When a journal comes back empty and you expected entries, check the ID before anything else. The playground's `history` action is stricter, as you will see shortly.

## The journal in the playground

The playground's subject 1 has a longer history than our in-memory one. The `history` action returns its journal. Pull out the position, the record time, the command ID and the actor of each entry:

```console
$ api history "$S" | jq -c '.records[] | {position, recordedAt: (.instant / 1000 | todate), commandId, actor}'
{"position":85,"recordedAt":"2020-02-10T00:00:00Z","commandId":"seed:edit-1581292800000:0","actor":"playground-seed"}
{"position":76,"recordedAt":"2020-02-03T00:00:00Z","commandId":"seed:edit-1580688000000:0","actor":"playground-seed"}
{"position":69,"recordedAt":"2020-01-27T00:00:00Z","commandId":"seed:edit-1580083200000:0","actor":"playground-seed"}
{"position":60,"recordedAt":"2020-01-20T00:00:00Z","commandId":"seed:edit-1579478400000:0","actor":"playground-seed"}
{"position":53,"recordedAt":"2020-01-13T00:00:00Z","commandId":"seed:edit-1578873600000:0","actor":"playground-seed"}
{"position":6,"recordedAt":"2020-01-06T00:00:00Z","commandId":"seed:deep-1:0","actor":"playground-seed"}
```

Six saves. The one at position 6 created the subject on January 6, 2020, and five edits followed, one a week. The entry's `instant` field is the record time of the save, in milliseconds, which jq turned into a date for us. The playground's invented history was loaded with record times in early 2020, which is why the dates are old.

Now look inside the newest entry, the save at position 85 that you have seen on earlier pages:

```console
$ api history "$S" \
    | jq -c '.records[0].changes[] | {op, attribute, value: .value.value, validFrom, validTo}'
{"op":"retract","attribute":":subject/note","value":"Log-1ho9wmp","validFrom":1580688000000,"validTo":null}
{"op":"assert","attribute":":subject/note","value":"Log-1ho9wmp","validFrom":1580688000000,"validTo":1581292800000}
{"op":"assert","attribute":":subject/note","value":"Log-11a2vw8","validFrom":1581292800000,"validTo":null}
{"op":"retract","attribute":":subject/status","value":"Review","validFrom":1578268800000,"validTo":null}
{"op":"assert","attribute":":subject/status","value":"Review","validFrom":1578268800000,"validTo":1581292800000}
{"op":"assert","attribute":":subject/status","value":"Active","validFrom":1581292800000,"validTo":null}
```

Six changes, and you can read the whole edit off them. For the status, the open-ended `Review` is withdrawn, `Review` is put back with an end on February 10 (`1581292800000`), and `Active` starts that day. That is the three-operation shape from [Valid time and record time](/valid-time-and-record-time), and the note changed the same way in the same save.

The two withdrawn values each name the save that wrote them. Follow them back with the same `assertionTxId` match we used in the SDK, this time in jq:

```console
$ api history "$S" \
    | jq -c '.records as $saves | $saves[0].changes[] | select(.op == "retract") | {attribute, value: .value.value, writtenAt: (.assertionTxId as $tx | $saves[] | select(.txId == $tx) | .position)}'
{"attribute":":subject/note","value":"Log-1ho9wmp","writtenAt":76}
{"attribute":":subject/status","value":"Review","writtenAt":6}
```

The note replaced by save 85 was written a week earlier, at position 76. The status it replaced had been there since the subject was created at position 6, which tells you the status had not changed in any of the four weekly saves before this one.

### Other subjects in the same save

Earlier we saw that a journal entry covers the whole commit. The playground's `history` action keeps only the changes to the exact ID you asked about, the subject's root record, the same filter we wrote with the SDK. It also lists only the saves that changed that root record. A save that changed only a placement, a task or a form field under the subject does not appear in the subject's `history`; to find it, read the journal of that record's own ID. The Console's `change_feed` tool, given an entity, returns the same entries without that filter. Ask it about the save at position 85:

```console
$ tool change_feed '{"entity":"acct/deep-1/pl:00000001","limit":1}' \
    | jq -c '.transactions[0] | {position, totalChanges, subjects: ([.changes[].entity] | unique | length)}'
{"position":85,"totalChanges":96,"subjects":16}
```

Save 85 changed 96 facts across 16 subjects, and subject 1's six changes were one part of it. So that weekly edit was a batch, not a change aimed at subject 1. When you investigate why a value changed, this is the check that tells you whether someone edited this record or a larger job touched it along with others.

Now widen the question to all six saves that changed subject 1's root record. A subject's facts sit on its root record and on the records under it, such as its placements and tasks, whose IDs start with the subject's ID. So this filter cuts each changed ID back to its first three parts to count subjects, and takes the second part to count accounts:

```console
$ tool change_feed '{"entity":"acct/deep-1/pl:00000001"}' \
    | jq -c '.transactions[] | {position, changes: .totalChanges, subjects: ([.changes[].entity | split("/")[0:3] | join("/")] | unique | length), accounts: ([.changes[].entity | split("/")[1]] | unique | length)}'
{"position":85,"changes":96,"subjects":16,"accounts":1}
{"position":76,"changes":27,"subjects":9,"accounts":5}
{"position":69,"changes":27,"subjects":9,"accounts":5}
{"position":60,"changes":27,"subjects":9,"accounts":5}
{"position":53,"changes":27,"subjects":9,"accounts":5}
{"position":6,"changes":336,"subjects":2,"accounts":1}
```

None of subject 1's saves was about subject 1 alone. Save 6 created two subjects at once, 1 and 2, with 336 facts between their root records and the records under them. Each of the four weekly saves from 53 to 76 changed nine subjects spread over five accounts. List the subjects in save 76 to see them:

```console
$ tool change_feed '{"entity":"acct/deep-1/pl:00000001"}' | jq -c '[.transactions[1].changes[].entity] | unique'
["acct/deep-1/pl:00000001","acct/deep-1/pl:00000008","acct/deep-1/pl:00000015","acct/small-3/pl:00000001","acct/small-4/pl:00000001","acct/small-5/pl:00000001","acct/wide-2/pl:00000001","acct/wide-2/pl:00000057","acct/wide-2/pl:00000113"]
```

One commit changed subjects in five accounts. All the accounts live in one database, so a single save can span them and still commit or fail as one, and its journal entry appears in the journal of every record it changed. [Accounts and IDs](/accounts) covers how accounts divide the IDs, and the [Change feed](/change-feed) page covers `change_feed` in full.

## Paging in the playground

The playground's `history` action returns at most 24 entries per page. Its reply carries the same two paging fields as the SDK, with the snapshot under the name `position`:

```console
$ api history "$S" | jq -c '{position, nextBeforePosition}'
{"position":89,"nextBeforePosition":null}
```

Six saves fit on one page, so `nextBeforePosition` is `null`. You can still page by hand. Ask for the saves before position 76, in the scan fixed at 89:

```console
$ api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","snapshotPosition":89,"beforePosition":76}' \
    | jq -c '[.records[].position]'
[69,60,53,6]
```

Now change one thing: send `snapshotPosition` on its own, set to 76, with no `beforePosition`:

```console
$ api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","snapshotPosition":76}' \
    | jq -c '{position, positions: [.records[].position]}'
{"position":76,"positions":[76,69,60,53,6]}
```

This is the journal as it stood at position 76, before save 85 existed. A snapshot is not only for paging. It lets you show someone the audit trail exactly as anyone could have read it at that point, which is the idea the next page builds on.

### Mistakes with the history action

The first mistake to expect is sending the boundary without the scan it belongs to:

```console
$ api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","beforePosition":76}' \
    | jq -c '.error'
{"code":"MissingSnapshotPosition","message":"Pass snapshotPosition with beforePosition"}
```

That is HTTP status 400, and the message names the field to add. Send the `position` from the first page with every `beforePosition` you take from it, so that every page of the scan is read at the same position.

The second mistake is a snapshot ahead of the database. It usually happens when you keep a `position` from an earlier playground run in which you made saves. Stopping the playground deletes its database, and a new run starts again at position 89:

```console
$ api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","snapshotPosition":9999}' \
    | jq -c '.error'
{"code":"BackendError","message":"The playground database could not complete the action"}
```

That is HTTP status 500, and the message does not mention the position. If a paged journal read fails with `BackendError`, compare the snapshot you sent with the `position` of a fresh `current` read.

The third mistake is the one the SDK let through earlier: an ID that does not name a subject. The playground checks the ID against the subjects in the account before it reads anything:

```console
$ api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:1"}' | jq -c '.error'
{"code":"SubjectNotFound","message":"Choose a subject in this account"}
```

That is HTTP status 404. Where `transactionsForEntity` returned an empty journal for the same shortened ID, the playground tells you the subject is not there. Subject IDs in the playground always end in eight digits, as in `pl:00000001`.

## Field history

Often you want the history of one field, not of the whole subject: "what has this status been, and who changed it". The Console tool `field_history` returns the stored rows of one attribute of one entity, live and withdrawn, with both kinds of time on each row. It returns the newest 40 rows unless you ask for more, which we come back to below. Start with the status:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
    | jq -c '.rows[] | {value, validFrom: .validFrom[0:10], validTo: (.validTo // "open")[0:10], recordedPosition, retiredPosition, live}'
{"value":"Review","validFrom":"2020-01-06","validTo":"open","recordedPosition":6,"retiredPosition":85,"live":false}
{"value":"Review","validFrom":"2020-01-06","validTo":"2020-02-10","recordedPosition":85,"retiredPosition":null,"live":true}
{"value":"Active","validFrom":"2020-02-10","validTo":"open","recordedPosition":85,"retiredPosition":null,"live":true}
```

Three rows, and each one answers four questions at once: what the value was, which dates it covered, which save stored it (`recordedPosition`), and which save withdrew it (`retiredPosition`). The first row is the original open-ended `Review`, stored at position 6 and withdrawn at position 85. The other two were stored at position 85 and are live. The rows come back oldest save first.

The `value` column is a plain form of the stored value, not the typed value. Text looks the same either way, but other types can look different: a boolean such as the directory's `:account/test` shows as `1` here, where `read_entity` and the SDK return `true`. When the type matters, read the value with those.

A field that has never changed has a single row. The role is one:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/role"}' \
    | jq -c '.rows[] | {value, validFrom: .validFrom[0:10], validTo: (.validTo // "open")[0:10], recordedPosition, retiredPosition, live}'
{"value":"Crew-11n2gnj","validFrom":"2020-01-06","validTo":"open","recordedPosition":6,"retiredPosition":null,"live":true}
```

The role was stored when the subject was created at position 6, no save has withdrawn it since, and it is still live. Most of subject 1's fields look like this, because the five weekly saves changed only the note and, in the last of them, the status.

### A field that changed every week

The note changed in every one of the five weekly saves, so it has the most to show. Its live rows first:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '.rows[] | select(.live) | {value, validFrom: .validFrom[0:10], validTo: (.validTo // "open")[0:10]}'
{"value":"Log-0sbyl5n","validFrom":"2020-01-06","validTo":"2020-01-13"}
{"value":"Log-0puutzr","validFrom":"2020-01-13","validTo":"2020-01-20"}
{"value":"Log-1c887zf","validFrom":"2020-01-20","validTo":"2020-01-27"}
{"value":"Log-0p52gdn","validFrom":"2020-01-27","validTo":"2020-02-03"}
{"value":"Log-1ho9wmp","validFrom":"2020-02-03","validTo":"2020-02-10"}
{"value":"Log-11a2vw8","validFrom":"2020-02-10","validTo":"open"}
```

Six live rows, and each one ends on the day the next one starts. Together they cover every date from January 6 onwards with exactly one value, with no gaps and no overlaps. That is the note's timeline as the store holds it today, and it is what a read of any past date returns.

Now the withdrawn rows:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '.rows[] | select(.live | not) | {value, validFrom: .validFrom[0:10], recordedPosition, retiredPosition}'
{"value":"Log-0sbyl5n","validFrom":"2020-01-06","recordedPosition":6,"retiredPosition":53}
{"value":"Log-0puutzr","validFrom":"2020-01-13","recordedPosition":53,"retiredPosition":60}
{"value":"Log-1c887zf","validFrom":"2020-01-20","recordedPosition":60,"retiredPosition":69}
{"value":"Log-0p52gdn","validFrom":"2020-01-27","recordedPosition":69,"retiredPosition":76}
{"value":"Log-1ho9wmp","validFrom":"2020-02-03","recordedPosition":76,"retiredPosition":85}
```

Each withdrawn row is a value as it was first saved, open-ended, before anyone knew it would be replaced. Each one was withdrawn by the very next save, which put it back with an end date and added the new value. So the withdrawn rows are what the store had on record between saves. The diagram puts both kinds of row on one picture:

<svg role="img" viewBox="0 0 800 352" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The rows of subject 1's note, by the save that stored them and the dates they cover</title>
<text x="8" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">Stored by</text>
<text x="134" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 6</text>
<text x="229" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 13</text>
<text x="324" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 20</text>
<text x="419" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 27</text>
<text x="514" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">Feb 3</text>
<text x="609" y="24" style="font-size:13px;fill:var(--vp-c-text-2)">Feb 10</text>
<line x1="130" y1="32" x2="130" y2="286" style="stroke:var(--vp-c-divider)"/>
<line x1="225" y1="32" x2="225" y2="286" style="stroke:var(--vp-c-divider)"/>
<line x1="320" y1="32" x2="320" y2="286" style="stroke:var(--vp-c-divider)"/>
<line x1="415" y1="32" x2="415" y2="286" style="stroke:var(--vp-c-divider)"/>
<line x1="510" y1="32" x2="510" y2="286" style="stroke:var(--vp-c-divider)"/>
<line x1="605" y1="32" x2="605" y2="286" style="stroke:var(--vp-c-divider)"/>
<text x="8" y="63" style="font-size:13px;fill:var(--vp-c-text-1)">save at 6</text>
<rect x="131" y="44" width="659" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-dasharray:5 4"/>
<text x="137" y="63" style="font-size:13px;fill:var(--vp-c-text-2)">Log-0sbyl5n</text>
<text x="782" y="63" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">withdrawn at 53</text>
<text x="8" y="103" style="font-size:13px;fill:var(--vp-c-text-1)">save at 53</text>
<rect x="131" y="84" width="93" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.14;stroke:var(--vp-c-brand-1)"/>
<text x="136" y="103" style="font-size:13px;fill:var(--vp-c-text-1)">Log-0sbyl5n</text>
<rect x="226" y="84" width="564" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-dasharray:5 4"/>
<text x="232" y="103" style="font-size:13px;fill:var(--vp-c-text-2)">Log-0puutzr</text>
<text x="782" y="103" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">withdrawn at 60</text>
<text x="8" y="143" style="font-size:13px;fill:var(--vp-c-text-1)">save at 60</text>
<rect x="226" y="124" width="93" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.14;stroke:var(--vp-c-brand-1)"/>
<text x="231" y="143" style="font-size:13px;fill:var(--vp-c-text-1)">Log-0puutzr</text>
<rect x="321" y="124" width="469" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-dasharray:5 4"/>
<text x="327" y="143" style="font-size:13px;fill:var(--vp-c-text-2)">Log-1c887zf</text>
<text x="782" y="143" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">withdrawn at 69</text>
<text x="8" y="183" style="font-size:13px;fill:var(--vp-c-text-1)">save at 69</text>
<rect x="321" y="164" width="93" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.14;stroke:var(--vp-c-brand-1)"/>
<text x="326" y="183" style="font-size:13px;fill:var(--vp-c-text-1)">Log-1c887zf</text>
<rect x="416" y="164" width="374" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-dasharray:5 4"/>
<text x="422" y="183" style="font-size:13px;fill:var(--vp-c-text-2)">Log-0p52gdn</text>
<text x="782" y="183" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">withdrawn at 76</text>
<text x="8" y="223" style="font-size:13px;fill:var(--vp-c-text-1)">save at 76</text>
<rect x="416" y="204" width="93" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.14;stroke:var(--vp-c-brand-1)"/>
<text x="421" y="223" style="font-size:13px;fill:var(--vp-c-text-1)">Log-0p52gdn</text>
<rect x="511" y="204" width="279" height="28" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-dasharray:5 4"/>
<text x="517" y="223" style="font-size:13px;fill:var(--vp-c-text-2)">Log-1ho9wmp</text>
<text x="782" y="223" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">withdrawn at 85</text>
<text x="8" y="263" style="font-size:13px;fill:var(--vp-c-text-1)">save at 85</text>
<rect x="511" y="244" width="93" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.14;stroke:var(--vp-c-brand-1)"/>
<text x="516" y="263" style="font-size:13px;fill:var(--vp-c-text-1)">Log-1ho9wmp</text>
<rect x="606" y="244" width="184" height="28" rx="4" style="fill:var(--vp-c-brand-1);fill-opacity:0.14;stroke:var(--vp-c-brand-1)"/>
<text x="612" y="263" style="font-size:13px;fill:var(--vp-c-text-1)">Log-11a2vw8</text>
<rect x="8" y="302" width="28" height="14" rx="3" style="fill:var(--vp-c-brand-1);fill-opacity:0.14;stroke:var(--vp-c-brand-1)"/>
<text x="44" y="314" style="font-size:13px;fill:var(--vp-c-text-1)">live row: what a read of those dates returns now</text>
<rect x="8" y="326" width="28" height="14" rx="3" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-dasharray:5 4"/>
<text x="44" y="338" style="font-size:13px;fill:var(--vp-c-text-1)">withdrawn row: what was on record until the next save replaced it</text>
</svg>

Each line of the diagram is one save, and the dates run left to right. The solid boxes step down from the top left to the bottom right: pick a date, go down its column, and the solid box you reach is the note for that date. The dashed boxes are the open-ended values each save first wrote, each one ended by the save on the line below.

### Who made each change

A field history tells you what a field held and which saves stored and withdrew each value, but its rows carry positions, not command IDs or actors. The page opened with the question "who changed this", so we answer it for the status by matching each row's positions against the journal. This command makes both requests and joins them in jq:

```console
$ jq -n -c --argjson saves "$(api history "$S")" \
    --argjson field "$(tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status"}')" \
    '($saves.records | map({key: (.position | tostring), value: "\(.commandId) by \(.actor)"}) | from_entries) as $save
     | $field.rows[] | {value, storedAt: .recordedAt[0:10], storedBy: $save[.recordedPosition | tostring], withdrawnBy: (if .retiredPosition then $save[.retiredPosition | tostring] else null end)}'
{"value":"Review","storedAt":"2020-01-06","storedBy":"seed:deep-1:0 by playground-seed","withdrawnBy":"seed:edit-1581292800000:0 by playground-seed"}
{"value":"Review","storedAt":"2020-02-10","storedBy":"seed:edit-1581292800000:0 by playground-seed","withdrawnBy":null}
{"value":"Active","storedAt":"2020-02-10","storedBy":"seed:edit-1581292800000:0 by playground-seed","withdrawnBy":null}
```

Every row now says which save stored it, when, and who made that save, and the first row also says which save withdrew it. On a fresh playground every save to subject 1 was made by the loader, so the actor here is always `playground-seed`. Saves made through the API's `save` action, the Console or a policy run carry other actors. In your application the actor is whatever you pass with each save, so this is where the name of the service or user that made each change shows up. `storedAt` comes from the row's `recordedAt`, the record time of the save that stored it.

The match works because a row and a journal entry share the same position for the same save. The `history` action returns at most 24 entries per page, so for a subject with more saves than that, page through the journal with the paging fields from the last section and build the lookup from every page.

### Counting rows, and what a field history costs

The reply also carries counts, so you do not have to count rows yourself:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '{totalRows, savesOfThisField, entityHistoryRows}'
{"totalRows":11,"savesOfThisField":5,"entityHistoryRows":20}
```

Eleven rows for the note, from five saves after the first, out of twenty rows stored for the subject's root record. That third number matters for cost. `field_history` reads every row the record has ever had and then keeps the rows for your attribute. So the work a field history does grows with the number of rows stored for that record, whichever field you ask about, and `entityHistoryRows` tells you how many rows it read.

By default the tool returns up to 40 rows. Pass `limit` to keep only the newest few. Try it on the status, keeping one row:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status","limit":1}' \
    | jq -c '{rowsShown, shown: [.rows[] | .value], first: .first.value}'
{"rowsShown":"the newest 1 of 3","shown":["Active"],"first":"Review"}
```

We got the newest row, `Active`, and `rowsShown` says one of three. When the reply is cut short it also includes the oldest row as `first`, so you still see the value the field started with. `limit` takes 1 to 2,000 rows. It makes the reply shorter but not the read cheaper: the tool still reads every row of the record first.

### Mistakes with field history

The mistake that is easiest to miss is a field name with a typo. Leave the leading colon off the note:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":"subject/note"}' \
    | jq -c '{totalRows, entityHistoryRows}'
{"totalRows":0,"entityHistoryRows":20}
```

There is no error. The tool found 20 rows for the record and none of them had the attribute `subject/note`, so it returned an empty list. Attribute names always start with a colon.

Now make the other typo, in the entity ID, with the shortened ID from the journal mistakes:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:1","attribute":":subject/note"}' \
    | jq -c '{totalRows, entityHistoryRows}'
{"totalRows":0,"entityHistoryRows":0}
```

Again no error, and again no rows, but this time `entityHistoryRows` is 0 as well: nothing was ever stored under that ID. So when a field history comes back empty, `entityHistoryRows` tells you which half of the request to look at. If it is above zero, the record has history but no rows for that attribute: either the field name is wrong, or that field was never saved on this record. If it is zero, nothing is stored under that ID. That usually means the ID is wrong, though a correct ID that nothing has been saved under yet looks the same.

Leaving out the attribute altogether is refused:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001"}' | jq -c '.error'
{"code":"InvalidInput","message":"✖ Invalid input: expected string, received undefined\n  → at attribute"}
```

That is HTTP status 400 with code `InvalidInput`, and the message ends with the name of the missing field.

### The same views in the Console

Both Console tools on this page return a `consoleUrl`. The `field_history` link opens the History tab with the field, read cut and row limit from the request and reply. History shows every valid interval for the field at that recorded cut. The `change_feed` link opens the entity's Journal tab.

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -r '.consoleUrl'
http://127.0.0.1:4187/entities/acct%2Fdeep-1%2Fpl%3A00000001?tab=history&attribute=%3Asubject%2Fnote&recorded=89&validAtMs=1581379200000&limit=40
$ tool change_feed '{"entity":"acct/deep-1/pl:00000001","limit":1}' | jq -r '.consoleUrl'
http://127.0.0.1:4187/entities/acct%2Fdeep-1%2Fpl%3A00000001?tab=journal
```

Open either address while the playground is running and you see the rows from this page in a table.

## Journal or field history

You have now seen several ways to read the record. This table says which one answers which question, so look down the first column for the question you have:

| Question                                               | What to read                                                                                                          |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Which saves changed this subject, and who made them?   | `transactionsForEntity` in the SDK, or the playground's `history` action.                                             |
| What else changed in the same save?                    | The entry's unfiltered `changes`, in the SDK or from the `change_feed` tool.                                          |
| Who wrote the value that a save withdrew?              | The `assertionTxId` on the retract change, passed to `transaction` or matched against the journal.                    |
| Did a save change one subject or many?                 | The unfiltered `changes`: the subjects and accounts in them.                                                          |
| Which save stored a row, and which save withdrew it?   | `txId` and `retractTxId` from `history` in the SDK, or `recordedPosition` and `retiredPosition` from `field_history`. |
| What has one field been, date by date?                 | The live rows of `field_history`.                                                                                     |
| Who changed one field, and when?                       | The `field_history` positions matched against the journal's positions.                                                |
| What did the journal look like at an earlier position? | `snapshotPosition` with no `beforePosition`.                                                                          |

Every entry and every row on this page carried a position: the save that stored a value, the save that withdrew it, the snapshot a scan was fixed at. Next we use a position to read the subject itself exactly as it stood at one save, in [Positions and pinned reads](/pinned-reads).
