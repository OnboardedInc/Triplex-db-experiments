---
description: How to ask a question across every subject of an account, which route answers it, and which questions are refused.
---

# Questions across subjects

This page shows how to ask a question about every subject of one account and explains the two routes that answer such questions. It follows [Accounts and IDs](/accounts) and [Positions and pinned reads](/pinned-reads). Every read on the earlier pages named one subject.

## Scope of a question

A **question across subjects** is one question about every record of one kind in one account. A **kind** is the group of records whose IDs share a prefix after `acct/<account>/`, such as `pl:` for subject root records.

Every answer applies to one position and one valid time, and the answer contains both.

The Console tool `ask_across_subjects` asks a question. The way to call a Console tool with curl is described in [Console and MCP tools](/console). The following question counts the subjects of `deep-1`.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"result":"count"}' \
  http://127.0.0.1:4187/api/tools/ask_across_subjects
```

The fresh small data set returns the following output, which is trimmed here.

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

The `shape` selects IDs that consist of `pl:` followed by exactly eight digits, which excludes the records that each subject owns. `list_kinds` returns the kinds of an account with their shapes.

## Conditions

The `where` field accepts conditions, and a record matches only if every condition is true. The following question lists the subjects whose status is `Review`, three per page.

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

The value `complete: false` means that there are more rows. To continue at the same position and valid time, send `next` as `cursor`. The store refuses a cursor that was edited or that belongs to another question with `CursorMismatch`.

The `result` field can also be `countByValue` with `of`. The following result counts the subjects for each status.

```text
"groups": [
  { "value": "Active", "type": "string", "subjects": 6 },
  { "value": "Review", "type": "string", "subjects": 10 }
]
```

## The index route and the sweep route

| Route   | How it answers                                                                 | When it is used                                                            |
| ------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `index` | Reads an index the store keeps at each commit for declared attributes.         | Every condition is on a declared attribute and in a shape the index takes. |
| `sweep` | Lists the kind's IDs and reads each record at the one position and valid time. | Everything else. It is exact and slow.                                     |

An **index** is a structure that the store uses to find matching values without reading every subject. The playground declares two attributes for the index, and the `indexed_attributes` tool lists them.

```text
"attributes": [
  { "attribute": ":person/status", "code": "status", "family": "string", "since": 89 },
  { "attribute": ":person/name", "code": "name", "family": "string", "since": 89 }
],
"scope": "database-wide: one declaration for every account of the one database",
```

When `route` is `auto`, the store uses the index if the index can answer, and otherwise it uses the sweep. The answer contains the route that ran and the reason that the index did not answer. The following count is on `:person/role`, which is not declared for the index.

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

The two routes return the same answer to every question that both routes can answer.

## Capabilities of each route

| Capability      | `index`                                            | `sweep`                                                       |
| --------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| Conditions      | `eq`, `in`, `range`, `prefix`, `exists`, `missing` | The same, plus `ne`, `contains` and `has` for related records |
| Condition count | Up to 4, all required                              | Up to 8, with up to 4 `anyOf` groups                          |
| Results         | A list of IDs, `count`, `countByValue`             | The same, plus `top` and `sum`                                |
| Columns         | Reference attributes only                          | Up to 8 attributes of any type                                |
| Cost            | Reads index entries and no subject beyond them     | Reads every record of the kind once                           |

On a deep account at one billion records, the sweep takes about 1 to 2 ms per subject. Count a small sample before you request a full list.

## Refused questions

When a request names a route, the store refuses a question that the named route cannot answer. The following request names the index for an undeclared attribute.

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

- **A question covers one account.** No question covers more than one account. To compare accounts, ask each account at the same position and compare the answers.
- **A question cannot use a protected value.** The store refuses a question that filters, groups, orders, sums or lists a protected attribute with `ProtectedValueLookup`. Protected attributes are described in [Protected fields and removal on request](/removal).
- **A Datalog query cannot read the whole store.** Datalog is a query language that matches patterns of facts. The Console's `query` tool runs Datalog against one subject or against up to 16 subjects. The tool refuses a query against the whole store that does not name a record.

```text
{
  "error": {
    "code": "QueryRefused",
    "message": "Refused. This question would read every record. This engine keeps facts by entity and has no index by attribute or value. The gateway would read rows until its limit of 100,000 rows or 16 MiB and answer QueryInputBudgetExceeded. Ask it of one subject, or of up to 16 subjects, or name the entity in every pattern."
  }
}
```

## Questions from the SDK

With the Datomic client, `askPage` requests one page and `askAll` requests every page. Both functions are exported from `@triplex-build/triplex-datomic`, and both throw `AskRefused` when the store refuses the question.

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

The answer contains `route`, `position`, `validAt`, `complete` and `count`. It also contains `indexRefusal` when the sweep answered.

The in-memory store has no routes. It answers a Datalog query over all of its facts, which is useful in tests.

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

An `aggregate` entry counts the subjects for each status.

<<< @/snippets/guide/questions.ts#count

```text
[
  { '?status': 'Active', '?subjects': 2 },
  { '?status': 'Review', '?subjects': 3 }
]
```

## Next page

The next page is [Change feed](/change-feed). It shows how to find out which subjects changed, so that a program can read those subjects again.
