---
description: The common SDK calls from the guide on one page, each linked to the page that explains it, with a quick reference for error tags.
---

# SDK cheatsheet

These are the SDK calls the guide uses most, on one page, for when you know what you want and need the exact spelling. Each row links back to the page that explains it, and the error tags at the end are a quick reference. In the tables, `store` is the `Triples` service from `@triplex-build/triplex`.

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

| To                             | Write                                                                                                       | Explained in                                                                                   |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Add a fact                     | `{ op: "assert", entityId, attribute, value }`                                                              | [Saves and receipts](/saves-and-receipts)                                                      |
| Set its valid interval         | Add `validFrom` and `validTo` in milliseconds                                                               | [Valid time and record time](/valid-time-and-record-time)                                      |
| Withdraw a fact                | `{ op: "retract", id }`                                                                                     | [Saves and receipts](/saves-and-receipts)                                                      |
| Withdraw by pattern            | `{ op: "retract-pattern", pattern }`, which matches facts whatever their dates                              | [Saves and receipts](/saves-and-receipts#replacing-a-value)                                    |
| Save operations together       | `store.transact(operations, meta)`                                                                          | [Saves and receipts](/saves-and-receipts)                                                      |
| Name the save                  | `meta.commandId`, `meta.actor`                                                                              | [Saves and receipts](/saves-and-receipts)                                                      |
| Guard against a stale read     | `meta.preconditions: [{ _tag: "EntityState", entityId, tripleIds }]`, with every fact on record (see below) | [Saves and receipts](/saves-and-receipts#preconditions)                                        |
| Guard one fact you withdraw    | `meta.preconditions: [{ _tag: "TripleLive", id }]`, with a `retract` of the same `id`                       | [Saves and receipts](/saves-and-receipts#preconditions)                                        |
| Check values against a type    | `TypeSchema.compile(Type.schema)` on input before the save, or build facts with the type's handles          | [Manage entity types in code](/entity-types-in-code#checking-values-from-outside-your-program) |
| Check a type's rules at save   | `meta.enforce: GraphConstraint.enforcement(Type.constraints)`                                               | [Manage entity types in code](/entity-types-in-code#checked-saves)                             |
| Record the version a save used | `meta.configSnapshot: version.snapshot.id`                                                                  | [Manage entity types in code](/entity-types-in-code#checked-saves)                             |
| Find a save by command         | `store.transactionByCommand(commandId)`                                                                     | [Saves and receipts](/saves-and-receipts)                                                      |

`transact` returns `{ txId, position, instant, triples, retracted }`.

For `EntityState`, build `tripleIds` from `store.history(id)`, keeping the facts whose `retractedAt` is empty. `store.entity(id)` leaves out facts whose dates are past or in the future, and a list built from it refuses the save even when nothing has changed. `enforce` checks only the rules you pass, and refuses a save that adds a violation or makes one worse; `configSnapshot` only records the version and checks nothing.

## Reads

| To                                    | Write                                                                          | Explained in                                                |
| ------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Read a record's current facts         | `store.entity(id)`                                                             | [Subjects and facts](/concepts)                             |
| Read several records                  | `store.entities(ids, basis)`                                                   | [Subjects and facts](/concepts)                             |
| Find facts that match a pattern       | `store.match({ entityId, attribute, value }, basis)`                           | [Value types](/value-types)                                 |
| Read one fact by its assertion ID     | `store.get(id)`                                                                | [Accounts and IDs](/accounts)                               |
| Read as of a valid time               | `store.entity(id, { validAt })`                                                | [Valid time and record time](/valid-time-and-record-time)   |
| Read as recorded earlier              | `store.entity(id, { validAt, recordedAt })`                                    | [Valid time and record time](/valid-time-and-record-time)   |
| Read a subject and what it references | `store.reach(id, basis)`                                                       | [Subjects and facts](/concepts)                             |
| Read every stored row                 | `store.history(id)`                                                            | [Corrections and retirements](/corrections-and-retirements) |
| Read a record's saves                 | `store.transactionsForEntity(id, { limit, snapshotPosition, beforePosition })` | [Journal and field history](/history)                       |
| Look up one save by its ID            | `store.transaction(txId)`                                                      | [Journal and field history](/history)                       |
| Read the feed                         | `store.transactions({ after, limit, waitMs })`                                 | [Change feed](/change-feed)                                 |
| Read the latest position              | `store.currentPosition()`                                                      | [Positions and pinned reads](/pinned-reads)                 |
| Run a Datalog query, one page         | `store.query(query, { basis, pageSize, cursor, includeBasis })`                | [Questions across subjects](/questions)                     |
| Run a Datalog query, all rows         | `store.queryAll(query, { basis })`                                             | [Questions across subjects](/questions)                     |

On the Datomic store in 0.1, `query` and `queryAll` answer only some query shapes, and they refuse a query that would read the whole store. For a question across an account, use `askPage` or `askAll` from the next table.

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

| To                              | Write                                                                                                                   | Explained in                                        |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Ask across subjects, one page   | `askPage(client, db, { account, from, where, result })`                                                                 | [Questions across subjects](/questions)             |
| Ask across subjects, every page | `askAll(client, db, request, maxPages?)`; it always starts from the first page and stops after 100,000 pages by default | [Questions across subjects](/questions)             |
| Read rows at a position         | `client.rows(db, { entityIds, basis: { recordedPosition, validAt } })`                                                  | [Positions and pinned reads](/pinned-reads)         |
| Remove protected values         | `client.erase(db, commandId, selectors)`                                                                                | [Protected fields and removal on request](/removal) |
| Spot a pending declaration      | `isProtectedAttributePending(cause)`                                                                                    | [Protected fields and removal on request](/removal) |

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
