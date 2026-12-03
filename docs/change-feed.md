---
description: Read saved changes in order, keep a cursor, and resume after a restart.
---

# The change feed

This page reads the store's changes in order and resumes from a saved cursor. It builds on [History](/history), which listed one subject's saves. The feed lists every subject's saves.

## The feed lists commits in order

The **change feed** is the ordered list of commits. A program that keeps something in step with the store, such as a search index, reads the feed to learn which subjects changed and then reads those subjects again.

A **cursor** is a marker that tells the next request where to start. You store the cursor with your own work. After a restart you send it back and continue from the same place.

## Read the feed with the SDK

`Triples.transactions` returns journal entries after a position. The example makes three saves and reads them two at a time.

<<< @/snippets/guide/feed.ts#poll

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/feed.ts
```

```text
1 intake-1 [ 'acct/deep-1/pl:00000001' ]
2 intake-2 [ 'acct/deep-1/pl:00000002' ]
3 intake-3 [ 'acct/deep-1/pl:00000003' ]
resume after 3
```

| Request field | Meaning                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `after`       | Return commits strictly after this position. Defaults to 0.                                       |
| `limit`       | Commits per page. Defaults to 100, at most 1,000.                                                 |
| `waitMs`      | How long the call may wait for a new commit, from 0 to 30,000. Stores that cannot wait ignore it. |

The page's `next` is the position of its last commit. Send it as the next `after`. A page with no commits has no `next`, so keep the cursor you have and ask again later.

## Read the feed through the playground API

The playground's `feed` action reads the Datomic log, the database's own ordered record of storage transactions. Its cursor is a log number called `t`, sent as a decimal string. A log number is not a position.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"fromT":"4940"}' http://127.0.0.1:4186/api/feed
```

Output from the fresh small data set, reformatted:

```text
{
  "records": [
    {
      "t": "4942",
      "kind": "commit",
      "transaction": {
        "positions": ["89"],
        "changes": [
          {
            "op": "assert",
            "entity": "acct/playground-internal/load:00000001",
            "attribute": ":person/note",
            "assertionId": "01M8WVQVG5NPHDXQQ7QCSTEBRB",
            "validFrom": 1581379200000,
            "validTo": null,
            "position": "89"
          }
        ],
        "txIds": ["_tx/01M8WVQVG5NPHDXQQ7QCSTEBRA"],
        "commandIds": ["seed:load"],
        "operationId": "6b77aa0c-40ab-4218-ae89-06e69cb8f9c5",
        "stamp": "1796264947205",
        "stampStatus": "decided"
      }
    },
    { "t": "4946", "kind": "skipped", "reason": "non-triplex" },
    { "t": "4947", "kind": "skipped", "reason": "non-triplex" },
    { "t": "4948", "kind": "skipped", "reason": "non-triplex" }
  ],
  "receipt": null,
  "position": 89,
  "fromT": "4940",
  "nextT": "4949",
  "ok": true
}
```

| Field                 | Meaning                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `t`                   | The log number of this storage transaction.                                                                              |
| `kind`                | `commit` for a Triplex commit. `skipped` with `reason: "non-triplex"` has nothing to apply.                              |
| `positions`           | The Triplex positions in this storage transaction, as decimal strings. One storage transaction can hold several commits. |
| `txIds`, `commandIds` | The save IDs and command IDs. A playground save with `commandId` `docs-note-1` appears as `playground-save:docs-note-1`. |
| `operationId`         | The gateway's ID for the write.                                                                                          |
| `changes`             | Each assertion added or withdrawn: `op`, `entity`, `attribute`, `assertionId`, the valid interval and its `position`.    |
| `nextT`               | The cursor for the next request. Send it back unchanged as `fromT`.                                                      |

A change does not carry the value. Read the value with a [pinned read](/pinned-reads) of the `entity` at the change's `position`.

## Keep the cursor with your work

1. **Start or resume.** Call `feed` without `fromT` to start after the latest log entry. After a restart, send your saved `nextT` as `fromT`. Leaving it out after a restart skips the changes made while your process was down.
2. **Process entries in order.** The playground returns up to 40 log entries per page.
3. **Save progress.** Store your work and the returned `nextT` together if you can. An old cursor returns the same changes again, so make your processing safe to repeat. One way is to remember the database, position and subject ID of each change you applied.
4. **Poll again.** Send `nextT` as `fromT`. An empty page returns the same cursor. `waitMs` from 0 to 2,000 lets a call wait for new entries.

A call with no `fromT` on a quiet playground shows the empty page.

```text
{"records":[],"receipt":null,"position":89,"fromT":"4949","nextT":"4949","ok":true,"timings":{...}}
```

## What a bad cursor returns

A cursor above the largest signed 64-bit number is refused with HTTP status 400.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"fromT":"9999999999999999999"}' http://127.0.0.1:4186/api/feed
```

```text
{"records":[],"receipt":null,"position":null,"ok":false,"timings":{...},"error":{"code":"InvalidCursor","message":"The native cursor exceeds a signed 64-bit tick"}}
```

A cursor that is not a plain decimal string of at most 19 digits is refused earlier with `InvalidInput`.

## Read the feed in the Console

The Console tool `change_feed` pages by position and includes each change's value. Pass the returned `next` as `after`. With `entity` it returns one record's journal, newest first. [The Console and agents](/console) explains how to call Console tools.

```sh
curl --silent -H 'Content-Type: application/json' -d '{"limit":1}' \
  http://127.0.0.1:4187/api/tools/change_feed
```

```text
{
  "after": 88,
  "transactions": [
    {
      "position": 89,
      "txId": "_tx/01M8WVQVG5NPHDXQQ7QCSTEBRA",
      "recordedAt": "2026-12-03T02:29:07.205Z",
      "commandId": "seed:load",
      "actor": "playground-seed",
      "configSnapshot": null,
      "changes": [
        { "op": "assert", "entity": "acct/playground-internal/load:00000001",
          "attribute": ":person/note", "value": "Ready",
          "validFrom": "2020-02-11T00:00:00.000Z", "validTo": null }
      ],
      "totalChanges": 1
    }
  ],
  "read": 1,
  "next": 89,
  "position": 89,
  ...
}
```

## Known limits in 0.1

The feed's order was checked in the release tests. The time to store progress durably and resuming after a crash were not measured. See [Scorecard and known limits](/current-state).

## Next

[Protected fields and removal on request](/removal) covers values that must be removable.
