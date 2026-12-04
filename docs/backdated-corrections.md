---
description: Record today that a value was different from an earlier date, and still read exactly what the store said before you knew, using a late pay-rate amendment as the example.
---

# Backdated corrections

In Triplex you can record today that a value was different from an earlier date, and still read exactly what the store said before you knew. This guide follows one late document from start to finish to show what that gives you.

The document is a pay-rate amendment. A subject's raise to $22.00 an hour takes effect on March 1, but the signed amendment reaches you on April 20, after three payroll runs have already paid the old $20.00. You need to record that the rate was $22.00 from March 1. You also need to explain, later, why those three runs paid $20.00, and which runs to pay again.

In an ordinary SQL table you would run `UPDATE workers SET hourly_rate_cents = 2200`. The table would then say $22.00, and the $20.00 that payroll read in March and April would be gone. Unless someone had built an audit table, or kept a copy of every payroll input, nothing would show what the system said on April 15. In Triplex the correction is a new save. It records the new value for the dates it covers, and every earlier answer stays readable. By the end of this page you will have saved a backdated correction, asked the same subject four questions about it, and used two of those questions to list the payroll runs that paid the wrong rate, with no payroll snapshot table.

This guide builds on [Valid time and record time](/valid-time-and-record-time) and [Corrections and retirements](/corrections-and-retirements), and uses their terms without explaining them again. Most of it runs SDK examples against an in-memory store. The last section uses the playground, through the `api` and `tool` functions and the `S` variable from [the Introduction](/getting-started#the-local-api); paste those into your terminal first if it does not have them.

## The scenario

Here is what happens, in order. The last column is what the store learns at each step, and the point to notice is the gap between March 1 and April 20, when the world has changed and the store has not been told.

| When, in 2020 | What happens                                        | What the store is told             |
| ------------- | --------------------------------------------------- | ---------------------------------- |
| January 6     | The subject is hired at $20.00 an hour.             | A save: $20.00 from January 6.     |
| February 15   | Payroll runs, as it does on the 15th and month end. | Nothing. Payroll only reads.       |
| March 1       | The raise to $22.00 takes effect.                   | Nothing. The paperwork is delayed. |
| April 15      | Payroll runs for the fifth time.                    | Nothing.                           |
| April 20      | The signed amendment arrives.                       | A correction: $22.00 from March 1. |
| May 1         | We ask our questions.                               | Nothing. These are reads.          |

## A store with a clock we set

This scenario covers four months, and the questions we want to ask name dates inside them, such as "what was on file on April 15?". An ordinary in-memory store records every save at the moment it runs, which would put all of our saves in the same second of today. So the example uses an in-memory store whose clock we set by hand:

<<< @/snippets/guide/backdated-corrections.ts#clock

`setClock` moves the store's clock, and every save after it is recorded at that moment. A read that leaves out `validAt` also uses this clock as its "now", so once we set the clock to May 1, "now" means May 1. The store also numbers its IDs in order, so the IDs you see below are the ones you will get when you run the file.

This setup is for the example only. It imports from `@triplex-build/triplex/internal`, which can change in any later version of Triplex, and your application never needs it. Against Datomic, record time comes from the store's clock, and nothing in a save can set it, as [Valid time and record time](/valid-time-and-record-time#record-time) showed. The one exception is a history import into a database created for importing, which is how the playground got its record times in early 2020.

The rate is money, so we store it as an `integer` number of cents, as [Value types](/value-types#exact-integers) recommends. These helpers build moments in 2020, print them, and build the assert operation for the rate:

<<< @/snippets/guide/backdated-corrections.ts#helpers

And this reads the subject's rate at whatever basis we give it, printed in dollars:

<<< @/snippets/guide/backdated-corrections.ts#reader

## The rate on file from January

On January 6 at 9:00 the subject is hired, and we save the rate with no end date:

<<< @/snippets/guide/backdated-corrections.ts#hire

```text
recorded 2020-01-06 09:00 at position 1
[ '$20.00' ]
```

The receipt's `instant` is the record time, 9:00 on January 6, because that is what the clock showed. The fact is valid from midnight on January 6 and has no end, so as recorded at this point the rate is $20.00 for every date from January 6 on.

## Payroll reads the rate

Payroll runs at noon on the 15th and on the last day of each month. Each run moves the clock to its own moment and reads the rate with no basis, which means "valid now, with everything recorded so far":

<<< @/snippets/guide/backdated-corrections.ts#payroll

```text
payroll on 2020-02-15 pays [ '$20.00' ]
payroll on 2020-02-29 pays [ '$20.00' ]
payroll on 2020-03-15 pays [ '$20.00' ]
payroll on 2020-03-31 pays [ '$20.00' ]
payroll on 2020-04-15 pays [ '$20.00' ]
```

All five runs pay $20.00. The last three are wrong, because the raise took effect on March 1, but each one paid what the store held at that moment. Payroll saved nothing about what it read except the moment each run happened. In this example that is enough, because every run has a record time of its own on the example's clock, so under [Pay runs to correct](#pay-runs-to-correct) we make each of these five reads again from the store and those moments. A real payroll should keep more, and the end of that section says what.

## The amendment arrives on April 20

At 10:30 on April 20 the signed amendment arrives: $22.00 an hour from March 1. It takes the same three operations as the correction in [Corrections and retirements](/corrections-and-retirements#the-correction). We find the fact that covers March 1, withdraw it, put $20.00 back ending on March 1, and add $22.00 from March 1 up to wherever the old fact ended. The old fact had no end, so the new one has none either:

<<< @/snippets/guide/backdated-corrections.ts#correction

The `TripleLive` precondition refuses the save if someone else withdrew the same fact first, as in [Preconditions on a correction](/corrections-and-retirements#preconditions-on-a-correction). The command ID is named after the document, so the same amendment cannot be applied twice; we come back to that under the mistakes. Now set the clock to April 20 and send it:

<<< @/snippets/guide/backdated-corrections.ts#amendment

```text
recorded 2020-04-20 10:30 at position 2
{ facts: 2, retracted: 1 }
```

One save, recorded at 10:30 on April 20, that added two facts and withdrew one. The new rate is valid from March 1, and the save that holds it was recorded on April 20. A valid date seven weeks before the record time is what makes this a backdated correction, and every stored fact carries both times.

## Four questions about one rate

We move the clock on to May 1 and ask about the subject's rate. In an ordinary table there is one answer, the current row. Here there are four questions with useful answers, and each one is a read with a different basis.

### The rate now

With no basis, the read uses the store's clock for the valid date, which is now May 1, and everything recorded so far:

<<< @/snippets/guide/backdated-corrections.ts#now

```text
[ '$22.00' ]
```

This is the answer an `UPDATE` would also have given you. Everything below is what the `UPDATE` would have lost.

### April 15, as known now

Ask about April 15, the date of the last wrong payroll run, using everything recorded so far:

<<< @/snippets/guide/backdated-corrections.ts#april-now

```text
[ '$22.00' ]
```

$22.00, because the correction covers every date from March 1. This is the rate the subject should have been paid on April 15.

### April 15, as on file at the time

Now keep the same valid date and add a record time: noon on April 15, the moment payroll ran:

<<< @/snippets/guide/backdated-corrections.ts#april-then

```text
[ '$20.00' ]
```

$20.00, which is exactly what payroll paid. This is the part that surprises most newcomers. The correction on April 20 did not rewrite what the store said on April 15. A read limited to what was recorded by noon on April 15 cannot see a save from April 20, so it returns the answer payroll got, even though the store has since been told the correct rate. You did not keep a copy of the payroll input to get this answer. Here the store gives it to you from the record time alone, because no other commit shares that time in this example.

### March, as on file in April

The fourth question keeps the record time at noon on April 15 and moves the valid date back into March: what did the store say on April 15 about March 10? Then, for comparison, the same date with everything recorded so far:

<<< @/snippets/guide/backdated-corrections.ts#march-then

```text
[ '$20.00' ]
[ '$22.00' ]
```

On April 15 the store said March 10 was $20.00. Today it says $22.00. Both answers are about the same day of work, and they differ only in how much the store had been told.

You might wonder whether the correction changed anything before March 1. It did not. Read February 14, first with everything recorded, then as on file on April 15:

<<< @/snippets/guide/backdated-corrections.ts#before-march

```text
[ '$20.00' ]
[ '$20.00' ]
```

The two answers agree, because the correction only covers dates from March 1. The `$20.00` that the correction put back with an end date is what keeps February intact.

### The four questions in one picture

The four reads differ only in the basis they pass. In this table, look at the two middle columns: reads 1 and 2 leave out `recordedAt` and get $22.00, and reads 3 and 4 set it to noon on April 15 and get $20.00.

| Read                                | `validAt`          | `recordedAt`   | Answer   |
| ----------------------------------- | ------------------ | -------------- | -------- |
| 1. The rate now                     | left out, so May 1 | left out       | `$22.00` |
| 2. April 15, as known now           | April 15           | left out       | `$22.00` |
| 3. April 15, as on file at the time | April 15           | April 15, noon | `$20.00` |
| 4. March 10, as on file on April 15 | March 10           | April 15, noon | `$20.00` |

This diagram puts both times on one chart. Valid time runs along the bottom and record time runs up the side, so each read is a point, and its answer is whichever stored value covers that point:

<svg role="img" viewBox="0 0 720 445" style="max-width:100%;height:auto" font-family="inherit" font-size="13" xmlns="http://www.w3.org/2000/svg">
<title>The subject's hourly rate by valid time and record time. Until the correction at 10:30 on April 20 the store held $20.00 with no end. From then on it holds $20.00 up to March 1 and $22.00 from March 1. Reads 1 and 2 are made with everything recorded and return $22.00; reads 3 and 4 are made as on file at noon on April 15 and return $20.00.</title>
<text x="130" y="28" style="fill:var(--vp-c-text-2)">Record time: when the store was told</text>
<rect x="150" y="140" width="540" height="160" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
<text x="420" y="266" text-anchor="middle" style="fill:var(--vp-c-text-1)">$20.00, no end date</text>
<text x="420" y="286" text-anchor="middle" style="fill:var(--vp-c-text-2)">on file from Jan 6, 9:00 until the correction</text>
<rect x="150" y="50" width="180" height="90" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
<text x="240" y="92" text-anchor="middle" style="fill:var(--vp-c-text-1)">$20.00</text>
<text x="240" y="112" text-anchor="middle" style="fill:var(--vp-c-text-2)">up to Mar 1</text>
<rect x="330" y="50" width="360" height="90" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
<text x="510" y="128" text-anchor="middle" style="fill:var(--vp-c-brand-1)">$22.00 from Mar 1, no end date</text>
<line x1="130" y1="40" x2="130" y2="330" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="130" y1="330" x2="690" y2="330" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<g style="stroke:var(--vp-c-text-2);stroke-width:1.5">
<line x1="124" y1="80" x2="136" y2="80"/>
<line x1="124" y1="140" x2="136" y2="140"/>
<line x1="124" y1="200" x2="136" y2="200"/>
<line x1="124" y1="300" x2="136" y2="300"/>
<line x1="150" y1="324" x2="150" y2="336"/>
<line x1="330" y1="324" x2="330" y2="336"/>
<line x1="400" y1="324" x2="400" y2="336"/>
<line x1="520" y1="324" x2="520" y2="336"/>
<line x1="620" y1="324" x2="620" y2="336"/>
</g>
<g text-anchor="end" style="fill:var(--vp-c-text-2)">
<text x="120" y="84">May 1</text>
<text x="120" y="144">Apr 20, 10:30</text>
<text x="120" y="204">Apr 15, noon</text>
<text x="120" y="304">Jan 6, 9:00</text>
</g>
<g text-anchor="middle" style="fill:var(--vp-c-text-2)">
<text x="150" y="352">Jan 6</text>
<text x="330" y="352">Mar 1</text>
<text x="400" y="352">Mar 10</text>
<text x="520" y="352">Apr 15</text>
<text x="620" y="352">May 1</text>
</g>
<text x="690" y="376" text-anchor="end" style="fill:var(--vp-c-text-2)">Valid time: the date the rate applies to</text>
<g style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2">
<circle cx="620" cy="80" r="11"/>
<circle cx="520" cy="80" r="11"/>
<circle cx="520" cy="200" r="11"/>
<circle cx="400" cy="200" r="11"/>
<circle cx="40" cy="406" r="9"/>
<circle cx="40" cy="430" r="9"/>
<circle cx="385" cy="406" r="9"/>
<circle cx="385" cy="430" r="9"/>
</g>
<g text-anchor="middle" style="fill:var(--vp-c-brand-1);font-weight:600">
<text x="620" y="85">1</text>
<text x="520" y="85">2</text>
<text x="520" y="205">3</text>
<text x="400" y="205">4</text>
<text x="40" y="411">1</text>
<text x="40" y="435">2</text>
<text x="385" y="411">3</text>
<text x="385" y="435">4</text>
</g>
<g style="fill:var(--vp-c-text-1)">
<text x="56" y="411">Now: $22.00</text>
<text x="56" y="435">April 15, as known now: $22.00</text>
<text x="401" y="411">April 15, as on file April 15: $20.00</text>
<text x="401" y="435">March 10, as on file April 15: $20.00</text>
</g>
</svg>

Read the chart from the bottom up. Below the line at 10:30 on April 20, the store held one fact, $20.00 from January 6 with no end, so a read with a record time between the January 6 save and the correction, about a valid date on or after January 6, lands in the large lower box. A read from before January 6, on either axis, finds no rate at all. That is where reads 3 and 4 sit. Above the line, the store holds the corrected facts, and reads 1 and 2 land in the $22.00 box. The spacing is not to scale; the ticks mark the moments the reads use.

A table updated in place would hold one value, $22.00, with no dates and no record time. It would answer read 1 correctly and give $22.00 for every other point on this chart, including February, which was never $22.00. Triplex keeps every box on the chart, and a read can name any point on it.

## Pay runs to correct

The two middle questions are the ones you need to fix payroll. For every pay run, make the read payroll made, again, by giving the run's moment as both the valid time and the record time. Then read the same date with everything recorded since, and compare. We keep this as `payCheck`, because we run it again further down:

<<< @/snippets/guide/backdated-corrections.ts#back-pay

Run it after the correction, with `yield* payCheck`:

```text
2020-02-15 paid $20.00 owed $20.00
2020-02-29 paid $20.00 owed $20.00
2020-03-15 paid $20.00 owed $22.00 re-run
2020-03-31 paid $20.00 owed $22.00 re-run
2020-04-15 paid $20.00 owed $22.00 re-run
```

The three runs from March on paid $2.00 an hour too little, and the two February runs were right. Notice what went into this: the subject's rate and the dates payroll ran. There was no payroll snapshot table and no audit log. The "paid" column is the store reproducing each run's input from its record time, which works here for the reason given above.

The comparison uses the rate on each run's date, which keeps the example short. A real payroll has to compare the whole pay period. Read the rate's valid intervals that overlap the period, once as recorded at the run and once as known now, and compare them piece by piece, including every date where a rate starts or ends. Reading only the period's first and last day would miss a change in the middle.

When a report must be reproduced exactly, store the position the report read at and the valid time it asked about next to its result, and read with both later. A record time can be shared by more than one commit, and a position cannot. Even then, a value removed on request since the report ran comes back as a removal marker, as [Protected fields and removal on request](/removal) explains. [Positions and pinned reads](/pinned-reads#storing-a-position-with-a-decision) explains the difference and shows the playground's `earlier` action reading at a stored position.

### A second amendment on May 5

Every "paid" read asks what was on file at the moment of a run, so a save recorded later cannot change its answer. Here is the check. On May 5 a revised amendment arrives: the raise took effect on February 20, not March 1. In a fresh store with the same hire, payroll runs and April correction, we correct the fact that covers February 20, which is the $20.00 that the April correction put back with an end on March 1. Then we run `payCheck` again:

<<< @/snippets/guide/backdated-corrections.ts#revised

```text
2020-02-15 paid $20.00 owed $20.00
2020-02-29 paid $20.00 owed $22.00 re-run
2020-03-15 paid $20.00 owed $22.00 re-run
2020-03-31 paid $20.00 owed $22.00 re-run
2020-04-15 paid $20.00 owed $22.00 re-run
```

The "owed" column has changed: February 29 now owes $22.00 and joins the runs to re-run. The "paid" column has not changed at all, because both corrections were recorded after the last pay run. So you can run the same comparison each time a new document arrives, and it always lists the runs that differ from what you know now.

## What is stored after the correction

Back in the first store, with only the April correction, the subject's `history` returns every stored row of the subject, including the one the correction withdrew. Here are the rate rows, sorted by when they were recorded, with the date each one was withdrawn:

<<< @/snippets/guide/backdated-corrections.ts#rows

```text
$20.00 valid 2020-01-06 to open       | recorded 2020-01-06 | withdrawn 2020-04-20
$20.00 valid 2020-01-06 to 2020-03-01 | recorded 2020-04-20 | withdrawn -
$22.00 valid 2020-03-01 to open       | recorded 2020-04-20 | withdrawn -
```

Three rows, and every answer to the four questions comes from them. The first row was on file from January 6 until April 20, so reads with a record time in that stretch use it. The other two have been on file since April 20 and are what reads with no record time use. Nothing was deleted: the first row is still stored, with the date it was withdrawn.

## Mistakes with backdated corrections

The first two mistakes below produce no error. You notice them from what a read returns, which is why it helps to know what each one looks like.

### Withdrawing the old rate without putting it back

The correction has three operations, and the one that is easy to drop is the one that puts $20.00 back with an end date. [Corrections and retirements](/corrections-and-retirements#withdrawing-a-fact-instead-of-retiring-it) showed the same slip on a retirement. In a backdated correction it changes dates the amendment never mentioned. Here is the correction with that operation left out, sent in a fresh store after the same hire and payroll runs, followed by reads of March 10 and February 14:

<<< @/snippets/guide/backdated-corrections.ts#put-back

```text
[ '$22.00' ]
[]
```

March 10 is right. February 14 has no rate at all. A withdrawn fact no longer answers for any valid date it covered, so the $20.00 is gone from January and February too, although the amendment says nothing about them. A payroll re-run for February would now find no rate.

The old rate is still on record at earlier record times. Read February 14 as on file when April's payroll ran:

<<< @/snippets/guide/backdated-corrections.ts#put-back-recover

```text
[ '$20.00' ]
```

That tells you what to put back: $20.00 from January 6 to March 1. Save it, read February 14 and March 10 again, and then read February 14 as on file on April 25, between the mistaken save and the repair:

<<< @/snippets/guide/backdated-corrections.ts#put-back-repair

```text
[ '$20.00' ] [ '$22.00' ]
[]
```

Both dates give the right rate again. The read as on file on April 25 still finds no February rate, because that is what the store held between the two saves, and the repair does not rewrite it. To catch this mistake before payroll does, read the day before the correction's start before and after you save, as we did for February 14 under [March, as on file in April](#march-as-on-file-in-april). The two answers should match.

### A record time that names a day

An auditor asks what was on file for March 10 "as of April 20". The natural move is to pass midnight on April 20 as the record time. Compare it with the last millisecond of April 20 and with the correction's own `instant`:

<<< @/snippets/guide/backdated-corrections.ts#midnight

```text
[ '$20.00' ]
[ '$22.00' ]
[ '$22.00' ]
```

Midnight returns $20.00, because the correction was recorded at 10:30 that morning. A record time is a moment, not a day, and a save recorded later on the same day is not visible at midnight. Decide which one the question means. "By the end of April 20" is `Date.UTC(2020, 3, 21) - 1`. "Including the correction" is the receipt's `instant`, because a read at a record time includes saves recorded at that exact moment, as the third line shows.

### The same amendment processed twice

Documents often reach a system twice: an intake job times out after the save committed and retries, or the same file is uploaded again. Here the correction runs a second time on April 22, with the same command ID. `Effect.flip` turns the refusal into a value, so that we can print it:

<<< @/snippets/guide/backdated-corrections.ts#twice

```text
CommandAlreadyCommittedError
Command rate-amendment-2020-03-01 already committed as _tx/019PIFG5000000000000000002
```

The store refuses the second save with `CommandAlreadyCommittedError` and writes nothing. The error names the save that already applied this command. This refusal means the work is done, so treat it as success and look up the original receipt by its command ID:

<<< @/snippets/guide/backdated-corrections.ts#twice-receipt

```text
position 2 recorded 2020-04-20 10:30
```

That is the original correction from April 20.

The command ID stops the copy only because both copies carry the same one. Change that one thing: send the copy with an ID made up at intake, as a random ID would be, then read March 10 and count the stored rate rows:

<<< @/snippets/guide/backdated-corrections.ts#twice-other-id

```text
committed at position 3 withdrew 1 added 2
[ '$22.00' ]
rate rows stored: 5
```

The copy commits. It looks up the fact that covers March 1, which is now the $22.00 from the first correction, withdraws it and writes $22.00 again, together with a $20.00 fact that starts and ends on March 1 and so covers no date. March 10 still reads $22.00, so no answer changed. But the subject now has five stored rate rows instead of three, and position 3 is a second correction on April 22 that changes nothing. Use an ID that belongs to the document, such as its file name or the ID your intake system gave it, so that every copy of the same document gets the same command ID.

### A Date instead of milliseconds

In the SDK's read basis, which this page uses, `recordedAt` and `validAt` are milliseconds since 1970. Other places accept other forms: the Console and the local API take ISO dates, and an `instant` attribute's handle takes a `Date`. Passing a JavaScript `Date` is an easy slip when the moment came from a parsed string. This read does that, and it is wrapped in `Effect.catch` so that a refused read would print as a value:

<<< @/snippets/guide/backdated-corrections.ts#date

TypeScript reports the `recordedAt` line with `Type 'Date' is not assignable to type 'number'.` The snippet silences that so we can see what happens at runtime:

```text
Error: recordedAt must be a non-negative finite epoch-millisecond instant
```

The read fails instead of guessing, and `Effect.catch` never sees the failure. The check on `recordedAt` throws an ordinary `Error`, which Effect treats as a defect rather than as a `ReadError`, so it ends the program. Convert the date first with `payday.getTime()`, or build it with `Date.UTC` as the helpers on this page do.

## Backdated corrections in the Console

The Console has a tool for this, `correct_past_value`, which reads the subject, builds the withdrawal and the asserts for you and commits them in one call. On the playground we can use it on subject 1's status, which changed from `Review` to `Active` on February 10. Say a document arrives showing that the subject was really approved on February 3.

First look at February 5 as things stand. The Console's `read_subject_at` returns three views of one date: the current value, the value on that date as known now, and the value on that date as on file at an earlier moment, which by default is the same date. The playground is at position 89:

```console
$ api current "$S" | jq -c '{position}'
{"position":89}
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-05T00:00:00Z","attribute":":subject/status"}' \
    | jq -c '{current: [.current[].value], trueThenAsKnownNow: [.trueThenAsKnownNow[].value], believedThen: [.believedThen[].value]}'
{"current":["Active"],"trueThenAsKnownNow":["Review"],"believedThen":["Review"]}
```

Today the subject is `Active`, and February 5 is `Review` both as known now and as on file then, because nothing has corrected it.

This step changes your playground. The other guide pages expect subject 1's history as it was loaded, so make the correction after you have finished them, or restart the playground afterwards with `pnpm playground stop` and `pnpm playground start`, which reloads the original data.

The `tool` function cannot run `correct_past_value`. A tool that changes data runs only from the Console's own page, and curl gets `OriginRequired`, as [Corrections and retirements](/corrections-and-retirements#corrections-and-retirements-in-the-console) showed. So open subject 1 in the Console, click **Change a fact**, choose the status attribute and **Change the value**, set **Valid from** to **a past date (a correction)** with February 3, 2020, enter `Active` and click **Commit**. An agent connected to the Console over MCP can make the same correction by calling the tool with this input:

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "attribute": ":subject/status",
  "value": "Active",
  "validFrom": "2020-02-03T00:00:00Z"
}
```

Subject 1 has one status fact covering February 3, so the tool withdraws it, puts it back ending on February 3, and adds `Active` up to where that fact ended, the same three operations we wrote by hand for the rate. Its reply carries the interval it corrected and two reads of one millisecond after the interval starts, one at the position before the correction and one at the position after it. The `consoleUrl` reopens both reads for the field at those positions and the exact valid instant.

```text
{"correctedFrom":"2020-02-03T00:00:00.000Z","correctedUntil":"2020-02-10T00:00:00.000Z","position":90,"beliefs":{"as recorded before the correction (position 89), value on 2020-02-03T00:00:00.001Z":["Review"],"as recorded after the correction (position 90), value on 2020-02-03T00:00:00.001Z":["Active"]},"consoleUrl":"http://127.0.0.1:4187/entities/acct%2Fdeep-1%2Fpl%3A00000001?recorded=89&validAtMs=1580688000001&tab=time&atMs=1580688000001&believed=89&comparisonPosition=90&asSubject=0&attribute=%3Asubject%2Fstatus"}
```

The correction ends on February 10, where the `Review` fact it replaced ended, so the `Active` fact that starts on February 10 is left alone. Now ask about February 5 again, and this time give the "on file" view the position from before the correction, 89:

```console
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-05T00:00:00Z","attribute":":subject/status","position":89}' \
    | jq -c '{current: [.current[].value], trueThenAsKnownNow: [.trueThenAsKnownNow[].value], believedThen: [.believedThen[].value]}'
```

```text
{"current":["Active"],"trueThenAsKnownNow":["Active"],"believedThen":["Review"]}
```

Compare it with the read before the correction. February 5 as known now has changed to `Active`. February 5 as on file at position 89 is still `Review`, because a read at a position never sees a later save. These are questions 2 and 3 from the payroll example, answered by a real Datomic database.

## Limits in 0.1

These apply to backdated corrections in Triplex 0.1:

- **The SDK has no correction call.** You build the correction yourself with `transact`, as on this page: withdraw the old fact, assert the part of it before the correction if that part is not empty, and assert the new value. A correction that starts on the old fact's own first day has no earlier part, so leave that assert out; writing it anyway stores a fact that covers no date, as the retry example above showed. The Console's `correct_past_value` is the only tool that builds them for you.
- **`correct_past_value` works from the facts that cover `validFrom`.** It withdraws every current value of the attribute that covers that date, keeps the part of each that comes before the date, and adds one new value ending where the first of them ended, so it cannot reach past the next change. Usually exactly one fact covers the date, as on this playground. If the stretch you are correcting crosses into the next fact, write the correction with the SDK, as in [A correction that crosses into the next fact](/corrections-and-retirements#a-correction-that-crosses-into-the-next-fact).
- **`correct_past_value` accepts text or a tagged value on a subject without an entity type.** Use a tag such as `{"type":"integer","value":"12345"}` for a non-text value. The `number` tag holds a binary64 value. Use a scaled integer or exact text for business decimals whose digits must survive the trip. References must name a record in the same account. For a typed record, the published version determines how the Console decodes the value.
- **`correct_past_value` needs a past date with a value on it.** It refuses a `validFrom` that is not before the Console's "now", which on the playground is February 11, 2020, with `InvalidInput`, and a `validFrom` on which the attribute had no value with `NothingToCorrect`.
- **SDK reads take a record time, not a position.** `entity` accepts `validAt` and `recordedAt`. In the SDK, positions appear in query pages. The playground's `earlier` action reads at a position. [Positions and pinned reads](/pinned-reads) covers both.
- **Nothing on this page erases a value.** A correction, a retirement and a withdrawal all leave the old value readable at earlier record times. When a value must be gone for good, such as personal data someone asks you to remove, use [Protected fields and removal on request](/removal).

To see every save behind an answer, with who made it and when, read the subject's journal, described in [Journal and field history](/history).
