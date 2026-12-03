---
description: How to read the store's changes in order, keep a cursor, and pick up where you left off after a restart.
---

# Change feed

By the end of this page you will be able to keep something else in step with the store, such as a search index, a cache or a notification queue, by reading only what changed since you last looked. The usual alternative is to scan every row for a newer `updated_at`, which costs a full scan each time and can miss a change that commits between two scans. The feed is the store's own ordered list of commits, so if you read it in order you see every change exactly once.

## The feed and its cursor

The **change feed** is the list of commits in the order they happened. A **cursor** marks how far you have read. You store the cursor with your own work, and after a restart you send it back and continue.

Start a new in-memory session with three saves, one per subject, each with a command ID:

<<< @/snippets/guide/feed.ts#saves

Read the feed from the beginning, two entries at a time. `after: 0` means "everything after position 0":

<<< @/snippets/guide/feed.ts#first

```text
1 intake-1 [ 'acct/deep-1/pl:00000001' ]
2 intake-2 [ 'acct/deep-1/pl:00000002' ]
next: 2
```

Two entries in commit order, each with its position, its command ID and the subject it changed. `next` is the cursor: the position of the last entry on the page. Send it back as `after`:

<<< @/snippets/guide/feed.ts#second

```text
[ 3 ] next: 3
```

The third save, and a new cursor. Ask again from there:

<<< @/snippets/guide/feed.ts#empty

```text
0 next: undefined
```

Nothing new, and no `next`. An empty page does not move the cursor, so you keep the one you have and ask again later. Make a fourth save and repeat the same call:

<<< @/snippets/guide/feed.ts#later

```text
[ 'intake-4' ] next: 4
```

Only the new save comes back. That is the benefit in one line: the cost of catching up is the number of changes since your cursor, not the size of the database.

## Losing the cursor

Here is the mistake that causes real trouble. Your process restarts, the cursor was only in memory, and you start from 0 again:

<<< @/snippets/guide/feed.ts#restart

```text
[ 1, 2, 3, 4 ]
```

All four entries come back, including the three you already handled. The feed did what you asked. It does not record what you have processed. Two habits make this harmless. Store the cursor in the same write as the work it covers, so they cannot disagree. And make handling an entry safe to repeat, for example by remembering the position of each change you applied.

Put together, a feed reader is a short loop. Read a page, apply it, store the cursor, and stop when a page has no `next`:

<<< @/snippets/guide/feed.ts#loop

```text
apply 5
resume after 5
```

The SDK call takes three fields. Here is what each one does:

| Request field | What it does                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `after`       | Returns commits strictly after this position. Defaults to 0.                                      |
| `limit`       | Commits per page. Defaults to 100, at most 1,000.                                                 |
| `waitMs`      | How long the call may wait for a new commit, from 0 to 30,000. Stores that cannot wait ignore it. |

## The feed in the playground

The playground's `feed` action works the same way with one difference you need to know about. It reads the Datomic log, the database's own record of storage transactions, and its cursor is a log number called `t`, sent as a decimal string. A log number is not a position.

Call it with no cursor:

```console
$ api feed '{}' | jq -c '{fromT, nextT, entries: (.records | length), position}'
{"fromT":"4949","nextT":"4949","entries":0,"position":89}
```

With no `fromT`, the action starts after the latest log entry, so there is nothing to read yet and `nextT` equals `fromT`. To have something to look at, start a little earlier in the log:

```console
$ api feed '{"fromT":"4940"}' | jq -c '.records[] | {t, kind, reason}'
{"t":"4942","kind":"commit","reason":null}
{"t":"4946","kind":"skipped","reason":"non-triplex"}
{"t":"4947","kind":"skipped","reason":"non-triplex"}
{"t":"4948","kind":"skipped","reason":"non-triplex"}
```

Four log entries. Only the first is a Triplex commit. The others are `skipped`: Datomic wrote something to its log that was not a Triplex save, and there is nothing for you to apply. Skip them and keep going. Look inside the commit:

```console
$ api feed '{"fromT":"4940"}' \
    | jq -c '.records[0].transaction | {positions, commandIds, txIds}'
{"positions":["89"],"commandIds":["seed:load"],"txIds":["_tx/01M8WVQVG5NPHDXQQ7QCSTEBRA"]}
```

This is where the two numbering schemes meet. The log entry at `t` 4942 holds the commit at Triplex position 89. `positions` is a list because one storage transaction can hold several commits. Now the changes:

```console
$ api feed '{"fromT":"4940"}' | jq -c '.records[0].transaction.changes[]'
{"op":"assert","entity":"acct/playground-internal/load:00000001","attribute":":person/note","assertionId":"01M8WVQVG5NPHDXQQ7QCSTEBRB","validFrom":1581379200000,"validTo":null,"position":"89"}
```

One change: an assert on a record, with its attribute, assertion ID, valid interval and position. Look at what is missing. There is no value. A feed entry tells you what changed, and you read the value yourself with a [pinned read](/pinned-reads) of that `entity` at that `position`. Because the entry gives you the position, the value you read is the one that commit wrote, even if the subject has changed again since.

The cursor for the next call is `nextT`, sent back unchanged:

```console
$ api feed '{"fromT":"4940"}' | jq -c '{fromT, nextT}'
{"fromT":"4940","nextT":"4949"}
```

Here are the fields of a feed reply in one place:

| Field                 | What it is                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `t`                   | The log number of this storage transaction.                                                                              |
| `kind`                | `commit` for a Triplex commit. `skipped` with `reason: "non-triplex"` has nothing to apply.                              |
| `positions`           | The Triplex positions in this storage transaction, as decimal strings.                                                   |
| `txIds`, `commandIds` | The save IDs and command IDs. A playground save with `commandId` `docs-note-1` appears as `playground-save:docs-note-1`. |
| `operationId`         | The gateway's ID for the write.                                                                                          |
| `changes`             | Each assertion added or withdrawn: `op`, `entity`, `attribute`, `assertionId`, the valid interval and its `position`.    |
| `nextT`               | The cursor for the next request.                                                                                         |

The loop is the same as with the SDK. Call `feed` with your stored `nextT` as `fromT`, process the entries in order, store the new `nextT` with your work, and call again. The playground returns up to 40 log entries per page, and `waitMs` from 0 to 2,000 lets a call wait for new entries instead of returning an empty page at once. After a restart, always send your stored cursor. A call without `fromT` starts at the end of the log and skips everything that happened while you were down.

## Invalid cursors

A cursor is a decimal string of at most 19 digits. Send one that is too big:

```console
$ api feed '{"fromT":"9999999999999999999"}' | jq -c '.error'
{"code":"InvalidCursor","message":"The native cursor exceeds a signed 64-bit tick"}
```

And one that is not a number at all:

```console
$ api feed '{"fromT":"yesterday"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.fromT"}
```

Both are HTTP status 400. The first passed the format check and was refused by the log. The second never got that far.

## The feed in the Console

The Console tool `change_feed` is the convenient version for looking around. It uses a position as its cursor, and it includes each change's value. Ask for the latest entry:

```console
$ tool change_feed '{"limit":1}' \
    | jq -c '.transactions[] | {position, commandId, actor, changes}'
{"position":89,"commandId":"seed:load","actor":"playground-seed","changes":[{"op":"assert","entity":"acct/playground-internal/load:00000001","attribute":":person/note","value":"Ready","validFrom":"2020-02-11T00:00:00.000Z","validTo":null}]}
$ tool change_feed '{"limit":1}' | jq -c '{after, next}'
{"after":88,"next":89}
```

That is the same commit we found at `t` 4942, this time with the value `Ready`. Pass `next` back as `after` to continue. You can also go the other way and ask for everything after a position you choose. These are the commits since subject 1 last changed at position 85:

```console
$ tool change_feed '{"after":85}' | jq -c '[.transactions[] | {position, actor}]'
[{"position":86,"actor":"playground-seed"},{"position":87,"actor":"playground-seed"},{"position":88,"actor":"playground-seed"},{"position":89,"actor":"playground-seed"}]
```

Four commits, none of them on subject 1. That is how a reader holding position 85 would learn there is nothing it needs to refresh.

Two things about the feed were not measured in 0.1: how long it takes to store progress durably, and resuming after a crash. The order of changes was checked. The details are in [Measured results and known limits](/current-state).

Everything so far has kept every value it was given. Some values must be removable, and that is the next page: [Protected fields and removal on request](/removal).
