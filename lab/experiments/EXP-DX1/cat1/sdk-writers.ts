import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { Effect, Layer, ManagedRuntime } from "effect";
import { EntityId, Triples } from "../../../../packages/core/dist/index.js";
import { Capabilities, DatabaseScope, QueryExecutor, Runtime, StorageAdapter } from "../../../../packages/core/dist/runtime/index.js";
import { DatomicClient, DatomicHttpError } from "../../../../packages/datomic/src/DatomicClient.ts";
import { makeDatomicQueryExecutor } from "../../../../packages/datomic/src/DatomicQueryExecutor.ts";
import { makeDatomicStorageAdapter } from "../../../../packages/datomic/src/DatomicStorageAdapter.ts";
import { withDatomicErasureSequence } from "../../../../packages/datomic/src/erasure.ts";
import { withDatomicImportClock } from "../../../../packages/datomic/src/TransactionContext.ts";
import { W0 } from "../../../bench/lib/w0-world.ts";
import { seed, valid } from "../actv-lazy/fixture.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { Settlement } from "../actv-lazy/join/settlement.ts";
import { openStore } from "../actv-lazy/store.ts";

const [endpoint, runId, output] = process.argv.slice(2);
assert(endpoint && runId && output && /^[a-z0-9]+$/.test(runId));
const writer = new DatomicClient(endpoint, 30_000);
type Cut = { label: string; db: string; t: number; position: number; expected?: string[] };
const cuts: Cut[] = [];

async function capture(label: string, db: string, expected?: string[]) {
  const basis = await writer.basis(db);
  const t = Number(basis.t.v);
  const position = Number(basis.position.v);
  assert(Number.isSafeInteger(t) && Number.isSafeInteger(position));
  cuts.push({ label, db, t, position, ...(expected ? { expected: [...expected] } : {}) });
  console.log(label, t, position);
  return position;
}

const scope = DatabaseScope.test(`import-history-catalogue-${runId}`);
const { db } = await writer.create(scope, "lean", false);
function sdkScope(scope: DatabaseScope) {
  const storage = makeDatomicStorageAdapter(writer, scope, { layout: "lean" });
  const runtime = ManagedRuntime.make(Runtime.define({
    name: "catalogue-oracle-sdk",
    storage: Layer.succeed(StorageAdapter, storage),
    queries: Layer.succeed(QueryExecutor, makeDatomicQueryExecutor(writer, scope)),
  }).layer({ scope, capabilities: Capabilities.none }));
  return { storage, runtime };
}
const { storage, runtime } = sdkScope(scope);
const expected: string[] = [];

try {
  const triples = await runtime.runPromise(Triples);
  const owner = "acct/test/sdk";
  const write = (attribute: string) => ({
    op: "assert" as const,
    entityId: EntityId.make(owner),
    attribute,
    value: { type: "string" as const, value: "fixture" },
    validFrom: 0,
  });
  const spi = (attribute: string, id: string) => Effect.gen(function* () {
    const position = yield* storage.nextCommitPosition();
    const instant = yield* storage.transactionInstant!(5_000);
    yield* storage.insert({ ...write(attribute), entityId: owner }, id, instant, id, position);
  });
  async function landed(label: string, ...names: string[]) {
    expected.push(...names);
    const prior = cuts.at(-1)?.position ?? 0;
    assert((await capture(label, db, expected)) > prior, `${label} must land`);
  }

  await runtime.runPromise(withDatomicImportClock(scope, 1_750_000_000_000, triples.transact([write(":fixture/import")])));
  await landed("SDK import clock", ":fixture/import");
  const first = await runtime.runPromise(triples.transact([write(":fixture/plain")]));
  await landed("plain SDK", ":fixture/plain");
  const assertion = first.triples[0];
  assert(assertion);
  await runtime.runPromise(triples.transact([{ op: "retract", id: assertion.id }]));
  await landed("previous assertion retired");
  await runtime.runPromise(storage.withTransaction(Effect.gen(function* () {
    yield* triples.transact([write(":fixture/outer")]);
    yield* storage.withTransaction(triples.transact([write(":fixture/nested")]));
  })));
  await landed("nested SDK", ":fixture/outer", ":fixture/nested");

  await runtime.runPromise(storage.withTransaction(Effect.gen(function* () {
    yield* spi(":fixture/spi", "bare-spi");
    yield* triples.transact([write(":fixture/journal")], { commandId: "catalogue-command" });
  })));
  await landed("SPI beside journaled command", ":fixture/spi", ":fixture/journal");

  await runtime.runPromise(storage.withTransaction(Effect.gen(function* () {
    const position = yield* storage.nextCommitPosition();
    const instant = yield* storage.transactionInstant!(5_000);
    assert(position > 0);
    assert.equal(yield* storage.claimCommand("catalogue-claim-only", "claim-only", instant), null);
  })));
  await landed("claim only");

  const beforeStage = cuts.at(-1)!.position;
  await assert.rejects(runtime.runPromise(storage.withTransaction(Effect.gen(function* () {
    yield* spi(":fixture/aborted", "aborted-spi");
    assert((yield* storage.getByEntity(owner)).some((row) => row.attribute === ":fixture/aborted"));
    return yield* Effect.fail(new Error("discard the staged read"));
  }))), /discard the staged read/);
  assert.equal(await capture("SDK aborted stage", db, expected), beforeStage);

} finally {
  await runtime.dispose();
}

const boundScope = DatabaseScope.test(`name-limit-catalogue-${runId}`);
const { db: boundDb } = await writer.create(boundScope, "lean", false);
const { storage: boundStorage, runtime: boundRuntime } = sdkScope(boundScope);
try {
  const triples = await boundRuntime.runPromise(Triples);
  const account = "cataloguebound";
  const entityId = EntityId.make(`acct/${account}/sdk`);
  const names = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `:bound/${prefix}-${i}`);
  const operations = (fields: readonly string[]) => fields.map((attribute) => ({
    op: "assert" as const, entityId, attribute, value: { type: "string" as const, value: "fixture" }, validFrom: 0,
  }));
  const nested = (fields: readonly string[]) => boundStorage.withTransaction(Effect.gen(function* () {
    // [DX-CAT2] Why: neither child reaches the limit by itself. Rejected: sending the over-limit frame directly.
    yield* boundStorage.withTransaction(triples.transact(operations(fields.slice(0, 128))));
    yield* boundStorage.withTransaction(triples.transact(operations(fields.slice(128))));
  }));
  async function turns() {
    const response = await fetch(`${endpoint}/v2/admin/scan-stats`);
    assert.equal(response.status, 200);
    const stats = await response.json() as { attributeCatalogue: { firstUseTurnsByAccount: Record<string, number> } };
    return stats.attributeCatalogue.firstUseTurnsByAccount[account] ?? 0;
  }
  const before = await turns();
  assert.equal(await capture("nested name bound open", boundDb, []), 0);
  const accepted = names("accepted", 256);
  await boundRuntime.runPromise(nested(accepted));
  const acceptedPosition = await capture("nested name bound accepted", boundDb, accepted);
  assert(acceptedPosition > 0);
  assert.equal(await turns(), before + 1);
  const rejected = await boundRuntime.runPromise(Effect.result(nested(names("refused", 257))));
  assert.equal(rejected._tag, "Failure");
  assert(rejected._tag === "Failure" && rejected.failure.cause instanceof DatomicHttpError);
  const error = rejected.failure.cause;
  assert.deepEqual([error.status, error.code, error.maximum, error.message],
    [400, "CatalogueTooManyNewNames", 256, "One save can introduce at most 256 new attribute names."]);
  assert.equal(await capture("nested name bound refused", boundDb, accepted), acceptedPosition);
  assert.equal(cuts.at(-1)!.t, cuts.at(-2)!.t);
  assert.equal(await turns(), before + 1);
  console.log("DX-CAT2 nested name bound: 256 accepted, 257 refused, one exported account turn");
} finally {
  await boundRuntime.dispose();
}

// [DX-CAT2] Why: the SDK's derived write carries a real ticket from a sealed scope.
// Rejected: sealing the Publish fixture (its existing seed and settlement code uses staged reads).
const derivedScope = DatabaseScope.test(`derived-catalogue-${runId}`);
const { db: derivedDb } = await writer.create(derivedScope, "lean", false);
await writer.declareProtection(derivedDb, [":fixture/protected"], true);
const { runtime: derivedRuntime } = sdkScope(derivedScope);
try {
  const frontier = await writer.erasureFrontier(derivedDb);
  assert(frontier.protected);
  const triples = await derivedRuntime.runPromise(Triples);
  const receipt = await withDatomicErasureSequence(frontier.seq, () =>
    derivedRuntime.runPromise(triples.transact([{
      op: "assert", entityId: EntityId.make("acct/test/derived"), attribute: ":fixture/derived",
      value: { type: "string", value: "fixture" }, validFrom: 0,
    }])), false, frontier.database);
  assert.equal(await capture("ticketed derived write", derivedDb, [":fixture/derived"]), receipt.position);
} finally {
  await derivedRuntime.dispose();
}

const publishLabel = `lazy-catalogue-${runId}`;
const publishScope = DatabaseScope.test(publishLabel);
const { db: publishDb } = await writer.create(publishScope, "lean", true);
const store = await openStore(publishLabel);
try {
  const { roster } = await seed(store, 16);
  const account = new JoinedAccount(store);
  await account.install(roster, valid);
  const beforePublish = await capture("installed account", publishDb);
  const published = await account.publish("catalogue-publish", W0.R1.doc, valid, "owed");
  assert(published.position > beforePublish);
  const beforeSettlement = await capture("Publish", publishDb);
  assert.equal(beforeSettlement, published.position);
  // [DX-CAT2] Why: the worker writes real archive frames through the SDK.
  // Rejected: using a settlement-control update as a stand-in for a worker frame.
  const release = (await store.controls(published.position)).releases.find((entry) => entry.tx === published.position);
  assert(release);
  const settlement = await Settlement.open(account, new BulkQueue(1));
  try {
    const archives = [
      ["values", settlement.archive.store.scope],
      ["notices", settlement.recorder.archive.store.scope],
    ] as const;
    const targets = [];
    for (const [channel, label] of archives) {
      const opened = await writer.create(DatabaseScope.test(label), "lean", true);
      assert.equal(opened.created, false);
      const position = await capture(`settlement ${channel} open`, opened.db, []);
      assert.equal(position, 0);
      targets.push({ channel, db: opened.db, position });
    }
    const settled = await settlement.settle(release.seq);
    assert.equal(settled.values.state.status, "stored");
    for (const { channel, db, position } of targets) {
      assert(settled[channel].position > position);
      assert.equal(await capture(`settlement ${channel} frame`, db), settled[channel].position);
    }
  } finally {
    await settlement.close();
  }
} finally {
  await store.close();
  writer.close();
}
writeFileSync(output, JSON.stringify(cuts));
