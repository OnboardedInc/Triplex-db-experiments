---
description: Ask a question across every subject of an account, see which route answered it, and learn what is refused.
---

# Questions across subjects

This page asks questions about every subject of one account and explains the two routes that answer them. It builds on [Accounts](/accounts) and [Positions and pinned reads](/pinned-reads). Every read so far named one subject.

## A question covers one kind in one account

A **question across subjects** asks about every record of one kind in one account. A **kind** is the group of records whose IDs share a prefix after `acct/<account>/`, such as `pl:` for subject root records.

Every answer holds for one position and one valid time, and says which.

The Console tool `ask_across_subjects` asks a question. [The Console and agents](/console) explains how to call Console tools. This one counts the subjects of `deep-1`.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"result":"count"}' \
  http://127.0.0.1:4187/api/tools/ask_across_subjects
```

Output from the fresh small data set, trimmed:

```text
{
  "account": "deep-1",
  "kind": { "prefix": "pl:", "shape": "pl:{8 digits}", "label": "Subjects (root records)" },
  "question": { "where": [], "result": "count", "route": "auto" },
  "count": 16,
  "countComplete": true,
  "complete": true,
  "stoppedBy": "end",
  "next": null,
  "holdsFor": {
    "position": 89,
    "validAt": "2020-02-11T00:00:00.000Z",
    ...
  },
  "route": { "used": "fast answer from the index", "code": "index", "asked": "auto", ... },
  "position": 89,
  ...
}
```

The `shape` keeps IDs that are `pl:` followed by exactly eight digits, which leaves out the records each subject owns. `list_kinds` returns the kinds of an account with their shapes.

## Add a condition

`where` takes conditions that must all hold. This question lists the subjects whose status is `Review`, three at a time.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"where":[{"attribute":":person/status","op":"eq","value":"Review"}],"limit":3}' \
  http://127.0.0.1:4187/api/tools/ask_across_subjects
```

```text
{
  "rows": [
    { "id": "acct/deep-1/pl:00000002", "columns": {}, ... },
    { "id": "acct/deep-1/pl:00000003", "columns": {}, ... },
    { "id": "acct/deep-1/pl:00000005", "columns": {}, ... }
  ],
  "returned": 3,
  "complete": false,
  "stoppedBy": "rows",
  "next": "eyJ2IjoxLCJyb3V0ZSI6...",
  "holdsFor": { "position": 89, "validAt": "2020-02-11T00:00:00.000Z", ... },
  "route": { "used": "fast answer from the index", "code": "index", ... },
  ...
}
```

`complete: false` means there are more rows. Send `next` back as `cursor` to continue at the same position and valid time. A cursor that was edited, or that belongs to another question, is refused with `CursorMismatch`.

`result` can also be `countByValue` with `of`. This counts subjects per status.

```text
"groups": [
  { "value": "Active", "type": "string", "subjects": 6 },
  { "value": "Review", "type": "string", "subjects": 10 }
]
```

## Two routes answer a question

| Route   | How it answers                                                                 | When it is used                                                            |
| ------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `index` | Reads an index the store keeps at each commit for declared attributes.         | Every condition is on a declared attribute and in a shape the index takes. |
| `sweep` | Lists the kind's IDs and reads each record at the one position and valid time. | Everything else. It is exact and slow.                                     |

An **index** lets the store find matching values without reading every subject. The playground declares two attributes for it. `indexed_attributes` lists them.

```text
"attributes": [
  { "attribute": ":person/status", "code": "status", "family": "string", "since": 89 },
  { "attribute": ":person/name", "code": "name", "family": "string", "since": 89 }
],
"scope": "database-wide: one declaration for every account of the one database",
```

With `route` left at `auto`, the store tries the index first and falls back to the sweep. The answer says which route ran and why the index did not. This count is on `:person/role`, which is not declared.

```text
"count": 16,
"route": {
  "used": "slow exact read of each subject",
  "code": "sweep",
  "asked": "auto",
  "indexRefusal": {
    "code": "AttributeNotIndexed",
    "fallback": "sweep",
    "explanation": "That attribute (or every attribute, on a database without a declaration) is not declared for the index, so the fast route cannot answer it.",
    "storeMessage": ":person/role is not declared"
  },
  ...
}
```

Both routes give the same answer to every question both can take.

## What each route supports

| Capability      | `index`                                            | `sweep`                                                       |
| --------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| Conditions      | `eq`, `in`, `range`, `prefix`, `exists`, `missing` | The same, plus `ne`, `contains` and `has` for related records |
| Condition count | Up to 4, all required                              | Up to 8, with up to 4 `anyOf` groups                          |
| Results         | A list of IDs, `count`, `countByValue`             | The same, plus `top` and `sum`                                |
| Columns         | Reference attributes only                          | Up to 8 attributes of any type                                |
| Cost            | Reads index entries and no subject beyond them     | Reads every record of the kind once                           |

On a deep account at one billion records it takes about 1 to 2 ms per subject, so count a small sample before asking for a full list.

## What is refused

Forcing a route refuses what that route cannot answer. This forces the index on an undeclared attribute.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"where":[{"attribute":":person/role","op":"prefix","value":"Crew"}],"result":"count","route":"index"}' \
  http://127.0.0.1:4187/api/tools/ask_across_subjects
```

```text
{
  "error": {
    "code": "AttributeNotIndexed",
    "message": "That attribute (or every attribute, on a database without a declaration) is not declared for the index, so the fast route cannot answer it. (store: AttributeNotIndexed, :person/role is not declared)",
    "refused": true,
    "busy": false,
    "explanation": "That attribute (or every attribute, on a database without a declaration) is not declared for the index, so the fast route cannot answer it.",
    "storeCode": "AttributeNotIndexed",
    "storeMessage": ":person/role is not declared",
    "status": 409,
    "route": "index"
  }
}
```

Three more limits apply in 0.1.

- **One account per question.** A question never spans accounts. Ask each account and compare the answers at the same position.
- **No lookup by protected value.** A question that filters, groups, orders, sums or lists a protected attribute is refused with `ProtectedValueLookup`. See [Protected fields and removal on request](/removal).
- **No open Datalog over the whole store.** The Console's `query` tool runs Datalog, a query language of patterns, against one subject or up to 16. Asked of the whole store without naming a record, it is refused.

```text
{
  "error": {
    "code": "QueryRefused",
    "message": "Refused. This question would read every record. This engine keeps facts by entity and has no index by attribute or value. The gateway would read rows until its limit of 100,000 rows or 16 MiB and answer QueryInputBudgetExceeded. Ask it of one subject, or of up to 16 subjects, or name the entity in every pattern."
  }
}
```

## Ask from the SDK

With the Datomic client, `askPage` asks one page and `askAll` follows every page. Both come from `@triplex-build/triplex-datomic` and throw `AskRefused` when the question is refused.

```ts check
import { askPage, type DatomicClient } from "@triplex-build/triplex-datomic";

export const countInReview = (client: DatomicClient, db: string) =>
  askPage(client, db, {
    account: "deep-1",
    from: { prefix: "pl:", shape: "pl:{8 digits}" },
    where: [{ attribute: ":person/status", op: "eq", value: { type: "string", value: "Review" } }],
    result: "count",
  });
```

The answer carries `route`, `position`, `validAt`, `complete`, `count` and, when the sweep answered, `indexRefusal`.

The in-memory store has no routes. It answers Datalog over everything it holds, which is useful in tests.

<<< @/snippets/guide/questions.ts#list

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/questions.ts
```

```text
[
  { '?subject': 'acct/deep-1/pl:00000002', '?name': 'Vexari 2' },
  { '?subject': 'acct/deep-1/pl:00000003', '?name': 'Vexari 3' }
]
{ position: 1, more: true }
```

An `aggregate` entry counts the subjects per status.

<<< @/snippets/guide/questions.ts#count

```text
[
  { '?status': 'Active', '?subjects': 2 },
  { '?status': 'Review', '?subjects': 3 }
]
```

## Next

[The change feed](/change-feed) reports which subjects changed, so you know which to read again.
