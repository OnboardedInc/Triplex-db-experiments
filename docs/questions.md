---
description: How to ask a question across every subject of an account, at a chosen position and valid time, which of two routes answers it, what each route can do, and which questions are refused in 0.1.
---

# Questions across subjects

Every read so far named its subjects: one subject, or at most sixteen in a `query`. This page drops that requirement. A **question across subjects** asks about every record of one kind in one account, such as "how many subjects are in review", "which ones", and "how did that look last Sunday", without you listing a single ID.

By the end of the page you will be able to ask those questions, and to read from each reply how the store answered and exactly which state of the data the answer describes. That second part is the difference from what you are used to. In SQL you would run `SELECT count(*) ... WHERE status = 'Review'` and then a second `SELECT id ...` for the list. The two statements run at different moments, so a save between them can leave you with a count of 10 and a list of 11, and once statuses change, last week's answer is gone. Here every answer states the position and the valid time it holds for. A count and its list can be pinned to the same state, and the same question asked of last week gives last week's answer.

## Kinds

A question needs to know which records it is about. You name an account, and inside it a **kind**: the records whose IDs start with the same text after `acct/<account>/`. A kind is an ID prefix and nothing more, so it is not one of the entity types from the last section, and a question needs no definition to exist. We met the Console tool `list_kinds` on [Accounts and IDs](/accounts), where it listed every kind in `deep-1`. Here we only need the two `pl:` lines:

```console
$ tool list_kinds '{"account":"deep-1"}' | jq -c '.kinds[] | select(.prefix == "pl:") | {prefix, shape, ids}'
{"prefix":"pl:","shape":"pl:{8 digits}","ids":16}
{"prefix":"pl:","shape":null,"ids":2076}
```

Our subjects are the `pl:` records, and `pl:` appears twice: 16 IDs with the shape `pl:{8 digits}` and 2,076 without it. The 2,060 extra IDs are records that belong to a subject and sit under its ID. Ask for the first four IDs that start with `pl:` and you can see them:

```console
$ tool list_ids '{"account":"deep-1","prefix":"pl:","limit":4}' | jq -r '.ids[]'
acct/deep-1/pl:00000001
acct/deep-1/pl:00000001/custom:1
acct/deep-1/pl:00000001/custom:2
acct/deep-1/pl:00000001/custom:3
```

A **shape** narrows the prefix to IDs of one exact form. `pl:{8 digits}` means `pl:` followed by exactly eight digits and nothing after them, so it keeps the 16 subject records and drops everything filed under them. Shapes take three tokens: `{N digits}` for exactly N digits (1 to 32), `{digits}` for any number of digits, and `{segment}` for any run of characters other than `:` and `/`. Every other character in a shape is matched as written.

There is no table to create and no type to register before you can ask about a kind. The kind is read straight from the IDs, so the IDs you choose when you save decide what you can ask about later: a record saved under a predictable prefix is a record you can count.

Before you ask about a kind, it helps to see what its records hold. `describe_kind` samples the first records of a kind and lists their attributes with a couple of example values:

```console
$ tool describe_kind '{"account":"deep-1","prefix":"pl:","shape":"pl:{8 digits}"}' \
    | jq -c '.attributes[] | {attribute, valueTypes, examples: .examples[:2]}'
{"attribute":":subject/account","valueTypes":["ref"],"examples":["acct/deep-1/directory"]}
{"attribute":":subject/first-name","valueTypes":["string"],"examples":["Vexari"]}
{"attribute":":subject/last-name","valueTypes":["string"],"examples":["03EWC01","0X0D6Z7"]}
{"attribute":":subject/name","valueTypes":["string"],"examples":["Vexari 03EWC01","Vexari 0X0D6Z7"]}
{"attribute":":subject/note","valueTypes":["string"],"examples":["Log-11a2vw8","Log-1wh8lfq"]}
{"attribute":":subject/protected-code","valueTypes":["string"],"examples":["SYNTHETIC-PRIVATE-0uexr60","SYNTHETIC-PRIVATE-00eg89i"]}
{"attribute":":subject/role","valueTypes":["string"],"examples":["Crew-11n2gnj","Crew-0uexr60"]}
{"attribute":":subject/status","valueTypes":["string"],"examples":["Active","Review"]}
```

The subjects carry eight attributes, and each one has a single value type. Keep `:subject/status`, `:subject/name` and `:subject/role` in mind, because the rest of the page asks about them. The sample is the first 24 records in ID order by default, so an attribute that only later records carry will not be listed, although you can still ask about it.

## The ask_across_subjects tool

The Console tool `ask_across_subjects` asks a question. Every question on this page is about the subjects of `deep-1`, so we wrap the tool in a small shell function, `ask`, that fills in the account and the kind. It takes the rest of the question as its first argument, and a cursor as an optional second one, which we need later. Define it next to the `tool` function from the [Introduction](/getting-started) and count the subjects:

```console
$ ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1${2:+,\"cursor\":\"$2\"}}"; }
$ ask '"result":"count"' | jq -c '{count, complete, holdsFor: {position: .holdsFor.position, validAt: .holdsFor.validAt}}'
{"count":16,"complete":true,"holdsFor":{"position":89,"validAt":"2020-02-11T00:00:00.000Z"}}
```

Sixteen subjects, and `complete` says the count covers the whole kind. Look at `holdsFor`. The answer tells you the state it describes: the database at position 89, with facts as they were valid on 11 February 2020, which is the playground's "now". Every answer on this page carries those two values. They are how a count and the list behind it can be made to agree, and how you can ask last week's question again next month and get last week's answer.

The shape is the part that is easy to leave out. Ask the same question with the prefix alone:

```console
$ tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:"},"result":"count"}' | jq -c '{count}'
{"count":2076}
```

There is no error, only a count that is wrong for what you meant. If a number looks too large, count by an attribute every subject has, and the records you did not mean to include show up as a group with no value:

```console
$ tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:"},"result":"countByValue","of":":subject/status"}' \
    | jq -c '.groups[]'
{"value":"Active","type":"string","subjects":6}
{"value":"Review","type":"string","subjects":10}
{"value":null,"type":null,"subjects":2060}
```

The 2,060 records with no status are the records filed under the subjects. With the shape back in place, that group disappears, as we will see in [Results](#results).

## Conditions

`where` takes a list of conditions, and a record matches only when all of them hold. Count the subjects whose status is `Review`:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count"' | jq -c '{count}'
{"count":10}
```

Ten of the sixteen. `eq` compares the whole value exactly, including case, so a lower-case `review` matches nothing:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"review"}],"result":"count"' | jq -c '{count}'
{"count":0}
```

Add a second condition and both must hold. Here we keep the subjects in review whose name starts with `Vexari 0`:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"},{"attribute":":subject/name","op":"prefix","value":"Vexari 0"}],"result":"count"' \
    | jq -c '{count}'
{"count":8}
```

There are six operators in Triplex 0.1. The table lists each with what it matches. Read down the right-hand column for an example you can paste into a `where` list:

| `op`      | Matches a record when                                                                                                              | Example                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `eq`      | The attribute has exactly this value.                                                                                              | `{"attribute":":subject/status","op":"eq","value":"Review"}`             |
| `in`      | The attribute has one of the listed values, 1 to 64 of them.                                                                       | `{"attribute":":subject/status","op":"in","values":["Active","Review"]}` |
| `range`   | The value lies between `from` and `to`, both included unless you set `fromExclusive` or `toExclusive`. Either end can be left out. | `{"attribute":":subject/name","op":"range","from":"Vexari 1"}`           |
| `prefix`  | A text value starts with this text.                                                                                                | `{"attribute":":subject/name","op":"prefix","value":"Vexari 0"}`         |
| `exists`  | The attribute has any value.                                                                                                       | `{"attribute":":subject/note","op":"exists"}`                            |
| `missing` | The attribute has no value.                                                                                                        | `{"attribute":":subject/status","op":"missing"}`                         |

Try two of them. Every subject is either `Active` or `Review`, and six names sort at or after `Vexari 1`:

```console
$ ask '"where":[{"attribute":":subject/status","op":"in","values":["Active","Review"]}],"result":"count"' | jq -c '{count}'
{"count":16}
$ ask '"where":[{"attribute":":subject/name","op":"range","from":"Vexari 1"}],"result":"count"' | jq -c '{count}'
{"count":6}
```

`range` on text compares in character order, which is why `Vexari 1...` names fall after `"Vexari 1"`. It also works on integers, numbers and dates.

You might wonder whether "between" includes its ends. It does, and you can switch that off for either end. A range from one subject's exact name to the same name finds that one subject, and the same range with `toExclusive` finds nobody:

```console
$ ask '"where":[{"attribute":":subject/name","op":"range","from":"Vexari 0X0D6Z7","to":"Vexari 0X0D6Z7"}],"result":"count"' | jq -c '{count}'
{"count":1}
$ ask '"where":[{"attribute":":subject/name","op":"range","from":"Vexari 0X0D6Z7","to":"Vexari 0X0D6Z7","toExclusive":true}],"result":"count"' | jq -c '{count}'
{"count":0}
```

`missing` is the operator that finds records lacking something. On the kind without its shape, it finds exactly the 2,060 records we met in the last section:

```console
$ tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:"},"where":[{"attribute":":subject/status","op":"missing"}],"result":"count"}' \
    | jq -c '{count}'
{"count":2060}
```

Two mistakes give you a count of zero instead of an error, so it helps to see them once. The first is a misspelled attribute name:

```console
$ ask '"where":[{"attribute":":subject/stauts","op":"eq","value":"Review"}],"result":"count"' | jq -c '{count}'
{"count":0}
```

The store holds facts under any attribute name you give it, so it cannot tell a misspelling from an attribute that no subject happens to have. The second is a value of the wrong type. The tool reads a bare `5` as an integer, and no subject has an integer status:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":5}],"result":"count"' | jq -c '{count}'
{"count":0}
```

That second mistake comes from how the Console reads a bare value. `true` and `false` become yes/no values, a whole number becomes an integer, any other number a number, text that looks like an ID (`acct/<account>/...`) a reference, and everything else text. When that guess is wrong, write the value with its type, as `{"type":"text","value":"Review"}`. The types are `text`, `reference`, `integer`, `number`, `date` and `boolean`.

`:subject/account` shows why the type matters. It is a reference, and the bare ID `acct/deep-1/directory` is read as a reference, so every subject matches. Say the same ID is text and nothing matches, because a text value never equals a reference:

```console
$ ask '"where":[{"attribute":":subject/account","op":"eq","value":"acct/deep-1/directory"}],"result":"count"' | jq -c '{count}'
{"count":16}
$ ask '"where":[{"attribute":":subject/account","op":"eq","value":{"type":"text","value":"acct/deep-1/directory"}}],"result":"count"' | jq -c '{count}'
{"count":0}
```

So a zero count has three common causes: a misspelled attribute, a value of the wrong type, and a value that no subject has. For the first two the reply usually carries a clue in its `route` field. A misspelled name is never a declared attribute, and a wrong type on a declared attribute is named as such. We read those clues in [The index route and the sweep route](#the-index-route-and-the-sweep-route).

## Results

`result` says what you want back. Leave it out and you get the matching IDs, `limit` at a time (50 by default, at most 1,000):

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":3' \
    | jq -c '{ids: [.rows[].id], complete, stoppedBy}'
{"ids":["acct/deep-1/pl:00000002","acct/deep-1/pl:00000003","acct/deep-1/pl:00000005"],"complete":false,"stoppedBy":"rows"}
```

Three IDs in ID order. `complete` is `false` because more subjects match, and `stoppedBy` says why the reply stopped: it reached the three rows we asked for. The order is always ID order in 0.1; the Console has no option to sort a list by a value, so if you want the rows by name, sort them after you have read every page.

An ID on its own rarely answers the question you had. Name up to eight attributes in `columns` and each row brings their values with it:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"columns":[":subject/name",":subject/role"],"limit":3' \
    | jq -c '.rows[] | {id, columns}'
{"id":"acct/deep-1/pl:00000002","columns":{":subject/name":["Vexari 0X0D6Z7"],":subject/role":["Crew-0uexr60"]}}
{"id":"acct/deep-1/pl:00000003","columns":{":subject/name":["Vexari 0SBYL5N"],":subject/role":["Crew-00eg89i"]}}
{"id":"acct/deep-1/pl:00000005","columns":{":subject/name":["Vexari 0UEXR60"],":subject/role":["Crew-1c40y6k"]}}
```

Each column is a list, because an attribute can hold more than one value at once; the values come sorted and without repeats. The values were read at the same position and valid time as the conditions, so a name in this list is the name the subject had in the state the answer describes. Each row also carries a link that opens the subject in the Console at that same state:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":1' | jq -r '.rows[0].consoleLink'
http://127.0.0.1:4187/accounts/deep-1/subjects/2?recorded=89&valid=2020-02-11T00%3A00%3A00.000Z
```

When you want numbers instead of rows, `count` gives one number and `countByValue` counts the subjects for each value of the attribute you name in `of`:

```console
$ ask '"result":"countByValue","of":":subject/status"' | jq -c '.groups[]'
{"value":"Active","type":"string","subjects":6}
{"value":"Review","type":"string","subjects":10}
```

Six and ten, which adds up to the sixteen we counted first, and with the shape in place there is no group without a value. When the sweep answers it, a count by value is refused with `GroupLimitExceeded` once there would be more than 1,000 different values, so add a condition to narrow it. Do not rely on the order of the groups either; it is not fixed in 0.1.

| `result`       | What comes back                                                                    |
| -------------- | ---------------------------------------------------------------------------------- |
| Left out       | `rows`: matching IDs in ID order, `limit` at a time, with any `columns` you named. |
| `count`        | `count`: the number of matching subjects.                                          |
| `countByValue` | `groups`: one per value of `of`, with a `null` group for records that have none.   |

## Pages and cursors

The list of subjects in review stopped after three. Its reply also has a `next` value. Send it back as the cursor, with the same question, and you get the next page:

```console
$ N=$(ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":3' | jq -r '.next')
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":3' "$N" \
    | jq -c '{ids: [.rows[].id], position: .holdsFor.position}'
{"ids":["acct/deep-1/pl:00000006","acct/deep-1/pl:00000008","acct/deep-1/pl:00000009"],"position":89}
```

The next three, and still position 89. You might wonder how the second request knew which position the first one used. The cursor carries it. It is base64 text around a small JSON object, so you can look inside:

```console
$ echo "$N" | jq -cR 'gsub("-";"+") | gsub("_";"/") | @base64d | fromjson | {route, position, validAt}'
{"route":"index","position":89,"validAt":1581379200000}
```

Position 89 and the valid time 11 February 2020, in milliseconds. Every later page is read at that position and valid time, even when other saves have committed since the first page, so the pages add up to one list of one state. This is the same guarantee as the query cursor in [Positions and pinned reads](/pinned-reads), applied to a whole account.

To read every page, keep asking until `next` is `null`. One reply needs handling on the way. A question that starts on the index can be moved to the sweep partway through, when a later index page is refused in a way that allows it; that reply has `route.restarted` set to `true` and starts the list again from the beginning, at the same position and valid time. When you see it, throw away the rows you collected from earlier pages and carry on from that reply. Here is the loop with four IDs per page, printing a line when that happens:

```console
$ C=""
$ while :; do
    R=$(ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":4' "$C")
    echo "$R" | jq -r 'select(.route.restarted) | "restarted on the sweep: discard the pages above"'
    echo "$R" | jq -c '[.rows[].id | ltrimstr("acct/deep-1/")]'
    C=$(echo "$R" | jq -r '.next // empty')
    [ -z "$C" ] && break
  done
["pl:00000002","pl:00000003","pl:00000005","pl:00000006"]
["pl:00000008","pl:00000009","pl:00000011","pl:00000012"]
["pl:00000014","pl:00000015"]
```

Ten IDs over three pages, the same ten the count reported, and no restart. `askAll` in the SDK, at the end of this page, discards the earlier pages for you when a restart happens. The page size is not part of the question, so you can change `limit` between pages.

The conditions are part of the question, though. A common slip is to reuse a cursor after editing the question, so try it: send the `Review` cursor with a question about `Active`:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Active"}],"limit":3' "$N" \
    | jq -c '.error | {code, explanation}'
{"code":"CursorMismatch","explanation":"This page marker belongs to another question, account or position, or it was changed. Start the question again from its first page."}
```

The cursor holds a hash of the question it belongs to, so the store refuses it instead of mixing pages of two questions. The other slip is to send a cursor together with a position or valid time of your own:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":3,"basis":{"position":89}' "$N" \
    | jq -c '.error'
{"code":"InvalidInput","message":"A cursor keeps its first page's position and valid time; leave basis out when you pass cursor"}
```

The cursor already fixes both, so the Console refuses the pair, and the message says to leave `basis` out.

## Position and valid time

So far every question was answered at the latest position and the playground's "now". `basis` lets you choose both, with the same fields as the reads in [Valid time and record time](/valid-time-and-record-time): `position` or `recordedAt` for the state of the records, and `validAt` for the date the facts should be valid on.

In [Positions and pinned reads](/pinned-reads) we saw that commit 85 changed the status of every subject in `deep-1`. Ask for the split of statuses at four positions, before and after it:

```console
$ for p in 10 84 85 89; do
    ask '"result":"countByValue","of":":subject/status","basis":{"position":'$p'}' \
      | jq -c '{position: .holdsFor.position, groups: [.groups[] | {value, subjects}]}'
  done
{"position":10,"groups":[{"value":"Active","subjects":6},{"value":"Review","subjects":4}]}
{"position":84,"groups":[{"value":"Active","subjects":10},{"value":"Review","subjects":6}]}
{"position":85,"groups":[{"value":"Active","subjects":6},{"value":"Review","subjects":10}]}
{"position":89,"groups":[{"value":"Active","subjects":6},{"value":"Review","subjects":10}]}
```

At position 10 only ten subjects existed. At 84 six were in review, and from 85 on, ten. Nothing was copied or archived to make these answers possible; each one is the account as it stood after that commit.

From the counts alone you would guess that commit 85 moved four subjects into review. Ask for the lists instead of the counts and you see something else:

```console
$ for p in 84 85; do
    ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"basis":{"position":'$p'}' \
      | jq -c '{position: .holdsFor.position, ids: [.rows[].id | ltrimstr("acct/deep-1/pl:")]}'
  done
{"position":84,"ids":["00000001","00000004","00000007","00000010","00000013","00000016"]}
{"position":85,"ids":["00000002","00000003","00000005","00000006","00000008","00000009","00000011","00000012","00000014","00000015"]}
```

No subject is in both lists. Commit 85 flipped every subject's status: the six in review became `Active`, and the ten that were `Active` went into review, so the count moved by four while all sixteen subjects changed. Two counts can hide a change like that. The lists at the two positions show it, and you can still ask for them long after the commit.

<svg role="img" viewBox="0 0 720 260" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>The account's positions 10, 84, 85 and 89 on one line, with the subjects in review at each, and which route answers a status question at each</title>
<text x="110" y="34" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-text-1)">Review: 4 of 10</text>
<text x="280" y="34" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-text-1)">Review: 6 of 16</text>
<text x="450" y="34" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-brand-1)">Review: 10 of 16</text>
<text x="620" y="34" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-brand-1)">Review: 10 of 16</text>
<line x1="30" y1="80" x2="690" y2="80" style="stroke:var(--vp-c-text-2);stroke-width:2"/>
<circle cx="110" cy="80" r="7" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-1);stroke-width:2"/>
<circle cx="280" cy="80" r="7" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-1);stroke-width:2"/>
<circle cx="450" cy="80" r="7" style="fill:var(--vp-c-brand-1);stroke:var(--vp-c-brand-1);stroke-width:2"/>
<circle cx="620" cy="80" r="7" style="fill:var(--vp-c-brand-1);stroke:var(--vp-c-brand-1);stroke-width:2"/>
<text x="110" y="60" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">position 10</text>
<text x="280" y="60" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">position 84</text>
<text x="450" y="60" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">position 85</text>
<text x="620" y="60" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">position 89</text>
<text x="110" y="110" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">10 subjects</text>
<text x="110" y="128" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">exist so far</text>
<text x="280" y="110" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">recorded 9 Feb,</text>
<text x="280" y="128" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">old statuses</text>
<text x="450" y="110" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">every status changes,</text>
<text x="450" y="128" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">valid from 10 Feb</text>
<text x="620" y="110" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">the head; the index</text>
<text x="620" y="128" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">answers from here</text>
<rect x="30" y="170" width="535" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="297" y="193" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">positions 1 to 88: a status or name condition goes to the sweep</text>
<rect x="575" y="170" width="115" height="36" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1)"/>
<text x="632" y="193" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-brand-1)">89: the index</text>
<text x="360" y="240" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Not to scale. Each count is the Review count at that position, valid 11 Feb.</text>
</svg>

Read the top row from left to right: the same question gives a different answer at each position, and each of those answers stays fixed. The bottom band is about cost, not correctness. A condition on a declared attribute is answered from the index only from position 89; before that, the same question is answered by reading every subject. We come back to it in the next section.

Because each of those answers stays fixed, a number you publish can be checked later. Store the position and the valid time next to it, `89` and 11 February 2020 next to "10 in review", and anyone can ask the same question with those two values next month and get 10 again, however many saves have committed since. Both values matter. The position fixes what was on record, and the valid time fixes which date the facts had to be true on; leave the valid time out and the Console uses its present, which on the playground stays at 11 February but in an ordinary service is the current clock, so the same position can give a different count tomorrow. The four counts further down show one position giving two different answers. With an ordinary table you would have to have saved a copy of the rows on the day.

You will not always know a position. Someone asks "how many were in review on our records as of 10 February?", and what you have is a date. `recordedAt` takes that date, and the answer tells you which position it stood for:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","basis":{"recordedAt":"2020-02-10T00:00:00Z"}' \
    | jq -c '{count, position: .holdsFor.position}'
{"count":10,"position":88}
```

Position 88, not 85. Four commits share the record time 10 February, as [Positions and pinned reads](/pinned-reads) showed, and a record time takes all of them. Keep the `88` from this reply rather than the date, together with the reply's valid time, and a later run of the report reads exactly the same commits on the same date.

A position after the last commit is refused, not quietly read at the head. This playground's last position is 89:

```console
$ ask '"result":"count","basis":{"position":120}' | jq -c '.error'
{"code":"InvalidInput","message":"Position 120 is after the head 89"}
```

Positions count the commits of one database, so on the playground, where nothing new is being saved, a number past 89 was mistyped or came from another database.

A position fixes what was on record. `validAt` picks the date the facts should be true on. The two are separate, and crossing them shows the difference. Count the subjects in review at positions 84 and 89, each on 9 and on 11 February:

```console
$ for p in 84 89; do for v in 2020-02-09 2020-02-11; do
    ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","basis":{"position":'$p',"validAt":"'$v'"}' \
      | jq -c '{position: .holdsFor.position, validAt: .holdsFor.validAt[0:10], count}'
  done; done
{"position":84,"validAt":"2020-02-09","count":6}
{"position":84,"validAt":"2020-02-11","count":6}
{"position":89,"validAt":"2020-02-09","count":6}
{"position":89,"validAt":"2020-02-11","count":10}
```

Three of the four answers are 6, for two different reasons. This table puts the four answers side by side; compare the rows to see what each one means:

| Position | Valid on | In review | What the question means                                                               |
| -------- | -------- | --------- | ------------------------------------------------------------------------------------- |
| 84       | 9 Feb    | 6         | What we had on record on 9 February, about 9 February.                                |
| 84       | 11 Feb   | 6         | What we had on record on 9 February, about 11 February. The change was not saved yet. |
| 89       | 9 Feb    | 6         | What we have on record now, about 9 February. The change applies from 10 February.    |
| 89       | 11 Feb   | 10        | What we have on record now, about 11 February.                                        |

The second and third rows are the useful ones. "Who did our records say was in review?" and "who was in review on that date, as we know it today?" are different questions, and once a change is saved late or backdated they give different answers. A question here can ask either one.

One more thing follows from asking at a valid time. A record counts as a subject of the answer only if it has at least one fact valid at that time. The playground's facts start in January 2020, so a question about mid-2019 finds nothing:

```console
$ ask '"result":"count","basis":{"validAt":"2019-06-01"}' | jq -c '{count}'
{"count":0}
```

### A past position and a past valid time in one question

The first row of the table above already set both values in one `basis`. Ask for a list instead of a count, on a date where the old records and the current ones disagree, and you get the full question: which subjects were `Active` on 10 February, as our records stood at position 84, on 9 February, before the change was saved? Ask that, then ask about the same date as the records stand now:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Active"}],"basis":{"position":84,"validAt":"2020-02-10"}' \
    | jq -c '{position: .holdsFor.position, validAt: .holdsFor.validAt[0:10], route: .route.code, ids: [.rows[].id | ltrimstr("acct/deep-1/pl:")]}'
{"position":84,"validAt":"2020-02-10","route":"sweep","ids":["00000002","00000003","00000005","00000006","00000008","00000009","00000011","00000012","00000014","00000015"]}
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Active"}],"basis":{"validAt":"2020-02-10"}' \
    | jq -c '{position: .holdsFor.position, validAt: .holdsFor.validAt[0:10], route: .route.code, ids: [.rows[].id | ltrimstr("acct/deep-1/pl:")]}'
{"position":89,"validAt":"2020-02-10","route":"index","ids":["00000001","00000004","00000007","00000010","00000013","00000016"]}
```

The same question about the same date gives two lists with no subject in common. On 9 February our records said ten subjects would be `Active` on 10 February; the records as they stand now say it was six different ones. Both answers are exact, and each reply states the position and valid time it holds for, so neither can be mistaken for the other.

In an ordinary SQL table the first list is gone as soon as commit 85 overwrites the statuses. To answer it later you would have needed two things in place before anyone asked: `valid_from` and `valid_to` columns that your application keeps up to date, for the date axis, and a copy of the table taken on 9 February by a snapshot job or a reporting replica, for the records axis. Here there is no copy and no job. Both lists come from the same database in one request each, for any position and any date, including ones nobody planned to ask about.

Two limits apply in 0.1. `validAt` is one instant, so "who was `Active` at any time in February" is not one question; ask it once for each date you need. And the first reply's `route` is `sweep`: the index answers only from position 89, so a question about an earlier position reads every subject. The next section explains both routes.

## The index route and the sweep route

Every reply says how the store found its answer. Print the `route` of the `Review` count:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count"' \
    | jq -c '{count, route: .route.code, used: .route.used}'
{"count":10,"route":"index","used":"fast answer from the index"}
```

The store keeps an **index** for a few attributes: a structure updated at each commit that finds the records with a given value without reading every record. The database declares which attributes it covers, and `indexed_attributes` lists them:

```console
$ tool indexed_attributes '{"account":"deep-1"}' \
    | jq -c '{attributes: [.attributes[] | {attribute, since}], scope}'
{"attributes":[{"attribute":":subject/status","since":89},{"attribute":":subject/name","since":89}],"scope":"database-wide: one declaration for every account of the one database"}
```

Two attributes, `:subject/status` and `:subject/name`, declared once for every account in the database, and each answers from position 89. Now ask about `:subject/role`, which is not declared:

```console
$ ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count"' \
    | jq -c '{count, route: .route.code, why: .route.indexRefusal.code, subjectsExamined: .progress.subjectsExamined}'
{"count":8,"route":"sweep","why":"AttributeNotIndexed","subjectsExamined":16}
```

You still get an exact answer, by the other route. The **sweep** lists the kind's IDs in order and reads each record at the one position and valid time, using the same code as a pinned read of one subject, which is why it examined all 16. The reply also says why the index did not answer: `AttributeNotIndexed`.

<svg role="img" viewBox="0 0 720 340" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>A question goes to the index route first; if the index refuses with a code, the same question goes to the sweep route at the same position and valid time; both lead to one answer</title>
<defs><marker id="questions-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker></defs>
<rect x="10" y="30" width="180" height="100" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="100" y="56" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-text-1)">Your question</text>
<text x="100" y="78" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">account deep-1</text>
<text x="100" y="96" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">kind pl:{8 digits}</text>
<text x="100" y="114" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">conditions</text>
<rect x="250" y="30" width="240" height="100" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
<text x="370" y="56" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-brand-1)">Index route</text>
<text x="370" y="78" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reads the index kept</text>
<text x="370" y="96" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">at each commit</text>
<text x="370" y="114" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">subjects examined: 0</text>
<rect x="250" y="210" width="240" height="100" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
<text x="370" y="236" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-text-1)">Sweep route</text>
<text x="370" y="258" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">reads each record of the kind</text>
<text x="370" y="276" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">at position 89, valid 11 Feb</text>
<text x="370" y="294" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">subjects examined: 16</text>
<rect x="550" y="30" width="160" height="120" rx="8" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider)"/>
<text x="630" y="56" text-anchor="middle" style="font-size:14px;font-weight:600;fill:var(--vp-c-text-1)">One answer</text>
<text x="630" y="78" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">count or IDs</text>
<text x="630" y="96" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">holdsFor 89,</text>
<text x="630" y="114" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">valid 11 Feb</text>
<text x="630" y="132" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">route and reason</text>
<line x1="190" y1="80" x2="246" y2="80" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#questions-arrow)"/>
<line x1="490" y1="80" x2="546" y2="80" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#questions-arrow)"/>
<line x1="370" y1="130" x2="370" y2="206" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#questions-arrow)"/>
<line x1="490" y1="260" x2="628" y2="154" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#questions-arrow)"/>
<text x="360" y="162" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">refused, with a code</text>
<text x="360" y="180" text-anchor="end" style="font-size:13px;fill:var(--vp-c-text-2)">such as AttributeNotIndexed</text>
<text x="360" y="332" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-2)">Both routes read at the same position and valid time, so they return the same IDs.</text>
</svg>

Follow the arrows from the left. A question goes to the index first, and only a refusal sends it down to the sweep. Either way it ends in the same kind of answer, which tells you the route it took.

That last claim is one you can check. With `route` you can send a question to one route only. Ask for the subjects in review both ways:

```console
$ for r in index sweep; do
    ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"route":"'$r'"' \
      | jq -c '{route: .route.code, ids: [.rows[].id | ltrimstr("acct/deep-1/pl:")], subjectsExamined: .progress.subjectsExamined}'
  done
{"route":"index","ids":["00000002","00000003","00000005","00000006","00000008","00000009","00000011","00000012","00000014","00000015"],"subjectsExamined":0}
{"route":"sweep","ids":["00000002","00000003","00000005","00000006","00000008","00000009","00000011","00000012","00000014","00000015"],"subjectsExamined":16}
```

The same ten IDs, with zero subjects read on one route and sixteen on the other. If you come from SQL, the rule itself is familiar: an attribute missing from the index makes a question slower, never wrong. What is different is that you never need to run `EXPLAIN` to find out which happened. Every reply names its route, and when the sweep answered, it names the reason the index did not.

The index refuses for more reasons than an undeclared attribute, and the reason is often the quickest way to find a mistake in the question. Here are four, each from a question earlier on this page: the misspelled `:subject/stauts`, the `Review` count at position 84, the integer `5`, and a request for a text column:

```console
$ ask '"where":[{"attribute":":subject/stauts","op":"eq","value":"Review"}],"result":"count"' \
    | jq -r '.route.indexRefusal | .code + ": " + .storeMessage'
AttributeNotIndexed: :subject/stauts is not declared
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","basis":{"position":84}' \
    | jq -r '.route.indexRefusal | .code + ": " + .storeMessage'
IndexNotAvailableAtPosition: The index answers from position 89; position 84 is before it
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":5}],"result":"count"' \
    | jq -r '.route.indexRefusal | .code + ": " + .storeMessage'
ValueFamilyMismatch: :subject/status is declared string, not integer
$ ask '"columns":[":subject/name"],"limit":1' | jq -r '.route.indexRefusal | .code + ": " + .storeMessage'
UnsupportedOperation: project takes reference attributes; :subject/name is not one
```

The first and third are the clues we promised for the zero counts in [Conditions](#conditions). `:subject/stauts is not declared`, on a question you expected the index to answer, points straight at the typo. `declared string, not integer` says the index refused the `5` before the sweep compared it and found nothing. So when a count looks wrong and the sweep answered, read `route.indexRefusal` first. The table collects the reasons and what to change if you want the fast route:

| `route.indexRefusal.code`     | Why the index did not answer                                                                        | To get the index route                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `AttributeNotIndexed`         | An attribute in a condition or column is not declared.                                              | Declare it, or check the spelling.                           |
| `IndexNotAvailableAtPosition` | The question is about a position before the index started answering.                                | Ask at the position the index answers from, or later.        |
| `ValueFamilyMismatch`         | The value's type is not the attribute's declared type.                                              | Send the value with the attribute's type.                    |
| `UnsupportedOperation`        | The shape of the question is the sweep's alone, such as a text column or more than four conditions. | Ask for reference columns only, and at most four conditions. |

And this table compares the two routes. Read across a row to see what you give up when the index cannot answer:

| What                 | Index route                                        | Sweep route                    |
| -------------------- | -------------------------------------------------- | ------------------------------ |
| Conditions           | `eq`, `in`, `range`, `prefix`, `exists`, `missing` | The same six                   |
| Number of conditions | Up to 4, all required                              | Up to 8, all required          |
| Attributes           | Declared attributes only                           | Any attribute                  |
| Columns              | Declared reference attributes only                 | Up to 8 attributes of any type |
| Positions            | From the position each attribute is declared from  | Any position                   |
| Results              | A list, `count`, `countByValue`                    | The same                       |
| Work                 | Index entries; no record read beyond them          | Every record of the kind, once |

## Cost of a sweep

On sixteen subjects the difference does not matter. The sweep reads every record of the kind, so its work grows with the account. At one billion records, counting all 100,000 subjects of one deep account on the sweep took 23.005 and 23.157 seconds at the two valid times measured, as [Measured results and known limits](/current-state#questions-across-subjects-at-1-billion) reports. What a sweep costs depends on the question and on how many records it reads; the same page lists questions that took over 100 seconds.

The sweep also lists more IDs than it reads. It walks every ID under the prefix and skips the ones the shape rejects, so the records filed under each subject still cost a step each, even though none of them is read:

```console
$ ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count"' \
    | jq -c '.progress | {subjectsExamined, idsListed}'
{"subjectsExamined":16,"idsListed":2076}
```

Sixteen subjects read, 2,076 IDs listed. On the playground you will not notice the difference, but on a deep account with many records per subject the listing grows with those records, which is one more reason to put a question you ask often on the index.

So before you ask for a full list on a large account, try a small part of it. `mode` controls how far one call goes. This table shows when each mode stops; the right-hand column says when you would pick it:

| `mode`           | One call stops when                                                              | Pick it when                                  |
| ---------------- | -------------------------------------------------------------------------------- | --------------------------------------------- |
| `fill` (default) | It has `limit` rows, it reaches the end, or `ceilingMs` passes (5 s by default). | You want one page of a list.                  |
| `toEnd`          | It reaches the end, or `ceilingMs` passes (60 s by default).                     | You want the whole answer in one call.        |
| `page`           | The store has done one page of work.                                             | You want to see progress, or sample the cost. |

`pageSubjects` sets how many records the sweep reads in one page of work. Read one page of four subjects, then ask the whole question:

```console
$ ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count","mode":"page","pageSubjects":4' \
    | jq -c '{count, complete, stoppedBy, subjectsExamined: .progress.subjectsExamined}'
{"count":2,"complete":false,"stoppedBy":"one page asked","subjectsExamined":4}
$ ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count"' \
    | jq -c '{count, complete, stoppedBy, subjectsExamined: .progress.subjectsExamined}'
{"count":8,"complete":true,"stoppedBy":"end","subjectsExamined":16}
```

Two of the first four matched. The first answer says `complete: false`, so its count is the count so far, not the answer. You might wonder whether continuing it with `next` gives you a count per page that you must add up yourself. It does not: the cursor carries the running total, and each page adds to it. Follow the pages four subjects at a time and watch the count grow:

```console
$ Q='"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count","mode":"page","pageSubjects":4'
$ C=""
$ while :; do
    R=$(ask "$Q" "$C")
    echo "$R" | jq -c '{count, complete, subjectsExamined: .progress.subjectsExamined}'
    C=$(echo "$R" | jq -r '.next // empty')
    [ -z "$C" ] && break
  done
{"count":2,"complete":false,"subjectsExamined":4}
{"count":5,"complete":false,"subjectsExamined":4}
{"count":7,"complete":false,"subjectsExamined":4}
{"count":8,"complete":false,"subjectsExamined":4}
{"count":8,"complete":true,"subjectsExamined":0}
```

Four pages of four subjects, and the count reaches 8, the same as the single call. The last page reads nothing; it only confirms there are no more IDs, and only then does `complete` turn `true`. A count with `complete: false` is a lower bound, never the answer. When a call stops at its ceiling, `stoppedBy` says `ceiling` and the same rule applies.

The store also runs one sweep at a time per account. A second question on the same account waits for the first: the store answers it with `SweepBusy`, and the SDK, which the Console uses, waits and asks again, up to a fixed number of times. If the first question is still running when those retries run out, the second is refused with `SweepBusy`, and you send it again later.

If a question you ask often keeps going to the sweep, its attribute can be declared for the index. `indexed_attributes` with a kind lists the attributes it could add, and shows the call without running it:

```console
$ tool indexed_attributes '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"}}' \
    | jq -c '.declareCall | {shownNotRun, adds, note}'
{"shownNotRun":true,"adds":[":subject/account",":subject/first-name",":subject/last-name",":subject/note",":subject/protected-code",":subject/role"],"note":"A declaration only grows; codes are never reused. Each new code answers from the position its backfill seals."}
```

Declaring is a change to the whole database, not a read, so we leave it alone here. It has two steps, `declareIndexes` and then `backfillIndex`, which fills the index for the existing records. The backfill needs a quiet window: a save that commits during it makes it fail with `BackfillRaced`. The new attribute answers from the position its backfill finishes at, which is why the playground's two attributes answer from 89 and not earlier.

## Forced routes

`route` takes `auto` (the default), `index` or `sweep`. With `auto`, the question goes to the index first and moves to the sweep when the index refuses it in a way that allows that, such as a condition on an attribute that is not declared. Any other refusal comes back to you as an error, and a reply can still be partial, so check `complete` and `next` as before. Forcing a route is for the cases where you would rather be refused. A request handler that must answer in milliseconds, for example, should never start reading every record because someone asked about an undeclared attribute. Force the index on `:subject/role`:

```console
$ ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count","route":"index"' \
    | jq -c '.error | {code, storeMessage}'
{"code":"AttributeNotIndexed","storeMessage":":subject/role is not declared"}
```

Refused at once, with no record read. The same holds for every other reason the index gives. Force the index on the `Review` count at position 84, which `auto` quietly sent to the sweep earlier:

```console
$ ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","route":"index","basis":{"position":84}' \
    | jq -c '.error | {code, storeMessage}'
{"code":"IndexNotAvailableAtPosition","storeMessage":"The index answers from position 89; position 84 is before it"}
```

With `auto` this question gave a correct 6 after reading every subject; with `index` it gives a refusal your code can catch and turn into "ask about a later position". Forcing `sweep` is the opposite case: it is useful in a test that checks the index against a full read, the way we compared the two routes above.

## Limits in 0.1

The Console's description of `ask_across_subjects` also lists `ne`, `contains`, conditions on related records (`has`), groups of alternatives (`anyOf`), and the results `top` and `sum`. The read gateway has a setting for these additional sweep operations. The playground runs with that setting off. Here is what it returns for `ne`.

```console
$ ask '"where":[{"attribute":":subject/status","op":"ne","value":"Review"}],"result":"count"' \
    | jq -c '.error | {code, storeMessage}'
{"code":"UnsupportedOperation","storeMessage":"op must be one of eq, in, range, prefix, exists, missing (not ne)"}
```

`storeMessage` lists the operators the playground accepts. In this playground every subject has exactly one status, so subtracting the `Review` count from the total counts the subjects with some other status. In general the subtraction counts the subjects without a `Review` value: that includes subjects with no status at all, and leaves out a subject that holds `Review` alongside another value.

**A question covers one account.** No question spans accounts, and the account must be one the database holds. A typo is refused with the list of accounts:

```console
$ tool ask_across_subjects '{"account":"deep-9","kind":{"prefix":"pl:"},"result":"count"}' | jq -c '.error'
{"code":"UnknownAccount","message":"Choose one of deep-1, wide-2, small-3, small-4, small-5 (or 1 to 5)"}
```

To compare accounts, ask each one at the same position and compare the answers.

**A question never looks up a protected value.** The store refuses any question that filters, groups, lists or counts by a protected attribute, with `ProtectedValueLookup`, before it reads a single record. The playground's account database declares no protected attributes, so you will not see that refusal here:

```console
$ tool describe_kind '{"account":"deep-1","prefix":"pl:","shape":"pl:{8 digits}","sample":1}' | jq -c '{protectedAttributesDeclared}'
{"protectedAttributesDeclared":false}
```

[Protected fields and removal on request](/removal) explains why the rule exists and where the playground keeps its one protected value.

**A question reads stored facts.** Every reply says so:

```console
$ ask '"result":"count"' | jq -r '.factsMeaning'
Stored facts only. Policy answers appear after they are stored.
```

The second sentence is about the answers that **Apply policy to account** stores, and it is easy to misread. The playground stores those answers on internal records of its own, outside the account's kinds, so a question across the account's subjects does not count them at all, whether or not the run has finished. To find out whether a run has stored every answer, poll it with the `release` action until `progress.state` is `complete`, as [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) shows.

**A Datalog query does not read the whole store.** The Console's `query` tool runs Datalog against one subject or up to 16, as in [Positions and pinned reads](/pinned-reads). Aim it at the whole store with a pattern whose subject is a variable, which would mean reading every entity, and it refuses before reading anything:

```console
$ tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]]},"from":"store"}' \
    | jq -r '.error | .code, .message'
QueryRefused
Refused. This question would read every record. This engine keeps facts by entity and has no index by attribute or value. The gateway would read rows until its limit of 100,000 rows or 16 MiB and answer QueryInputBudgetExceeded. Ask it of one subject, or of up to 16 subjects, or name the entity in every pattern.
```

The message suggests the two ways out: name up to 16 subjects, or keep `"from":"store"` and name the entity in every pattern, which the Console does run. When you do not know the subjects in advance, ask with `ask_across_subjects` instead.

## Questions from the SDK

In your own service you ask the same questions with the Datomic client from `@triplex-build/triplex-datomic`. `askPage` asks for one page and `askAll` follows every page. The question has the same parts as in the Console, with two differences in spelling: the kind is called `from`, and every value is written with its type. Here is the `Review` count and the list behind it, pinned so that they agree:

```ts check
import { askAll, askPage, type DatomicClient } from "@triplex-build/triplex-datomic";

const inReview = {
  account: "deep-1",
  from: { prefix: "pl:", shape: "pl:{8 digits}" },
  where: [{ attribute: ":subject/status", op: "eq", value: { type: "string", value: "Review" } }],
} as const;

export async function reviewReport(client: DatomicClient, db: string) {
  const counted = await askPage(client, db, { ...inReview, result: "count" });
  const listed = await askAll(client, db, {
    ...inReview,
    basis: { recordedPosition: counted.position, validAt: counted.validAt },
  });
  return { position: counted.position, count: counted.count, ids: listed.ids };
}
```

The list is asked at the position and valid time the count answered at, so `ids.length` always equals `count`, even with saves committing between the two calls. Keep `position` with the report and you can rebuild it later.

When you leave `validAt` out, `askPage` sets it to your machine's clock before asking, so both routes answer for the same instant. That is a real date, not the playground's 11 February 2020, so an SDK answer and a Console answer can differ when facts change between those dates.

Each answer has the fields you have been reading in the Console replies, under slightly different names. The table maps them:

| Console reply        | SDK answer                                  |
| -------------------- | ------------------------------------------- |
| `route.code`         | `route`                                     |
| `route.indexRefusal` | `indexRefusal`                              |
| `holdsFor.position`  | `position`                                  |
| `holdsFor.validAt`   | `validAt`, in milliseconds                  |
| `rows[].id`          | `ids`                                       |
| `rows[].columns`     | `projected`, with `project` in the question |
| `groups`             | `counts`                                    |
| `next`               | `next`                                      |

When the question is refused, both functions throw `AskRefused`. Its `code` is the store's code and `refusedBy` names the route that refused. With a forced index route, that is how you tell "not declared" from any other failure:

```ts check
import { AskRefused, askPage, type DatomicClient } from "@triplex-build/triplex-datomic";

export async function countByRoleFromIndex(client: DatomicClient, db: string) {
  try {
    const answer = await askPage(client, db, {
      account: "deep-1",
      from: { prefix: "pl:", shape: "pl:{8 digits}" },
      where: [
        { attribute: ":subject/role", op: "prefix", value: { type: "string", value: "Crew-0" } },
      ],
      result: "count",
      route: "index",
    });
    return answer.count;
  } catch (error) {
    if (error instanceof AskRefused && error.code === "AttributeNotIndexed") return undefined;
    throw error;
  }
}
```

A busy account (`SweepBusy` or `IndexBusy`) is not a refusal: the SDK waits and retries, up to 200 attempts by default, which you can change with `busyAttempts`.

We have not run these two functions against the playground, because the guide's SDK examples use the in-memory store. The next section shows what that store can do with questions.

## Questions in the in-memory store

The in-memory store has neither an index nor a sweep. It answers Datalog over everything it holds, which is the kind of query the Datomic store refused above. That makes it handy in tests, as long as you remember that against the Datomic store the same question has to go through `askPage`. Seed five subjects:

<<< @/snippets/guide/questions.ts#seed

List the ones in review, two per page, sorted by ID:

<<< @/snippets/guide/questions.ts#list

```text
[
  { '?subject': 'acct/deep-1/pl:00000002', '?name': 'Vexari 2' },
  { '?subject': 'acct/deep-1/pl:00000003', '?name': 'Vexari 3' }
]
{ position: 1, more: true }
```

Two of the three, the position the page was read at, and `true` because a cursor for the next page came back. Add an `aggregate` entry to count the subjects for each status:

<<< @/snippets/guide/questions.ts#count

```text
[
  { '?status': 'Active', '?subjects': 2 },
  { '?status': 'Review', '?subjects': 3 }
]
```

This is the in-memory version of `countByValue`. An easy mistake with aggregates is to name the count but leave it out of `find`:

<<< @/snippets/guide/questions.ts#malformed

```text
DatalogValidationError - Datalog aggregate target ?subjects must appear in find
```

The query is refused before it runs, and the message names the variable to add.

A question tells you about the state at one position. To find out what changed between two positions, without asking everything again, we read the [Change feed](/change-feed).
