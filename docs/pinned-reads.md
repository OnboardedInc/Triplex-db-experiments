---
description: What a position is, how to read a subject at a position, and why an answer at a position does not change.
---

# Positions and pinned reads

This page shows how to read a subject at an exact position and explains why the answer at a position does not change. It follows [Journal and field history](/history), in which each save had a position, and [Valid time and record time](/valid-time-and-record-time).

## Positions

A **position** is the store's number for one commit. Positions increase in commit order across the whole database, and all accounts share one sequence. A save's receipt contains its position, and every read reply contains the position that the read used.

```text
position:   6 ........ 76 ........ 85 ........ 89
            first      status      status      latest commit
            facts      still       becomes     in the fresh
                       Review      Active      playground
```

A position is more exact than a record time, because two commits can have the same clock time but never the same position.

## Pinned reads

A **pinned read** is a read at a named position. It includes every commit up to and including that position and no later commit. A pinned read also uses a valid time, as described in [Valid time and record time](/valid-time-and-record-time).

The Console tool `read_subject` accepts the position in `basis`. The way to call a Console tool with curl is described in [Console and MCP tools](/console).

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"root":"acct/deep-1/pl:00000001","attribute":":person/status","basis":{"position":76}}' \
  http://127.0.0.1:4187/api/tools/read_subject
```

The fresh small data set returns the following output, which is trimmed here.

```text
{
  "account": "deep-1",
  "subject": 1,
  "subjectId": "acct/deep-1/pl:00000001",
  "facts": [
    {
      "entity": "pl:00000001",
      "attribute": ":person/status",
      "value": "Review",
      "type": "string",
      "validFrom": "2020-01-06T00:00:00.000Z",
      "validTo": null,
      "recordedAt": "2020-01-06T00:00:00.000Z",
      "id": "01M8WVQP9MVP69VADDF63B2CMB"
    }
  ],
  "basis": "recorded at position 76, valid now",
  "position": 76,
  ...
}
```

The same call without `basis` uses position 89 and returns `Active`. The playground API's `earlier` action performs the same read with `position` and `validAt`, as shown in [Valid time and record time](/valid-time-and-record-time).

## Why an answer at a position does not change

Later saves receive higher positions. A later save cannot add a commit at or below a position that already exists. A read at position 76 with one valid time returns the same facts today and after any number of later saves.

For this reason, store the receipt's position with any decision that depends on the save. A later read at that position returns exactly what the store had recorded when the decision was made.

Removal on request is the one exception. After a [removal on request](/removal), a read at an earlier position returns a marker in place of the removed value.

## Comparing two reads

To compare two reads, keep either the position or the valid time the same and change the other.

| To compare                                       | Keep fixed | Change     |
| ------------------------------------------------ | ---------- | ---------- |
| Two dates as the store had them at one point     | `position` | `validAt`  |
| What the store held about one date, then and now | `validAt`  | `position` |

## Pinned reads with the SDK

A query returns the position that it used when you pass `includeBasis`. The query's `nextCursor` continues the same query at the same position and valid time, even after later saves.

<<< @/snippets/release/outputs.ts

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/release/outputs.ts
```

```text
{"receiptPosition":2,"current":"Review","earlier":"Active"}
```

A read with the cursor from before the save still returns `Active` after the save. The current read uses the receipt's position and returns `Review`.

With the Datomic client, pass the position as `basis.recordedPosition` and the valid time as `basis.validAt` to `DatomicClient.rows`. The [SDK reference](/sdk) shows how to construct the layer for the Datomic store.

## Reads at a position ahead of the head

The **head** is the latest position. The Console refuses a read at a position after the head.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"root":"acct/deep-1/pl:00000001","basis":{"position":9999}}' \
  http://127.0.0.1:4187/api/tools/read_subject
```

```text
{
  "error": {
    "code": "InvalidInput",
    "message": "Position 9999 is after the head 89"
  }
}
```

The playground API responds differently to the same request. Its `earlier` action waits up to two seconds for the position and then returns HTTP status 500 with code `BackendError`. Its `save` action returns HTTP status 409 with code `FuturePosition`.

## Next page

The next page is [Accounts and IDs](/accounts). It explains how accounts share one database and one sequence of positions.
