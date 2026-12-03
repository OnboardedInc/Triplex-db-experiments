---
description: Read saved changes in order, keep a cursor, and resume after a restart.
---

# Change feed

This page shows how to read the store's changes in order and how to resume from a saved cursor. It follows [Journal and field history](/history), which listed the saves of one subject. The change feed lists the saves of every subject.

## The feed and its cursor

The **change feed** is the ordered list of commits. A program that maintains a copy of data from the store, such as a search index, reads the feed to find out which subjects changed and then reads those subjects again.

A **cursor** is a value that marks where the next request starts. Store the cursor together with the results of your own processing. After a restart, send the stored cursor to continue from the same place.

## The feed with the SDK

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

A page's `next` is the position of the last commit on the page. Send `next` as `after` in the following request. A page with no commits has no `next`, so keep the current cursor and send the request again later.

## The feed through the playground API

The playground's `feed` action reads the Datomic log, which is the database's ordered record of storage transactions. The action's cursor is a log number called `t`, which is sent as a decimal string. A log number is different from a position.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"fromT":"4940"}' http://127.0.0.1:4186/api/feed
```

The fresh small data set returns the following output, which is reformatted here.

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

A change does not contain the value. To get the value, make a [pinned read](/pinned-reads) of the `entity` at the change's `position`.

## Procedure for a feed reader

1. **Start or resume the reader.** Call `feed` without `fromT` to start after the latest log entry. After a restart, send your saved `nextT` as `fromT`. A request without `fromT` after a restart skips the changes that were made while your process was stopped.
2. **Process the entries in order.** The playground returns up to 40 log entries per page.
3. **Store your progress.** If possible, store the results of your processing and the returned `nextT` in one write. A request with an older cursor returns the same changes again, so your processing must produce the same result when it runs twice on one change. One method is to record the database, position and subject ID of each change that you applied.
4. **Request the next page.** Send `nextT` as `fromT`. An empty page returns the same cursor. With `waitMs` from 0 to 2,000, a call waits up to that many milliseconds for new entries.

A call without `fromT` on a playground that has no new saves returns an empty page.

```text
{"records":[],"receipt":null,"position":89,"fromT":"4949","nextT":"4949","ok":true,"timings":{...}}
```

## Invalid cursors

The API refuses a cursor above the largest signed 64-bit number with HTTP status 400.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"fromT":"9999999999999999999"}' http://127.0.0.1:4186/api/feed
```

```text
{"records":[],"receipt":null,"position":null,"ok":false,"timings":{...},"error":{"code":"InvalidCursor","message":"The native cursor exceeds a signed 64-bit tick"}}
```

The API refuses a cursor that is not a plain decimal string of at most 19 digits with `InvalidInput`, before it reads the log.

## The feed in the Console

The Console tool `change_feed` uses a position as its cursor and includes each change's value. Send the returned `next` as `after` in the following call. With `entity`, the tool returns the journal of one record, newest first. The way to call a Console tool with curl is described in [Console and MCP tools](/console).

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

## Limits in 0.1

The feed's order was checked in the release tests. The time to store progress durably and the resume after a crash were not measured, as recorded in [Measured results and known limits](/current-state).

## Next page

The next page is [Protected fields and removal on request](/removal). It describes how to store values that the store must be able to remove.
