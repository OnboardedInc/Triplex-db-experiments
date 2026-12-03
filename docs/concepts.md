---
description: What a subject and a fact are, how to read a subject's current facts, and how a subject's related records fit in.
---

# Subjects and facts

By the end of this page you will be able to read any subject in the playground and say what each part of the reply means. You will also see the first difference from a table: nothing is a row with columns. Everything is a small, separate fact, and that is what later lets each fact carry its own history.

## Subjects

Everything you store in Triplex is a fact about some subject. A subject is whatever you are keeping records on. In the playground each subject is one worker's record, with a name, a status, placements, tasks and files, so that is what we use throughout this guide.

You point at a subject by its ID, which is an ordinary string. The playground's first subject is `acct/deep-1/pl:00000001`. The `acct/deep-1/` part is the account it belongs to (we get to accounts in [Accounts and IDs](/accounts)), and the rest identifies the record. We put that ID in the `S` variable on the last page, so asking for the subject's status is one line:

```console
$ api current "$S" | jq -c '.records[] | select(.attribute == ":person/status")'
{"entityId":"acct/deep-1/pl:00000001","attribute":":person/status","value":"Active","validFrom":1581292800000,"validTo":null,"assertionId":"01M8WVQVBHK0RG5QHRZR6KRRKR","recordedPosition":85}
```

That one line of output is a fact. It says that subject `acct/deep-1/pl:00000001` has the status `Active`, and it says a little more than that, which is where we go next.

## Facts

A fact is one statement about one subject: this subject, this attribute, this value. If you are used to tables, think of a fact as a single cell, stored together with its row ID and its column name. A subject with eight fields is eight facts, and each of them can change, be corrected or be removed without touching the other seven.

Look at the fact we read a moment ago, one field at a time:

| Field              | In our example               | What it is                                                                 |
| ------------------ | ---------------------------- | -------------------------------------------------------------------------- |
| `entityId`         | `acct/deep-1/pl:00000001`    | The record the fact is about.                                              |
| `attribute`        | `:person/status`             | The field name. It is a lowercase keyword with a namespace before the `/`. |
| `value`            | `Active`                     | The value.                                                                 |
| `validFrom`        | `1581292800000`              | When the value starts to apply, in milliseconds since January 1, 1970 UTC. |
| `validTo`          | `null`                       | When it stops applying. `null` means it has no end.                        |
| `assertionId`      | `01M8WVQVBHK0RG5QHRZR6KRRKR` | The ID of this one stored fact.                                            |
| `recordedPosition` | `85`                         | The number of the save that stored it.                                     |

The first three fields are the fact itself. The other four are what a table does not give you. `validFrom` and `validTo` say when the status is true in the real world: `1581292800000` is February 10, 2020, so this subject has been `Active` since that day. `recordedPosition` says which save put the fact there. Both get their own page, [Valid time and record time](/valid-time-and-record-time), because they are the reason you can ask Triplex about the past.

A value is not always text. It can be one of eight types, and we go through each one in [Value types](/value-types).

Change the attribute in the jq filter and you get a different fact about the same subject:

```console
$ api current "$S" \
    | jq -c '.records[] | select(.attribute == ":person/note") | {attribute, value, recordedPosition}'
{"attribute":":person/note","value":"Log-11a2vw8","recordedPosition":85}
$ api current "$S" \
    | jq -c '.records[] | select(.attribute == ":person/name") | {attribute, value, recordedPosition}'
{"attribute":":person/name","value":"Vexari 03EWC01","recordedPosition":6}
```

Notice the positions. The name was stored by save number 6 and has not changed since. The note was stored by save 85, the same save that set the status. Each fact records which save stored it. A row with one `updated_at` column can only tell you when the row as a whole last changed.

## Root records and related records

So far we have filtered the reply down to one fact. Count everything `current` returns for this subject:

```console
$ api current "$S" | jq '.records | length'
168
```

That is far more than eight fields. A subject in the playground is not one record. It is a main record, which we call the **root record**, plus the records that belong to it. List the first few record IDs in the reply:

```console
$ api current "$S" | jq -c '[.records[].entityId] | unique | .[0:4]'
["acct/deep-1/pl:00000001","acct/deep-1/pl:00000001/custom:1","acct/deep-1/pl:00000001/custom:2","acct/deep-1/pl:00000001/custom:3"]
$ api current "$S" | jq '[.records[].entityId] | unique | length'
131
```

The first ID is the root record, and it is the subject's own ID. The others start with the root's ID and add a kind and a number, such as `/custom:1` or `/placement:1`. There are 131 records in all, and `current` reads the root and everything under it in one request. That is the point of a subject: you ask for one ID and get the whole record back as it stands at one moment, with no joins.

To see only the root record's facts, filter on its ID:

```console
$ api current "$S" \
    | jq -c '[.records[] | select(.entityId == "acct/deep-1/pl:00000001") | .attribute]'
[":person/account",":person/first-name",":person/last-name",":person/name",":person/note",":person/protected-code",":person/role",":person/status"]
```

Those eight attributes are what we mean by "the subject" on most pages of this guide. When a page means the related records too, it says so.

## The same thing with the SDK

In your own code you do this with the SDK. A save is a list of operations, and `op: "assert"` adds a fact. Here we save one fact about our subject in an empty in-memory store and read it back with `entity`:

<<< @/snippets/guide/facts.ts#first

```text
1 :person/status { type: 'string', value: 'Review' }
```

One fact in, one fact out. Notice the value: the SDK gives you `{ type: "string", value: "Review" }`, with the type attached, where the playground API showed the bare `Review`.

Now save a second fact in a separate call and read again:

<<< @/snippets/guide/facts.ts#second

```text
:person/note = Waiting for a form
:person/status = Review
```

The subject now has two facts, and we never declared a table or a column for either of them. You do not create a subject before you use it either. It exists as soon as one fact names its ID. To check that, save a fact about a second subject and count the facts of each:

<<< @/snippets/guide/facts.ts#other

```text
1 2
```

The second subject has its one fact and ours still has two. Facts about different subjects do not touch each other.

## Reading a subject that is not there

Ask for an ID that nobody has saved. With the SDK you get an empty list, not an error, because a subject with no facts and a subject that does not exist are the same thing:

<<< @/snippets/guide/facts.ts#unknown

```text
[]
```

The playground API is stricter, because its invented data has a fixed list of subjects. Ask it for subject 99999999:

```console
$ api current '{"accountId":"deep-1","personId":"acct/deep-1/pl:99999999"}' \
    | jq -c '.error'
{"code":"PersonNotFound","message":"Choose a person in this account"}
```

That is HTTP status 404. Keep this difference in mind when you write your own host: the store returns an empty list for a mistyped ID, so checking that an ID is real is your application's job.

We have been reading values without saying much about what a value can be. That is next, in [Value types](/value-types).
