---
description: Reference for the TypeScript SDK, with its packages, the Triples service, save details and the Datomic layer.
---

# SDK reference

This page is the reference for the TypeScript SDK. The Getting started guide, which begins with the [Introduction](/getting-started), explains the same calls one page at a time, and the [SDK cheatsheet](/sdk-cheatsheet) lists them on one page.

## Packages

| Import from                      | What it provides                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| `@triplex-build/triplex`         | `Triples`, `KvTriples`, `EntityId`, the value constructors and the error types            |
| `@triplex-build/triplex/config`  | `Attribute`, `EntityType`, `ConfigStore`, `GraphConstraint`                               |
| `@triplex-build/triplex/runtime` | `DatabaseScope`, `Capabilities`                                                           |
| `@triplex-build/triplex-datomic` | `makeDatomicRuntime`, `DatomicClient`, `askPage`, `askAll`, `isProtectedAttributePending` |

`Triples` is an Effect service, which is a set of operations that an Effect program receives from a layer. `KvTriples.layer` supplies the in-memory store. `makeDatomicRuntime` supplies the Datomic store that 0.1 runs on.

Triplex 0.1 is delivered as a source checkout. Use the packages from the workspace of your clone.

## The Triples service

| Method                                 | Returns                                                                                               | Notes                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `transact(operations, meta?)`          | `{ txId, position, instant, triples, retracted }`                                                     | One commit for all operations. See [Saves and receipts](/saves-and-receipts).    |
| `assert(input)`, `assertBatch(inputs)` | The stored facts                                                                                      | One commit per call. An empty `assertBatch([])` returns `[]` without committing. |
| `retract(id)`                          | Nothing                                                                                               | One commit. Fails with `WriteError` if the ID is unknown or already withdrawn.   |
| `retractByPattern(pattern)`            | The number of facts withdrawn                                                                         | At most one commit.                                                              |
| `entity(id, basis?)`                   | The record's facts at the basis                                                                       | [Subjects and facts](/concepts)                                                  |
| `entities(ids, basis?)`                | One fact array per input ID, in input order                                                           | An ID with no facts gets an empty array.                                         |
| `reach(root, basis?)`                  | `{ triples, hops }`: the root's facts and the facts of every record reached through live `ref` values | One basis for the whole read.                                                    |
| `history(id)`                          | Every stored row, including withdrawn ones                                                            | [Corrections and retirements](/corrections-and-retirements)                      |
| `transaction(txId)`                    | One journal entry, or `null`                                                                          |                                                                                  |
| `transactionByCommand(commandId)`      | The journal entry for a command ID, or `null`                                                         | [Saves and receipts](/saves-and-receipts)                                        |
| `transactionsForEntity(id, request?)`  | A page of a record's saves, newest first                                                              | [Journal and field history](/history)                                            |
| `transactions(request?)`               | A page of commits after a position                                                                    | [Change feed](/change-feed)                                                      |
| `currentPosition()`                    | The latest position                                                                                   | [Positions and pinned reads](/pinned-reads)                                      |
| `query(query, options?)`               | One page of Datalog results, with `nextCursor` only when more rows remain                             | 100 rows by default, at most 1,000.                                              |
| `queryAll(query, options?)`            | All Datalog results                                                                                   | For trusted batch work.                                                          |

A basis is `{ validAt?, recordedAt? }` in milliseconds since January 1, 1970 UTC. Both fields are explained in [Valid time and record time](/valid-time-and-record-time).

## The ConfigStore service

`ConfigStore.ConfigStore` from `@triplex-build/triplex/config` stores configuration versions, which are saved, unchangeable sets of configuration objects such as entity type definitions, and named references that point at them. A reference can have any name: the Console uses `test` and `live`, and the playground's Apply policy to account uses a reference named `playground-<account>`. The SDK calls a configuration version a snapshot, so a configuration version ID is `snapshot.id`.

| Method                             | Returns                                                                         | Notes                                                                                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commit({ label, objects, ref? })` | The version as `snapshot`, the commit's `transaction` and the resulting `store` | Create version. With `ref`, the same commit points that name at the version. A commit with the same content as an existing version can return that version's ID. |
| `setRef(name, snapshotId)`         | The version the name now points at                                              | Publish version when `name` is `"live"`, or publish an earlier version again with an earlier ID.                                                                 |
| `resolveRef(name)`                 | The version the name points at, or `undefined`                                  |                                                                                                                                                                  |
| `snapshotById(id)`                 | The version with that ID, or `undefined`                                        |                                                                                                                                                                  |
| `load()`                           | Every stored version, definition revision and name                              | On the Datomic store in 0.1 this reads the whole configuration by entity type.                                                                                   |

[Entity types and versions](/entity-types-and-versions) explains the ideas, and [Manage entity types in code](/entity-types-in-code) and [Manage entity types at runtime](/entity-types-at-runtime) show each call with its output.

## Type-checked in-memory example

The example gives the invented subject `acct/deep-1/pl:00000001` a note and a status, replaces the status in one guarded save, finds the save by its command ID, and reads both versions.

<<< @/snippets/release/outputs.ts

Run the example from the repository root after you install the workspace dependencies.

```sh
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/release/outputs.ts
```

```text
{"receiptPosition":2,"current":"Review","earlier":"Active"}
```

## Save rules

**Use one save for each change to a subject.** Put all facts of a subject's change in one `Triples.transact` call. Give the save a `commandId`, and use the same `commandId` and the same input for every retry.

**Keep a save under the size limits.** On the Datomic store, one save request can be at most 4 MiB, and that includes the save's own envelope, such as its journal entry, as well as your facts. If the optional save-size rule is on (`saveSizeRule` in `makeDatomicRuntime`, or `TRIPLEX_DATOMIC_SAVE_SIZE_RULE=1`), a save can also assert at most 1,000 facts and retire at most 1,000; the SDK refuses a larger save with `SaveTooLarge` before sending anything.

**Retry or look up a save after a lost reply.** Retry the same save, or look up its committed transaction with `transactionByCommand`. A duplicate fails with `CommandAlreadyCommittedError`, which confirms that the first attempt committed.

**Make the save conditional with `EntityState`.** Pass the complete set of live assertion IDs that you read. The whole save fails with `TransactionConflictError` if that set has changed.

**The playground applies these rules for its saves.** The playground's `save` action sets the precondition for you. Send `expectedPosition` from `current` and a `commandId`. After `StaleSave`, read again before you prepare a new save. The action's retry rules are listed in the [Local API reference](/local-api).

## Pending protection declarations

HTTP 409 `ProtectedAttributePending` means the gateway refused the save while a field's protection declaration was pending. The SDK returns the refusal to your application without resubmitting the save. Use `isProtectedAttributePending` on the gateway error or on the `cause` of a `Triples.transact` write error. The error contains `retryAfterMs` when the gateway includes a delay.

```ts check
import { isProtectedAttributePending } from "@triplex-build/triplex-datomic";

export function pendingDelay(cause: unknown): number | undefined {
  if (isProtectedAttributePending(cause)) return cause.retryAfterMs;
  return undefined;
}
```

If your application chooses to retry, wait for the suggested delay and resubmit the same save with the original `commandId`. Protection declarations are described in [Protected fields and removal on request](/removal).

## Datomic layer configuration

Use `makeDatomicRuntime` with the host's gateway URL and select the database scope. A scope identifies the database for the program. This example constructs a layer for a test scope and prints its runtime name. Constructing the layer in this example sends no request to the gateway. The gateway's role is described in [Architecture](/architecture).

```ts check
/// <reference types="node" />

import { makeDatomicRuntime } from "@triplex-build/triplex-datomic";
import { Capabilities, DatabaseScope } from "@triplex-build/triplex/runtime";

const url = process.env.TRIPLEX_GATEWAY_URL;
if (!url) throw new Error("Set TRIPLEX_GATEWAY_URL to the host's gateway URL");

const runtime = makeDatomicRuntime({ url });
const store = runtime.layer({
  scope: DatabaseScope.test("docs-sdk"),
  capabilities: Capabilities.none,
});
console.log(runtime.name);
```

```text
datomic
```

The basis that `Triples` methods take has only the two times, `validAt` and `recordedAt`. To read at a receipt's exact commit while other saves run, call the lower-level `DatomicClient` directly with the native database name: `client.rows(db, { entityIds: [id], basis: { recordedPosition: receipt.position, validAt } })`. Use the same `validAt` at both positions to compare what the store had recorded about the same date. Reads at a position are described in [Positions and pinned reads](/pinned-reads).
