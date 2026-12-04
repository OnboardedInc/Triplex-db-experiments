---
description: What a subject and a fact are, what each field of a fact tells you, which records make up a subject, and how to save and read facts with the SDK.
---

# Subjects and facts

On the last page you read our subject's status and saw that the store still had its old value. This page takes apart the rest of what `current` returns, one field at a time. By the end you will be able to read any subject, say what every part of a fact means, and save and read facts of your own with the SDK. Every later page uses these fields without explaining them again.

The main difference from a table runs through the whole page: Triplex does not store rows, it stores small separate facts. Each fact has its own ID, its own dates and its own save, and that is why the store can still show you a value that a table would have overwritten.

## Subjects

Everything you store in Triplex is a fact about some subject. A subject is whatever you are keeping records on. In the playground each subject is one worker's onboarding record, so that is what we will use throughout this guide.

You point at a subject by its ID, which is an ordinary string. The playground's first subject is `acct/deep-1/pl:00000001`: the `acct/deep-1/` part is the account it belongs to (more on accounts in [Accounts and IDs](/accounts)), and the rest identifies the record. The `S` variable from the last page holds the request body that names this subject. Ask the `current` action for it and you get back its current facts. The full reply is long, so this jq filter keeps the subject's own facts and shows each one as an attribute and a value:

```console
$ api current "$S" \
    | jq -c '.records[] | select(.entityId == "acct/deep-1/pl:00000001") | {attribute, value}'
{"attribute":":subject/account","value":"acct/deep-1/directory"}
{"attribute":":subject/first-name","value":"Vexari"}
{"attribute":":subject/last-name","value":"03EWC01"}
{"attribute":":subject/name","value":"Vexari 03EWC01"}
{"attribute":":subject/note","value":"Log-11a2vw8"}
{"attribute":":subject/protected-code","value":"SYNTHETIC-PRIVATE-0uexr60"}
{"attribute":":subject/role","value":"Crew-11n2gnj"}
{"attribute":":subject/status","value":"Active"}
```

Each line is one fact. The attribute is the name of the field, and the value is what the subject has in it, so the last line says that this subject's status is `Active`. Despite its name, `:subject/protected-code` is ordinary text in this data set. The playground keeps its one protected value in a separate example database, which [Protected fields and removal on request](/removal) uses.

Change the ID and you are reading a different subject. Here is subject 2, cut down to its name and status:

```console
$ api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002"}' \
    | jq -c '.records[] | select(.attribute == ":subject/name" or .attribute == ":subject/status") | {attribute, value}'
{"attribute":":subject/name","value":"Vexari 0X0D6Z7"}
{"attribute":":subject/status","value":"Review"}
```

Subject 2 has the same attributes with values of its own: a different name, and `Review` where subject 1 has `Active`. Nothing in the store requires every subject to have these attributes. They have them because the playground saved them, and we come back to what that means in [Attribute names](#attribute-names).

## Facts

Now look at one fact with all of its fields. This is subject 1's status again, without the part of the filter that trimmed it:

```console
$ api current "$S" | jq -c '.records[] | select(.attribute == ":subject/status")'
{"entityId":"acct/deep-1/pl:00000001","attribute":":subject/status","value":"Active","validFrom":1581292800000,"validTo":null,"assertionId":"01M8Z58HNNPM9RATE7YG87K0Z8","recordedPosition":85}
```

If you are used to tables, think of a fact as a single cell stored together with its row ID and its column name. A fact also has fields that a cell never has. Here they all are; the last four rows are the ones a table does not give you:

| Field              | In our example               | What it tells you                                                              |
| ------------------ | ---------------------------- | ------------------------------------------------------------------------------ |
| `entityId`         | `acct/deep-1/pl:00000001`    | The record the fact is about. For the subject's own facts, the subject's ID.   |
| `attribute`        | `:subject/status`            | The name of the field.                                                         |
| `value`            | `Active`                     | The value.                                                                     |
| `validFrom`        | `1581292800000`              | When the value starts to be true, in milliseconds since January 1, 1970 UTC.   |
| `validTo`          | `null`                       | When the value stops being true. `null` means it has no end yet.               |
| `assertionId`      | `01M8Z58HNNPM9RATE7YG87K0Z8` | The ID of this one stored fact. No other fact has it.                          |
| `recordedPosition` | `85`                         | The position of the save that stored the fact, counted across the whole store. |

The first three fields are the statement itself: this subject's status is `Active`. The other four say when the value is true, which stored fact this is, and which save stored it. Milliseconds are hard to read, so have jq turn `validFrom` into a date:

```console
$ api current "$S" | jq -r '.records[] | select(.attribute == ":subject/status") | .validFrom / 1000 | todate'
2020-02-10T00:00:00Z
```

So the subject has been `Active` since February 10, 2020. The playground's invented data is set in early 2020, and `current` reads the facts that are true on the playground's own "today", not on your computer's date. The reply tells you which day that is in `validAt`, next to the `position` you met on the last page:

```console
$ api current "$S" | jq -c '{position, validAt: (.validAt / 1000 | todate)}'
{"position":89,"validAt":"2020-02-11T00:00:00Z"}
```

The playground's today is February 11, 2020, the day after the status changed, and the answer was read from the store as it stood at position 89.

Now do the same for all eight of the subject's facts, and add the position of the save that stored each one:

```console
$ api current "$S" \
    | jq -c '.records[] | select(.entityId == "acct/deep-1/pl:00000001") | {attribute, recordedPosition, validFrom: (.validFrom / 1000 | todate)}'
{"attribute":":subject/account","recordedPosition":6,"validFrom":"2020-01-06T00:00:00Z"}
{"attribute":":subject/first-name","recordedPosition":6,"validFrom":"2020-01-06T00:00:00Z"}
{"attribute":":subject/last-name","recordedPosition":6,"validFrom":"2020-01-06T00:00:00Z"}
{"attribute":":subject/name","recordedPosition":6,"validFrom":"2020-01-06T00:00:00Z"}
{"attribute":":subject/note","recordedPosition":85,"validFrom":"2020-02-10T00:00:00Z"}
{"attribute":":subject/protected-code","recordedPosition":6,"validFrom":"2020-01-06T00:00:00Z"}
{"attribute":":subject/role","recordedPosition":6,"validFrom":"2020-01-06T00:00:00Z"}
{"attribute":":subject/status","recordedPosition":85,"validFrom":"2020-02-10T00:00:00Z"}
```

Six facts were stored by the save at position 6 and have been true since January 6, 2020. Two of them, the note and the status, were stored by the save at position 85 and are true from February 10. A table row with an `updated_at` column could only tell you that something in the row changed on February 10. Here every field carries its own dates, so one read tells you that the current name fact was stored by the subject's first save, at position 6, and that the current note and status were stored together by save 85. To see every save in between, you read the subject's journal, which the last page did and [Journal and field history](/history) covers in full.

## Earlier values

On the last page, the `earlier` action told us that at position 46 our subject's status was `Review`. By default it reads position 46 as of January 6, 2020. Now that you know what a fact's fields mean, look at the fact behind that answer:

```console
$ api earlier "$S" \
    | jq -c '.records[] | select(.attribute == ":subject/status") | {value, validTo, assertionId, recordedPosition}'
{"value":"Review","validTo":null,"assertionId":"01M8Z58CW45XEYDHRTQXCR6RDW","recordedPosition":6}
```

Compare its `assertionId` with the one from the current read. The `Review` fact ID ends in `R6RDW` and the `Active` fact ID ends in `7K0Z8`. The save at position 85 stored `Active` as a separate fact. At position 46, `validTo` was `null`, so the `Review` fact had no end date.

You might wonder what save 85 did with the `Review` fact, since `current` no longer returns it. `earlier` takes a `position` and a `validAt` of your choice, so we can ask today's store, at position 89, what the status was on January 6:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1578268800000}' \
    | jq -c '.records[] | select(.attribute == ":subject/status") | {value, validTo, assertionId, recordedPosition}'
{"value":"Review","validTo":1581292800000,"assertionId":"01M8Z58HNNPM9RATE7YG87K0Z7","recordedPosition":85}
```

This third fact also has the value `Review`. Its ID ends in `7K0Z7`. Save 85 stored it with a `validTo` of `1581292800000`, which equals the `Active` fact's `validFrom`. So save 85 did three things to the status. It withdrew the open-ended `Review` fact from save 6, stored `Review` again with an end of February 10, and stored `Active` from February 10. The `Review` period now has an end, and `Active` takes over at exactly that moment, with no gap and no overlap. This is the first fact on this page with a `validTo` date.

<svg role="img" viewBox="0 0 760 250" style="max-width:100%;height:auto" font-family="inherit" font-size="13" xmlns="http://www.w3.org/2000/svg">
<title>The same status as a table row and as facts. The table row holds only Active. The store holds three status facts: Review from save 6, now withdrawn; Review ending February 10 from save 85; and Active from February 10 from save 85.</title>
<text x="0" y="18" font-weight="600" fill="var(--vp-c-text-1)">A table row</text>
<rect x="0" y="32" width="290" height="30" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="10" y="52" fill="var(--vp-c-text-2)">name</text>
<text x="130" y="52" fill="var(--vp-c-text-2)">status</text>
<text x="200" y="52" fill="var(--vp-c-text-2)">note</text>
<rect x="0" y="62" width="290" height="30" fill="none" stroke="var(--vp-c-divider)"/>
<text x="10" y="82" fill="var(--vp-c-text-1)">Vexari 03EWC01</text>
<text x="130" y="82" fill="var(--vp-c-text-1)">Active</text>
<text x="200" y="82" fill="var(--vp-c-text-1)">Log-11a2vw8</text>
<line x1="120" y1="32" x2="120" y2="92" stroke="var(--vp-c-divider)"/>
<line x1="190" y1="32" x2="190" y2="92" stroke="var(--vp-c-divider)"/>
<text x="0" y="122" fill="var(--vp-c-text-2)">Saving Active wrote over Review.</text>
<text x="0" y="142" fill="var(--vp-c-text-2)">The row keeps no trace of it, and</text>
<text x="0" y="162" fill="var(--vp-c-text-2)">one updated_at covers all columns.</text>
<text x="330" y="18" font-weight="600" fill="var(--vp-c-text-1)">The status as facts</text>
<rect x="330" y="32" width="420" height="46" rx="4" fill="none" stroke="var(--vp-c-text-2)" stroke-dasharray="5 4"/>
<text x="342" y="51" fill="var(--vp-c-text-2)">Review</text>
<text x="410" y="51" fill="var(--vp-c-text-2)">true from Jan 6, 2020, no end</text>
<text x="342" y="69" fill="var(--vp-c-text-2)">stored by save 6, withdrawn by save 85</text>
<rect x="330" y="86" width="420" height="46" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="342" y="105" fill="var(--vp-c-text-1)">Review</text>
<text x="410" y="105" fill="var(--vp-c-text-1)">true from Jan 6 to Feb 10, 2020</text>
<text x="342" y="123" fill="var(--vp-c-text-2)">stored by save 85, not withdrawn</text>
<rect x="330" y="140" width="420" height="46" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
<text x="342" y="159" fill="var(--vp-c-text-1)">Active</text>
<text x="410" y="159" fill="var(--vp-c-text-1)">true from Feb 10, 2020, no end</text>
<text x="342" y="177" fill="var(--vp-c-text-2)">stored by save 85, not withdrawn</text>
<text x="330" y="212" fill="var(--vp-c-text-2)">Read at 46 for Jan 6: the dashed fact. Read at 89 for</text>
<text x="330" y="232" fill="var(--vp-c-text-2)">Jan 6: the middle fact. Read at 89 for Feb 11: Active.</text>
</svg>

On the left, one row holds one status at a time. On the right are the three status facts the store holds for our subject, and each of the three reads on this page picked exactly one of them: the read at 46 got the dashed fact, because save 85 had not happened yet; the read at 89 for January 6 got the middle one; the current read got `Active`.

That gives you two different answers about the past, and you can ask for either. "What was the status on January 6, as far as we know today?" is the middle fact. "What did the store say about January 6 back at position 46?" is the dashed fact. Here the two agree on `Review` and differ only in whether the period has an end, but after a correction to the past they can disagree on the value itself, and both answers stay available. You did not set anything up for this, such as an audit table or a trigger. The one exception is a value removed on request, which leaves a marker in its place; [Protected fields and removal on request](/removal) covers that. The two kinds of time behind these reads get their own page, [Valid time and record time](/valid-time-and-record-time), and [Journal and field history](/history) lists all three status facts in one request.

## Root records and related records

So far we have kept only the subject's own facts. Now count everything `current` returned, first the facts and then the records they are about:

```console
$ api current "$S" | jq '.records | length'
168
$ api current "$S" | jq '[.records[].entityId] | unique | length'
131
```

That is 168 facts about 131 records, far more than the eight facts we have looked at. A subject in the playground is not one record. It is a main record, which we call the **root record**, plus the records that belong to it: the worker's placements, the tasks in each placement, the steps of each task and so on. Each of those records has an ID that starts with the root's ID. This filter replaces the numbers in the IDs with `N` and counts the records of each kind:

```console
$ api current "$S" \
    | jq -c '[.records[].entityId] | unique | map(sub("^acct/deep-1/pl:00000001"; "") | sub("^$"; "(root)") | gsub(":[0-9]+"; ":N")) | group_by(.) | map({(.[0]): length}) | add'
{"(root)":1,"/custom:N":7,"/placement:N":2,"/placement:N/task:N":6,"/placement:N/task:N/file:N":2,"/placement:N/task:N/subtask:N":31,"/placement:N/task:N/subtask:N/field:N":76,"/placement:N/task:N/verification:N":6}
```

Drawn as a tree, with the facts each kind of record holds, the subject looks like this:

<svg role="img" viewBox="0 0 720 440" style="max-width:100%;height:auto" font-family="inherit" font-size="13" xmlns="http://www.w3.org/2000/svg">
<title>Subject acct/deep-1/pl:00000001 as a tree: the root record, 2 placements, 7 custom records, 6 tasks, 31 subtasks, 76 fields, 6 verifications and 2 files, 131 records and 168 facts in all.</title>
<g fill="none" stroke="var(--vp-c-divider)" stroke-width="1.5">
<path d="M360 58 V76 H220 V96"/>
<path d="M360 58 V76 H500 V96"/>
<path d="M220 144 V184"/>
<path d="M220 230 V248 H120 V268"/>
<path d="M220 230 V248 H360 V268"/>
<path d="M220 230 V248 H600 V268"/>
<path d="M120 316 V356"/>
</g>
<rect x="210" y="10" width="300" height="48" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
<text x="360" y="30" text-anchor="middle" fill="var(--vp-c-text-1)">acct/deep-1/pl:00000001</text>
<text x="360" y="49" text-anchor="middle" fill="var(--vp-c-text-2)">root record: 8 facts</text>
<rect x="120" y="96" width="200" height="48" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="220" y="116" text-anchor="middle" fill="var(--vp-c-text-1)">/placement:N</text>
<text x="220" y="135" text-anchor="middle" fill="var(--vp-c-text-2)">2 records, 8 facts</text>
<rect x="400" y="96" width="200" height="48" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="500" y="116" text-anchor="middle" fill="var(--vp-c-text-1)">/custom:N</text>
<text x="500" y="135" text-anchor="middle" fill="var(--vp-c-text-2)">7 records, 7 facts</text>
<rect x="120" y="184" width="200" height="46" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="220" y="203" text-anchor="middle" fill="var(--vp-c-text-1)">/task:N</text>
<text x="220" y="222" text-anchor="middle" fill="var(--vp-c-text-2)">6 records, 30 facts</text>
<rect x="20" y="268" width="200" height="48" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="120" y="288" text-anchor="middle" fill="var(--vp-c-text-1)">/subtask:N</text>
<text x="120" y="307" text-anchor="middle" fill="var(--vp-c-text-2)">31 records, 31 facts</text>
<rect x="260" y="268" width="200" height="48" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="360" y="288" text-anchor="middle" fill="var(--vp-c-text-1)">/verification:N</text>
<text x="360" y="307" text-anchor="middle" fill="var(--vp-c-text-2)">6 records, 6 facts</text>
<rect x="500" y="268" width="200" height="48" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="600" y="288" text-anchor="middle" fill="var(--vp-c-text-1)">/file:N</text>
<text x="600" y="307" text-anchor="middle" fill="var(--vp-c-text-2)">2 records, 2 facts</text>
<rect x="20" y="356" width="200" height="48" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="120" y="376" text-anchor="middle" fill="var(--vp-c-text-1)">/field:N</text>
<text x="120" y="395" text-anchor="middle" fill="var(--vp-c-text-2)">76 records, 76 facts</text>
<text x="260" y="376" fill="var(--vp-c-text-1)">In all: 131 records and 168 facts,</text>
<text x="260" y="395" fill="var(--vp-c-text-1)">read together at position 89.</text>
</svg>

Each box adds one part to the ID of the box above it, so a field's ID reads like a path: `acct/deep-1/pl:00000001/placement:1/task:1/subtask:1/field:1`. Most of the subject's facts are in the lower boxes, and only 8 of the 168 are on the root record.

A related record has facts of its own, with attributes in its own namespace. Here is the first task:

```console
$ api current "$S" \
    | jq -c '.records[] | select(.entityId == "acct/deep-1/pl:00000001/placement:1/task:1") | {attribute, value}'
{"attribute":":task/form","value":"acct/deep-1/form:00000001"}
{"attribute":":task/progress-denominator","value":"6"}
{"attribute":":task/progress-numerator","value":"6"}
{"attribute":":task/started-on","value":"2020-01-06"}
{"attribute":":task/status","value":"completed"}
```

Two things in this output are easy to misread. `:task/form` holds `acct/deep-1/form:00000001`, which is not under the subject's ID: it is a form that the whole account shares, and the task refers to it by its ID. And the progress values come back as the text `"6"` although the store holds them as integers, because the playground's reply gives every value as plain JSON without its type. If you compare values in jq, write `.value == "6"`, not `.value == 6`. [Value types](/value-types) shows how to get the type back.

`current` always reads a whole subject. To read one related record on its own, use the Console's `read_entity` tool, which takes any record's ID. Here is the first placement, with the type of each value:

```console
$ tool read_entity '{"entity":"acct/deep-1/pl:00000001/placement:1"}' | jq -c '.facts[] | {attribute, type, value}'
{"attribute":":placement/client","type":"ref","value":"acct/deep-1/client:00000001"}
{"attribute":":placement/employer","type":"ref","value":"acct/deep-1/employer:00000001"}
{"attribute":":placement/job-type","type":"ref","value":"acct/deep-1/job-type:00000001"}
{"attribute":":placement/start-date","type":"string","value":"2020-01-06"}
```

Three of the placement's four facts are `ref` values that point outside the subject, at a client, an employer and a job type that the account keeps once and every placement shares. So a subject is the records under its root ID, and it points at shared records instead of copying them.

All 131 records came back in one request, read at one position. In a relational database this subject would usually live in several tables, one for placements, one for tasks and so on, and you would join them or query each table inside one transaction to get a consistent picture. Here the whole reply carries one `position`, so no record in it comes from a later save than another.

Not every subject is this big. Run the same count for the first subject of three accounts:

```console
$ for a in deep-1 wide-2 small-3; do
    api current '{"accountId":"'$a'","subjectId":"acct/'$a'/pl:00000001"}' \
        | jq -c --arg a "$a" '{account: $a, records: ([.records[].entityId] | unique | length), facts: (.records | length)}'
done
{"account":"deep-1","records":131,"facts":168}
{"account":"wide-2","records":1,"facts":4}
{"account":"small-3","records":21,"facts":39}
```

The subject in `wide-2` is a root record with four facts and nothing under it. The one in `small-3` has 21 records. The store holds all three side by side, and none of them needed a table or a migration to have the shape it has. [Accounts and IDs](/accounts) explains why the playground's accounts come in these three shapes.

You might wonder how `current` knew which 131 records belong to our subject. It did not search for IDs that start with the subject's ID. The playground generated these records, keeps a list of their IDs, and asks the store for all of them in one read. The shared start of the IDs is a naming convention that lets you see the account and the owning subject in every ID. In your own code you can read a list of records the same way, with the SDK's `entities`, which we try next, or you can link records with `ref` values and follow the links with `reach`, which [Value types](/value-types) shows.

## Facts in the SDK

The examples in this section run against an empty in-memory store, as on the last page. Save one fact about our subject and read the subject back with `entity`:

<<< @/snippets/guide/facts.ts#first

```text
1 :subject/status { type: 'string', value: 'Review' }
```

We get one fact back, with its value typed as on the last page. The SDK's fact has the same parts as the playground's. Print its ID and subject, then the end of its valid time and whether it became true at the moment it was recorded, and last the names of all its fields:

<<< @/snippets/guide/facts.ts#shape

```text
01M8Z5FJQ09DXA253ZTN6FP4QC acct/deep-1/pl:00000001
null true
id entityId attribute value recordedAt validFrom validTo createdBy retractedAt entityType schemaVersion txId retractTxId
[ true, true, true, true, true ]
```

The first value is the fact's own ID, a 26-character ID that is new every time you run the program, so yours will differ. `validTo` is empty, so the status has no end. The SDK gives optional fields such as `validTo` as Effect `Option` values, and `Option.getOrNull` turns one into the value or `null`. The `true` says that `validFrom` equals `recordedAt`: when a save does not say from when a fact is true, the store fills in the time of the save. In this in-memory store the two are the same number. On Datomic they can differ, because the default valid time is taken when the save is prepared and the record time is assigned when it commits. So when the business date matters, set `validFrom` yourself, as we do below.

The third line shows that the SDK's fact has thirteen fields, six more than the playground's reply. The last line checks five of them, `createdBy`, `retractedAt`, `retractTxId`, `entityType` and `schemaVersion`, and all five are empty on this fact; we come back to them below the table. `entityId`, `attribute` and `validFrom` are the same in both places. The playground's other four fields differ in the SDK, and this table shows how; the last row is the one to remember when you move from the playground to the SDK:

| Playground reply   | SDK fact                | Difference                                                                                                                                     |
| ------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`            | `value`                 | The SDK gives `{ type, value }`, the playground the plain value.                                                                               |
| `validTo`          | `validTo`               | The SDK gives an `Option`, the playground a number or `null`.                                                                                  |
| `assertionId`      | `id`                    | The same ID under another name.                                                                                                                |
| `recordedPosition` | `txId` and `recordedAt` | The SDK fact names the save by its ID and time. The save's position is on its receipt, which [Saves and receipts](/saves-and-receipts) covers. |

Those five fields were empty because our save gave no label and nothing has withdrawn the fact. `retractedAt` and `retractTxId` get a value when a save withdraws the fact, which [Corrections and retirements](/corrections-and-retirements) shows. `createdBy` holds a label for whoever made the fact: the operation's own `createdBy` if it gives one, otherwise the `actor` the save gives. `entityType` and `schemaVersion` stay empty in every example on this page.

Now save a second fact in a separate call and read the subject again:

<<< @/snippets/guide/facts.ts#second

```text
:subject/note = Waiting for a form
:subject/status = Review
```

The subject has two facts, and we never declared a table or a column for either of them. The attribute `:subject/note` exists because a fact uses it. Saving a different attribute added a fact and left the status alone. If you save `:subject/status` a second time instead, you do not replace the first status: you get two. [Saves and receipts](/saves-and-receipts) shows that and how to replace a value in one save.

The playground's facts are true from January 6, 2020 because the saves that stored them said so. Give `validFrom` on the operation and the fact is true from that date, while `recordedAt` still says when the store was told:

<<< @/snippets/guide/facts.ts#valid-from

```text
2020-01-06T00:00:00.000Z true
```

The role is true from January 6, 2020, and `recordedAt` is later than that, so the second value is `true`. This is how you enter something that happened before you heard about it, such as a form signed on paper in January and typed in later: the fact says when the role started, and the store still records when it learned that. [Valid time and record time](/valid-time-and-record-time) shows how a read uses each of the two dates.

You do not create a subject before you use it, in the same way that you do not declare a column. A subject exists as soon as one fact names its ID. To check that, save a fact about a second subject and count the facts of each:

<<< @/snippets/guide/facts.ts#other

```text
1 3
```

The second subject has its one fact. Ours has three, the status, the note and the role from the `validFrom` example, and the save about the other subject did not touch them.

To read several records in one call, which is what the playground does for the 131 records of a subject, pass a list of IDs to `entities`. Here we ask for subject 2, a subject nobody has saved, and subject 1:

<<< @/snippets/guide/facts.ts#entities

```text
[ 1, 0, 3 ]
```

You get one list of facts per ID, in the order you asked. The ID with no facts gets an empty list in its place instead of being left out, so the answers stay lined up with your IDs and you can match them by index.

## Attribute names

Every attribute name in the playground has the same shape: a colon, a namespace, a slash and a name, as in `:subject/status`. The namespace says what kind of record the attribute describes. Here are all the namespaces in subject 1's reply:

```console
$ api current "$S" | jq -c '[.records[].attribute | split("/")[0]] | unique'
[":custom",":field",":file",":placement",":subject",":subtask",":task",":verification"]
```

There is one namespace for each kind of record in the tree above: `:subject/` attributes on the root record, `:task/` attributes on tasks, `:placement/` on placements, and so on. So from any single fact you can tell what kind of record it is about without reading the record. We recommend this shape for every attribute you make. The Console's tools that save facts require it: a lowercase letter after the colon, then lowercase letters, digits and hyphens on both sides of the slash (the pattern `^:[a-z][a-z0-9-]*/[a-z0-9-]+$`). They also refuse names the system keeps for itself, such as `:subject/account` and anything under `:_`, `:triplex`, `:db/` or `:tenant/`. Either way the code is `InvalidAttribute`. The SDK itself is less strict, as the next example shows, so if you want a naming rule in your own application, check it there.

The SDK does not check attribute names against a list, because there is no list to check against: an attribute exists as soon as a fact uses it. That is convenient until you make a typo. Here we save subject 2's status under a misspelled name, then list its attributes and read its status:

<<< @/snippets/guide/facts.ts#typo

```text
[ ':subject/status', ':subject/stauts' ]
[ 'Active' ]
```

The save succeeded with no error. Subject 2 now has a `:subject/status` and a `:subject/stauts`, and a read of the status still finds `Active`, because the `Review` we meant to save went to the misspelled attribute. To avoid this, keep your attribute names as constants in one place in your code, the way the playground keeps its `:subject/` names in one object, and build every operation from those constants. To clean up a fact saved under a wrong name, withdraw it, as shown in [Corrections and retirements](/corrections-and-retirements).

## Unknown subjects and refused requests

Ask the SDK for an ID that nobody has saved, and you get an empty list, not an error:

<<< @/snippets/guide/facts.ts#unknown

```text
[]
```

The playground's stack behaves the same way. The account `deep-1` has 16 subjects, so there is no subject 17, and the Console's `read_entity` tool, which goes straight to the store, reads it as a record with no facts:

```console
$ tool read_entity '{"entity":"acct/deep-1/pl:00000017"}' | jq -c '{entity, factCount, facts}'
{"entity":"acct/deep-1/pl:00000017","factCount":0,"facts":[]}
```

To the store, a subject with no facts and a subject that was never saved read the same way. That means a mistyped ID also reads as an empty subject, so when you write your own service, checking that an ID is real is your application's job.

The playground's API does that check for you, because its invented data has a fixed list of subjects. Ask `current` for the same subject 17:

```console
$ api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000017"}' | jq -c '.error'
{"code":"SubjectNotFound","message":"Choose a subject in this account"}
```

The playground answers with HTTP status 404 and the code `SubjectNotFound`. You get the same answer if you pass `current` the ID of a related record, such as the first placement, because `current` takes only the ID of a subject's root record:

```console
$ api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001/placement:1"}' | jq -c '.error'
{"code":"SubjectNotFound","message":"Choose a subject in this account"}
```

For a placement or a task on its own, use `read_entity` as we did above, or the SDK's `entity`.

The other mistake that is easy to make is to keep the subject ID and change only the account, for example when you copy a request and edit one field. Subject IDs include their account, so subject 1 of `deep-1` is not in `wide-2`:

```console
$ api current '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001"}' | jq -c '.error'
{"code":"SubjectNotFound","message":"Choose a subject in this account"}
```

The answer is the same 404. The account in `accountId` and the `acct/.../` part of the ID must match, so change both together. Every refusal has the same `code` and `message` fields, and [Error codes](/error-codes) lists them all.

We have been reading values without saying much about what a value can be: text, an integer that arrived as `"6"`, a reference to a client record. That is next, in [Value types](/value-types).
