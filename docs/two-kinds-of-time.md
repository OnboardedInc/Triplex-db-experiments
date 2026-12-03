---
description: Valid time and record time, with a worked example and reads as of a date and as of an earlier save.
---

# Two kinds of time

This page explains the two times every fact carries and reads one subject as of each. It builds on [Saving facts](/saving-facts), where each fact had `validFrom` and each receipt had a position.

## Valid time is when a value applies

**Valid time** is the time a fact is true in the world the application describes. The caller sets it. A fact applies from `validFrom` up to, and not including, `validTo`. A fact with no `validTo` applies with no end.

If a save leaves out `validFrom`, the fact applies from the moment of the save.

## Record time is when the store learned it

**Record time** is the time the store committed the save. The store sets it on every save. Each commit also gets a **position**, its number in the store's order of commits. Positions are exact where clock times can tie, so reads that must be exact use the position.

The two times are independent. A save made today can say a value has applied since last month.

## A worked example

The subject's status is `Review` from January 6. A second save, recorded later, says the status is `Active` from February 10.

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

The first three reads change the valid time and use everything the store has recorded. The last read keeps the valid time at February 11 and moves record time back to the first save. At that point the store had not yet been told about `Active`.

```text
                         Valid January 20    Valid February 11
Recorded at save 1       Review              Review
Recorded at save 2       Review              Active
```

The second save did not overwrite the first fact. It withdrew the open-ended `Review` and stored `Review` again with an end on February 10. [History](/history) shows all three stored rows.

## Read as of a date with the SDK

Every SDK read takes an optional **basis**, the pair of times the read uses.

| Basis field  | Asks                                     | When left out              |
| ------------ | ---------------------------------------- | -------------------------- |
| `validAt`    | What applied at this valid time          | Now                        |
| `recordedAt` | What the store had recorded by this time | Everything recorded so far |

Both are milliseconds since January 1, 1970 UTC.

```ts
const asRecordedEarlier = Effect.gen(function* () {
  const store = yield* Triples;
  return yield* store.entity(subject, {
    validAt: Date.UTC(2020, 1, 11),
    recordedAt: first.instant,
  });
});
```

## Read as of a date with the playground API

The playground data has the same story. Subject 1's status was `Review` from January 6, and the save at position 85 made it `Active` from February 10. The `earlier` action takes a `validAt` and a `position`.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
  http://127.0.0.1:4186/api/earlier
```

Output from the fresh small data set, reformatted and trimmed to the status row:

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

`diff` lists the values that differ from the current read. The same request with other times gave these statuses.

| `position` | `validAt`                   | Status returned | Why                                                    |
| ---------- | --------------------------- | --------------- | ------------------------------------------------------ |
| 89         | 1579478400000 (January 20)  | `Review`        | `Review` applied on that date.                         |
| 89         | 1581379200000 (February 11) | `Active`        | `Active` applies from February 10.                     |
| 76         | 1581379200000 (February 11) | `Review`        | Position 76 is before the save that recorded `Active`. |
| 89         | 1577836800000 (January 1)   | No rows         | No fact applied before January 6.                      |

## See both times side by side in the Console

The Console tool `read_subject_at` returns three views of one date in one call. [The Console and agents](/console) explains how to call Console tools.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","attribute":":person/status","position":76}' \
  http://127.0.0.1:4187/api/tools/read_subject_at
```

Output, trimmed to the comparison:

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

`trueThenAsKnownNow` is the value for that date using everything recorded so far. `believedThen` is the value for that date as the store had it at position 76.

The tool takes a position or a record time, and refuses both together.

```text
{
  "error": {
    "code": "InvalidInput",
    "message": "Give recordedAt or position, not both"
  }
}
```

## Next

[Correcting and retiring](/correcting-and-retiring) uses valid time to change what the store says about the past.
