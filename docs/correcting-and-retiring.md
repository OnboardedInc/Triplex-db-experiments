---
description: Correct a value for a past date, retire a fact, and see what the store keeps afterwards.
---

# Correcting and retiring

This page corrects a past value, retires a fact and shows what the store keeps. It builds on [Two kinds of time](/two-kinds-of-time), because a correction changes valid time and record time keeps the earlier answer readable.

## A correction changes what applied in the past

A **correction** says that from a past date on, a field had a different value. It is one save with three operations.

1. Withdraw the assertion that covers the date.
2. Add the old value again, ending at the correction date.
3. Add the new value, starting at the correction date.

The example starts with status `Review` from January 6. Later we learn the subject became `Active` on February 3.

<<< @/snippets/guide/correcting.ts#correct

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/correcting.ts
```

```text
correction position: 2
February 5, as known now: [ 'Active' ]
February 5, as recorded before the correction: [ 'Review' ]
```

Both answers stay readable. A read of February 5 returns `Active`. A read of February 5 as recorded before the correction still returns `Review`, which is what a report made at that time would have shown.

## Retiring ends a fact without replacing it

To **retire** a fact is to end its valid interval so it stops being current. It is one save with two operations. The first withdraws the open-ended assertion, and the second adds the same value again with a `validTo`.

<<< @/snippets/guide/correcting.ts#retire

```text
March 2: []
February 20: [ 'Active' ]
```

After March 1 the subject has no status. A read of February 20 still returns `Active`, because the fact applied then.

## What the store keeps afterwards

Nothing was deleted. `Triples.history` returns every stored row for the subject, including the withdrawn ones.

<<< @/snippets/guide/correcting.ts#history

```text
Active valid 2020-02-03 to open (retracted)
Active valid 2020-02-03 to 2020-03-01 (live)
Review valid 2020-01-06 to open (retracted)
Review valid 2020-01-06 to 2020-02-03 (live)
```

A **retracted** row is an assertion a later save withdrew. A **live** row has not been withdrawn. The two live rows are what the store now says about the past, which is `Review` until February 3 and then `Active` until March 1.

Retracting is different from removing. A retracted value stays in history. [Protected fields and removal on request](/removal) covers values that must be removed.

## Correct and retire in the Console

The Console has one tool for each. Both need a working copy, which the playground is. [The Console and agents](/console) explains how to call them.

| Tool                 | Inputs                                                 | What it does                                                         |
| -------------------- | ------------------------------------------------------ | -------------------------------------------------------------------- |
| `correct_past_value` | `entity`, `attribute`, `value`, and a past `validFrom` | Commits the three-operation correction and returns both answers.     |
| `retire_fact`        | `entity` and `attribute`                               | Ends the field's current valid interval now and returns the receipt. |

A `correct_past_value` call for the playground's first subject:

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "attribute": ":person/status",
  "value": "Active",
  "validFrom": "2020-02-03T00:00:00Z"
}
```

Shape of the reply. Positions, IDs and times depend on your run.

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

## What the tools refuse

| Refusal            | Cause                                                                      |
| ------------------ | -------------------------------------------------------------------------- |
| `NothingToCorrect` | The field had no value on the `validFrom` date.                            |
| `NothingToRetire`  | The field has no current value.                                            |
| `InvalidInput`     | `validFrom` is not in the past. Use `save_facts` for a change from now on. |
| `NotAWorkingCopy`  | The Console is connected to a database it may not change.                  |

With the SDK, a correction prepared from an old read fails with `TransactionConflictError`, as in [Saving facts](/saving-facts).

## Next

[History](/history) reads the saves behind these rows.
