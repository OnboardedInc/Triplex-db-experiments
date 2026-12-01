// [DX-ACT10, sixth review] Y6's page bound against a live gateway, through the SDK and the core's own feed readers.
// The gateway now refuses a journal page whose text passes 16 MiB (413 JournalPageTooLarge, `maximum`), and the SDK asks
// again for `maximum` transactions and returns that shorter page to its caller. The core's feed readers take a page
// shorter than the 1,000 they asked for as the end of the feed (`Materialization.ts` 234, `EntityValidation.ts` 463,
// `Derivation.ts` 291). This writes transactions with large values until one page of 1,000 passes the bound, then
// compares the public feed page of 1,000 and `Materialization.currentSourcePosition` with the whole feed read in pages
// of 10 (each far under the bound).
// Run (a gateway on DATOMIC_GATEWAY_URL): copy into packages/datomic/test, then
//   DATOMIC_INTEGRATION=1 DATOMIC_GATEWAY_URL=... npx vitest run test/review6-journal-page.test.ts
// Diagnostic only; nothing here is timed.
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { Layer, ManagedRuntime } from "effect";
import { describe, expect, it } from "vitest";
import { Attribute, EntityId, Triples } from "@triplex-build/triplex";
import { Materialization } from "@triplex-build/triplex/derivation";
import { Capabilities, DatabaseScope, QueryExecutor, Runtime, StorageAdapter } from "@triplex-build/triplex/runtime";
import { DatomicClient } from "../src/DatomicClient.js";
import { makeDatomicStorageAdapter } from "../src/DatomicStorageAdapter.js";
import { makeDatomicQueryExecutor } from "../src/DatomicQueryExecutor.js";
import { databaseName } from "../src/scopeName.js";

describe.skipIf(process.env["DATOMIC_INTEGRATION"] !== "1")("[DX-ACT10, sixth review] Y6: a refused journal page and the core's feed readers", () => {
  it("a page of 1,000 and the materialization source position against the whole feed read in pages of 10", async () => {
    const c = new DatomicClient(process.env["DATOMIC_GATEWAY_URL"] ?? "http://127.0.0.1:8470", 120000);
    const scope = DatabaseScope.test(`act10r6-${randomUUID()}`);
    const make = (storage: ReturnType<typeof makeDatomicStorageAdapter>) =>
      ManagedRuntime.make(
        Runtime.define({
          name: "act10r6",
          storage: Layer.succeed(StorageAdapter, storage),
          queries: Layer.succeed(QueryExecutor, makeDatomicQueryExecutor(c, scope)),
        }).layer({ scope, capabilities: Capabilities.none, deterministic: { startTime: 1000, seed: "act10r6" } }),
      );
    const fast = make(makeDatomicStorageAdapter(c, scope));
    try {
      const t = await fast.runPromise(Triples);
      // Defaults: 40 transactions of one 512 KiB value. ACT10_R6_CHANGES > 1 writes that many values of ACT10_R6_VALUE_CHARS
      // each per transaction (each row under the gateway's 8,000-character overflow mark when the values are small).
      const n = Number(process.env["ACT10_R6_TRANSACTIONS"] ?? 40), size = Number(process.env["ACT10_R6_VALUE_CHARS"] ?? 512 * 1024),
        changes = Number(process.env["ACT10_R6_CHANGES"] ?? 1);
      for (let i = 0; i < n; i++)
        await fast.runPromise(t.transact(Array.from({ length: changes }, (_, j) => ({ op: "assert" as const, entityId: EntityId.make(`big-${i}-${j}`),
          attribute: Attribute.make(":test/blob"), value: { type: "string" as const, value: String((i + j) % 10).repeat(size) } }))));
      const head = await fast.runPromise(t.currentPosition());
      const page = await fast.runPromise(t.transactions({ after: 0, limit: 1000 }));
      const all: number[] = [];
      for (let after = 0; ; ) {
        const small = await fast.runPromise(t.transactions({ after, limit: 10 }));
        if (!small.transactions.length) break;
        all.push(...small.transactions.map((x) => x.position));
        after = small.next!;
      }
      // The route itself, as the SDK's first request asks it: its status, and the transactions or the maximum it answers.
      const raw = await c.request<any>("POST", `/v2/db/${databaseName(scope as never)}/transactions`, { after: 0, limit: 1000, waitMs: 0 }, 120000)
        .then((r: any) => ({ status: 200, declined: r.declined ?? null, transactions: r.transactions?.length ?? null }),
          (e: any) => ({ status: e?.status ?? null, code: e?.code ?? null, maximum: e?.maximum ?? null, message: String(e?.message).slice(0, 160) }));
      const definition = { dependencies: { hasDynamicAttributes: true, attributes: [] } } as never;
      const source = await fast.runPromise(Materialization.currentSourcePosition(t, definition));
      const out = { transactions: n, changesPerTransaction: changes, valueChars: size, head, pageOf1000: page.transactions.length, pageOf1000Next: page.next ?? null,
        wholeFeedInPagesOf10: all.length, lastPosition: all.at(-1) ?? null, materializationSourcePosition: source };
      (out as any).route = raw;
      console.log("[ACT10-R6-Y6] " + JSON.stringify(out));
      if (process.env["ACT10_R6_OUT"]) writeFileSync(process.env["ACT10_R6_OUT"], JSON.stringify(out, null, 1));
      // What a reader must see: every transaction (fewer than 1,000 exist) and the latest source position.
      expect(page.transactions.length).toBe(Math.min(1000, all.length));
      expect(source).toBe(all.at(-1));
    } finally {
      await fast.dispose();
      await c.delete(scope).catch(() => undefined);
    }
  }, 600000);
});
