---
description: How a fact says when it is true, how the store records when it learned it, and how to read the past along either time or both.
---

# Valid time and record time

Every fact we saved on the last page applied from the moment we saved it. In practice, the date something happens and the date you record it often differ: on Thursday you learn that a subject was approved on Monday, today you already know that a role changes next week, and an auditor asks what your system showed last month, before anyone fixed the data. By the end of this page you will be able to read a subject as of any date, read it as the store had it at any earlier moment, and see why those are two different questions.

Triplex gives every fact two times. Its **valid time** is the stretch of dates when the fact is true in the world, and you set it. Its **record time** is the moment the store committed it, and the store sets it. In an ordinary table you would add an `effective_date` column for the first and an audit table for the second, and keep the two in step yourself. Here both come with every save, and a read of facts can ask about either one, or both.

We start again with an empty in-memory store and subject 1.

## Times in milliseconds

In the SDK and the playground API, a time is a number: milliseconds since January 1, 1970 UTC, the same kind of number that `Date.now()` returns in JavaScript. (The Console's tools also take dates written as text, as you will see at the end of this page, and reads of the journal go by position instead of by time.) The SDK examples on this page use two small helpers to move between calendar days and those numbers:

<<< @/snippets/guide/times.ts#helpers

In the terminal, jq does the same conversions. Turn a date into milliseconds, then turn milliseconds back into a date:

```console
$ jq -n '"2020-01-06T00:00:00Z" | fromdate * 1000'
1578268800000
$ jq -n '1581292800000 / 1000 | todate'
"2020-02-10T00:00:00Z"
```

You will see these two numbers often. `1578268800000` is January 6, 2020 and `1581292800000` is February 10, 2020, the two dates in the status history of the playground's subject 1. Our in-memory examples use the same dates, so you can compare the two as you go.

## Valid time

Say our subject went into review on January 6. We save that fact today, and we say when it became true with `validFrom`. To read the subject as of a date, you pass that date as `validAt`. This helper reads the subject's status values at whatever times we give it:

<<< @/snippets/guide/times.ts#reader

Now save the fact and read the status on two dates:

<<< @/snippets/guide/times.ts#first

```text
[ 'Review' ]
[]
```

On January 20 the status is `Review`. On January 1 there is no status at all, because the fact does not apply until January 6. We saved this years after the date, and the store accepted it: valid time is a statement about the world, so you can record it late, early or on the day.

Now look at the fact itself. Read it back and print its time fields:

<<< @/snippets/guide/times.ts#fields

```text
validFrom 2020-01-06
validTo   null
recorded by this save true
```

`validFrom` is the date we gave. `validTo` is `null` because we gave no end, so the fact applies to every date from January 6 on. And the fact has a third time that we never set: `recordedAt`, which is equal to the `instant` on the save's receipt. That one is the record time.

## Record time

When a save commits, the store stamps every fact in it with the commit's time, taken from the store's own clock. You cannot pass a record time yourself: an assert operation has fields for the value and the valid interval and none for this. That is what makes record time a trustworthy answer to "when did we learn this?", and it is why a read can go back along it, by passing `recordedAt`.

Here is what that gives you. Read January 20 twice, once as recorded by our save, and once as recorded one millisecond before it:

<<< @/snippets/guide/times.ts#late

```text
[ 'Review' ]
[]
```

The first read finds `Review`. The second finds nothing, even though we are asking about January 20 and the fact says it was true on January 20. One millisecond before the save, the fact had not been recorded yet, so a read as of that moment does not see it.

This is the difference from an `effective_date` column. A row you backdate in a table looks, from then on, as if it had always been there, and nothing tells a later reader that on January 20 your system said something else. Here the backdated fact answers for January 20 when anyone asks today, and anyone who asks what the records said before the save gets the true answer: nothing yet.

## Valid intervals

A fact applies from its `validFrom` up to, but not including, its `validTo`. You give a fact an end when it stops being true, usually because another value replaces it.

On February 10 the subject becomes `Active`. From [Saves and receipts](/saves-and-receipts) you know that changing a value takes two halves in one save: withdraw the old fact and add the new one. With valid time there is a third operation, because `Review` really was the status from January 6 to February 10 and we want reads of those dates to keep saying so. The save withdraws the open-ended `Review`, saves `Review` again with an end date, and adds `Active` from that date:

<<< @/snippets/guide/times.ts#second

```text
1 2
```

Two saves, at positions 1 and 2. Now read four times: on January 20, one millisecond before February 10, on February 10 itself, and with no basis at all:

<<< @/snippets/guide/times.ts#valid

```text
[ 'Review' ]
[ 'Review' ]
[ 'Active' ]
[ 'Active' ]
```

The last millisecond of February 9 is still `Review`, and the first millisecond of February 10 is `Active`. That is the rule for every interval: the start is included and the end is not. Because the closed `Review` ends exactly where `Active` starts, no instant from January 6 on has two statuses or none. Before January 6 the subject has no status at all, as the January 1 read showed. The read with no basis uses the current time as its valid time, which is long after February 10, so the open-ended `Active` applies.

This picture shows the subject's status along valid time after the second save:

<svg role="img" viewBox="0 0 720 190" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Two stored status facts along valid time: Review from January 6 up to February 10, then Active from February 10 with no end, and the three dates the example reads</title>
<line x1="60" y1="40" x2="60" y2="135" style="stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:4 3"/>
<line x1="256" y1="40" x2="256" y2="135" style="stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:4 3"/>
<line x1="473" y1="40" x2="473" y2="135" style="stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:4 3"/>
<text x="60" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Jan 1: nothing</text>
<text x="256" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Jan 20: Review</text>
<text x="473" y="30" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Feb 10: Active</text>
<rect x="112" y="60" width="361" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="366" y="85" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Review, Jan 6 to Feb 10</text>
<rect x="473" y="60" width="207" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="576" y="85" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Active, no end</text>
<path d="M680 80 H704 M696 74 L704 80 L696 86" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="40" y1="145" x2="704" y2="145" style="stroke:var(--vp-c-text-2);stroke-width:1"/>
<line x1="60" y1="140" x2="60" y2="150" style="stroke:var(--vp-c-text-2)"/>
<line x1="112" y1="140" x2="112" y2="150" style="stroke:var(--vp-c-text-2)"/>
<line x1="256" y1="140" x2="256" y2="150" style="stroke:var(--vp-c-text-2)"/>
<line x1="473" y1="140" x2="473" y2="150" style="stroke:var(--vp-c-text-2)"/>
<line x1="680" y1="140" x2="680" y2="150" style="stroke:var(--vp-c-text-2)"/>
<text x="60" y="168" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 1</text>
<text x="112" y="168" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 6</text>
<text x="256" y="168" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 20</text>
<text x="473" y="168" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Feb 10</text>
<text x="680" y="168" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Mar 1</text>
</svg>

Each bar is one stored fact, and each dashed line is one of the reads above. A read picks whichever bars cover its date. January 1 falls before both bars, so that read finds nothing, and February 10 falls in `Active` because the `Review` interval stops at February 10 without including it.

This is the first thing a table cannot do. An `UPDATE` would have left `Active` and nothing else, and the question "what was the status on January 20?" would have no answer. Here every date keeps its own answer, and you choose the date when you read.

To see what the third operation is for, leave it out. This example starts from a fresh store with the first save only, then withdraws `Review` and adds `Active` from February 10, the way the last page did, and reads January 20, February 11, and January 20 as recorded by the first save:

<<< @/snippets/guide/valid-time-and-record-time-two-ops.ts#two

```text
[]
[ 'Active' ]
[ 'Review' ]
```

February 11 is `Active`, so at first glance the save looks right. But January 20 now has no status at all, because the only fact that covered it was withdrawn and nothing replaced it for those dates. The store has not lost it: the third read, as recorded by the first save, still finds `Review`. Every read of what you know now, though, says the subject had no status in January, which is wrong. The two-operation save is right when the old value was never true, as with a typo. When the old value was true for part of the past, as here, the save also needs the closed copy.

## Valid time and record time together

Most reads so far used everything the store holds now. But between the first save and the second, the store held only the open-ended `Review`. Ask about February 11 twice, keeping the valid time fixed and moving only the record time, first to save 1 and then to save 2:

<<< @/snippets/guide/times.ts#recorded

```text
[ 'Review' ]
[ 'Active' ]
```

Same subject, same date, two answers, and both are correct. As recorded by save 1, the status on February 11 was `Review`, because nothing said otherwise. As recorded by save 2, it is `Active`.

This is the part that usually surprises newcomers, and it is what the two times are for. If a report ran between the two saves and said the status on February 11 was `Review`, that report was right according to the records at the time, and this read, with the same date and the record time of save 1, gives the same answer. The later save did not change what the earlier read returns. To repeat a report like that, you need both of its times: the date it asked about and the moment of the records it used. For an exact repeat you keep a position in place of the record time, for a reason we come to under [Basis](#basis).

Two dates and two record times make four combinations. This loop reads all four:

<<< @/snippets/guide/times.ts#grid

```text
recorded at save 1, valid on 2020-01-20: [ 'Review' ]
recorded at save 1, valid on 2020-02-11: [ 'Review' ]
recorded at save 2, valid on 2020-01-20: [ 'Review' ]
recorded at save 2, valid on 2020-02-11: [ 'Active' ]
```

Here is the same thing as a picture. Each row is the store as it stood after one save, laid out along valid time, and the four answers are where the dashed lines cross the rows:

<svg role="img" viewBox="0 0 720 225" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The status along valid time as recorded by save 1 and as recorded by save 2, read at January 20 and February 11</title>
<text x="335" y="28" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">valid Jan 20</text>
<text x="525" y="28" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">valid Feb 11</text>
<text x="16" y="83" style="font-size:13px;fill:var(--vp-c-text-1)">Recorded by save 1</text>
<rect x="213" y="60" width="477" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="430" y="83" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Review, no end</text>
<path d="M690 78 H710 M702 72 L710 78 L702 84" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="16" y="147" style="font-size:13px;fill:var(--vp-c-text-1)">Recorded by save 2</text>
<rect x="213" y="124" width="304" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="430" y="147" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Review, to Feb 10</text>
<rect x="517" y="124" width="173" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="610" y="147" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Active, no end</text>
<path d="M690 142 H710 M702 136 L710 142 L702 148" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<line x1="335" y1="38" x2="335" y2="172" style="stroke:var(--vp-c-text-1);stroke-width:1.5;stroke-dasharray:4 3"/>
<line x1="525" y1="38" x2="525" y2="172" style="stroke:var(--vp-c-text-1);stroke-width:1.5;stroke-dasharray:4 3"/>
<circle cx="335" cy="78" r="5" style="fill:var(--vp-c-brand-1)"/>
<circle cx="525" cy="78" r="5" style="fill:var(--vp-c-brand-1)"/>
<circle cx="335" cy="142" r="5" style="fill:var(--vp-c-brand-1)"/>
<circle cx="525" cy="142" r="5" style="fill:var(--vp-c-brand-1)"/>
<text x="16" y="194" style="font-size:13px;fill:var(--vp-c-text-2)">Valid time</text>
<line x1="170" y1="190" x2="712" y2="190" style="stroke:var(--vp-c-text-2);stroke-width:1"/>
<line x1="170" y1="185" x2="170" y2="195" style="stroke:var(--vp-c-text-2)"/>
<line x1="213" y1="185" x2="213" y2="195" style="stroke:var(--vp-c-text-2)"/>
<line x1="335" y1="185" x2="335" y2="195" style="stroke:var(--vp-c-text-2)"/>
<line x1="517" y1="185" x2="517" y2="195" style="stroke:var(--vp-c-text-2)"/>
<line x1="690" y1="185" x2="690" y2="195" style="stroke:var(--vp-c-text-2)"/>
<text x="170" y="213" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 1</text>
<text x="213" y="213" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 6</text>
<text x="335" y="213" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Jan 20</text>
<text x="517" y="213" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Feb 10</text>
<text x="690" y="213" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Mar 1</text>
</svg>

Read across a row to see the status over all dates as one save left it. Read down a dashed line to see how the answer for one date changed as the store learned more. January 20 crosses `Review` in both rows, because nothing the store learned changed January 20. February 11 crosses `Review` in the top row and `Active` in the bottom one.

## Record intervals

You might wonder how the top row can still show `Review` with no end, when save 2 withdrew that fact. On the last page we saw that a withdrawn fact stays stored, marked with the moment it was withdrawn. That mark is the other end of its record time. So every fact has two intervals: a valid interval, from `validFrom` to `validTo`, and a record interval, from the save that added it to the save that withdrew it, if any.

`history` returns every fact the subject has had, withdrawn or not. This loop prints the status facts with both intervals, naming each record time after the save it came from:

<<< @/snippets/guide/times.ts#intervals

```text
Review  valid 2020-01-06 to no end     | recorded by save 1, withdrawn by save 2
Review  valid 2020-01-06 to 2020-02-10 | recorded by save 2, not withdrawn
Active  valid 2020-02-10 to no end     | recorded by save 2, not withdrawn
```

Three facts, not two. The first is the open-ended `Review` from save 1, and its record interval stops at save 2. That is why it is the bar in the diagram's top row and is missing from the bottom row. The other two are the ones save 2 added, and they make up the bottom row. Here is the whole rule for which facts a read sees: a fact counts when its valid interval contains `validAt` and its record interval contains `recordedAt`. Both intervals include their start and exclude their end, the same rule on both axes.

With the rule and this listing you can work out any read on this page before running it. February 11 as recorded by save 1: only the first fact was recorded by then and not yet withdrawn, and its valid interval has no end, so the answer is `Review`. The same date as recorded by save 2: the first fact is withdrawn at save 2, and of the other two only `Active` covers February 11.

Try one more prediction. Leave out `validAt` and pass only `recordedAt`, so the read asks about the current date as each save left the records:

<<< @/snippets/guide/times.ts#today

```text
[ 'Review' ]
[ 'Active' ]
```

As save 1 left the records, the subject is still in review today, because nothing had ended that `Review` yet. As save 2 left them, it is `Active`. Notice which date these reads ask about: today, whenever you run them, because `validAt` defaults to the current time. To ask what your system showed on the morning before the second save about that same morning, pass that morning as both `recordedAt` and `validAt`.

The table below sets the two intervals side by side. Look at the second column: you set one of them, and the store sets the other.

| Interval        | Set by                                        | Starts at                    | Ends at                              | A read picks a point with |
| --------------- | --------------------------------------------- | ---------------------------- | ------------------------------------ | ------------------------- |
| Valid interval  | You, with `validFrom` and `validTo` on a save | `validFrom`                  | `validTo`, or no end                 | `validAt`                 |
| Record interval | The store, from the time of each commit       | The save that added the fact | The save that withdrew it, or no end | `recordedAt`              |

## Basis

The pair of times a read uses is called its **basis**. In the SDK it is the object you pass as the second argument to `store.entity`, as our `status` helper does, and you can leave out either field or the whole object. This table shows the question each one answers and what a read uses when you leave it out:

| Basis field  | The question it answers            | If you leave it out        |
| ------------ | ---------------------------------- | -------------------------- |
| `validAt`    | What was true on this date         | The current time           |
| `recordedAt` | What the store held at this moment | Everything recorded so far |

You might wonder what happens when two saves land in the same millisecond. Record times can tie, so every commit also gets a position, and positions never tie. When a read has to be exact, as when you reproduce a report, you keep the position and read by it instead of by the record time, and you keep the valid time the report used beside it, because without one the read uses the current time. A read at the same position and the same valid time returns the same facts later, with one exception: a protected value removed on request reads as a marker at every position. [Positions and pinned reads](/pinned-reads) covers that, and the playground examples below already read by position.

## Facts that start in the future

Valid time can point forward as well. Say the subject's role is `Crew` today and becomes `Lead` a week from now. We save both facts now, `Crew` ending next week and `Lead` starting then, and read the role today and next week:

<<< @/snippets/guide/times.ts#scheduled

```text
[ 'Crew' ]
[ 'Lead' ]
```

Today's read returns `Crew`. The read at next week returns `Lead`, and we ran it today. Nothing has to run when the date arrives: no scheduled job and no second save. Reads with no basis start returning `Lead` because the current time has moved into its interval. Until then, any read can already ask what next week looks like, which is how a screen can show "becomes Lead on" a date without a separate table of pending changes.

Plans change. Say the promotion is called off before next week. The save that cancels it withdraws both planned facts by the IDs on the planning save's receipt, and saves `Crew` again with no end. Then we read next week twice, once now and once as recorded by the planning save:

<<< @/snippets/guide/times.ts#cancel

```text
{ position: 5, retracted: 2 }
[ 'Crew' ]
[ 'Lead' ]
```

Next week now reads `Crew`. The last read still finds `Lead`, because as the planning save left the records, the promotion was on. So the store keeps both that a promotion was planned and that it was called off, each with the moment it was recorded. With a table of pending changes, cancelling usually means deleting the row, and then neither is on record.

## Mistakes with valid time

None of the three mistakes below produces an error, so you have to recognise them from what the reads return.

### Leaving out validFrom

If you leave out `validFrom`, the fact applies from the moment of the save. In the in-memory store that is exactly the save's record time. On Datomic the default is taken when the save is prepared, and the record time is assigned when it commits, so the two can differ; set `validFrom` yourself whenever the date matters. Save a note without it, and read it with no basis and as of February 11, 2020:

<<< @/snippets/guide/times.ts#default

```text
1
0
```

With no basis the note is there. On February 11, 2020 it is not, because it only became valid when we saved it, years later. When a value is missing from a read of a past date, check whether the save gave it a `validFrom`.

### Seconds instead of milliseconds

Many systems count time in seconds. Pass a value in seconds where Triplex expects milliseconds, and you are asking about a date in January 1970:

<<< @/snippets/guide/times.ts#seconds

```text
[]
1970-01-19
```

The read is a valid request, so nothing refuses it, and it finds no status because nothing applied in January 1970. If every read of the past comes back empty, count the digits: a date in this century has 13 digits in milliseconds and 10 in seconds.

### An interval that ends before it starts

Swap `validFrom` and `validTo` by accident, and the save still commits. Here a fact runs from March 1 to February 1:

<<< @/snippets/guide/times.ts#backwards

```text
saved at position 6
visible on February 15: 0
visible on March 15:    0
rows in history:        1
```

Nothing refused the in-memory save: it got position 6, and the fact is in the subject's history. But no date is on or after March 1 and also before February 1, so no read of a date will ever return it. It also causes trouble later: the SDK's reader for the Datomic change feed refuses an interval whose `validTo` is not after its `validFrom`, so a program that follows the feed would fail at a save like this one. Check that `validTo` is later than `validFrom` before you save.

## Valid time in the playground

The playground's invented data all lies in early 2020. So that "now" falls inside that data, the playground fixes its current valid time to February 11, 2020. The `current` action tells you which valid time it read at:

```console
$ api current "$S" | jq -c '{position, validAt}'
{"position":89,"validAt":1581379200000}
$ jq -n '1581379200000 / 1000 | todate'
"2020-02-11T00:00:00Z"
```

So when the guide says "current" for the playground, it means February 11, 2020, as recorded at the latest position. The Console's tools use the same date for now.

To read any other date, use the `earlier` action. It takes a `validAt` in milliseconds, as a whole number of 0 or more, and a `position` for the record time. Here is subject 1 on six dates, a week apart, all at the latest position, 89. The jq filter prints the date, the status and the note for each:

```console
$ for v in 1578268800000 1578873600000 1579478400000 1580083200000 1580688000000 1581292800000; do
    api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":'$v'}' \
      | jq -c '{date: (.validAt / 1000 | todate[0:10]), status: (.records[] | select(.attribute == ":subject/status") | .value), note: (.records[] | select(.attribute == ":subject/note") | .value)}'
  done
{"date":"2020-01-06","status":"Review","note":"Log-0sbyl5n"}
{"date":"2020-01-13","status":"Review","note":"Log-0puutzr"}
{"date":"2020-01-20","status":"Review","note":"Log-1c887zf"}
{"date":"2020-01-27","status":"Review","note":"Log-0p52gdn"}
{"date":"2020-02-03","status":"Review","note":"Log-1ho9wmp"}
{"date":"2020-02-10","status":"Active","note":"Log-11a2vw8"}
```

The note changed every week, and the status changed once. Each fact carries its own interval, so a field that changes weekly can sit next to one that changed once, and a read on any date gets the right value of each. Here are the stored intervals behind the last line, from the `current` read:

```console
$ api current "$S" \
    | jq -c '.records[] | select(.attribute == ":subject/status" or .attribute == ":subject/note") | {attribute, value, validFrom, validTo}'
{"attribute":":subject/note","value":"Log-11a2vw8","validFrom":1581292800000,"validTo":null}
{"attribute":":subject/status","value":"Active","validFrom":1581292800000,"validTo":null}
```

Both start on February 10 and have no end, the same as `Active` in our own example.

The seconds mistake from the SDK examples happens through the API too: the value is accepted and finds nothing. A date string, which the SDK's types would not let you pass, is refused:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1581379200}' \
    | jq -c '{validAt, records: (.records | length)}'
{"validAt":1581379200,"records":0}
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":"2020-02-11"}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.validAt"}
```

Zero records for the whole subject is how you spot the first mistake: on a date in 1970 not even the subject's name applied. The second request is refused with HTTP status 400, because `validAt` has to be a whole number of milliseconds, 0 or more. Convert the date with jq first, as in [Times in milliseconds](#times-in-milliseconds). In the SDK, check a time before you pass it: a negative or non-finite `validAt` or `recordedAt` is not an error you can catch like the others, it ends the read with a defect.

## Record time in the playground

The playground's data was loaded week by week, and the weekly edits to subject 1 were recorded on the date each change became true. (The playground's other saves have record times of their own; the last seed save, at position 89, has the real time the playground started.) The subject's journal shows the position of each save that touched subject 1 and the date it was recorded:

```console
$ api history "$S" | jq -c '.records[] | {position, recorded: (.instant / 1000 | todate[0:10])}'
{"position":85,"recorded":"2020-02-10"}
{"position":76,"recorded":"2020-02-03"}
{"position":69,"recorded":"2020-01-27"}
{"position":60,"recorded":"2020-01-20"}
{"position":53,"recorded":"2020-01-13"}
{"position":6,"recorded":"2020-01-06"}
```

Six saves, newest first. The positions in between belong to saves that did not touch subject 1.

You might wonder how these saves have record times in 2020, when the store takes record time from its own clock. The playground's database was set up for importing history, which is the one kind of database where a save's record time comes from the data being imported. That is how the playground can replay January and February 2020 with the record times they would have had. A database your application saves to takes every record time from the store's clock.

Each journal entry lists the operations its save made, and each operation carries both intervals of its fact. Here are the status operations in save 85, with the times turned into dates:

```console
$ api history "$S" \
    | jq -c 'def day: if . then . / 1000 | todate[0:10] else null end;
        .records[] | select(.position == 85) | .changes[] | select(.attribute == ":subject/status")
        | {op, value: .value.value, valid: [(.validFrom | day), (.validTo | day)], recorded: [(.recordedAt | day), (.retractedAt | day)]}'
{"op":"retract","value":"Review","valid":["2020-01-06",null],"recorded":["2020-01-06","2020-02-10"]}
{"op":"assert","value":"Review","valid":["2020-01-06","2020-02-10"],"recorded":["2020-02-10",null]}
{"op":"assert","value":"Active","valid":["2020-02-10",null],"recorded":["2020-02-10",null]}
```

These are the same three facts as in our own listing under [Record intervals](#record-intervals), with dates where we had save numbers: save 85 withdrew the open-ended `Review`, saved it again ending on February 10, and added `Active` from that date. [Journal and field history](/history) goes through the rest of a journal entry.

Now ask the playground our February 11 question. At the latest position, the status on February 11 is `Active`:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1581379200000}' \
    | jq -c '.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}'
{"value":"Active","validFrom":1581292800000,"validTo":null,"recordedPosition":85}
```

Keep February 11 and go back to position 76, the save recorded on February 3, before save 85:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
    | jq -c '.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}'
{"value":"Review","validFrom":1578268800000,"validTo":null,"recordedPosition":6}
```

`Review`, and this time it is the original open-ended fact from save 6. At position 76 nobody had recorded `Active` yet, so as far as the records went, `Review` had no end. These two reads are the bottom and top rows of the second diagram, on real data.

The `earlier` reply also lists how the view you asked for differs from the current one, in `diff`:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
    | jq -c '.diff[]'
{"entityId":"acct/deep-1/pl:00000001","attribute":":subject/note","earlier":"Log-1ho9wmp","current":"Log-11a2vw8"}
{"entityId":"acct/deep-1/pl:00000001","attribute":":subject/status","earlier":"Review","current":"Active"}
```

The current view is also February 11, so both sides of `diff` ask about the same date and every difference comes from record time. They are the two fields that save 85 changed.

## Both times in one Console tool

The Console's `read_subject_at` tool puts three views side by side: the current value, the value on a date you name as known now, and the value on that date as the store had it at an earlier moment. We call Console tools with the `tool` function from the first page. Ask about February 11, as the store had it on February 5:

```console
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","attribute":":subject/status","recordedAt":"2020-02-05T00:00:00Z"}' \
    | jq -c '{at, believedAsRecordedAt, differences}'
{"at":"2020-02-11T00:00:00.000Z","believedAsRecordedAt":"2020-02-05T00:00:00.000Z","differences":[{"fact":"pl:00000001 :subject/status","current":["Active"],"trueThenAsKnownNow":["Active"],"believedThen":["Review"]}]}
```

The tool takes `at` and `recordedAt` as text: an ISO date as here, or milliseconds written as a string such as `"1581379200000"`. A bare number is refused. `current` is the value now, which in the playground means February 11, 2020, whatever date you pass as `at`. `trueThenAsKnownNow` is February 11 using everything recorded so far. `believedThen` is February 11 as the store had it on February 5, when `Review` was the last status recorded. `differences` lists only the facts where the views disagree, and we limited it to the status with `attribute`. Passing `attribute` also adds the three views in full to the reply; without it you get only counts and `differences`.

Leave out `recordedAt`, and the tool uses the same moment as `at`. That asks what the records said on February 11 about February 11:

```console
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","attribute":":subject/status"}' \
    | jq -c '{at, believedAsRecordedAt, differences}'
{"at":"2020-02-11T00:00:00.000Z","believedAsRecordedAt":"2020-02-11T00:00:00.000Z","differences":[]}
```

No differences. Save 85 was recorded on February 10, so by February 11 the records already said `Active`, and nothing has been corrected since. Once a value for a past date is corrected, this default read is the one that shows the gap between what was recorded at the time and what you know now.

The tool takes the earlier moment as a record time or as a position, but not both. Send both and it refuses:

```console
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","position":76,"recordedAt":"2020-02-05T00:00:00Z"}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Give recordedAt or position, not both"}
```

So far every save recorded something new. Sometimes what you learn is that a value you already had was wrong for some past dates. The next page, [Corrections and retirements](/corrections-and-retirements), fixes the past with the same three-operation save we used here, and uses record time to prove what you had on record before the fix.
