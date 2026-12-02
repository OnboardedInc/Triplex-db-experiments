# Save a subject and read its receipt with the TypeScript SDK

Use `Triples` from `@triplex-build/triplex` to save facts and read the journal, the stored record of commits. `Triples` is an Effect service, a set of operations an Effect program receives from a layer. For example, `KvTriples.layer` supplies the in-memory store in the example below. Use `@triplex-build/triplex/config` to name fields and encode their values.

## Run the checked in-memory example

The example gives the invented subject `acct/deep-1/pl:00000001` a text note and status. `Attribute.text` names a stored field and encodes strings for it. `EntityType.make` groups the fields under one subject type. The example uses a fresh store in memory.

1. **Create the subject.** Seed the note and `Active` in one `Triples.transact`. Keep the first read page's continuation, the token for the same query at the same read position and valid time.
2. **Save a replacement.** Retract `Active` and assert `Review` in one save. Pass `EntityState` with the complete set of live assertion IDs you observed. The save fails as a whole if that set changed.
3. **Find the committed transaction.** Use `transactionByCommand` to look it up. The receipt's `txId` identifies the transaction and `position` gives its [commit position](/concepts).
4. **Read both versions.** Check that the current read shows the receipt position. Use the earlier page's cursor after the save to read the old status at the same `validAt`. [Pinned reads](/pinned-reads)

<<< @/snippets/release/outputs.ts

Run the example from the repository root after installing workspace dependencies.

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/release/outputs.ts
```

```text
{"receiptPosition":2,"current":"Review","earlier":"Active"}
```

## Retry the same save with the same command ID

Put all facts in a subject's save in one `Triples.transact`. Give the save a `commandId` and keep it with the same input for retries. If a reply goes missing, retry the same save or look up its committed transaction. The in-memory example checks `CommandAlreadyCommittedError` on a duplicate and looks up the original receipt.

**Playground saves.** Set `expectedPosition` to the position returned by `current`, and supply a `commandId`. The service checks the assertion IDs from that commit with `EntityState`. After `StaleSave`, read again before preparing a new save. Reusing an ID with a different request returns `CommandReused`. [Local tools](/tools)

## Handle a pending protection declaration

HTTP 409 `ProtectedAttributePending` means the gateway refused the save while a field's protection declaration was pending. The SDK returns the refusal to your application without resubmitting the save. Use `isProtectedAttributePending` from `@triplex-build/triplex-datomic` on the gateway error or on the `cause` of a `Triples.transact` write error. The error exposes `retryAfterMs` when the gateway includes a delay.

```ts check
import { isProtectedAttributePending } from "@triplex-build/triplex-datomic";

export function pendingDelay(cause: unknown): number | undefined {
  if (isProtectedAttributePending(cause)) return cause.retryAfterMs;
  return undefined;
}
```

If your application chooses to retry, wait for the suggested delay and resubmit the same save with the original `commandId`. [Removal on request](/removal)

## Configure a Datomic layer for your program

Use `makeDatomicRuntime` from `@triplex-build/triplex-datomic` with the host's gateway URL and select the database scope. A scope identifies the database for the program. This example constructs a layer for a test scope and prints its runtime name. Constructing the layer here makes no gateway request. [Architecture](/architecture)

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

To read at a receipt's commit while other saves run, pass its `position` as `basis.recordedPosition` to `DatomicClient.rows`. Use the same `basis.validAt` at both positions to compare what the store knew about the same business date. [Pinned reads](/pinned-reads)
