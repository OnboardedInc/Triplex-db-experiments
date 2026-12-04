---
description: What a position is, how to read a subject at one, why the answer at a position stays the same, and how to keep a position with a decision.
---

# Positions and pinned reads

By the end of this page you will be able to read any subject exactly as it stood after any earlier save, and you will know why that answer stays the same. In an ordinary table, last month's value is gone once someone overwrites it, unless somebody thought to copy it somewhere first. In Triplex you keep one number from the reply, its position, together with the date you asked about, and those two values are enough to get the same answer back months later from a database that has kept changing in the meantime.

## Positions

Every commit gets the next number in one sequence that covers the whole database. That number is the commit's **position**. You have seen it in every reply since the first page. Here it is on its own:

```console
$ api current "$S" | jq '.position'
89
```

On a freshly started playground the answer is 89. The latest position is called the **head**, and the `position` in a reply tells you which state of the database the reply was read from. `current` always reads at the head, so it reports 89.

Facts carry positions too. Each fact records the position of the commit that stored it:

```console
$ api current "$S" | jq -c '.records[] | select(.attribute == ":subject/status") | {value, recordedPosition}'
{"value":"Active","recordedPosition":85}
```

So the status `Active` was stored by commit 85. The journal from [Journal and field history](/history) lists every commit that changed subject 1, and this time we only want their positions:

```console
$ api history "$S" | jq -c '[.records[].position]'
[85,76,69,60,53,6]
```

Six commits out of 89. The other 83 changed other subjects, other accounts and the playground's own setup records, and all of them took their numbers from the same sequence. That is why subject 1's positions have gaps. You can still read subject 1 at a position inside one of those gaps. A position is a state of the whole database, not a version of one subject, so any position works for any subject, as the next section shows.

## Reading at a position

A **pinned read** is a read at a position you choose. It includes every commit up to and including that position, and nothing after it. The Console tool `read_subject` takes the position inside `basis`. For comparison, first read the status without a basis:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
    | jq -c '{position, facts: [.facts[] | {value, validFrom: .validFrom[0:10]}]}'
{"position":89,"facts":[{"value":"Active","validFrom":"2020-02-10"}]}
```

`Active`, read at the head. Now pin the same read to position 76, the last commit on subject 1 before its status changed:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76}}' \
    | jq -c '{position, basis, facts: [.facts[] | {value, validFrom: .validFrom[0:10]}]}'
{"position":76,"basis":"recorded at position 76, valid now","facts":[{"value":"Review","validFrom":"2020-01-06"}]}
```

`Review`, which is what the store held at position 76. The `basis` line repeats the position back to you and says the valid time was "now", which in the playground means February 11, 2020. Nobody kept a copy of the old status for this. The store still had it, and the position was all we needed to reach it.

To find exactly where the answer switches, read at 84 and then at 85:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":84}}' \
    | jq -c '{position, facts: [.facts[].value]}'
{"position":84,"facts":["Review"]}
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":85}}' \
    | jq -c '{position, facts: [.facts[].value]}'
{"position":85,"facts":["Active"]}
```

Commit 85 is the one that stored `Active`, and a read at 85 includes it. So "at position 85" means "after commit 85 and before commit 86". Position 84 did not change subject 1 at all, and that made no difference to the read.

This gives you a quick way to see what a field held immediately before its last change. Take the `recordedPosition` of the current fact, which was 85 for the status in the first section, and read one position earlier. You do not need to look through the journal to find the commit before it.

Go back far enough and the subject is not there. It was created by commit 6, so ask for position 5:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":5}}' \
    | jq -c '{position, facts}'
{"position":5,"facts":[]}
```

An empty list, not an error. At position 5 the subject had not been saved yet, so there was nothing to return. Be careful with this when you debug: an ID that was never saved gives exactly the same answer, at any position. Subject 99 does not exist in `deep-1`:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000099","attribute":":subject/status"}' \
    | jq -c '{position, facts}'
{"position":89,"facts":[]}
```

So when a pinned read comes back empty, check the ID with a read at the head before you conclude that the subject did not exist yet.

Here is everything we read in this section on one line. The marks are the six commits that changed subject 1, and the band underneath shows what a pinned read of the status returns for each range of positions:

<svg role="img" viewBox="0 0 730 200" style="max-width:100%;height:auto" font-family="inherit" font-size="13" xmlns="http://www.w3.org/2000/svg">
<title>Subject 1's commits on the position line from 1 to 89, and the status a pinned read returns: no facts at positions 1 to 5, Review from 6 to 84, Active from 85 to 89.</title>
<g style="fill:var(--vp-c-text-2)" text-anchor="middle">
<text x="30" y="46">1</text>
<text x="180" y="46">6</text>
<text x="406" y="46">53</text>
<text x="440" y="46">60</text>
<text x="483" y="46">69</text>
<text x="517" y="46">76</text>
<text x="560" y="46">85</text>
<text x="700" y="46">89</text>
</g>
<line x1="30" y1="62" x2="700" y2="62" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="700" y1="53" x2="700" y2="71" style="stroke:var(--vp-c-text-1);stroke-width:2"/>
<g style="fill:var(--vp-c-brand-1)">
<circle cx="180" cy="62" r="6"/>
<circle cx="406" cy="62" r="6"/>
<circle cx="440" cy="62" r="6"/>
<circle cx="483" cy="62" r="6"/>
<circle cx="517" cy="62" r="6"/>
<circle cx="560" cy="62" r="6"/>
</g>
<path d="M406 76 V80 H517 V76" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1"/>
<g style="fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="180" y="96">created</text>
<text x="461" y="96">note changed</text>
<text x="560" y="114">status changed</text>
<text x="700" y="96" text-anchor="end">head</text>
</g>
<text x="30" y="142" style="fill:var(--vp-c-text-2)">What a pinned read of the status returns</text>
<rect x="30" y="152" width="150" height="34" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<rect x="180" y="152" width="380" height="34" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<rect x="560" y="152" width="140" height="34" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<g style="fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="105" y="174">1 to 5: no facts</text>
<text x="370" y="174">6 to 84: Review</text>
<text x="630" y="174">85 to 89: Active</text>
</g>
</svg>

The band changes only where a commit changed the status. The note edits at 53 to 76 left it alone, and so did every commit on other subjects. The diagram is not to scale: positions 1 to 6 are drawn wider so their label fits.

A pinned read still has a valid time, and it is separate from the position. Keep the head, position 89, and ask about January 20 instead of the playground's "now":

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":89,"validAt":"2020-01-20"}}' \
    | jq -c '{position, basis, facts: [.facts[].value]}'
{"position":89,"basis":"recorded at position 89, valid 2020-01-20T00:00:00.000Z","facts":["Review"]}
```

`Review`, because on January 20 the subject was still in review, according to everything recorded up to position 89. The position chooses which commits to read, and the valid time chooses which date to ask about. [Valid time and record time](/valid-time-and-record-time) goes through the combinations of the two.

You might wonder whether a pinned read is any different from asking today's records about an old date. For February 3 both give the same value, `Review`. The rows behind that value are not the same, though. Here is the status row at position 76, and then the row the head returns for the same date:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '.facts[] | {value, validTo, id}'
{"value":"Review","validTo":null,"id":"01M8Z58CW45XEYDHRTQXCR6RDW"}
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"validAt":"2020-02-03"}}' \
    | jq -c '.facts[] | {value, validTo, id}'
{"value":"Review","validTo":"2020-02-10T00:00:00.000Z","id":"01M8Z58HNNPM9RATE7YG87K0Z7"}
```

At position 76 the `Review` row had no end, because nobody knew yet when the review would finish. Today's row ends on February 10, and it has a different `id`, so it is a different stored row. Commit 85 made that change. Pick its changes to subject 1's status out of the change feed:

```console
$ tool change_feed '{"after":84,"limit":1}' \
    | jq -c '.transactions[].changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, value, validFrom: .validFrom[0:10], validTo}'
{"op":"retract","value":"Review","validFrom":"2020-01-06","validTo":null}
{"op":"assert","value":"Review","validFrom":"2020-01-06","validTo":"2020-02-10T00:00:00.000Z"}
{"op":"assert","value":"Active","validFrom":"2020-02-10","validTo":null}
```

The commit withdrew the open-ended `Review` row, saved a copy of it that ends on February 10, and saved `Active` from February 10, the way [Valid intervals](/valid-time-and-record-time#valid-intervals) described. So a pinned read gives you the rows exactly as they were stored at that position, while a read by date gives you today's rows. Here they agree on the value. They disagree once someone corrects the past: a correction is a later commit, so it changes what today's records say about the old date, and a read at a position before the correction still returns what was on record. [Corrections and retirements](/corrections-and-retirements#what-you-had-on-record-before-the-correction) shows that case.

## Reading many subjects at one position

So far we have read one subject at a time. Because a position fixes the whole database, any number of subjects read at the same position describe the same moment. The Console's `query` tool reads up to 16 subjects of one account at one position. Ask for the statuses of subjects 1 to 4, at position 84 and then at 85:

```console
$ for p in 84 85; do
    tool query '{"query":{"find":["?s","?status"],"where":[["?s",":subject/status","?status"]],"orderBy":[{"variable":"?s","direction":"asc"}]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4]}},"basis":{"position":'$p'}}' \
      | jq -c '{position, statuses: [.bindings[]["?status"]]}'
  done
{"position":84,"statuses":["Review","Active","Active","Review"]}
{"position":85,"statuses":["Active","Review","Review","Active"]}
```

All four statuses changed between the two reads, because commit 85 changed every subject in `deep-1` in one save. There is no position at which two of them have changed and two have not, because a position always falls between two commits, never inside one. Compare that with running four `SELECT` statements against a busy table, where a save can land between the second and the third and your report describes two different moments. Here, if you read every subject in a report at one position, the report describes one moment.

Leave out the basis and the tool still reads at one position, the head, and tells you which one it used:

```console
$ tool query '{"query":{"find":["?s","?status"],"where":[["?s",":subject/status","?status"]],"orderBy":[{"variable":"?s","direction":"asc"}]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4]}}}' \
    | jq -c '{position, basis, statuses: [.bindings[]["?status"]]}'
{"position":89,"basis":"recorded latest, valid now","statuses":["Active","Review","Review","Active"]}
```

The same statuses as at 85, because nothing after 85 changed them. The reply's `position` is 89, and the `basis` says "recorded latest" here, where a pinned read said "recorded at position 85". To run this report again later and get the same rows, you need that position and the valid time the read used, and this reply names the valid time only as "valid now". So for a report you will want to repeat, choose both yourself, pass them as `basis.position` and `basis.validAt`, and keep what you passed.

A report usually covers more than four subjects, and the tool has a limit. Account `wide-2` has 160 subjects, so ask it for 16 of them and then for 17:

```console
$ tool query '{"query":{"find":["?s","?status"],"where":[["?s",":subject/status","?status"]]},"from":{"subjects":{"account":"wide-2","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]}},"basis":{"position":85}}' \
    | jq -c '.error // {position, rows: (.bindings | length)}'
{"position":85,"rows":16}
$ tool query '{"query":{"find":["?s","?status"],"where":[["?s",":subject/status","?status"]]},"from":{"subjects":{"account":"wide-2","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17]}},"basis":{"position":85}}' \
    | jq -c '.error // {position, rows: (.bindings | length)}'
{"code":"QueryRefused","message":"One request reads at most 16 subjects at one position."}
```

Subject 17 exists, so the refusal is about the count alone. The fix is to split the subjects into several requests and send the same `basis.position` with each one. Because the position fixes the whole database, the requests still describe one moment, even if saves arrive between them. That is the property the four `SELECT` statements did not have. If what you need is an answer about every subject in an account, such as "which subjects are in `Review`", ask it as a question instead: questions take the same `basis.position`, are not limited to 16 subjects, and come in [Questions across subjects](/questions).

## Positions and record times

If you have built audit features before, you may expect to do all of this with a timestamp: keep an `updated_at` column and later ask for the data as of that time. Triplex does record a time for every commit, its record time, and the Console can read by it with `basis.recordedAt`. But a record time is a clock reading, and more than one commit can carry the same one. The playground has commits like that. Group its commits by record time and keep the times that more than one commit shares:

```console
$ tool change_feed '{"after":0,"limit":100}' \
    | jq -c '[.transactions[].recordedAt] | group_by(.) | map(select(length > 1) | {recordedAt: .[0], commits: length})'
[{"recordedAt":"2020-01-06T00:00:00.000Z","commits":46},{"recordedAt":"2020-02-10T00:00:00.000Z","commits":4}]
```

The playground wrote its starting data with record times in early 2020, and 46 commits share January 6 to the millisecond. Four more share February 10. Look at the first two of those four:

```console
$ tool change_feed '{"after":84,"limit":2}' \
    | jq -c '.transactions[] | {position, recordedAt, accounts: ([.changes[].entity | split("/")[1]] | unique)}'
{"position":85,"recordedAt":"2020-02-10T00:00:00.000Z","accounts":["deep-1"]}
{"position":86,"recordedAt":"2020-02-10T00:00:00.000Z","accounts":["wide-2"]}
```

Commit 85 changed account `deep-1`: that is our subject 1 becoming `Active`. Commit 86 changed account `wide-2`, including that account's own subject 1. Read `wide-2`'s subject 1 at position 85, and then at the record time of commit 85:

```console
$ tool read_subject '{"root":"acct/wide-2/pl:00000001","attribute":":subject/status","basis":{"position":85}}' \
    | jq -c '{basis, facts: [.facts[].value]}'
{"basis":"recorded at position 85, valid now","facts":["Review"]}
$ tool read_subject '{"root":"acct/wide-2/pl:00000001","attribute":":subject/status","basis":{"recordedAt":"2020-02-10T00:00:00Z"}}' \
    | jq -c '{basis, facts: [.facts[].value]}'
{"basis":"recorded at 2020-02-10T00:00:00.000Z, valid now","facts":["Active"]}
```

Two different answers. The position stops after commit 85. The record time cannot stop there: commit 86 has the same record time, so the read takes it as well. Move the record time back by one millisecond and it is too early for our own subject:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"recordedAt":"2020-02-09T23:59:59.999Z"}}' \
    | jq -c '{basis, facts: [.facts[].value]}'
{"basis":"recorded at 2020-02-09T23:59:59.999Z, valid now","facts":["Review"]}
```

This diagram shows the same thing. A read by record time includes all four commits of February 10 or none of them, and only a position can stop between them:

<svg role="img" viewBox="0 0 760 210" style="max-width:100%;height:auto" font-family="inherit" font-size="13" xmlns="http://www.w3.org/2000/svg">
<title>Record times February 8, 9 and 10, 2020. Positions 83 and 84 each have their own record time; positions 85, 86, 87 and 88 all share February 10. A read at position 85 stops after commit 85; a read by record time takes all four commits.</title>
<text x="20" y="24" style="fill:var(--vp-c-text-2)">Record time</text>
<g style="fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="150" y="44">Feb 8, 2020</text>
<text x="300" y="44">Feb 9, 2020</text>
<text x="480" y="44">Feb 10, 2020</text>
</g>
<line x1="60" y1="58" x2="600" y2="58" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<g style="stroke:var(--vp-c-text-2);stroke-width:1.5">
<line x1="150" y1="52" x2="150" y2="64"/>
<line x1="300" y1="52" x2="300" y2="64"/>
<line x1="480" y1="52" x2="480" y2="64"/>
</g>
<g style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)">
<rect x="85" y="74" width="130" height="26"/>
<rect x="235" y="74" width="130" height="26"/>
<rect x="415" y="106" width="130" height="26"/>
<rect x="415" y="138" width="130" height="26"/>
<rect x="415" y="170" width="130" height="26"/>
</g>
<rect x="415" y="74" width="130" height="26" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
<g style="fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="150" y="92">position 83</text>
<text x="300" y="92">position 84</text>
<text x="480" y="92">position 85</text>
<text x="480" y="124">position 86</text>
<text x="480" y="156">position 87</text>
<text x="480" y="188">position 88</text>
</g>
<line x1="545" y1="87" x2="565" y2="87" style="stroke:var(--vp-c-brand-1);stroke-width:2"/>
<text x="572" y="84" style="fill:var(--vp-c-text-1)">a read at position 85</text>
<text x="572" y="101" style="fill:var(--vp-c-text-1)">stops after this commit</text>
<path d="M403 74 H397 V196 H403" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<g style="fill:var(--vp-c-text-1)" text-anchor="end">
<text x="390" y="150">a read by record time</text>
<text x="390" y="167">takes all four commits</text>
</g>
</svg>

So the state "subject 1 of `deep-1` is `Active` and subject 1 of `wide-2` is still `Review`" really existed, at position 85, but no record time names it. Two commits never share a position, so a position always names exactly one state. Record time is the right tool when someone asks "what did we have on file last Tuesday". A position is the right tool when a program has to reproduce an answer exactly.

## Storing a position with a decision

Here is what positions give you in an application. To repeat a read, you need two values: the position it was read at and the valid time it asked about. The playground's `current` returns both:

```console
$ api current "$S" | jq -c '{position, validAt}'
{"position":89,"validAt":1581379200000}
```

Not every reply gives you both. A Console tool read with no basis reports its position but describes its valid time only as "valid now", and a `read_subject` read by `recordedAt` reports the latest position, not the cut its facts came from. When a reply does not give you both values, pass an explicit position and valid time in the read and keep the ones you passed.

Store those two next to whatever your application decided from the read. To repeat the read later, send them to the playground's `earlier` action. It reads the subject at the `position` and `validAt` you give it, with `validAt` in milliseconds, and compares the result with the current values in the same reply:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1581379200000}' \
    | jq -c '{position, validAt, currentPosition, status: [.records[] | select(.attribute == ":subject/status") | .value], diff}'
{"position":89,"validAt":1581379200000,"currentPosition":89,"status":["Active"],"diff":[]}
```

The same `Active` as `current` gave, and an empty `diff`, because nothing has committed since. The pair reproduces the read. It becomes useful once the subject has changed, so take a decision from further back.

Say that on February 3, 2020, your application read subject 1, saw `Review`, and held back the subject's start date. Along with the decision it stored the two values from that read: position 76, and the valid time February 3, which is 1580688000000 in milliseconds.

The status has changed since. When someone later asks why the start date was held, send the stored pair to `earlier`:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '{position, validAt, currentPosition, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
{"position":76,"validAt":1580688000000,"currentPosition":89,"status":["Review"]}
```

That is the `Review` the decision was based on, while `currentPosition` shows the head has moved on to 89. The reply's `diff` lists the fields whose value at your position and valid time differs from its value at the head on the playground's present date. It compares one value per record and field, so for a field that holds several values on one record, compare the full `records` lists of two reads instead:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '.diff[]'
{"entityId":"acct/deep-1/pl:00000001","attribute":":subject/note","earlier":"Log-1ho9wmp","current":"Log-11a2vw8"}
{"entityId":"acct/deep-1/pl:00000001","attribute":":subject/status","earlier":"Review","current":"Active"}
```

Two fields changed since the decision: the note and the status. You get "what did we see" and "what is different now" without a snapshot table, an audit copy or anything written at decision time except those two numbers. Keep both: we saw earlier that the same position gives a different status for a different date. A later correction to subject 1's past would not change the read at 76 either, for the reason we saw in [Reading at a position](#reading-at-a-position): the correction is a later commit.

You can rely on that answer staying the same. A later commit always gets a higher position, and nothing can be added at or below a position that already exists. When the read gateway answers a read at position 76, it answers for exactly that commit: it uses Datomic's view of the database as of the commit at 76, or, when it has checked that a record has not changed since then, that record's current rows, which are the same. An ordinary later commit cannot change that answer, so the read at 76 with the same valid time returns `Review` today, next month and next year. The playground is shared, so we do not save to it here, but [Pinned query pages in the SDK](#pinned-query-pages-in-the-sdk) below proves the claim with saves in between, on a store of our own.

There is one exception, and it is deliberate. After a [removal on request](/removal), a read at an earlier position returns a marker in place of the removed value. That is the point of a removal: no read, at any position, can bring the value back.

The same position is also what a save can check against. The playground's `save` action takes the position of your last read as `expectedPosition` and refuses with `StaleSave` if the subject changed after it, as you saw in [Saves and receipts](/saves-and-receipts). The Feature guide [Reproducing a past read](/reproducing-a-past-read) follows one decision like this from start to finish, including how to keep the position in application code.

The mistake to expect with `earlier` is leaving out `validAt`. Ask for the head, position 89, expecting today's status:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
{"position":89,"validAt":1578268800000,"status":["Review"]}
```

`Review`, not `Active`, and no error. The reply tells you why: `validAt` is 1578268800000, which is January 6, 2020. `earlier` was built to show the playground's early state, so it has its own defaults for both fields, and the `accounts` action lists them:

```console
$ api accounts '{}' | jq -c '{earlyPosition, earlyAt, currentAt}'
{"earlyPosition":46,"earlyAt":1578268800000,"currentAt":1581379200000}
```

`earlyPosition` is the default position and `earlyAt` the default valid time. To ask about the playground's present, send `currentAt` as `validAt`. The Console's `read_subject` defaults the other way: with no `validAt` it uses the playground's present, which is the "valid now" you saw in its replies.

## Pinned query pages in the SDK

The SDK's reads take a basis of `{ validAt, recordedAt }`, a valid time and a record time, as [Valid time and record time](/valid-time-and-record-time) showed. Positions show up in the SDK in query pages: a query can tell you the position it read at, and its cursor keeps every later page at that position. The in-memory store is ours to change, so this is also where we can prove that a pinned answer stays the same, with real saves in between. Start a new session and save a note and a status for subject 1:

<<< @/snippets/guide/pinned.ts#save

```text
1
```

Query subject 1's facts one row per page, and ask for the basis with `includeBasis`:

<<< @/snippets/guide/pinned.ts#basis

```text
[ { '?attribute': ':subject/note', '?value': 'Log-1' } ] 1 true
```

We got the first row, the position the query read at, which is 1, and `true` because there is a cursor for the next page. Before we use the cursor, we change the status. The file has a small helper for that, `setStatus`, which withdraws the old status and saves the new one in one commit, the way [Saves and receipts](/saves-and-receipts) did:

<<< @/snippets/guide/pinned.ts#helper

Call it, and ask the store for its head with `currentPosition`:

<<< @/snippets/guide/pinned.ts#change

```text
2 2
```

The save committed at position 2, and the head is 2. A new query sees the change:

<<< @/snippets/guide/pinned.ts#current

```text
[
  { '?attribute': ':subject/note', '?value': 'Log-1' },
  { '?attribute': ':subject/status', '?value': 'Active' }
] 2
```

Now continue the first query with the cursor we kept:

<<< @/snippets/guide/pinned.ts#cursor

```text
[ { '?attribute': ':subject/status', '?value': 'Review' } ] 1
```

`Review`, at position 1. The cursor carried the first page's position, so the second page belongs to the same state as the first, even though the status changed in between. Save once more and read the same cursor again:

<<< @/snippets/guide/pinned.ts#again

```text
3
[ { '?attribute': ':subject/status', '?value': 'Review' } ] 1
```

The store is at position 3 now, and the cursor still returns `Review` at position 1. Two reads at the same position agree, however many saves happen between them. That is also why paging is safe while saves keep arriving. Every page comes from one state, so a save in the middle of your paging cannot make you see a row twice or skip one.

<svg role="img" viewBox="0 0 720 215" style="max-width:100%;height:auto" font-family="inherit" font-size="13" xmlns="http://www.w3.org/2000/svg">
<title>The store commits positions 1, 2 and 3 with status Review, Active and Done. Page 1, page 2 and page 2 again are read after each commit in turn, and all three read at position 1.</title>
<g style="fill:var(--vp-c-text-2)">
<text x="20" y="52">Store</text>
<text x="20" y="162">Your pages</text>
</g>
<g style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)">
<rect x="315" y="32" width="170" height="32"/>
<rect x="515" y="32" width="170" height="32"/>
</g>
<rect x="115" y="32" width="170" height="32" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
<g style="stroke:var(--vp-c-text-2);stroke-width:1.5">
<line x1="285" y1="48" x2="315" y2="48"/>
<line x1="485" y1="48" x2="515" y2="48"/>
</g>
<g style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5">
<rect x="115" y="142" width="170" height="32"/>
<rect x="315" y="142" width="170" height="32"/>
<rect x="515" y="142" width="170" height="32"/>
</g>
<g style="stroke:var(--vp-c-brand-1);stroke-width:1.5">
<line x1="200" y1="142" x2="200" y2="64"/>
<line x1="400" y1="142" x2="230" y2="64" stroke-dasharray="6 4"/>
<line x1="600" y1="142" x2="260" y2="64" stroke-dasharray="6 4"/>
</g>
<g style="fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="200" y="53">position 1: Review</text>
<text x="400" y="53">position 2: Active</text>
<text x="600" y="53">position 3: Done</text>
<text x="200" y="163">page 1: Log-1</text>
<text x="400" y="163">page 2: Review</text>
<text x="600" y="163">page 2 again: Review</text>
</g>
<text x="115" y="202" style="fill:var(--vp-c-text-2)">Every page reads at position 1, whatever the store has committed since.</text>
</svg>

Read the diagram left to right in the order the calls happened. The store moved on to positions 2 and 3, and every line from your pages still goes back to position 1.

A cursor belongs to one query at one basis, and there are two ways to get that wrong. The first is reusing a cursor after changing the query. Here the only change is the sort direction:

<<< @/snippets/guide/pinned.ts#other-query

```text
query_mismatch Pagination cursor belongs to a different query
```

The SDK refuses with a `PaginationCursorError` whose `reason` is `query_mismatch`. The second is keeping the query but sending the cursor with a different valid time:

<<< @/snippets/guide/pinned.ts#other-basis

```text
basis_mismatch Pagination cursor cannot be reused with a different temporal basis
```

This time the `reason` is `basis_mismatch`. Both have the same fix: start the query again from its first page without a cursor. The new first page reads at the current head and gives you a new cursor.

The SDK's `Triples` reads of facts, such as `entity`, take a valid time and a record time but not a position. (The journal and the change feed do work by position, as their own pages show.) To read a subject's facts at a position you stored earlier, use the Datomic client's `rows` call, which is what the playground's `earlier` action is built on. This block is type-checked but not run, because it needs a Datomic gateway:

```ts check
import type { DatomicClient } from "@triplex-build/triplex-datomic";

declare const client: DatomicClient;
declare const db: string;

const rows = await client.rows(db, {
  entityIds: ["acct/deep-1/pl:00000001"],
  basis: { recordedPosition: 76, validAt: Date.UTC(2020, 1, 3) },
  basisWaitMs: 2000,
});
const status = rows
  .filter((row) => row.attribute === ":subject/status")
  .map((row) => row.value_string);
```

`basis` takes the stored pair. `basisWaitMs` is how long the read gateway may wait for a position it does not have yet, from 1 to 2,000 milliseconds, and 500 if you leave it out. [Positions past the head](#positions-past-the-head) explains why it waits. The [SDK reference](/sdk#datomic-layer-configuration) shows how to set up the SDK against the Datomic store.

## Positions past the head

The refusal you will meet sooner or later is a position past the head. It usually comes from another run of the playground. Every new playground starts a new database whose positions start again from 1, so a number you kept from yesterday's run means nothing in today's. The Console refuses straight away and tells you where the head is:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","basis":{"position":9999}}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Position 9999 is after the head 89"}
```

A refusal is the better case. If the old number happens to be at or below today's head, nothing refuses it: you get today's database at that position, which has nothing to do with what you saw yesterday. So keep a position together with the database it came from. Every Console reply names its database:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76}}' \
    | jq -c '{position, database: .database.id}'
{"position":76,"database":"s2-WyJ0cmlwbGV4LXNjb3BlLXYxIiwidGVzdCIsInRlc3QiLCJpbXBvcnQtaGlzdG9yeS10eDItZHhwbGF5MS05ZDAwN2M1NDJlMWQiLDBd"}
```

Your ID will be different, because every playground run creates its own database.

The playground API does not refuse at once. Ask `earlier` for position 90, one past the head, and print only the HTTP status and how long the request took:

```console
$ curl --silent -o /dev/null -w '%{http_code} after %{time_total}s\n' \
    -H 'Content-Type: application/json' \
    -d '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":90}' \
    http://127.0.0.1:4186/api/earlier
500 after 2.500724s
```

Your time will differ, but it will be slightly over two seconds. The request waited and then failed with HTTP status 500. The body has the code:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":90}' | jq -c '.error'
{"code":"BackendError","message":"The playground database could not complete the action"}
```

The wait is on purpose. Reads go to a read gateway, separate from the write gateway, and its copy of the database can be a moment behind. If your application gets a receipt for a save at position 90 and immediately reads at 90, the read gateway may not have commit 90 yet. So the read gateway waits for the position to arrive, for as long as the caller allows, between 1 and 2,000 milliseconds. The playground allows 2,000, and only after that does it give up. The Console compares your position with the head before it reads, so it refuses at once.

This diagram follows that read. Time runs left to right along the read gateway's line:

<svg role="img" viewBox="0 0 720 222" style="max-width:100%;height:auto" font-family="inherit" font-size="13" xmlns="http://www.w3.org/2000/svg">
<title>A read at position 90 reaches the read gateway while it has only position 89. The gateway waits up to 2,000 milliseconds. If commit 90 arrives in that time it answers at position 90; if not, the read is refused.</title>
<g style="fill:var(--vp-c-text-2)">
<text x="16" y="51">Your application</text>
<text x="16" y="135">Read gateway</text>
</g>
<rect x="190" y="30" width="230" height="32" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="305" y="51" text-anchor="middle" style="fill:var(--vp-c-text-1)">receipt from a save: 90</text>
<line x1="200" y1="62" x2="200" y2="122" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<path d="M195 114 L200 122 L205 114" style="fill:none;stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="210" y="92" style="fill:var(--vp-c-text-1)">read at position 90</text>
<text x="440" y="114" text-anchor="middle" style="fill:var(--vp-c-text-2)">waits while it has only position 89</text>
<rect x="200" y="124" width="480" height="12" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<g style="fill:var(--vp-c-text-2)">
<text x="200" y="152" text-anchor="middle">0 ms</text>
<text x="680" y="152" text-anchor="end">2,000 ms</text>
</g>
<circle cx="340" cy="130" r="5" style="fill:var(--vp-c-brand-1)"/>
<g style="stroke:var(--vp-c-text-2);stroke-width:1.5">
<line x1="340" y1="136" x2="340" y2="164"/>
<line x1="680" y1="156" x2="680" y2="164"/>
</g>
<g style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)">
<rect x="230" y="164" width="220" height="48"/>
<rect x="470" y="164" width="236" height="48"/>
</g>
<g style="fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="340" y="184">commit 90 arrives in time:</text>
<text x="340" y="202">answers at position 90</text>
<text x="588" y="184">no commit 90 by 2,000 ms:</text>
<text x="588" y="202">the read is refused</text>
</g>
</svg>

The dot is the case your application wants: the commit arrives during the wait and the read answers as if it had never been behind. The box on the right is what our request for position 90 hit: we do not save to the playground in this guide, so commit 90 never arrived.

## Mistakes with positions

The easiest refusal to fix is a position sent as text. If your script builds the request from strings, the position can end up as a JSON string:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":"76"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.position"}
```

That is HTTP status 400. The Console refuses the same mistake with a message that names the field and the type it expected:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":"76"}}' \
    | jq -r '.error.code, .error.message'
InvalidInput
✖ Invalid input: expected number, received string
  → at basis.position
```

A position is always a JSON integer of 0 or more, in both places.

Here are the refusals from this page in one place, with the fix for each. The last row is not a refusal at all, and that is what makes it the easiest one to miss.

| What you sent                                         | What comes back                                                          | Fix                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Console `basis.position` past the head                | `InvalidInput`, "Position 9999 is after the head 89"                     | Use a position from a reply of this database.                    |
| Console `basis` with both `position` and `recordedAt` | `InvalidInput`, "Give recordedAt or position, not both"                  | Send one of them.                                                |
| Console `query` with more than 16 subjects            | `QueryRefused`, "One request reads at most 16 subjects at one position." | Split the subjects and send the same `basis.position` with each. |
| API `earlier` with a position past the head           | HTTP 500 `BackendError` after about two seconds                          | Use a position from a reply of this database.                    |
| API `earlier` with `position` as a string             | HTTP 400 `InvalidInput`, "Invalid request.position"                      | Send an integer.                                                 |
| Console `basis.position` as a string                  | `InvalidInput`, "expected number, received string" at `basis.position`   | Send an integer.                                                 |
| SDK cursor with a changed query                       | `PaginationCursorError`, reason `query_mismatch`                         | Start the query again without a cursor.                          |
| SDK cursor with a different valid time                | `PaginationCursorError`, reason `basis_mismatch`                         | Start the query again without a cursor.                          |
| API `earlier` without `validAt`                       | No error, but the answer is for January 6, 2020                          | Send the valid time you mean, such as `currentAt`.               |

Positions are numbered across the whole database, which is why commit 86, a save in account `wide-2`, came straight after subject 1's commit 85. Next we look at what keeps those accounts apart, in [Accounts and IDs](/accounts).
