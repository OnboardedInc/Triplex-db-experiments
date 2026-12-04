---
description: Keep the position of the read a decision was based on, and later read back exactly what the store held when the decision was made, however much the subject has changed since.
---

# Reproducing a past read

When your application makes a decision from what it read, it can keep two numbers beside the decision: the position of that read and the date the read asked about. Months later, after the subject has changed, a read with those two numbers returns exactly what the decision saw, and it returns the same answer every time you ask. That stays true after someone corrects the subject's past, which is the case where a stored date on its own gives you the wrong answer.

If you come from SQL tables, you would expect the opposite. An approval reads a row, a later `UPDATE` overwrites the row, and the values the approval was based on are gone. To answer "why did we hold this worker's start date?" a month later, someone would have had to copy the row into an audit or snapshot table at decision time, and keep every code path that writes the row doing the same. In Triplex the store already keeps every state it has been in, and the position names one of them.

By the end of this page you will have followed one decision through the playground's history: made it, kept its position, watched the subject change, read back what the decision saw, run the decision's rule again at that position, and checked that repeated reads agree exactly. Then you will see how to keep the position correctly in your own code. This guide builds on [Saves and receipts](/saves-and-receipts) and [Positions and pinned reads](/pinned-reads). It uses the `api` and `tool` shell functions and the `S` variable from the [Introduction](/getting-started), so paste those into your terminal first.

## The start-date check

Here is the scenario. An onboarding service runs a check over the subjects in account `deep-1` every morning. Its rule is short: while a subject's status is `Review`, hold the subject's start date. On February 3, 2020, the check ran right after commit 76, held subject 1, and wrote the decision down. A week later, on February 10, commit 85 changed subject 1's status to `Active`. In March someone asks why subject 1's start was held.

The playground's data already contains this history, with the saves dated in early 2020. That means every step on this page except one is a read, and the one write is marked when we get to it. Here is the scenario on the position line:

<svg role="img" viewBox="0 0 720 250" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
<title>Subject 1 on the position line. Commit 6 created it with status Review. The start-date check ran after commit 76 on February 3 and stored a decision record with position 76 and valid time February 3. Commit 85 on February 10 changed the status to Active. A read at position 76 returns Review; a read at the head, 89, returns Active.</title>
<defs>
<marker id="rp-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
</defs>
<g style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="120" y="30">subject created</text>
<text x="380" y="30">check runs, Feb 3</text>
<text x="540" y="30">status changed, Feb 10</text>
</g>
<g style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)" text-anchor="middle">
<text x="120" y="52">position 6</text>
<text x="380" y="52">position 76</text>
<text x="540" y="52">position 85</text>
<text x="680" y="52" text-anchor="end">head, 89</text>
</g>
<line x1="40" y1="70" x2="680" y2="70" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<line x1="680" y1="61" x2="680" y2="79" style="stroke:var(--vp-c-text-1);stroke-width:2"/>
<g style="fill:var(--vp-c-brand-1)">
<circle cx="120" cy="70" r="6"/>
<circle cx="380" cy="70" r="6"/>
<circle cx="540" cy="70" r="6"/>
</g>
<rect x="120" y="90" width="420" height="30" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<rect x="540" y="90" width="140" height="30" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<g style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="330" y="110">status Review</text>
<text x="610" y="110">status Active</text>
</g>
<rect x="250" y="150" width="260" height="84" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<g style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="380" y="174" style="font-weight:600">Decision record</text>
<text x="380" y="198">outcome: hold start</text>
<text x="380" y="220">position 76, valid Feb 3, 2020</text>
</g>
<line x1="380" y1="150" x2="380" y2="124" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#rp-arrow)"/>
<text x="392" y="142" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">a read at 76 returns Review</text>
<line x1="640" y1="178" x2="640" y2="124" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#rp-arrow)"/>
<text x="530" y="196" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">a read at the head</text>
<text x="530" y="214" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">returns Active</text>
</svg>

The decision record points at position 76, inside the stretch where the status was `Review`. Everything to the right of it happened later, and none of it changes what a read at 76 returns. The diagram is not to scale.

## Keeping the position with the decision

On February 3 the check read subject 1 at the head, which was position 76 at the time. We cannot go back to that morning, but the playground's `earlier` action reads at any position and valid time we give it, so we can repeat the check's read by asking for position 76 and February 3. 1580688000000 is February 3, 2020, in milliseconds. The jq filter applies the check's rule to the reply and prints the record the check would write:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '{outcome: (if any(.records[]; .attribute == ":subject/status" and .value == "Review") then "hold start" else "clear" end), position, validAt}'
{"outcome":"hold start","position":76,"validAt":1580688000000}
```

That line is the whole audit record. The outcome is what your application decided. The other two numbers come straight from the reply: `position` says which saves the read included, and `validAt` says which date it asked about. In your application the record would also carry the subject's ID, and it can live wherever your decisions already live, such as two columns on your own approvals table.

You need both numbers. The position alone does not say which date the read asked about, and [Positions and pinned reads](/pinned-reads) showed the same position giving `Review` for one date and `Active` for another. Keeping the date alone is the more tempting mistake, and we look at it in [Storing only the date](#storing-only-the-date).

The check did not run for one subject only. It ran over all 16 subjects of `deep-1`, and a position names the state of the whole database, so the same number covers every subject in the run. The Console's `query` tool, which you met in [Positions and pinned reads](/pinned-reads), reads all 16 at one position. Ask which subjects had status `Review` at position 76 on February 3, and keep only the subject numbers:

```console
$ tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]],"orderBy":[{"variable":"?s","direction":"asc"}]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]}},"basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '{position, held: [.bindings[]["?s"] | split(":")[1] | tonumber]}'
{"position":76,"held":[1,4,7,10,13,16]}
```

Six subjects were held that morning. One stored position covers every subject in the run, so keep it with the run's valid time and the decision rule, and you can repeat the whole run later. Every subject in the list was read at the same position, so the list cannot mix subjects read before some save with subjects read after it.

## Changes after the decision

Now the subject moves on. The journal lists the saves that changed subject 1, and the `history` action returns up to 24 of them on a page; subject 1 has six, so they all fit on the first page. Ask it for the ones after position 76 and the fields each of them set:

```console
$ api history "$S" | jq -c '.records[] | select(.position > 76) | {position, fields: ([.changes[] | select(.op == "assert") | .attribute] | unique)}'
{"position":85,"fields":[":subject/note",":subject/status"]}
```

One save, commit 85, changed both the note and the status. A read at the head shows the result:

```console
$ api current "$S" | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
{"position":89,"status":["Active"]}
```

Subject 1 is `Active` now. Run the check again today and you get a different list altogether:

```console
$ tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]],"orderBy":[{"variable":"?s","direction":"asc"}]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]}}}' \
    | jq -c '{position, held: [.bindings[]["?s"] | split(":")[1] | tonumber]}'
{"position":89,"held":[2,3,5,6,8,9,11,12,14,15]}
```

Today's check would hold ten subjects, and subject 1 is not among them. In a table that had been updated in place, this is all you would have, and it says nothing about why subject 1 was held on February 3.

## Reading back what the check saw

With the stored position and valid time, the March question has an exact answer. Send the same request the check made. This time we print how much came back, the status, and the fields whose values have changed since, which `earlier` lists in its `diff`:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '{facts: (.records | length), entities: ([.records[].entityId] | unique | length), status: [.records[] | select(.attribute == ":subject/status") | .value], changedSince: [.diff[].attribute]}'
{"facts":168,"entities":131,"status":["Review"],"changedSince":[":subject/note",":subject/status"]}
```

There are three things to notice. The status is `Review`, which is why the start was held. The read returned 168 facts across 131 entities, not only the status you asked about. And `changedSince` names the two fields that differ from today, the note and the status, which are the two fields commit 85 changed.

The 131 entities are subject 1's own record and everything stored under it. To see what they are, group them by kind. The jq filter takes the last part of each entity ID, such as `task:1`, and keeps the word before the colon:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '[.records[].entityId] | unique | map(split("/")[-1] | split(":")[0]) | group_by(.) | map({(.[0]): length}) | add'
{"custom":7,"field":76,"file":2,"pl":1,"placement":2,"subtask":31,"task":6,"verification":6}
```

One subject record, two placements, six tasks with their subtasks, form fields, files and verifications, and seven custom values. All of them come back as they stood at position 76. So if the check had also looked at a task's status or a verification, those values are here too, and nobody had to decide in advance which fields were worth copying.

## Running the rule again at the stored position

The read tells you what the check saw. You can also run the check's rule against that state and get back the fact the outcome rested on. The Console's `evaluate_derivation` tool evaluates a rule, which Triplex calls a derivation, for one subject. A derivation has a name, a query, and the variables that identify each result. Our rule holds every subject whose status is `Review`. To keep the commands readable we put it in a shell variable first:

```sh
RULE='{"name":"hold-start","query":{"find":["?s"],"where":[["?s",":subject/status","Review"]]},"identity":["?s"]}'
```

Evaluate it for subject 1 at the stored position and valid time:

```console
$ tool evaluate_derivation '{"derivation":'"$RULE"',"root":"acct/deep-1/pl:00000001","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '{basis, held: [.candidates[].identity["?s"]], because: [.candidates[].sources[] | {factId, attribute, position}]}'
{"basis":"recorded at position 76, valid 2020-02-03T00:00:00.000Z","held":["acct/deep-1/pl:00000001"],"because":[{"factId":"01M8Z6K1YRQN3HN7JKHHD3K5FQ","attribute":":subject/status","position":6}]}
```

The rule holds subject 1 again, and `because` names the one fact it rested on: the `Review` status with assertion ID `01M8Z6K1YRQN3HN7JKHHD3K5FQ`, stored by commit 6 when the subject was created. That is a precise answer to "why": this fact, stored by that save, made the rule hold the subject.

The tool can also compare two positions. Leave out `basis`, so the rule runs at the head and today's valid time, and pass the stored position as `compareToPosition`:

```console
$ tool evaluate_derivation '{"derivation":'"$RULE"',"root":"acct/deep-1/pl:00000001","compareToPosition":76}' \
    | jq -c '{basis, held: [.candidates[].identity["?s"]], reconcile: .reconcile.counts}'
{"basis":"recorded latest, valid now","held":[],"reconcile":{"added":0,"removed":1,"changed":0,"unchanged":0}}
```

Today the rule holds nothing for subject 1, and `reconcile` reports one result removed since position 76. The hold followed from the facts at position 76, and the same rule would not hold subject 1 today.

Both sides of that comparison used today's date, because the tool evaluates both positions at the valid time in `basis`. An auditor usually asks something narrower: knowing everything that has been recorded since, would the rule still have held subject 1 on February 3? Put February 3 in `basis`, with no position, and compare with 76 again:

```console
$ tool evaluate_derivation '{"derivation":'"$RULE"',"root":"acct/deep-1/pl:00000001","basis":{"validAt":"2020-02-03"},"compareToPosition":76}' \
    | jq -c '{basis, held: [.candidates[].identity["?s"]], reconcile: .reconcile.counts, because: [.candidates[].sources[] | {factId, position}]}'
{"basis":"recorded latest, valid 2020-02-03T00:00:00.000Z","held":["acct/deep-1/pl:00000001"],"reconcile":{"added":0,"removed":0,"changed":1,"unchanged":0},"because":[{"factId":"01M8Z6K6MDCPS58JCPDRTPYMQ2","position":85}]}
```

The rule still holds subject 1 for February 3, so nothing recorded since contradicts the decision. This is the part that usually surprises readers: `reconcile` counts the result as changed, not unchanged, and `because` shows why. Today the hold rests on a different fact, `01M8Z6K6MDCPS58JCPDRTPYMQ2`, stored by commit 85. That commit ended the `Review` status on February 10, and to do that it withdrew the original fact and stored a copy with an end date, as you saw in [Saves and receipts](/saves-and-receipts). So the answer is the same, but the fact behind it is one that did not exist on February 3. We come back to this in [Storing only the date](#storing-only-the-date).

The comparison only runs one way. Put the stored position in `basis` and a later position in `compareToPosition`, and the tool refuses:

```console
$ tool evaluate_derivation '{"derivation":'"$RULE"',"root":"acct/deep-1/pl:00000001","basis":{"position":76},"compareToPosition":89}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Compare with an earlier position"}
```

`compareToPosition` must not be later than the position the rule is evaluated at. Swap the two numbers, or leave the position out of `basis` to evaluate at the head.

A position fixes the facts, not the rule. If the rule changes between February and March, rerunning today's rule at position 76 answers a different question from the one the check asked. The tool gives every rule an ID computed from its name, query and identity, so you can keep the rule's ID beside the position too. Here is our rule and a broader version that holds any subject whose status is not `Active`, both evaluated at position 76. The jq filter shortens each ID to its first 23 characters:

```console
$ for R in "$RULE" '{"name":"hold-start","query":{"find":["?s"],"where":[["?s",":subject/status","?status"],["not",["?s",":subject/status","Active"]]]},"identity":["?s"]}'; do
    tool evaluate_derivation '{"derivation":'"$R"',"root":"acct/deep-1/pl:00000001","basis":{"position":76,"validAt":"2020-02-03"}}' \
      | jq -c '{rule: .derivation.id[0:23], held: [.candidates[].identity["?s"]]}'
  done
{"rule":"sha256-b869ea07eb381fca","held":["acct/deep-1/pl:00000001"]}
{"rule":"sha256-538341602a617f05","held":["acct/deep-1/pl:00000001"]}
```

Both versions hold subject 1, but their IDs differ, so a decision record that keeps the rule's ID tells you which version made the decision. The ID also covers the configuration version that `live` points at in the Console, which the reply names in `derivation.pinnedTo`. On the playground that is `null`, and once a version is published the same rule gets a new ID.

If you write the broader rule with `or` instead, listing the statuses to hold, the tool refuses it before it reads anything:

```console
$ tool evaluate_derivation '{"derivation":{"name":"hold-start","query":{"find":["?s"],"where":[["or",[["?s",":subject/status","Review"],["?s",":subject/status","Blocked"]]]]},"identity":["?s"]},"root":"acct/deep-1/pl:00000001","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '.error'
{"code":"QueryRefused","message":"A derivation here uses patterns, comparisons and not only: Triplex's provenance follows those clauses."}
```

A derivation has to report the facts each result rested on, and the tool can do that for patterns, comparisons and `not` only. Write the rule with `not`, as the broader version above does, or split it into one derivation per alternative.

## Repeated reads at one position

A read at one position returns the same facts every time, and you can check that yourself. Read the stored position twice and hash the `records` part of each reply:

```console
$ for i in 1 2; do
    api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
      | jq -c '.records' | shasum -a 256
  done
b7fd03b7457bce1048e0213a4b060528a45b1576cb3bf91c125c9262f96ef55c  -
b7fd03b7457bce1048e0213a4b060528a45b1576cb3bf91c125c9262f96ef55c  -
```

The hashes match, over all 168 facts. Your hash will have a different value from the one shown, because a fresh playground gives its facts new assertion IDs and those IDs are part of each record, but your two lines will match each other. We hashed only `records` because the rest of the reply changes between requests: `timings` is different every time, and `currentPosition` and `diff` describe the head, which moves whenever anyone saves. The read at the stored position does not move.

That makes a hash useful in its own right. Compute one when the decision is made and keep it next to the position, and anyone can later confirm, by reading again and comparing one string, that the facts in front of them are the facts the decision saw. Compute it from fields you choose, in an order you fix, rather than from a reply's raw JSON, so that a change to a reply's format does not change the hash.

The answer does not depend on which route you read it by, either, as long as both reads include the fact you care about. The two routes do not return the same set of records. The playground's `earlier` action asks the Datomic read gateway for rows by entity ID, for a fixed list of the playground's entities, through its `/v1/db/{db}/read` route. The Console's `read_subject` starts from the subject and follows its references, and returns the records it reaches, through a different route that its reply names in `timing`. Both include the subject's status, so ask each one for the status at the stored position and valid time:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '[.records[] | select(.attribute == ":subject/status") | .value]'
["Review"]
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '{status: [.facts[].value], routes: [.timing.calls[].route]}'
{"status":["Review"],"routes":["/v2/db/{db}/reach"]}
```

Both say `Review`, while the head is 13 commits past position 76. This holds because a later commit always gets a higher position, nothing can be added at or below a position that already exists, and a Triplex save never changes an earlier commit. [Positions and pinned reads](/pinned-reads) shows the same guarantee with saves made between two reads, on a store of our own. The one exception is a removal on request, which we list under [Limits in 0.1](#limits-in-0-1).

The mistake that usually shows up here comes from storage. If your decisions table keeps the position in a `bigint` column, your database driver may hand it back as a string. node-postgres, for one, returns PostgreSQL `bigint` columns as strings unless you configure it otherwise, and the string goes into the request unchanged:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":"76","validAt":"2020-02-03"}}' \
    | jq -r '.error.code, .error.message'
InvalidInput
✖ Invalid input: expected number, received string
  → at basis.position
```

The message names the field. Convert the stored value to a number before you send it. A position is always a JSON integer.

## Storing only the date

There is a simpler-looking design that this page has been steering away from: keep only the date of the decision, and later read that date with today's records. Read the status for February 3 both ways, and this time print the whole fact, not only its value:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '.facts[] | {value, validTo, recordedAt, id}'
{"value":"Review","validTo":null,"recordedAt":"2020-01-06T00:00:00.000Z","id":"01M8Z6K1YRQN3HN7JKHHD3K5FQ"}
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"validAt":"2020-02-03"}}' \
    | jq -c '.facts[] | {value, validTo, recordedAt, id}'
{"value":"Review","validTo":"2020-02-10T00:00:00.000Z","recordedAt":"2020-02-10T00:00:00.000Z","id":"01M8Z6K6MDCPS58JCPDRTPYMQ2"}
```

Both say `Review`, so for this question the date alone happens to give the right value. The facts are not the same, though. The read at position 76 returns the fact the check saw: `Review` with no end date, recorded on January 6. The read by date returns the copy that commit 85 recorded on February 10, which ends on February 10. On February 3 that fact did not exist yet. A read by date alone tells you what the store holds today about February 3, and today the store knows things the check could not have known.

That difference becomes a different value as soon as someone corrects the past. Suppose that in March the onboarding team finds that subject 1's paperwork had actually cleared on January 20, and corrects the status from that date, as [Corrections and retirements](/corrections-and-retirements) describes. This diagram shows subject 1's status by date in three states of the store: as the check read it, as it is today, and after that correction:

<svg role="img" viewBox="0 0 720 260" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
<title>Subject 1's status by valid date in three states of the store. Recorded up to position 76: Review from January 6 with no end. Recorded up to position 89, today: Review from January 6 to February 10, then Active. Recorded up to position 90, after a correction from January 20: Review to January 20, then Active. On February 3 the first two say Review and the third says Active.</title>
<g style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">
<text x="10" y="68">up to position 76</text>
<text x="10" y="85" style="fill:var(--vp-c-text-2)">the check's read</text>
<text x="10" y="128">up to position 89</text>
<text x="10" y="145" style="fill:var(--vp-c-text-2)">today</text>
<text x="10" y="188">up to position 90</text>
<text x="10" y="205" style="fill:var(--vp-c-text-2)">from Jan 20</text>
</g>
<g style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)">
<rect x="170" y="56" width="530" height="34"/>
<rect x="170" y="116" width="433" height="34"/>
<rect x="170" y="176" width="173" height="34"/>
</g>
<g style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5">
<rect x="603" y="116" width="97" height="34"/>
<rect x="603" y="176" width="97" height="34"/>
<rect x="343" y="176" width="260" height="34" style="stroke-dasharray:5 3"/>
</g>
<g style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)" text-anchor="middle">
<text x="300" y="78">Review, no end date</text>
<text x="300" y="138">Review</text>
<text x="651" y="138">Active</text>
<text x="256" y="198">Review</text>
<text x="430" y="198">Active, corrected</text>
<text x="651" y="198">Active</text>
</g>
<line x1="517" y1="44" x2="517" y2="218" style="stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:4 4"/>
<text x="517" y="36" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Feb 3, the check's date</text>
<g style="fill:var(--vp-c-brand-1)">
<circle cx="517" cy="73" r="5"/>
<circle cx="517" cy="133" r="5"/>
<circle cx="517" cy="193" r="5"/>
</g>
<line x1="170" y1="228" x2="700" y2="228" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<g style="stroke:var(--vp-c-text-2);stroke-width:1.5">
<line x1="170" y1="223" x2="170" y2="233"/>
<line x1="343" y1="223" x2="343" y2="233"/>
<line x1="517" y1="223" x2="517" y2="233"/>
<line x1="603" y1="223" x2="603" y2="233"/>
</g>
<g style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)" text-anchor="middle">
<text x="170" y="250">Jan 6</text>
<text x="343" y="250">Jan 20</text>
<text x="517" y="250">Feb 3</text>
<text x="603" y="250">Feb 10</text>
</g>
<text x="10" y="250" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">valid date</text>
</svg>

Follow the dashed line at February 3 down through the three rows. The check's read and today's read both cross `Review`. After the correction, a read by date alone crosses `Active`. The top row does not change, because the correction is a later commit and a read at position 76 includes nothing after commit 76.

You can make the correction yourself. This step changes your playground, so run it only if you are happy to restart the playground afterwards, with `pnpm playground stop` and `pnpm playground start`, to get the original data back. Open subject 1 in the Console at `http://127.0.0.1:4187/entities/acct%2Fdeep-1%2Fpl%3A00000001` and click **Change a fact**. Choose **Change the value**, pick the attribute `:subject/status`, enter `Active` as the new value, set **Valid from** to **a past date (a correction)** with January 20, 2020, and click **Commit**. An agent connected to the Console can make the same correction with the `correct_past_value` tool and these inputs:

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "attribute": ":subject/status",
  "value": "Active",
  "validFrom": "2020-01-20T00:00:00Z"
}
```

The correction committed at position 90. The reply gives the start and end of the interval it corrected.

```text
{"correctedFrom":"2020-01-20T00:00:00.000Z","correctedUntil":"2020-02-10T00:00:00.000Z","position":90}
```

Now ask the Console's `read_subject_at` tool about February 3. It reads the status three ways in one reply: `current` is the value today, `trueThenAsKnownNow` is the value on February 3 as the store holds it today, which is what a read by date alone returns, and `believedThen` is the value on February 3 as the store held it at the position you give:

```console
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-03T00:00:00Z","attribute":":subject/status","position":76}' \
    | jq -c '.differences[] | {current, trueThenAsKnownNow, believedThen}'
{"current":["Active"],"trueThenAsKnownNow":["Active"],"believedThen":["Review"]}
```

`believedThen` still says `Review`: on February 3, with the records as they stood after commit 76, the status was `Review`, and the hold followed the rule. `trueThenAsKnownNow` now says `Active`, so a decision record that kept only the date would make the February 3 hold look like a mistake. Both answers are true. One is what the store holds today about February 3, and the other is what the check could see on February 3. An audit of the decision needs the second, the state as it was recorded when the check ran. The position names that state exactly. A record time can also name it, but several commits can share one record time, as 46 of them do on this playground, so a record time can take in commits that came after the check, and the position cannot. [Backdated corrections](/backdated-corrections) follows a correction like this one from start to finish.

## Keeping the position in application code

In your application, the position should come from the read the decision used, not from a separate call. The SDK's query methods report the position a read was made at when you pass `includeBasis`. The examples below run in one session against an in-memory store, which starts empty, in the order shown. First, save subject 1's status:

<<< @/snippets/guide/reproducing-a-past-read.ts#setup

```text
1
```

Now make the decision. The check reads the status for February 3 and asks for the basis. The reply's `basis` carries `recordedPosition` and `validAt`, the two numbers to keep:

<<< @/snippets/guide/reproducing-a-past-read.ts#decide

```text
hold start 1 2020-02-03
```

The read was made at position 1, for February 3. The store can also keep the decision itself. Here it goes on its own entity under the subject, with the position as an integer and the valid time as a date-time, and with an actor and a command ID:

<<< @/snippets/guide/reproducing-a-past-read.ts#record

```text
2
```

The decision's own save got position 2, and it records position 1. You might wonder whether the receipt's position, 2, would do instead. It names a later state: it includes the decision itself and anything else that committed between the read and the decision's save. Keep the position of the read.

The command ID is there for the day the check stops after sending the save but before it sees the receipt. When the check runs again and sends the same save with the same command ID, the store refuses it instead of storing a second decision:

<<< @/snippets/guide/reproducing-a-past-read.ts#retry

```text
CommandAlreadyCommittedError 2
```

The store is still at position 2, so subject 1 has one decision record. [Retries and command IDs](/retries-and-command-ids) shows how to turn this refusal into the first save's receipt.

The mistake to avoid is taking the position from `currentPosition()` and then reading. Another save can commit between the two calls, and then the number you keep does not match what you read. Here we make another part of the application change the status at exactly that moment:

<<< @/snippets/guide/reproducing-a-past-read.ts#stale

```text
2 3 [ 'Active' ]
```

`currentPosition()` said 2, but the read saw `Active`, which was saved at position 3, and the read's own basis says 3. A record that kept 2 would point at a state where the status was `Review` while the decision was made from `Active`. Nothing fails, which is what makes this mistake hard to find later. Take the position from the read's `basis`, as the decision example did, and the number always matches the answer.

To read the subject back at a stored position in an application on 0.1, use the Datomic client. Pass the position as `basis.recordedPosition` and the valid time as `basis.validAt` to `DatomicClient.rows`. This is the call the playground's `earlier` action makes:

```ts check
import type { DatomicClient } from "@triplex-build/triplex-datomic";

// The two numbers kept with the decision.
interface StoredRead {
  readonly position: number;
  readonly validAt: number;
}

// Every fact of the given entities as the store held it at the stored position, for the stored date.
export const readAsDecided = (
  client: DatomicClient,
  db: string,
  entityIds: readonly string[],
  read: StoredRead,
) =>
  client.rows(db, {
    entityIds,
    basis: { recordedPosition: read.position, validAt: read.validAt },
    basisWaitMs: 2000,
  });
```

`db` is the Datomic database name for your store. `rows` returns facts only for the entity IDs you list and does not follow references from the subject, so `entityIds` must name the subject and every entity under it that the decision read. The playground's `earlier` action lists subject 1 and the 130 entities under it, which it takes from its own data file. `basisWaitMs` lets the read gateway wait up to two seconds for a position it has not reached yet, which matters when you read at a position straight after the save that produced it. The [SDK reference](/sdk) shows how to set up the SDK against the Datomic store.

## Limits in 0.1

These are the limits that apply to reproducing a read in Triplex 0.1:

| Limit                                                                                                 | What it means for you                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The SDK's `entity`, `entities` and query methods take a valid time and a record time, not a position. | Read at a stored position through the Datomic client, the playground's `earlier` action or the Console's `basis.position`. In the SDK, a position is fixed only for the pages of one query, through its cursor.                                                                |
| A position names a state of one database.                                                             | A fresh playground loads the same starting data at the same positions, but anything you saved on an earlier run is gone. A position you kept from that run is refused if it is past the new head, or names a different state. See [Positions and pinned reads](/pinned-reads). |
| A removal on request replaces the removed value with a marker, also at earlier positions.             | A reproduced read can contain a marker where the decision saw a value. The playground keeps its removal example in a separate small database, so it does not affect the reads on this page. See [Protected fields and removal on request](/removal).                           |
| A position fixes the facts, not your rule.                                                            | Keep the rule's ID or version beside the position if the rule can change. A Console rule's ID also changes when a new configuration version is published.                                                                                                                      |
| `evaluate_derivation` accepts patterns, comparisons and `not` only.                                   | A rule whose query uses `or`, Datalog `rules` or `aggregate`, or a pattern with a fourth part that binds the transaction, is refused with `QueryRefused`. Write a condition that `not` can express with `not`; otherwise use one derivation per alternative.                       |

To go further, [Valid time and record time](/valid-time-and-record-time) explains the two time axes that the stored `validAt` and position pick from, and [Journal and field history](/history) shows how to list every save that changed a subject between the decision and today.
