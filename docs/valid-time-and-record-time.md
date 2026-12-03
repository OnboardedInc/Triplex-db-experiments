---
description: Valid time and record time, with an example and with reads as of a date and as of an earlier save.
---

# Valid time and record time

This page explains valid time and record time, the two times that the store keeps for every fact. It shows how to read one subject as of a valid time and as of a record time. It follows [Saves and receipts](/saves-and-receipts), in which each fact had a `validFrom` and each receipt had a position.

## Valid time

**Valid time** is the time at which a fact is true in the world that the application describes. The caller sets the valid time. A fact applies from `validFrom` up to, and not including, `validTo`. A fact with no `validTo` applies with no end.

If a save leaves out `validFrom`, the fact applies from the moment of the save.

## Record time

**Record time** is the time the store committed the save. The store sets the record time on every save. Each commit also receives a **position**, which is its number in the store's order of commits. Two commits can have the same clock time but never the same position, so a read that must be exact uses the position.

The two times are independent. A save that is recorded today can contain a value that has applied since last month.

## Example with two saves

In the example, the first save sets the subject's status to `Review` from January 6. A second save, which is recorded later, sets the status to `Active` from February 10.

<<< @/snippets/guide/two-times.ts

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/two-times.ts
```

```text
valid January 1:    no value
valid January 20:   Review
valid February 11:  Active
valid February 11, as recorded after the first save: Review
```

The first three reads use different valid times and include everything that the store has recorded. The last read uses the valid time February 11 and the record time of the first save. At that record time the store had not yet recorded `Active`.

```text
                         Valid January 20    Valid February 11
Recorded at save 1       Review              Review
Recorded at save 2       Review              Active
```

The second save did not overwrite the first fact. It withdrew the `Review` assertion that had no end and stored `Review` again with an end on February 10. All three stored rows can be read as described in [Journal and field history](/history).

## Reads as of a date with the SDK

Every SDK read accepts an optional **basis**, which is the pair of times that the read uses.

| Basis field  | Asks                                     | When left out              |
| ------------ | ---------------------------------------- | -------------------------- |
| `validAt`    | What applied at this valid time          | Now                        |
| `recordedAt` | What the store had recorded by this time | Everything recorded so far |

Both fields are in milliseconds since January 1, 1970 UTC.

```ts
const asRecordedEarlier = Effect.gen(function* () {
  const store = yield* Triples;
  return yield* store.entity(subject, {
    validAt: Date.UTC(2020, 1, 11),
    recordedAt: first.instant,
  });
});
```

## Reads as of a date with the playground API

The playground data contains the same two changes. The status of subject 1 was `Review` from January 6, and the save at position 85 set it to `Active` from February 10. The `earlier` action accepts a `validAt` and a `position`.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
  http://127.0.0.1:4186/api/earlier
```

The fresh small data set returns the following output, which is reformatted and trimmed to the status row here.

```text
{
  "records": [
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":person/status",
      "value": "Review", "validFrom": 1578268800000, "validTo": null,
      "assertionId": "01M8WVQP9MVP69VADDF63B2CMB", "recordedPosition": 6 },
    ... (167 more rows)
  ],
  "receipt": null,
  "position": 76,
  "validAt": 1581379200000,
  "currentPosition": 89,
  "diff": [
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":person/note",
      "earlier": "Log-1ho9wmp", "current": "Log-11a2vw8" },
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":person/status",
      "earlier": "Review", "current": "Active" }
  ],
  "ok": true
}
```

The `diff` field lists the values that differ from the current read. The same request with other positions and valid times returned the statuses in the following table.

| `position` | `validAt`                   | Status returned | Why                                                    |
| ---------- | --------------------------- | --------------- | ------------------------------------------------------ |
| 89         | 1579478400000 (January 20)  | `Review`        | `Review` applied on that date.                         |
| 89         | 1581379200000 (February 11) | `Active`        | `Active` applies from February 10.                     |
| 76         | 1581379200000 (February 11) | `Review`        | Position 76 is before the save that recorded `Active`. |
| 89         | 1577836800000 (January 1)   | No rows         | No fact applied before January 6.                      |

## Both times in one Console tool call

The Console tool `read_subject_at` returns three views of one date in one call. The way to call a Console tool with curl is described in [Console and MCP tools](/console).

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","attribute":":person/status","position":76}' \
  http://127.0.0.1:4187/api/tools/read_subject_at
```

The call returns the following output, which is trimmed to the comparison here.

```text
{
  "account": "deep-1",
  "subject": 1,
  "at": "2020-02-11T00:00:00.000Z",
  "believedAsRecordedAt": "position 76",
  "differences": [
    {
      "fact": "pl:00000001 :person/status",
      "current": ["Active"],
      "trueThenAsKnownNow": ["Active"],
      "believedThen": ["Review"]
    }
  ],
  ...
  "position": 89
}
```

The `trueThenAsKnownNow` field is the value for that date according to everything that the store has recorded so far. The `believedThen` field is the value for that date according to what the store had recorded at position 76.

The tool accepts a position or a record time, and it refuses a request that contains both.

```text
{
  "error": {
    "code": "InvalidInput",
    "message": "Give recordedAt or position, not both"
  }
}
```

## Next page

The next page is [Corrections and retirements](/corrections-and-retirements). It shows how to use valid time to change the values that the store returns for past dates.
