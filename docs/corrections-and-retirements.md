---
description: How to correct a value for a past date, how to retire a fact, and which rows the store keeps afterwards.
---

# Corrections and retirements

This page shows how to correct a value for a past date and how to retire a fact, and it lists the rows that the store keeps afterwards. It follows [Valid time and record time](/valid-time-and-record-time), because a correction changes valid intervals and the earlier answer stays readable at the earlier record time.

## Corrections

A **correction** records that a field had a different value from a past date onward. A correction is one save with three operations.

1. Withdraw the assertion that covers the date.
2. Add the old value again, ending at the correction date.
3. Add the new value, starting at the correction date.

The example starts with the status `Review` from January 6. A later report shows that the subject became `Active` on February 3.

<<< @/snippets/guide/correcting.ts#correct

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/correcting.ts
```

```text
correction position: 2
February 5, as known now: [ 'Active' ]
February 5, as recorded before the correction: [ 'Review' ]
```

Both answers remain readable. A read of February 5 returns `Active`. A read of February 5 as recorded before the correction still returns `Review`, which is what a report made at that time would have shown.

## Retirements

To **retire** a fact is to end its valid interval so that the fact is no longer current. A retirement is one save with two operations. The first operation withdraws the assertion that has no end, and the second operation adds the same value again with a `validTo`.

<<< @/snippets/guide/correcting.ts#retire

```text
March 2: []
February 20: [ 'Active' ]
```

After March 1 the subject has no status. A read of February 20 still returns `Active`, because the fact applied then.

## Rows stored after a correction and a retirement

The store deleted nothing. `Triples.history` returns every stored row for the subject, including the withdrawn rows.

<<< @/snippets/guide/correcting.ts#history

```text
Active valid 2020-02-03 to open (retracted)
Active valid 2020-02-03 to 2020-03-01 (live)
Review valid 2020-01-06 to open (retracted)
Review valid 2020-01-06 to 2020-02-03 (live)
```

A **retracted** row is an assertion a later save withdrew. A **live** row has not been withdrawn. The two live rows contain the values that the store now returns for past dates, which are `Review` until February 3 and `Active` from February 3 until March 1.

Retracting a value is different from removing it. A retracted value stays in history. Values that must be removed from the store are described in [Protected fields and removal on request](/removal).

## Corrections and retirements in the Console

The Console has one tool for a correction and one tool for a retirement. Both tools require a working copy, which is a database that the Console connection is allowed to change. The playground is a working copy. The ways to call a Console tool are described in [Console and MCP tools](/console).

| Tool                 | Inputs                                                 | What it does                                                         |
| -------------------- | ------------------------------------------------------ | -------------------------------------------------------------------- |
| `correct_past_value` | `entity`, `attribute`, `value`, and a past `validFrom` | Commits the three-operation correction and returns both answers.     |
| `retire_fact`        | `entity` and `attribute`                               | Ends the field's current valid interval now and returns the receipt. |

The following input calls `correct_past_value` for the playground's first subject.

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "attribute": ":person/status",
  "value": "Active",
  "validFrom": "2020-02-03T00:00:00Z"
}
```

The following block shows the shape of the reply. The positions, IDs and times depend on your run.

```text
{
  "entity": "acct/deep-1/pl:00000001",
  "attribute": ":person/status",
  "correctedFrom": "2020-02-03T00:00:00.000Z",
  "correctedUntil": "2020-02-10T00:00:00.000Z",
  "receipt": { "commandId": "demo:correct:...", "txId": "_tx/...", "position": 90,
               "recordedAt": "...", "actor": "..." },
  "beliefs": {
    "as recorded before the correction (position 89), value on 2020-02-03T00:00:00.001Z": ["Review"],
    "as recorded after the correction (position 90), value on 2020-02-03T00:00:00.001Z": ["Active"]
  },
  "readbackMatches": true,
  "position": 90
}
```

## Refusals from the two tools

| Refusal            | Cause                                                                      |
| ------------------ | -------------------------------------------------------------------------- |
| `NothingToCorrect` | The field had no value on the `validFrom` date.                            |
| `NothingToRetire`  | The field has no current value.                                            |
| `InvalidInput`     | `validFrom` is not in the past. Use `save_facts` for a change from now on. |
| `NotAWorkingCopy`  | The Console is connected to a database it may not change.                  |

With the SDK, a correction that was prepared from an outdated read fails with `TransactionConflictError`, as shown in [Saves and receipts](/saves-and-receipts).

## Next page

The next page is [Journal and field history](/history). It shows how to read the saves that produced these rows.
