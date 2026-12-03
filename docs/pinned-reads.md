---
description: What a position is, how to read a subject at one, and why an answer at a position does not change.
---

# Positions and pinned reads

This page reads a subject at an exact position and explains why that answer stays the same. It builds on [History](/history), where each save had a position, and on [Two kinds of time](/two-kinds-of-time).

## A position numbers a commit

A **position** is the store's number for one commit. Positions count up by commit order across the whole database, for every account. A save's receipt gives its position, and every read reply states the position it answered at.

```text
position:   6 ........ 76 ........ 85 ........ 89
            first      status      status      latest commit
            facts      still       becomes     in the fresh
                       Review      Active      playground
```

A position is more exact than a record time, because two commits can share a clock time and never share a position.

## A pinned read fixes the position

A **pinned read** is a read at a named position. It sees every commit up to and including that position and nothing after it. A pinned read still needs a valid time, as in [Two kinds of time](/two-kinds-of-time).

The Console tool `read_subject` takes the position in `basis`. [The Console and agents](/console) explains how to call Console tools.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"root":"acct/deep-1/pl:00000001","attribute":":person/status","basis":{"position":76}}' \
  http://127.0.0.1:4187/api/tools/read_subject
```

Output from the fresh small data set, trimmed:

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

The same call without `basis` answers at position 89 with `Active`. The playground API's `earlier` action does the same job with `position` and `validAt`, as shown in [Two kinds of time](/two-kinds-of-time).

## An answer at a position does not change

Later saves get higher positions. They cannot add a commit at or below a position that already exists. A read at position 76 with one valid time returns the same facts today and after any number of later saves.

This is what makes a receipt useful. Keep the receipt's position with a decision, and anyone can later read exactly what the store held when the decision was made.

There is one exception. After a [removal on request](/removal), a read at an earlier position shows a marker where the removed value was.

## Compare two reads

Fix one of the two times and move the other.

| To compare                                       | Keep fixed | Change     |
| ------------------------------------------------ | ---------- | ---------- |
| Two dates as the store had them at one point     | `position` | `validAt`  |
| What the store held about one date, then and now | `validAt`  | `position` |

## Pin a read with the SDK

A query returns the position it answered at when you pass `includeBasis`. Its `nextCursor` continues the same query at the same position and valid time, even after later saves.

<<< @/snippets/release/outputs.ts

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/release/outputs.ts
```

```text
{"receiptPosition":2,"current":"Review","earlier":"Active"}
```

The cursor from before the save still reads `Active` after the save. The current read is at the receipt's position and reads `Review`.

With the Datomic client, pass the position as `basis.recordedPosition` and the valid time as `basis.validAt` to `DatomicClient.rows`. The [SDK reference](/sdk) shows how to build the client's layer.

## What a position ahead of the database returns

A position that no commit has reached yet is refused.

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

The head is the latest position. The playground API behaves differently for the same mistake. Its `earlier` action waits up to two seconds for the position and then returns HTTP status 500 with code `BackendError`. Its `save` action returns HTTP status 409 with code `FuturePosition`.

## Next

[Accounts](/accounts) explains how accounts share one database and one sequence of positions.
