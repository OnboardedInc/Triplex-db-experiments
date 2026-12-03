---
description: Reference for the TypeScript SDK, with its packages, the Triples service, save details and the Datomic layer.
---

# SDK reference

This page is the reference for the TypeScript SDK. The [Getting started guide](/getting-started) teaches the same calls one at a time, and the [SDK cheatsheet](/sdk-cheatsheet) lists them on one page.

## Packages

| Import from                      | What it provides                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| `@triplex-build/triplex`         | `Triples`, `KvTriples`, `EntityId`, the value constructors and the error types            |
| `@triplex-build/triplex/config`  | `Attribute`, `EntityType`, `ConfigStore`, `GraphConstraint`                               |
| `@triplex-build/triplex/runtime` | `DatabaseScope`, `Capabilities`                                                           |
| `@triplex-build/triplex-datomic` | `makeDatomicRuntime`, `DatomicClient`, `askPage`, `askAll`, `isProtectedAttributePending` |

`Triples` is an Effect service, a set of operations an Effect program receives from a layer. `KvTriples.layer` supplies the in-memory store. `makeDatomicRuntime` supplies the Datomic store that 0.1 runs on.

Triplex 0.1 is delivered as a source checkout. Use the packages from the workspace of your clone.

## The Triples service

| Method                                     | Returns                                           | Notes                                                        |
| ------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------ |
| `transact(operations, meta?)`              | `{ txId, position, instant, triples, retracted }` | One commit for all operations. [Saving facts](/saving-facts) |
| `assert(input)`, `assertBatch(inputs)`     | The stored facts                                  | Each call is one commit.                                     |
| `retract(id)`, `retractByPattern(pattern)` | Nothing, or the count withdrawn                   | Each call is one commit.                                     |
| `entity(id, basis?)`                       | The record's facts at the basis                   | [Subjects and facts](/concepts)                              |
| `entities(ids, basis?)`                    | Facts per ID, in input order                      |                                                              |
| `reach(root, basis?)`                      | Facts of the root and everything it references    | One basis for the whole read.                                |
| `history(id)`                              | Every stored row, including withdrawn ones        | [Correcting and retiring](/correcting-and-retiring)          |
| `transaction(txId)`                        | One journal entry, or `null`                      |                                                              |
| `transactionByCommand(commandId)`          | The journal entry for a command ID, or `null`     | [Saving facts](/saving-facts)                                |
| `transactionsForEntity(id, request?)`      | A page of a record's saves, newest first          | [History](/history)                                          |
| `transactions(request?)`                   | A page of commits after a position                | [The change feed](/change-feed)                              |
| `currentPosition()`                        | The latest position                               | [Positions and pinned reads](/pinned-reads)                  |
| `query(query, options?)`                   | One page of Datalog results and a `nextCursor`    | 100 rows by default, at most 1,000.                          |
| `queryAll(query, options?)`                | All Datalog results                               | For trusted batch work.                                      |

A basis is `{ validAt?, recordedAt? }` in milliseconds since January 1, 1970 UTC. [Two kinds of time](/two-kinds-of-time) explains both fields.

## Run the checked in-memory example

The example gives the invented subject `acct/deep-1/pl:00000001` a note and a status, replaces the status in one guarded save, finds the save by its command ID, and reads both versions.

<<< @/snippets/release/outputs.ts

Run it from the repository root after installing workspace dependencies.

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/release/outputs.ts
```

```text
{"receiptPosition":2,"current":"Review","earlier":"Active"}
```

## Save details

**One save per subject change.** Put all facts in a subject's change in one `Triples.transact`. Give the save a `commandId` and keep it with the same input for retries.

**After a lost reply.** Retry the same save or look up its committed transaction with `transactionByCommand`. A duplicate fails with `CommandAlreadyCommittedError`, which proves the first attempt committed.

**Guard with `EntityState`.** Pass the complete set of live assertion IDs you read. The save fails as a whole with `TransactionConflictError` if that set changed.

**Playground saves.** The playground's `save` action sets these for you. Send `expectedPosition` from `current` and a `commandId`. After `StaleSave`, read again before preparing a new save. [Local API reference](/local-api)

## Handle a pending protection declaration

HTTP 409 `ProtectedAttributePending` means the gateway refused the save while a field's protection declaration was pending. The SDK returns the refusal to your application without resubmitting the save. Use `isProtectedAttributePending` on the gateway error or on the `cause` of a `Triples.transact` write error. The error exposes `retryAfterMs` when the gateway includes a delay.

```ts check
import { isProtectedAttributePending } from "@triplex-build/triplex-datomic";

export function pendingDelay(cause: unknown): number | undefined {
  if (isProtectedAttributePending(cause)) return cause.retryAfterMs;
  return undefined;
}
```

If your application chooses to retry, wait for the suggested delay and resubmit the same save with the original `commandId`. [Protected fields and removal on request](/removal)

## Configure a Datomic layer for your program

Use `makeDatomicRuntime` with the host's gateway URL and select the database scope. A scope identifies the database for the program. This example constructs a layer for a test scope and prints its runtime name. Constructing the layer here makes no gateway request. [Architecture](/architecture)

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

To read at a receipt's commit while other saves run, pass its `position` as `basis.recordedPosition` to `DatomicClient.rows`. Use the same `basis.validAt` at both positions to compare what the store held about the same date. [Positions and pinned reads](/pinned-reads)
