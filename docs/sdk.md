# Model a subject, save facts and read the receipt

Use `Triples` from `@triplex-build/triplex` to save facts and read the journal. `Triples` is an Effect service, a set of operations you supply to an Effect program through a layer. Use `@triplex-build/triplex/config` to name fields and encode their values, and `@triplex-build/triplex-datomic` to connect to the Datomic gateway.

## Run the checked subject example

The example models `person:deep-1:0000001` with a text note and status. `Attribute.text` declares a stored field key and how to encode a string. `EntityType.make` groups these fields under a subject type. The example runs in a fresh in-memory layer. Datomic connection and durability are outside this example.

1. Seed `Active` and a note in one `Triples.transact`. Read one page and keep its continuation, which is the token for the exact same query and read basis.
2. Retract the old status and assert `Review` in one save. Pass `EntityState` with the complete live assertion IDs you observed. That precondition makes a change to the observed set fail the save atomically.
3. Look up the committed transaction with `transactionByCommand`. The receipt's `txId` identifies the save and `position` names its recorded cut.
4. Verify the current read in the isolated store reports the receipt position. Follow the earlier page's cursor after the save to read the earlier status at the same `validAt`.

<<< @/snippets/release/outputs.ts

Run the example from the repository root after installing workspace dependencies.

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/release/outputs.ts
```

```text
{"receiptPosition":2,"current":"Review","earlier":"Active"}
```

## Save against the state you observed

Use one `Triples.transact` for all facts in a subject's save. Give the save a `commandId` that stays the same for retries of that intent. If a reply goes missing, retry the same save or look up its committed transaction. The in-memory example submits the same command twice, checks `CommandAlreadyCommittedError` and resolves the original receipt by command ID.

The playground accepts `expectedPosition` and `commandId` on `save`. Send the position from `current` as `expectedPosition`. The service reads the subject's assertions at that position and uses their IDs as the `EntityState` precondition. If the facts changed, `StaleSave` tells you to read again and prepare a new intent. If you reuse the ID with a changed payload, the service returns `CommandReused`. [Local tools](/tools)

## Compose the Datomic runtime

Use the host's gateway URL and database scope to construct the Datomic layer. A scope is the runtime identity of the database you have been granted. This example constructs a layer for a test scope and prints the runtime name. The layer opens the connection when an Effect program uses it.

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

Use `DatomicClient.rows` with the receipt's `position` as `basis.recordedPosition` when other saves may be running. Pass the same `basis.validAt` at both positions to compare recorded knowledge at one business instant. [Pinned reads](/pinned-reads)
