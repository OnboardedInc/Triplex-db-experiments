---
description: How to correct a value for a stretch of the past and how to retire a fact, with what stays on record after each and how to guard both against a colleague's change.
---

# Corrections and retirements

By the end of this page you will be able to fix a value that was wrong for a stretch of the past, and end a fact that has stopped being true, without losing what you had on record before either change. In a table you would do the first with an `UPDATE` and the second with a `DELETE`, and either way the old row is gone, along with any way to explain a report that used it. Here the corrected answer and the answer you had at the time both stay readable. We will read both, and then list every save that produced them.

## The starting history

We start a new in-memory session with subject 1 and give it the same history as on the last page: `Review` from January 6, then a second save that made it `Active` from February 10. The playground's subject 1 has this history too. The examples build status facts with a small helper, which is the same assert operation we have been writing by hand, with the valid interval filled in:

<<< @/snippets/guide/correcting.ts#helpers

They read the status with a `status` function like the one on the last page. It takes a basis and returns the status values that apply:

<<< @/snippets/guide/correcting.ts#reader

Here are the two saves, followed by reads of three dates:

<<< @/snippets/guide/correcting.ts#start

```text
[ 'Review' ]
[ 'Review' ]
[ 'Active' ]
```

February 1 and February 5 are `Review`, and February 11 is `Active`. So far this is what we built on the last page.

## Correcting a value in the past

Now a message arrives: the subject was actually approved on February 3, a week earlier than our record says. That makes our record wrong for February 3 through February 9. Everything before February 3 was right, and so is everything from February 10 on.

### Saving the new value on its own

The obvious move is to save the new fact, `Active` from February 3, and read February 5 again. We also read February 11, which was already right:

<<< @/snippets/guide/correcting.ts#naive

```text
[ 'Active', 'Review' ]
[ 'Active', 'Active' ]
```

Two statuses on February 5, and two on February 11 as well. We saw the first half of this in [Saves and receipts](/saves-and-receipts): an assert adds a fact and replaces nothing. The `Review` fact still covers February 5, so both values apply. The new fact also has no end, so it overlaps the `Active` that starts on February 10, and February 11 now has the same value twice.

To undo it, we withdraw the fact that the mistaken save added. Its receipt lists that fact, so we have its ID:

<<< @/snippets/guide/correcting.ts#undo

```text
{ position: 4, retracted: 1 }
[ 'Review' ]
```

February 5 is back to one status. The store still holds a record of the mistaken save, though, and we will see it again twice further down this page.

### Finding the fact to replace

A correction has to say what happens to the old value as well as the new one, so the first step is to find the fact that covers the date where the correction starts. Read February 3:

<<< @/snippets/guide/correcting.ts#find

```text
Review valid 2020-01-06 to 2020-02-10
```

This is the fact that is wrong for part of its interval. It is right from January 6 to February 3 and wrong from February 3 to February 10.

### The correction

The correction is one save with three operations. It withdraws the `Review` fact we found, puts `Review` back with an end on February 3, and adds `Active` from February 3 up to wherever the old fact ended, which is February 10:

<<< @/snippets/guide/correcting.ts#correct

```text
{ position: 5, facts: 2, retracted: 1 }
```

Two facts added and one withdrawn, in one commit at position 5. The save also carries a command ID and a precondition. Each of them stops the correction from being applied twice, and we try both further down. Now read the same three dates as at the start:

<<< @/snippets/guide/correcting.ts#after

```text
[ 'Review' ]
[ 'Active' ]
[ 'Active' ]
```

February 1 is still `Review`, because the correction starts on February 3 and leaves the days before it alone. February 5 is now `Active`, which is the corrected answer. February 11 is `Active` once, not twice.

### Where the corrected value ends

You might wonder why the new `Active` fact ends on February 10 instead of running on with no end. The reason is that the second save already says `Active` from February 10, and that part of the record was right. The correction is about February 3 to February 10 only, so the new value ends where the fact it replaces ended. Look at the two milliseconds on either side of midnight on February 10:

<<< @/snippets/guide/correcting.ts#seam

```text
2020-02-09T23:59:59.999Z is covered by the fact valid 2020-02-03 to 2020-02-10
2020-02-10T00:00:00.000Z is covered by the fact valid 2020-02-10 to open
```

The last millisecond of February 9 belongs to the corrected fact and the first millisecond of February 10 belongs to the later one. The two intervals touch without overlapping, because an interval includes its start and excludes its end. If we had left the corrected fact open-ended, it would have overlapped the later one, and February 11 would read `[ 'Active', 'Active' ]` again, as it did after the mistaken save.

### What you had on record before the correction

This is the part that makes a correction different from an `UPDATE`. Read February 5 four times, keeping the valid date fixed and moving the record time to each save from the second one on:

<<< @/snippets/guide/correcting.ts#before

```text
February 5, as recorded after the second save: [ 'Review' ]
February 5, as recorded after the mistaken save: [ 'Active', 'Review' ]
February 5, as recorded after the undo: [ 'Review' ]
February 5, as recorded after the correction: [ 'Active' ]
```

The correction changed what is true about February 5. It did not change what the store had on record before the correction. If a report ran between the second save and the correction and said the subject was in `Review` on February 5, that report was right according to the records at the time, and this read proves it. You do not need an audit table or a copy of the report to show it.

The second line is our mistaken save. For the few milliseconds between that save and the undo, a reader would have seen two statuses, and the store can still show you exactly that. Nothing that was ever on record disappears from these reads, mistakes included.

The diagram puts the first and last of those reads side by side. Each row is the subject's status across valid dates, as recorded at one moment:

<svg role="img" viewBox="0 0 720 230" style="max-width:100%;height:auto" font-family="inherit" font-size="13">
<title>Subject 1's status by valid date, as recorded after the second save and as recorded after the correction, with a read of February 5 crossing both rows</title>
<text x="440" y="24" text-anchor="middle" fill="var(--vp-c-text-2)">Read February 5</text>
<line x1="440" y1="34" x2="440" y2="170" stroke="var(--vp-c-text-2)" stroke-dasharray="4 4"/>
<text x="16" y="64" fill="var(--vp-c-text-1)">Recorded after</text>
<text x="16" y="81" fill="var(--vp-c-text-1)">the second save</text>
<rect x="200" y="50" width="280" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="340" y="73" text-anchor="middle" fill="var(--vp-c-text-1)">Review</text>
<rect x="480" y="50" width="220" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="590" y="73" text-anchor="middle" fill="var(--vp-c-text-1)">Active, open-ended</text>
<text x="16" y="134" fill="var(--vp-c-text-1)">Recorded after</text>
<text x="16" y="151" fill="var(--vp-c-text-1)">the correction</text>
<rect x="200" y="120" width="224" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="312" y="143" text-anchor="middle" fill="var(--vp-c-text-1)">Review</text>
<rect x="424" y="120" width="56" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
<text x="452" y="143" text-anchor="middle" fill="var(--vp-c-brand-1)">Active</text>
<rect x="480" y="120" width="220" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="590" y="143" text-anchor="middle" fill="var(--vp-c-text-1)">Active, open-ended</text>
<line x1="200" y1="186" x2="700" y2="186" stroke="var(--vp-c-divider)"/>
<line x1="200" y1="181" x2="200" y2="191" stroke="var(--vp-c-text-2)"/>
<line x1="424" y1="181" x2="424" y2="191" stroke="var(--vp-c-text-2)"/>
<line x1="480" y1="181" x2="480" y2="191" stroke="var(--vp-c-text-2)"/>
<text x="200" y="208" text-anchor="middle" fill="var(--vp-c-text-2)">Jan 6</text>
<text x="420" y="208" text-anchor="end" fill="var(--vp-c-text-2)">Feb 3</text>
<text x="484" y="208" text-anchor="start" fill="var(--vp-c-text-2)">Feb 10</text>
<text x="700" y="208" text-anchor="end" fill="var(--vp-c-text-2)">valid date</text>
</svg>

Follow the dashed line down. In the top row it crosses `Review`, and in the bottom row it crosses the short `Active` fact outlined in the brand colour, which is the stretch the correction changed. The rest of the bottom row is the same as the top row, because the correction touched February 3 to February 10 and nothing else.

### A correction that crosses into the next fact

The correction above fitted inside one fact. Corrections do not always line up that neatly. Say the message had been different: the subject was on `Hold` from February 3 to February 20. That stretch starts inside the `Review` fact and ends inside the `Active` one.

If we use the shape from above and replace only the fact that covers February 3, here is what we get, in a fresh store with the same two saves.

This example and the others that start from a fresh store are in one file, `corrections-and-retirements-cases.ts`, and each one runs on its own when you pass its name. Without a name the file stops and lists the names: `unguarded`, `guarded`, `twice`, `whole-subject`, `unmatched`, `crossing-short`, `crossing`, `restart` and `withdraw-only`. This one is `crossing-short`:

```sh
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/corrections-and-retirements-cases.ts crossing-short
```

Here is the code and what it prints:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#crossing-short

```text
February 5  [ 'Hold' ]
February 15 [ 'Active' ]
```

February 5 is right, but February 15 still says `Active`. The save did what it said: it replaced the `Review` fact, which ended on February 10, so the new `Hold` ends there too. February 10 to February 20 belongs to the `Active` fact, and nothing withdrew it.

So the first step is to find every live fact whose interval overlaps the stretch, not only the one that covers its first day. `history` returns every stored row of the subject, so we keep the live status rows that start before February 20 and end after February 3:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#crossing-find

```text
Review valid 2020-01-06 to 2020-02-10
Active valid 2020-02-10 to open
```

Two facts overlap. The correction withdraws both and puts back what each one still says outside the stretch: `Review` up to February 3, and `Active` from February 20 with the end the old `Active` had, which is none. `Hold` fills the stretch between them. Each withdrawn fact gets its own `TripleLive` precondition:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#crossing-correct

```text
{ position: 3, facts: 3, retracted: 2 }
February 1  [ 'Review' ]
February 5  [ 'Hold' ]
February 15 [ 'Hold' ]
February 25 [ 'Active' ]
```

Three facts added and two withdrawn, in one commit. February 1 is still `Review`, February 5 and February 15 are both `Hold`, and February 25 is back to `Active`. Here are the two versions of the record side by side:

<svg role="img" viewBox="0 0 720 230" style="max-width:100%;height:auto" font-family="inherit" font-size="13">
<title>Subject 1's status by valid date before and after the Hold correction, which replaces two facts, with a read of February 15 crossing both rows</title>
<text x="520" y="24" text-anchor="middle" fill="var(--vp-c-text-2)">Read February 15</text>
<line x1="520" y1="34" x2="520" y2="170" stroke="var(--vp-c-text-2)" stroke-dasharray="4 4"/>
<text x="16" y="64" fill="var(--vp-c-text-1)">Before the</text>
<text x="16" y="81" fill="var(--vp-c-text-1)">correction</text>
<rect x="200" y="50" width="280" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="340" y="73" text-anchor="middle" fill="var(--vp-c-text-1)">Review</text>
<rect x="480" y="50" width="232" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="596" y="73" text-anchor="middle" fill="var(--vp-c-text-1)">Active, open-ended</text>
<text x="16" y="134" fill="var(--vp-c-text-1)">After the</text>
<text x="16" y="151" fill="var(--vp-c-text-1)">correction</text>
<rect x="200" y="120" width="224" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="312" y="143" text-anchor="middle" fill="var(--vp-c-text-1)">Review</text>
<rect x="424" y="120" width="136" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
<text x="492" y="143" text-anchor="middle" fill="var(--vp-c-brand-1)">Hold</text>
<rect x="560" y="120" width="152" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="636" y="143" text-anchor="middle" fill="var(--vp-c-text-1)">Active, open-ended</text>
<line x1="200" y1="186" x2="712" y2="186" stroke="var(--vp-c-divider)"/>
<line x1="200" y1="181" x2="200" y2="191" stroke="var(--vp-c-text-2)"/>
<line x1="424" y1="181" x2="424" y2="191" stroke="var(--vp-c-text-2)"/>
<line x1="480" y1="181" x2="480" y2="191" stroke="var(--vp-c-text-2)"/>
<line x1="560" y1="181" x2="560" y2="191" stroke="var(--vp-c-text-2)"/>
<text x="200" y="208" text-anchor="middle" fill="var(--vp-c-text-2)">Jan 6</text>
<text x="420" y="208" text-anchor="end" fill="var(--vp-c-text-2)">Feb 3</text>
<text x="480" y="208" text-anchor="middle" fill="var(--vp-c-text-2)">Feb 10</text>
<text x="560" y="208" text-anchor="middle" fill="var(--vp-c-text-2)">Feb 20</text>
<text x="712" y="208" text-anchor="end" fill="var(--vp-c-text-2)">valid date</text>
</svg>

Both facts in the top row were withdrawn, and the bottom row has three facts where the top row had two. The `Hold` stretch, outlined in the brand colour, starts inside the old `Review` and ends inside the old `Active`, which is why a correction that only looked at February 3 could not reach February 15.

Every correction on this page follows the same recipe, however many facts it touches: withdraw each live fact that overlaps the stretch, put back the part of each one that lies outside the stretch, and add the new value for the stretch itself. Here each old fact had one part left over. A fact that starts before the stretch and ends after it has two, one on each side, and the correction puts back both. The Feature guide [Backdated corrections](/backdated-corrections) applies the recipe to a late pay-rate change from start to finish, and uses record time to list the payroll runs that paid the wrong rate.

## Preconditions on a correction

The February 3 correction carried this precondition:

```ts
preconditions: [{ _tag: "TripleLive", id: wrong.id }],
```

It says: commit only if the fact we are withdrawing is still live. Here is why that matters. Say you and a colleague both read the `Review` fact that covers February 3. You commit your correction first, approved on February 3. Your colleague has heard that the approval was on February 7 and commits a correction prepared from the same read, with no precondition:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#unguarded

```text
{ position: 4, retracted: 0 }
[ 'Active', 'Review' ]
```

The save committed, and February 5 has two statuses again. Look at `retracted: 0`. Your correction had already withdrawn the `Review` fact, and withdrawing a fact that is no longer live is not an error. It withdraws nothing, and the rest of the save goes ahead. So the colleague's `Review` up to February 7 now sits on top of your `Active` from February 3.

Run the same thing again in a fresh store, with the precondition this time:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#guarded

```text
TransactionConflictError
Expected live triple 01M8Z5GW620M912K5TF58HKR0E, but another transaction changed it
[ 'Active' ]
```

The colleague's save is refused with `TransactionConflictError`, nothing is written, and February 5 keeps your one `Active`. The message names the fact that was no longer live, the `Review` fact you both read; its ID is different each time you run the example. The fix is the same as for any refused save: read again, see that someone has already corrected this stretch, and decide from the fresh read whether a second correction is still needed. Get into the habit of checking `retracted` on the receipt too. If you meant to withdraw one fact and the receipt says 0, the save did something other than what you planned.

### Sending the same correction twice

You might wonder what happens when your correction commits but the reply is lost, and your code sends it again. Two things stop it from being applied twice: the command ID, which you met in [Saves and receipts](/saves-and-receipts), and the precondition. Here we send one correction three times: once, then again with the same command ID, then again with a new command ID:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#twice

```text
first attempt: committed at position 3
same command ID: CommandAlreadyCommittedError
new command ID:  TransactionConflictError
```

The second attempt is refused because its command ID already belongs to a committed save. The third has a new command ID, so that check passes, but the `Review` fact it withdraws is no longer live, so the precondition refuses it. Either check on its own keeps the correction from being applied twice. The command ID gives the clearer answer: its error names the save that already used your command ID, while a conflict only tells you that something changed. As long as a retry keeps the same command ID for the same correction, and you never reuse an ID for a different change, that save is your correction and you can treat it as done. If the ID might have been reused, look the save up with `transactionByCommand` and compare its changes with yours first.

### TripleLive or EntityState

[Saves and receipts](/saves-and-receipts) used the other kind of precondition, `EntityState`, which lists every live fact of the subject, whatever its dates. The two differ in how much of the subject they protect. Here someone adds a note to the subject between our read and our correction, and we try the correction once with each precondition:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#whole-subject

```text
EntityState: TransactionConflictError
TripleLive: committed at position 4
```

`EntityState` refused, because the subject's set of live facts changed when the note was added. `TripleLive` committed, because the `Review` fact it guards was still live. This table shows when to pick each:

| Precondition  | What it lists                                      | It refuses the save when                             | Use it when                                                                                                            |
| ------------- | -------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `TripleLive`  | One fact the save withdraws                        | That fact has already been withdrawn                 | You need the facts you replace to still be there, and a fact someone else adds would not make your save wrong.         |
| `EntityState` | Every live fact of the subject, whatever its dates | A fact was added to the subject or withdrawn from it | The new values depend on the whole subject, as in a form save, or a fact someone else adds would make your save wrong. |

The second row matters for corrections more than it first appears. `TripleLive` checks only the facts your correction withdraws. If a colleague adds a new status for part of your stretch without withdrawing anything, every `TripleLive` check still passes, your correction commits, and that stretch ends up with two statuses. When that would make the correction wrong, guard it with `EntityState` over every live fact of the subject, built from `history`, as the `EntityState` examples on this page are.

A `TripleLive` precondition only works on a fact that the same save withdraws. You can give several, one for each withdrawn fact, as the `Hold` correction did. The usual mistake with it is to guard a save that only adds something. Here we try to add a note only if the `Active` fact is still live:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#unmatched

```text
WriteError
Transaction precondition <id of the Active fact> must have a matching retract operation
```

The store refuses the save before it reads any data. It checks a `TripleLive` precondition while it carries out the withdrawal that the precondition names, and this save has no withdrawal, so there is nothing to check it against. (The snippet puts a label in place of the fact's ID in the message, because the ID changes on every run.) To make a save that only adds facts depend on what the subject holds, guard it with `EntityState` instead:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#unmatched-fix

```text
{ position: 3, facts: 1 }
```

The note is saved, and it would have been refused if any fact of the subject, the `Active` status included, had changed since we read the list.

## Retiring a fact

Sometimes a fact does not get a new value. It stops being true. Say the subject's onboarding finished on March 1 and the record no longer has a status from that day. To **retire** a fact, you end its interval: withdraw the open-ended fact and put the same value back with a `validTo`. This save uses a precondition too:

<<< @/snippets/guide/correcting.ts#retire

```text
{ position: 6, retracted: 1 }
[ 'Active' ]
[]
[]
```

February 20 is still `Active`, because it was true then. March 2 has no status, and neither does today, which is the third read with no basis. Retiring says "this ended". A `DELETE` in a table says something else: that the row never existed, for any date.

### A status that starts again

Retiring a value does not stop you from giving the subject that value again later. Say the subject's onboarding opens again on April 1. That is a new fact from April 1, so the save is a single assert and withdraws nothing. Here it is in a fresh store, after the same retirement on March 1:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#restart

```text
{ position: 4, retracted: 0 }
February 20 [ 'Active' ]
March 15    []
April 2     [ 'Active' ]
```

The subject has a status in February, none in March, and a status again from April. The gap in March is part of the record. A `status` column in a table cannot hold that: it has one value at a time, and once you set it again the gap is gone, unless you added date columns of your own to keep it.

### Withdrawing a fact instead of retiring it

The mistake to expect here is to withdraw the fact and stop, without putting it back with an end. In a fresh store with the same two saves, withdraw the `Active` fact and read February 20 and March 2 again:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#withdraw-only

```text
[]
[]
```

March 2 has no status, as intended, but neither does February 20. A withdrawal on its own says the fact was never true, so from the withdrawal on, a read of any date it covered loses it, including the dates when it was true. Reads as recorded before the withdrawal still find it, as we see below. This diagram puts the three versions of the record side by side:

<svg role="img" viewBox="0 0 720 260" style="max-width:100%;height:auto" font-family="inherit" font-size="13">
<title>Subject 1's status from February 1 as saved before, after retiring it on March 1, and after withdrawing it without putting it back, with reads of February 20 and March 2</title>
<text x="447" y="24" text-anchor="middle" fill="var(--vp-c-text-2)">Read February 20</text>
<text x="590" y="24" text-anchor="middle" fill="var(--vp-c-text-2)">Read March 2</text>
<line x1="447" y1="34" x2="447" y2="218" stroke="var(--vp-c-text-2)" stroke-dasharray="4 4"/>
<line x1="590" y1="34" x2="590" y2="218" stroke="var(--vp-c-text-2)" stroke-dasharray="4 4"/>
<text x="16" y="73" fill="var(--vp-c-text-1)">Before</text>
<rect x="200" y="50" width="117" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="258" y="73" text-anchor="middle" fill="var(--vp-c-text-1)">Review</text>
<rect x="317" y="50" width="383" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="508" y="73" text-anchor="middle" fill="var(--vp-c-text-1)">Active, open-ended</text>
<text x="16" y="124" fill="var(--vp-c-text-1)">Retired on</text>
<text x="16" y="141" fill="var(--vp-c-text-1)">March 1</text>
<rect x="200" y="110" width="117" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="258" y="133" text-anchor="middle" fill="var(--vp-c-text-1)">Review</text>
<rect x="317" y="110" width="260" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
<text x="447" y="133" text-anchor="middle" fill="var(--vp-c-brand-1)">Active, ends March 1</text>
<text x="645" y="133" text-anchor="middle" fill="var(--vp-c-text-2)">no status</text>
<text x="16" y="184" fill="var(--vp-c-text-1)">Withdrawn,</text>
<text x="16" y="201" fill="var(--vp-c-text-1)">not put back</text>
<rect x="200" y="170" width="117" height="36" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="258" y="193" text-anchor="middle" fill="var(--vp-c-text-1)">Review</text>
<rect x="317" y="170" width="383" height="36" rx="4" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-2)" stroke-dasharray="6 4"/>
<text x="508" y="193" text-anchor="middle" fill="var(--vp-c-text-2)">no status on any date</text>
<line x1="200" y1="226" x2="700" y2="226" stroke="var(--vp-c-divider)"/>
<line x1="317" y1="221" x2="317" y2="231" stroke="var(--vp-c-text-2)"/>
<line x1="577" y1="221" x2="577" y2="231" stroke="var(--vp-c-text-2)"/>
<text x="317" y="248" text-anchor="middle" fill="var(--vp-c-text-2)">Feb 10</text>
<text x="577" y="248" text-anchor="middle" fill="var(--vp-c-text-2)">Mar 1</text>
<text x="700" y="248" text-anchor="end" fill="var(--vp-c-text-2)">valid date</text>
</svg>

Both changed saves give no status on March 2. Only the retirement still gives `Active` on February 20.

The withdrawn fact is still on record, though. Read February 20 as recorded after the second save:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#withdraw-recover

```text
[ 'Active' ]
```

That read returns the fact with its `validFrom`, February 10, which is everything you need to repair the mistake. Save `Active` again from February 10 up to March 1, which is the retirement you meant to make in the first place:

<<< @/snippets/guide/corrections-and-retirements-cases.ts#withdraw-repair

```text
{ position: 4, facts: 1 }
[ 'Active' ]
[]
```

February 20 is `Active` again and March 2 still has no status, the same answers the retirement gave. The withdrawal stays in the history, as the mistaken save did earlier.

### Corrections, retirements and withdrawals compared

All three withdraw facts. A correction and a retirement then assert what should remain, and a withdrawal on its own asserts nothing. This table compares what each one does to reads, using the results from this page:

| Change     | Operations                                                                                     | A read of a date it covers now returns   | A read as recorded before the change |
| ---------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------ |
| Correction | Withdraw each fact that overlaps the stretch, put back the parts outside it, add the new value | The new value, for the stretch it covers | The old value                        |
| Retirement | Withdraw the fact, put it back ending on the date                                              | The value before the date, nothing after | The old value                        |
| Withdrawal | Withdraw the fact                                                                              | Nothing, for every date the fact covered | The old value                        |

The last column is the same in every row. None of these changes erases anything. When a value must really be gone, such as personal data that someone asks you to remove, there is a separate mechanism, covered in [Protected fields and removal on request](/removal).

## Every stored row of the subject

Back in the main session, `history` returns every stored row for the subject, including the withdrawn ones. We sort the rows by record time and look up the position of the save that added each row and of the save that withdrew it:

<<< @/snippets/guide/correcting.ts#history

```text
Review 2020-01-06 to open       | added at 1 | withdrawn at 2
Active 2020-02-10 to open       | added at 2 | withdrawn at 6
Review 2020-01-06 to 2020-02-10 | added at 2 | withdrawn at 5
Active 2020-02-03 to open       | added at 3 | withdrawn at 4
Active 2020-02-03 to 2020-02-10 | added at 5 | withdrawn at -
Review 2020-01-06 to 2020-02-03 | added at 5 | withdrawn at -
Active 2020-02-10 to 2020-03-01 | added at 6 | withdrawn at -
```

Seven rows, and you can read the whole main session off them. Save 1 added the original `Review`, and save 2 withdrew it and added the two facts from the last page. Save 3 is our mistake, and save 4 withdrew it. Save 5 is the correction, which withdrew the `Review` that ran to February 10 and added the two rows that replace it. Save 6 is the retirement, which withdrew the open-ended `Active` and put it back ending on March 1.

The three rows with no withdrawal are live, and they are what a read of a valid date returns today: `Review` from January 6 to February 3, `Active` to February 10, and `Active` again to March 1. The four withdrawn rows are what reads at earlier record times use. That is a full audit trail, and we wrote no audit code to get it.

## Corrections and retirements in the Console

Writing the operations by hand is the way to understand them. Day to day, the Console does them for you. Open a subject in the Console and click **Change a fact**. The sheet that opens asks for an attribute and an action, **Change the value** or **Retire the fact**. For a change, **Valid from** is either **now** or **a past date (a correction)**. The **Transaction** tab previews the operations in the same shape we wrote above, before you click **Commit**. It is a preview, worked out in your browser from the facts on your screen and your computer's clock. When you commit, the Console's server reads the record again and works out the exact facts to withdraw, their dates and the precondition itself, using the playground's date for now. For a correction, the server picks the fact that covers the correction date, which can be a different fact from the one on your screen. So check the receipt and the field's history to see what was actually written.

Behind the sheet are three Console tools: `save_facts` for a change from now, `correct_past_value` for a change from a past date, and `retire_fact` for a retirement. An agent connected to the Console can call them too. These are the two this page is about:

| Tool                 | What you give it                                                         | What it commits                                                                                     |
| -------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `correct_past_value` | The subject's `entity`, an `attribute`, a `value` and a past `validFrom` | A correction from `validFrom` to the end of the fact that covered that date, as we did by hand.     |
| `retire_fact`        | The subject's `entity` and an `attribute`                                | A retirement from now. The tool has no date input, so a retirement as of a past date needs the SDK. |

Both tools read the target record and commit in one call. An `EntityState` precondition checks the live facts on that record. If one of those facts changes between the read and the commit, the tool refuses the change.

Because `correct_past_value` ends the new value where the covering fact ended, it can make the February 3 correction from this page in one call, but not the `Hold` correction that crosses February 10. For a correction that overlaps more than one fact, write the save with the SDK, as we did above.

"Now" on the playground is not today's date. The playground's data is set in early 2020, and its `current` read tells you the valid time it treats as now:

```console
$ api current "$S" | jq -c '{position, validAt}'
{"position":89,"validAt":1581379200000}
```

`1581379200000` is February 11, 2020. On the playground, `retire_fact` ends a value on February 11, 2020. The `correct_past_value` tool requires a `validFrom` before that day and a fact that covers that date. If you corrected subject 1's status from February 3 there, the tool would find the `Review` fact that runs to February 10 and end the new `Active` on February 10, which is the correction we built on this page.

The tool's reply carries the receipt, `correctedFrom` and `correctedUntil` for the stretch it changed, and `beliefs`, which holds two reads of one millisecond after the start of that stretch: one as recorded at the position before the correction and one as recorded at the correction's own position. That is the same pair of reads we made in [What you had on record before the correction](#what-you-had-on-record-before-the-correction).

You might try to call one of these tools with the `tool` function from the first page. It is refused:

```console
$ tool correct_past_value '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status","value":"Active","validFrom":"2020-02-03T00:00:00Z"}' \
    | jq -c '.error'
{"code":"OriginRequired","message":"A tool that changes data runs only from the console's own page (Origin header)"}
```

The reply has HTTP status 403, and the Console refuses before it reads the request body. The Console's HTTP endpoint requires an allowed `Origin` header for tools that change data. Tools that only read, such as `read_subject_at` on the last page, work with curl. To make changes, use the **Change a fact** sheet, or an agent connected as described in [Console and MCP tools](/console).

When a request reaches a tool, these are the refusals you can get back:

| Refusal            | Why it happens                                                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `InvalidInput`     | `correct_past_value` was given a `validFrom` that is not before now. Use `save_facts` for a change from now on.                                              |
| `NothingToCorrect` | The attribute had no value on the `validFrom` date, so there is no fact to correct.                                                                          |
| `NothingToRetire`  | The attribute has no current value.                                                                                                                          |
| `InvalidAttribute` | The name is invalid or reserved. A correction on an untyped record requires a fact that holds text. Retirement refuses a reference on a loader-built record. |
| `InvalidValue`     | On a subject without an entity type, the value is not text of 1 to 500 characters.                                                                           |
| `NotAWorkingCopy`  | The Console is connected to a database it is not allowed to change. The playground's Console is allowed.                                                     |

The playground's subject 1 has the same starting history as our session: save 85, on February 10, withdrew the open-ended `Review`, put it back ending on February 10, and added `Active`. The Console's `field_history` tool only reads, so we can call it with `tool`. It lists the three status rows:

```console
$ tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
    | jq -c '.rows[] | {value, validFrom, validTo, recordedPosition, retiredPosition}'
{"value":"Review","validFrom":"2020-01-06T00:00:00.000Z","validTo":null,"recordedPosition":6,"retiredPosition":85}
{"value":"Review","validFrom":"2020-01-06T00:00:00.000Z","validTo":"2020-02-10T00:00:00.000Z","recordedPosition":85,"retiredPosition":null}
{"value":"Active","validFrom":"2020-02-10T00:00:00.000Z","validTo":null,"recordedPosition":85,"retiredPosition":null}
```

These are the same rows as the first two saves in our own listing, with the playground's positions: 6 where we had 1, and 85 where we had 2. The tool calls the position of the save that withdrew a row `retiredPosition`, whatever kind of save it was. Save 85 was an ordinary change of the status, not a retirement, and it is still the `retiredPosition` of the first row. Read the name as "withdrawn at".

### Correct and retire the status

On your own fresh playground, open subject 1 and choose **Change a fact**. Select `:subject/status` and **Change the value**. Enter `Active`, set **Valid from** to **a past date (a correction)**, choose February 3, 2020, and commit. The tool reply shows the correction at position 90.

```text
{"correctedFrom":"2020-02-03T00:00:00.000Z","correctedUntil":"2020-02-10T00:00:00.000Z","position":90,"beliefs":{"as recorded before the correction (position 89), value on 2020-02-03T00:00:00.001Z":["Review"],"as recorded after the correction (position 90), value on 2020-02-03T00:00:00.001Z":["Active"]}}
```

Open **Change a fact** again, select the same attribute, choose **Retire the fact**, and commit. The retirement ends the value on February 11, the playground's current valid date. The tool reads at the new position and returns an empty list of current values.

```text
{"retiredFrom":"2020-02-11T00:00:00.000Z","currentAfter":[],"retiredFromCurrent":true,"position":91}
```

`history` and `field_history` both give us rows. To see the saves that produced them, with who made each one and when, we read the journal next, in [Journal and field history](/history), which also goes through field history in full.
