---
description: How to ask a question across every subject of an account, which of two routes answers it, what each route can do, and which questions are refused.
---

# Questions across subjects

By the end of this page you will be able to ask things like "how many subjects in this account are in review" and "which ones", know whether the answer came from an index or from reading every subject, and predict which questions will be refused. The difference from a `SELECT ... WHERE` is that every answer here is tied to one position and one valid time, so a count and the list behind it can be made to agree exactly, even while saves keep arriving.

Every read so far named one subject. A **question across subjects** asks about every record of one kind in one account.

## A first question

The Console tool `ask_across_subjects` asks a question. It needs an account and a **kind**, which is the group of records whose IDs share a prefix. On the last page but one we saw that the shape `pl:{8 digits}` matches exactly the subject root records. We will use it in every question, so we wrap the tool in a small `ask` function that fills in the account and the kind. The function takes the rest of the question, and an optional cursor that we need later. Count the subjects of `deep-1`:

```console
$ ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1${2:+,\"cursor\":\"$2\"}}"; }
$ ask '"result":"count"' \
    | jq -c '{count, complete, holdsFor: {position: .holdsFor.position, validAt: .holdsFor.validAt}}'
{"count":16,"complete":true,"holdsFor":{"position":89,"validAt":"2020-02-11T00:00:00.000Z"}}
```

Sixteen subjects. Look at `holdsFor`: the answer states the position and valid time it is true for. That matters, because you can take this count and a list from a second request, check that both say position 89, and know they describe the same state.

## Conditions

`where` takes conditions, and a record matches only if all of them hold. Count the subjects whose status is `Review`:

```console
$ ask '"where":[{"attribute":":person/status","op":"eq","value":"Review"}],"result":"count"' \
    | jq -c '{count, complete}'
{"count":10,"complete":true}
```

Ten of the sixteen. Leave out `result` and you get the matching IDs instead of a count. Ask for three at a time:

```console
$ ask '"where":[{"attribute":":person/status","op":"eq","value":"Review"}],"limit":3' \
    | jq -c '{ids: [.rows[].id], complete, stoppedBy}'
{"ids":["acct/deep-1/pl:00000002","acct/deep-1/pl:00000003","acct/deep-1/pl:00000005"],"complete":false,"stoppedBy":"rows"}
```

Three IDs, and `complete` is `false` because there are more. The reply has a `next` value for that. Keep it and send it back as `cursor`:

```console
$ N=$(ask '"where":[{"attribute":":person/status","op":"eq","value":"Review"}],"limit":3' \
    | jq -r '.next')
$ ask '"where":[{"attribute":":person/status","op":"eq","value":"Review"}],"limit":3' "$N" \
    | jq -c '{ids: [.rows[].id], position: .holdsFor.position}'
{"ids":["acct/deep-1/pl:00000006","acct/deep-1/pl:00000008","acct/deep-1/pl:00000009"],"position":89}
```

The next three, read at the same position as the first page. Like the query cursor in [Positions and pinned reads](/pinned-reads), this cursor carries its position, so the pages add up to one consistent list.

A cursor belongs to its question. A common slip is to reuse one after changing the question, so try that: send the `Review` cursor with a question about `Active`:

```console
$ ask '"where":[{"attribute":":person/status","op":"eq","value":"Active"}],"limit":3' "$N" \
    | jq -c '.error | {code, explanation}'
{"code":"CursorMismatch","explanation":"This page marker belongs to another question, account or position, or it was changed. Start the question again from its first page."}
```

Refused, with a sentence that tells you to start again from the first page.

Often you want the breakdown, not one count. `countByValue` groups the subjects by an attribute you name in `of`:

```console
$ ask '"result":"countByValue","of":":person/status"' | jq -c '.groups[]'
{"value":"Active","type":"string","subjects":6}
{"value":"Review","type":"string","subjects":10}
```

Six `Active` and ten `Review`, which adds up to the sixteen we counted first.

`eq` is one of several operators. `in` takes a list of values, and `prefix` matches the start of a text value:

```console
$ ask '"where":[{"attribute":":person/status","op":"in","values":["Active","Review"]}],"result":"count"' \
    | jq -c '{count}'
{"count":16}
$ ask '"where":[{"attribute":":person/name","op":"prefix","value":"Vexari 0"}],"result":"count"' \
    | jq -c '{count}'
{"count":10}
```

All sixteen subjects have one of the two statuses, and ten of the names start with `Vexari 0`.

## The index route and the sweep route

All of those answers came back quickly, and the reply says why. Add `route` to what we print:

```console
$ ask '"where":[{"attribute":":person/status","op":"eq","value":"Review"}],"result":"count"' \
    | jq -c '{count, route: .route.code, used: .route.used}'
{"count":10,"route":"index","used":"fast answer from the index"}
```

The answer came from the index. An **index** is a structure the store keeps up to date at each commit, so it can find matching values without reading every subject. It only covers attributes that have been declared for it. Ask which ones:

```console
$ tool indexed_attributes '{"account":"deep-1"}' \
    | jq -c '{attributes: [.attributes[].attribute], scope}'
{"attributes":[":person/status",":person/name"],"scope":"database-wide: one declaration for every account of the one database"}
```

Two attributes, `:person/status` and `:person/name`, for every account in the database. That is why our questions so far were fast. Now ask about `:person/role`, which is not declared:

```console
$ ask '"where":[{"attribute":":person/role","op":"prefix","value":"Crew"}],"result":"count"' \
    | jq -c '{count, route: .route.code, why: .route.indexRefusal.code, subjectsExamined: .progress.subjectsExamined}'
{"count":16,"route":"sweep","why":"AttributeNotIndexed","subjectsExamined":16}
```

You still get an exact answer, but by the other route. The **sweep** lists the kind's IDs and reads each record at the one position and valid time, which is why it examined all 16 subjects. The reply tells you that the index did not answer, and why.

This is worth appreciating for a moment. You did not have to know which attributes were indexed, and you did not get a wrong or partial answer for asking about one that is not. With `route` left at `auto`, the store uses the index when it can and the sweep when it cannot, and both give the same answer to any question both can take. What changes is the cost. On 16 subjects you will not notice. On a deep account at one billion records the sweep takes about 1 to 2 ms per subject, so count a small sample before you ask for a full list.

This table compares the two. Read across a row to see what you give up when a question falls to the sweep, and what you gain:

| Capability      | `index`                                            | `sweep`                                                       |
| --------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| Conditions      | `eq`, `in`, `range`, `prefix`, `exists`, `missing` | The same, plus `ne`, `contains` and `has` for related records |
| Condition count | Up to 4, all required                              | Up to 8, with up to 4 `anyOf` groups                          |
| Results         | A list of IDs, `count`, `countByValue`             | The same, plus `top` and `sum`                                |
| Columns         | Reference attributes only                          | Up to 8 attributes of any type                                |
| Cost            | Reads index entries and no subject beyond them     | Reads every record of the kind once                           |

## Refused questions

You can force a route with `route`. That is useful in a service that must never fall back to a slow sweep by accident. Force the index on the undeclared attribute:

```console
$ ask '"where":[{"attribute":":person/role","op":"prefix","value":"Crew"}],"result":"count","route":"index"' \
    | jq -c '.error | {code, storeMessage, route}'
{"code":"AttributeNotIndexed","storeMessage":":person/role is not declared","route":"index"}
```

Refused, instead of reading every subject without telling you. Three more limits apply in 0.1, and it is better to learn them here than in production:

- **A question covers one account.** No question spans accounts. To compare accounts, ask each one at the same position and compare the answers.
- **A question cannot use a protected value.** The store refuses a question that filters, groups, orders, sums or lists a protected attribute, with `ProtectedValueLookup`. We explain why in [Protected fields and removal on request](/removal).
- **A Datalog query cannot read the whole store.** Datalog is a query language that matches patterns of facts. The Console's `query` tool runs it against one subject, or up to 16.

Here is that last one. Ask for subject 1's note with `query`:

```console
$ tool query '{"query":{"find":["?note"],"where":[["acct/deep-1/pl:00000001",":person/note","?note"]]},"from":{"subject":{"account":"deep-1","subject":1}}}' \
    | jq -c '{bindings, position}'
{"bindings":[{"?note":"Log-11a2vw8"}],"position":89}
```

Now aim the same tool at the whole store with a pattern that names no record:

```console
$ tool query '{"query":{"find":["?s"],"where":[["?s",":person/status","Review"]]},"from":"store"}' \
    | jq -r '.error | .code, .message'
QueryRefused
Refused. This question would read every record. This engine keeps facts by entity and has no index by attribute or value. The gateway would read rows until its limit of 100,000 rows or 16 MiB and answer QueryInputBudgetExceeded. Ask it of one subject, or of up to 16 subjects, or name the entity in every pattern.
```

It refuses before reading anything and says what to do instead. For "every subject where", `ask_across_subjects` is the tool.

## Questions from the SDK

With the Datomic client, `askPage` asks one page and `askAll` follows every page. Both come from `@triplex-build/triplex-datomic`, and both throw `AskRefused` when the store refuses. This is the `Review` count from earlier:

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

The answer has `route`, `position`, `validAt`, `complete` and `count`, and `indexRefusal` when the sweep answered.

The in-memory store has no routes. It answers Datalog over everything it holds, which makes it handy in tests. Seed five subjects:

<<< @/snippets/guide/questions.ts#seed

List the ones in review, two per page:

<<< @/snippets/guide/questions.ts#list

```text
[
  { '?subject': 'acct/deep-1/pl:00000002', '?name': 'Vexari 2' },
  { '?subject': 'acct/deep-1/pl:00000003', '?name': 'Vexari 3' }
]
{ position: 1, more: true }
```

Add an `aggregate` entry to count subjects per status:

<<< @/snippets/guide/questions.ts#count

```text
[
  { '?status': 'Active', '?subjects': 2 },
  { '?status': 'Review', '?subjects': 3 }
]
```

An easy mistake with aggregates is to name the count but forget to list it in `find`:

<<< @/snippets/guide/questions.ts#malformed

```text
DatalogValidationError - Datalog aggregate target ?subjects must appear in find
```

The query is refused before it runs, and the message names the variable.

Questions tell you about the state at one position. To find out what changed between two positions, without asking everything again, we read the [Change feed](/change-feed).
