---
description: What a subject is, what a fact is, and how to read a subject's current values.
---

# Subjects and facts

This page defines a subject and a fact and reads one subject's current values. It builds on the two reads in the [Introduction](/getting-started).

## A subject is what the facts describe

A **subject** is the unit the store holds facts about, such as one onboarding record. Every subject has an ID, which is a string. The playground's first subject is `acct/deep-1/pl:00000001`.

The store does not need a subject to be created first. A subject exists once at least one fact names its ID.

## A fact is a subject, an attribute and a value

A **fact** says one thing about one subject. It has three parts, and the store adds the time the value applies.

| Part of a fact | What it is                                              | Example from the playground        |
| -------------- | ------------------------------------------------------- | ---------------------------------- |
| Subject ID     | The subject the fact describes                          | `acct/deep-1/pl:00000001`          |
| Attribute      | The field name, a keyword that starts with a colon      | `:person/status`                   |
| Value          | A typed value                                           | The text `Active`                  |
| Valid interval | When the value applies, from a start to an optional end | From February 10, 2020 UTC, no end |

The playground's attribute names start with `:person/` for historical reasons in this data set. They name fields of a subject.

An attribute name is a lowercase keyword with a namespace, such as `:employer/name`. [Value types](/value-types) covers the value. [Two kinds of time](/two-kinds-of-time) covers the interval.

## Read a subject's current values

The `current` action returns the facts that apply now. Send the account ID and the subject ID.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001"}' \
  http://127.0.0.1:4186/api/current
```

Output from the fresh small data set, reformatted and trimmed:

```text
{
  "records": [
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":person/account",
      "value": "acct/deep-1/directory", "validFrom": 1578268800000, "validTo": null,
      "assertionId": "01M8WVQP9MVP69VADDF63B2CM9", "recordedPosition": 6 },
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":person/name",
      "value": "Vexari 03EWC01", "validFrom": 1578268800000, "validTo": null,
      "assertionId": "01M8WVQP9MVP69VADDF63B2CM8", "recordedPosition": 6 },
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":person/note",
      "value": "Log-11a2vw8", "validFrom": 1581292800000, "validTo": null,
      "assertionId": "01M8WVQVBHK0RG5QHRZR6KRRKP", "recordedPosition": 85 },
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":person/status",
      "value": "Active", "validFrom": 1581292800000, "validTo": null,
      "assertionId": "01M8WVQVBHK0RG5QHRZR6KRRKR", "recordedPosition": 85 },
    ... (164 more rows)
  ],
  "receipt": null,
  "position": 89,
  "validAt": 1581379200000,
  "ok": true
}
```

Each row in `records` is one fact.

| Field              | Meaning                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------- |
| `entityId`         | The ID of the record the fact describes.                                                  |
| `attribute`        | The field name.                                                                           |
| `value`            | The value.                                                                                |
| `validFrom`        | When the value starts to apply, in milliseconds since January 1, 1970 UTC.                |
| `validTo`          | When it stops applying. `null` means no end.                                              |
| `assertionId`      | The ID of this stored fact. An **assertion** is one stored instance of a fact.            |
| `recordedPosition` | The number of the save that stored it. [Positions](/pinned-reads) explains the numbering. |

The reply's `validAt` is the time the read asked about. The playground fixes it at February 11, 2020 UTC for its invented data.

## A subject can own related records

The read returned 168 rows because a subject is more than its root record. The **root record** is the subject's main record, with the subject's own ID. Related records, such as placements and their tasks, have IDs that start with the root's ID.

```text
acct/deep-1/pl:00000001             root record, 8 facts
acct/deep-1/pl:00000001/custom:1    a related record
acct/deep-1/pl:00000001/placement:1 a related record
... (129 more related records)
```

`current` reads the root and its related records together. On this page and the next ones, "the subject" means the root record unless the text says otherwise.

## Read the same values with the SDK

`Triples.entity` returns the current facts of one record. The Introduction's example called it.

```ts
const program = Effect.gen(function* () {
  const store = yield* Triples;
  return yield* store.entity(subject);
});
```

```text
{"attribute":":person/account","value":{"type":"ref","value":"acct/deep-1/directory"}}
{"attribute":":person/name","value":{"type":"string","value":"Vexari 03EWC01"}}
{"attribute":":person/status","value":{"type":"string","value":"Review"}}
```

The SDK returns each value with its type. The playground API returns the bare value.

## What an unknown subject returns

A subject ID that is not in the account is refused.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","personId":"acct/deep-1/pl:99999999"}' \
  http://127.0.0.1:4186/api/current
```

```text
{"records":[],"receipt":null,"position":null,"ok":false,"timings":{...},"error":{"code":"PersonNotFound","message":"Choose a person in this account"}}
```

The reply has HTTP status 404. With the SDK, reading an ID that has no facts is not an error. `store.entity` returns an empty list.

## Next

[Value types](/value-types) lists every type a value can have.
