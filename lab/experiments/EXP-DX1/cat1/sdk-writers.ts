import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { Effect, Layer, ManagedRuntime } from "effect";
import { EntityId, Triples } from "../../../../packages/core/dist/index.js";
import { Capabilities, DatabaseScope, QueryExecutor, Runtime, StorageAdapter } from "../../../../packages/core/dist/runtime/index.js";
import { withDatomicErasureSequence } from "../../../../packages/datomic/dist/index.js";
import { DatomicClient } from "../../../../packages/datomic/src/DatomicClient.ts";
import { makeDatomicQueryExecutor } from "../../../../packages/datomic/src/DatomicQueryExecutor.ts";
import { makeDatomicStorageAdapter } from "../../../../packages/datomic/src/DatomicStorageAdapter.ts";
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
const storage = makeDatomicStorageAdapter(writer, scope, { layout: "lean" });
const runtime = ManagedRuntime.make(Runtime.define({
  name: "catalogue-oracle-sdk",
  storage: Layer.succeed(StorageAdapter, storage),
  queries: Layer.succeed(QueryExecutor, makeDatomicQueryExecutor(writer, scope)),
}).layer({ scope, capabilities: Capabilities.none }));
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

const publishLabel = `lazy-catalogue-${runId}`;
const publishScope = DatabaseScope.test(publishLabel);
const { db: publishDb } = await writer.create(publishScope, "lean", true);
await writer.declareProtection(publishDb, [":fixture/protected"], true);
const store = await openStore(publishLabel);
try {
  const { roster } = await seed(store, 16);
  const account = new JoinedAccount(store);
  await account.install(roster, valid);
  const beforePublish = await capture("installed account", publishDb);
  const published = await account.publish("catalogue-publish", W0.R1.doc, valid, "owed");
  assert(published.position > beforePublish);
  assert.equal(await capture("Publish", publishDb), published.position);
  const frontier = await writer.erasureFrontier(publishDb);
  assert(frontier.protected);
  await withDatomicErasureSequence(frontier.seq, async () => {
    const head = await store.head();
    const receipt = await store.commit("derived-catalogue", "catalogue", [{
      op: "assert", entityId: "acct/test/derived", attribute: ":fixture/derived",
      value: { type: "string", value: "fixture" }, validFrom: 0,
    }], head);
    assert(receipt.position > head);
  }, false, frontier.database);
  const beforeSettlement = await capture("ticketed derived write", publishDb);
  // [DX-CAT2] Why: the worker writes real archive frames through the SDK.
  // Rejected: using a settlement-control update as a stand-in for a worker frame.
  const release = (await store.controls(published.position)).releases.find((entry) => entry.tx === published.position);
  assert(release);
  const settlement = await Settlement.open(account, new BulkQueue(1));
  try {
    const settled = await settlement.settle(release.seq);
    assert.equal(settled.values.state.status, "stored");
    assert(settled.values.position > beforeSettlement && settled.notices.position > beforeSettlement);
    assert.equal(await capture("settlement frame", publishDb), Math.max(settled.values.position, settled.notices.position));
  } finally {
    await settlement.close();
  }
} finally {
  await store.close();
  writer.close();
}
writeFileSync(output, JSON.stringify(cuts));
