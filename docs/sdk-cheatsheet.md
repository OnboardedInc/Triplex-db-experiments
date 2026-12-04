---
description: Every SDK call from the guide on one page, with what it returns and the error it can fail with.
---

# SDK cheatsheet

This is every SDK call from the guide on one page, for when you know what you want and need the exact spelling. Each row links back to the page that explains it. In the tables, `store` is the `Triples` service from `@triplex-build/triplex`.

## Setup

| To                | Write                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------- |
| Get the service   | `const store = yield* Triples`                                                           |
| Run in memory     | `Effect.runPromise(program.pipe(Effect.provide(KvTriples.layer)))`                       |
| Run on Datomic    | `makeDatomicRuntime({ url }).layer({ scope, capabilities })`. See [SDK reference](/sdk). |
| Make a subject ID | `EntityId.make("acct/deep-1/pl:00000001")`                                               |

## Value constructors

| Type       | Constructor                              |
| ---------- | ---------------------------------------- |
| `string`   | `string("Review")`                       |
| `number`   | `number(0.5)`                            |
| `integer`  | `integer(42n)` or `integer("42")`        |
| `boolean`  | `boolean(true)`                          |
| `datetime` | `datetime(new Date())` or `datetime(ms)` |
| `ref`      | `ref(EntityId.make("..."))`              |
| `json`     | `json({ a: 1 })`                         |
| `blob`     | `blob(hash, mimeType, size, filename?)`  |

[Value types](/value-types) saves and reads one of each, and shows what is refused.

## Saves

| To                         | Write                                                                                | Explained in                                                       |
| -------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Add a fact                 | `{ op: "assert", entityId, attribute, value }`                                       | [Saves and receipts](/saves-and-receipts)                          |
| Set its valid interval     | Add `validFrom` and `validTo` in milliseconds                                        | [Valid time and record time](/valid-time-and-record-time)          |
| Withdraw a fact            | `{ op: "retract", id }`                                                              | [Saves and receipts](/saves-and-receipts)                          |
| Save operations together   | `store.transact(operations, meta)`                                                   | [Saves and receipts](/saves-and-receipts)                          |
| Name the save              | `meta.commandId`, `meta.actor`                                                       | [Saves and receipts](/saves-and-receipts)                          |
| Guard against a stale read | `meta.preconditions: [{ _tag: "EntityState", entityId, tripleIds }]`                 | [Saves and receipts](/saves-and-receipts)                          |
| Check against a type       | `meta.enforce: GraphConstraint.enforcement(Type.constraints)`, `meta.configSnapshot` | [Manage entity types in code](/entity-types-in-code#checked-saves) |
| Find a save by command     | `store.transactionByCommand(commandId)`                                              | [Saves and receipts](/saves-and-receipts)                          |

`transact` returns `{ txId, position, instant, triples, retracted }`.

## Reads

| To                                    | Write                                                                          | Explained in                                                |
| ------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Read a record's current facts         | `store.entity(id)`                                                             | [Subjects and facts](/concepts)                             |
| Read as of a valid time               | `store.entity(id, { validAt })`                                                | [Valid time and record time](/valid-time-and-record-time)   |
| Read as recorded earlier              | `store.entity(id, { validAt, recordedAt })`                                    | [Valid time and record time](/valid-time-and-record-time)   |
| Read a subject and what it references | `store.reach(id, basis)`                                                       | [Subjects and facts](/concepts)                             |
| Read every stored row                 | `store.history(id)`                                                            | [Corrections and retirements](/corrections-and-retirements) |
| Read a record's saves                 | `store.transactionsForEntity(id, { limit, snapshotPosition, beforePosition })` | [Journal and field history](/history)                       |
| Read the feed                         | `store.transactions({ after, limit, waitMs })`                                 | [Change feed](/change-feed)                                 |
| Read the latest position              | `store.currentPosition()`                                                      | [Positions and pinned reads](/pinned-reads)                 |
| Ask a Datalog query, one page         | `store.query(query, { basis, pageSize, cursor, includeBasis })`                | [Questions across subjects](/questions)                     |
| Ask a Datalog query, all rows         | `store.queryAll(query, { basis })`                                             | [Questions across subjects](/questions)                     |

## Entity types and configuration versions

| To                                 | Write                                                                 |
| ---------------------------------- | --------------------------------------------------------------------- |
| Define an attribute                | `Attribute.text(":review/note")`, `Attribute.enumOf(key, values)`     |
| Use it in a type                   | `Attribute.use(definition, { required: true })`                       |
| Define a type                      | `EntityType.make("Review", { attributes })`                           |
| Build a typed fact                 | `Review.outcome.assertion("pending")`                                 |
| Create a version on `test`         | `config.commit({ label, objects: yield* Review.nodes, ref: "test" })` |
| Publish a version                  | `config.setRef("live", version.snapshot.id)`                          |
| Publish an earlier version again   | The same call with the earlier configuration version ID               |
| See which version a name points at | `config.resolveRef("live")`                                           |

Here `config` is `yield* ConfigStore.ConfigStore` from `@triplex-build/triplex/config`, and `version` is what `config.commit` returned. The SDK calls a configuration version a snapshot, so its ID is `snapshot.id`. [Entity types and versions](/entity-types-and-versions) explains the ideas, and [Manage entity types in code](/entity-types-in-code) works through every row.

## Calls on the Datomic store

These need the Datomic store and come from `@triplex-build/triplex-datomic`.

| To                              | Write                                                                  | Explained in                                        |
| ------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------- |
| Ask across subjects, one page   | `askPage(client, db, { account, from, where, result })`                | [Questions across subjects](/questions)             |
| Ask across subjects, every page | `askAll(client, db, request)`                                          | [Questions across subjects](/questions)             |
| Read rows at a position         | `client.rows(db, { entityIds, basis: { recordedPosition, validAt } })` | [Positions and pinned reads](/pinned-reads)         |
| Remove protected values         | `client.erase(db, commandId, selectors)`                               | [Protected fields and removal on request](/removal) |
| Spot a pending declaration      | `isProtectedAttributePending(cause)`                                   | [Protected fields and removal on request](/removal) |

## Error tags

| `_tag`                         | Meaning                                       |
| ------------------------------ | --------------------------------------------- |
| `InvalidTripleError`           | A value is outside what the store accepts.    |
| `TransactionConflictError`     | A precondition no longer matched. Read again. |
| `CommandAlreadyCommittedError` | The command ID already committed.             |
| `ConstraintViolationError`     | The save breaks a rule of its entity type.    |
| `WriteError`, `ReadError`      | The store could not write or read.            |

[Error codes](/error-codes) says what to do about each one, and shows how to handle one tag with `Effect.catchTag`.

## Example program with the common calls

```ts check
import { EntityId, KvTriples, Triples, string } from "@triplex-build/triplex";
import { Effect } from "effect";

const subject = EntityId.make("acct/deep-1/pl:00000001");

const program = Effect.gen(function* () {
  const store = yield* Triples;
  const receipt = yield* store.transact(
    [{ op: "assert", entityId: subject, attribute: ":subject/status", value: string("Review") }],
    { commandId: "cheatsheet-1", actor: "docs" },
  );
  const facts = yield* store.entity(subject);
  const saves = yield* store.transactionsForEntity(subject);
  const feed = yield* store.transactions({ after: 0 });
  return {
    position: receipt.position,
    facts: facts.length,
    saves: saves.transactions.length,
    next: feed.next,
  };
});

console.log(await Effect.runPromise(program.pipe(Effect.provide(KvTriples.layer))));
```

```text
{ position: 1, facts: 1, saves: 1, next: 1 }
```
