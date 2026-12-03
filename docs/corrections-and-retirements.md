---
description: How to correct a value for a past date and how to retire a fact, with what stays on record after each.
---

# Corrections and retirements

By the end of this page you will be able to fix a value that was wrong in the past, and end a fact that has stopped being true, without destroying what you had on record before. In a table, a correction is an `UPDATE` and the wrong value is gone, along with any way to explain a report that used it. Here the corrected answer and the answer you had at the time both stay readable, and we will read both.

The examples build status facts with this helper. It is the same assert operation as before, with the valid interval filled in:

<<< @/snippets/guide/correcting.ts#helpers

## The starting point

We start a new session with one fact: subject 1 has been in `Review` since January 6. Read the status as of February 5:

<<< @/snippets/guide/correcting.ts#start

```text
[ 'Review' ]
```

Later a message arrives saying the subject was actually approved on February 3. So on February 5 the true status was `Active`, and our record is wrong for every date from February 3 on.

## The correction that does not work

The obvious move is to save the new fact: `Active` from February 3. Try it and read February 5 again:

<<< @/snippets/guide/correcting.ts#naive

```text
[ 'Active', 'Review' ]
```

Two statuses. We have seen this before in [Saves and receipts](/saves-and-receipts): an assert adds a fact and replaces nothing. The original `Review` is open-ended, so it still covers February 5, and now `Active` covers it too. Undo the mistake by withdrawing the fact we added:

<<< @/snippets/guide/correcting.ts#undo

```text
[ 'Review' ]
```

Back to one status. Keep in mind that even this mistake is still on record. It shows up again at the end of the page.

## A correction

A correction has to say what happens to the old value as well. It is one save with three operations: withdraw the fact that covers the date, put the old value back with an end at the correction date, and add the new value from that date. We also make the save conditional on the facts we read, so that an edit by someone else between our read and our save makes the save fail:

<<< @/snippets/guide/correcting.ts#correct

```text
{ facts: 2, retracted: 1 }
```

Two facts added, one withdrawn. Now read two dates:

<<< @/snippets/guide/correcting.ts#after

```text
[ 'Active' ]
[ 'Review' ]
```

February 5 is `Active`, which is the corrected answer. January 20 is still `Review`, because the correction only reaches back to February 3. The past before that date is untouched.

Here is what makes this different from an `UPDATE`. Read February 5 one more time, but as recorded when the first save was made, before anyone knew about the approval:

<<< @/snippets/guide/correcting.ts#before

```text
[ 'Review' ]
```

`Review`. A correction changes what is true about the past. It does not change what you had on record at the time. If someone asks why a report from early February shows `Review`, this read is the answer: that is what the records said then, and here is the read that proves it.

## A retirement

Sometimes a fact does not get a new value. It stops being true. Say the subject's status no longer applies from March 1. To **retire** a fact you close its interval: withdraw the open-ended fact and put the same value back with a `validTo`:

<<< @/snippets/guide/correcting.ts#retire

```text
[]
[ 'Active' ]
```

On March 2 there is no status. On February 20 it is still `Active`, because it was true then. Retiring is how you say "this ended" without saying "this never happened". Deleting the row, which is what you would do in a table, says the second thing.

## What is on record now

Nothing we did on this page deleted anything. `history` returns every stored row for the subject, including the withdrawn ones:

<<< @/snippets/guide/correcting.ts#history

```text
Active valid 2020-02-03 to open (retracted)
Active valid 2020-02-03 to open (retracted)
Active valid 2020-02-03 to 2020-03-01 (live)
Review valid 2020-01-06 to open (retracted)
Review valid 2020-01-06 to 2020-02-03 (live)
```

Read it from the bottom. A **live** row is one no later save has withdrawn, and a **retracted** row is one that has been. The two live rows are what a read of the past now returns: `Review` from January 6 to February 3, then `Active` until March 1. The retracted rows are everything we replaced along the way, and there are two retracted open-ended `Active` rows because one of them is our mistake from earlier and the other is the one the retirement closed.

That is a full audit trail and we wrote no audit code. Retracted values stay in history for good. For values that must really be gone, such as personal data someone asks you to remove, there is a separate mechanism, covered in [Protected fields and removal on request](/removal).

## Corrections and retirements in the Console

Writing the three operations by hand is good for understanding them. Day to day, the Console has a tool for each, and each does the read, the operations and the precondition for you:

| Tool                 | What you give it                                       | What it does                                                         |
| -------------------- | ------------------------------------------------------ | -------------------------------------------------------------------- |
| `correct_past_value` | `entity`, `attribute`, `value`, and a past `validFrom` | Commits the three-operation correction and returns both answers.     |
| `retire_fact`        | `entity` and `attribute`                               | Ends the field's current valid interval now and returns the receipt. |

Both tools change data, so they need a working copy, which is a database the Console is allowed to change. The playground is one. Here is the input for the same correction on the playground's subject 1:

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "attribute": ":person/status",
  "value": "Active",
  "validFrom": "2020-02-03T00:00:00Z"
}
```

We have not run it, to keep the playground fresh for the later pages. When you run it from the Console, the reply has this shape:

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

Look at `beliefs`. The tool reads the corrected date twice, once at the position before the correction and once after, which is exactly the pair of reads we did by hand.

The tools refuse a request that makes no sense. This table lists what you can get back and why:

| Refusal            | Why it happens                                                             |
| ------------------ | -------------------------------------------------------------------------- |
| `NothingToCorrect` | The field had no value on the `validFrom` date.                            |
| `NothingToRetire`  | The field has no current value.                                            |
| `InvalidInput`     | `validFrom` is not in the past. Use `save_facts` for a change from now on. |
| `NotAWorkingCopy`  | The Console is connected to a database it may not change.                  |

With the SDK, a correction prepared from an outdated read fails with `TransactionConflictError`, the same refusal we met in [Saves and receipts](/saves-and-receipts).

The `history` call gave us rows. To see the saves that produced them, with who made each one and when, we read the journal in [Journal and field history](/history).
