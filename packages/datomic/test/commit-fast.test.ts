import { randomUUID } from "node:crypto";
import { Effect, Layer, ManagedRuntime } from "effect";
import { describe, expect, it, vi } from "vitest";
import { Triples, EntityId, Attribute } from "@triplex-build/triplex";
import {
  Runtime,
  StorageAdapter,
  QueryExecutor,
  DatabaseScope,
  Capabilities,
} from "@triplex-build/triplex/runtime";
import { DatomicClient } from "../src/DatomicClient.js";
import { makeDatomicStorageAdapter } from "../src/DatomicStorageAdapter.js";
import { makeDatomicQueryExecutor } from "../src/DatomicQueryExecutor.js";

// [EXP-DX1] Why: count the complete public command, including TripleLive and journal writes.
// Rejected: timing/counting only a direct adapter transaction with no precondition or command id.
describe.skipIf(process.env["DATOMIC_INTEGRATION"] !== "1")("optimistic commits", () => {
  it("prefetches once, preserves duplicates/stale conditions/lost ACK, releases failed handles", async () => {
    const scope = DatabaseScope.test(`dx1-commit-${randomUUID()}`);
    const client = new DatomicClient(
      process.env["DATOMIC_GATEWAY_URL"] ?? "http://127.0.0.1:8490",
      5000,
    );
    const a = makeDatomicStorageAdapter(client, scope);
    const runtime = ManagedRuntime.make(
      Runtime.define({
        name: "dx1-commit",
        storage: Layer.succeed(StorageAdapter, a),
        queries: Layer.succeed(QueryExecutor, makeDatomicQueryExecutor(client, scope)),
      }).layer({ scope, capabilities: Capabilities.none }),
    );
    try {
      const triples = await runtime.runPromise(Triples);
      const first = await runtime.runPromise(
        triples.assert({
          entityId: EntityId.make("root"),
          attribute: Attribute.make(":dx/stamp"),
          value: { type: "integer", value: "0" },
        }),
      );
      const ops = [
        { op: "retract" as const, id: first.id },
        ...Array.from({ length: 9 }, (_, i) => ({
          op: "assert" as const,
          entityId: EntityId.make("root"),
          attribute: Attribute.make(":dx/stamp"),
          value: { type: "integer" as const, value: String(i + 1) },
        })),
      ];
      const meta = {
        commandId: "dx1-command",
        preconditions: [{ _tag: "TripleLive" as const, id: first.id }],
      };
      const spy = vi.spyOn(client, "request");
      const result = await runtime.runPromise(triples.transact(ops, meta));
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls.map((c) => c[1].split("/").at(-1))).toEqual(["transact"]);
      const submit = spy.mock.calls[0]![2] as { handle?: string; release: boolean };
      expect(submit.release).toBe(true);
      spy.mockRestore();
      const db = (await client.create(scope)).db;
      expect(submit.handle).toBeUndefined();
      await expect(runtime.runPromise(triples.transact(ops, meta))).rejects.toMatchObject({
        _tag: "CommandAlreadyCommittedError",
        commandId: meta.commandId,
        transactionId: result.txId,
      });
      await expect(
        runtime.runPromise(triples.transact(ops, { ...meta, commandId: "stale" })),
      ).rejects.toMatchObject({ _tag: "TransactionConflictError" });
      // Lose the actual post-commit ACK, then resolve the original operation without replaying it.
      const transact = client.transact.bind(client);
      client.transact = async (...args) => {
        await transact(...args);
        throw Error("diagnostic lost ACK");
      };
      const lost = await runtime.runPromise(
        triples.transact(
          [
            {
              op: "assert",
              entityId: EntityId.make("root"),
              attribute: Attribute.make(":dx/ack"),
              value: { type: "string", value: "resolved-once" },
            },
          ],
          { commandId: "lost" },
        ),
      );
      expect(lost.position).toBe(result.position + 1);
      client.transact = transact;
      expect(
        (await runtime.runPromise(triples.entity(EntityId.make("root")))).filter(
          (t) => t.attribute === ":dx/ack",
        ),
      ).toHaveLength(1);
      const begin = await client.request<{ handle: string; position: { v: string } }>(
        "POST",
        `/v2/db/${db}/begin`,
        {},
      );
      await expect(
        client.request("POST", `/v1/db/${db}/transact`, {
          handle: begin.handle,
          release: true,
          sourceK: 0,
          position: 1,
          operationId: randomUUID(),
          rows: [],
          newIds: [],
          claims: [],
        }),
      ).rejects.toThrow();
      await expect(client.rows(db, { handle: begin.handle })).rejects.toMatchObject({
        code: "SnapshotExpired",
      });
    } finally {
      await runtime.dispose();
      await client.delete(scope);
      client.close();
    }
  }, 30000);
});

// [DX-B2-N3] Why: indexing completion must be a fresh identified API result, and timings must cover actual gateway calls.
// Rejected: inferring a maintenance event from unbound log words.
describe.skipIf(process.env["DATOMIC_INTEGRATION"] !== "1")("gateway timing and indexing", () => {
  it("binds a new indexing job and timing samples to this database and attempt", async () => {
    const requestTimeoutMs = 35000;
    const client = new DatomicClient(
      process.env["DATOMIC_GATEWAY_URL"] ?? "http://127.0.0.1:8490",
      requestTimeoutMs,
    );
    const scope = DatabaseScope.test(`dx2-index-${randomUUID()}`),
      a = makeDatomicStorageAdapter(client, scope);
    try {
      await Effect.runPromise(a.initialize());
      const db = (await client.create(scope)).db,
        samples: import("../src/DatomicClient.js").DatomicRequestSample[] = [];
      client.onRequest = (s) => samples.push(s);
      await Effect.runPromise(
        a.withTransaction(
          Effect.gen(function* () {
            const p = yield* a.nextCommitPosition();
            yield* a.insert(
              {
                entityId: "indexed",
                attribute: ":test/index",
                value: { type: "string", value: "fresh-index-marker" },
                validFrom: 0,
              },
              "_tx/00000000000000000000000001",
              100,
              "indexed-row",
              p,
            );
          }),
          { hint: { tripleIds: [] } },
        ),
      );
      expect(
        samples.filter((s) => s.path.endsWith("/begin") || s.path.endsWith("/transact")),
      ).toHaveLength(2);
      for (const sample of samples) expect(sample.gatewayMicros).toBeGreaterThanOrEqual(0);
      expect(samples.find((s) => s.path.endsWith("/transact"))!.transactMicros).toBeGreaterThan(0);
      const basis = await client.basis(db);
      const started = performance.now();
      const event = await client.request<{
        job: string;
        database: string;
        requestedT: string;
        requestedAtMs: number;
        completed: boolean;
        completedAtMs: number | null;
      }>("POST", `/v2/db/${db}/request-index`, { waitMs: 30000 });
      const elapsed = performance.now() - started;
      expect(event.database).toBe(db);
      expect(event.job).toMatch(/^[0-9a-f-]{36}$/);
      expect(BigInt(event.requestedT)).toBeGreaterThanOrEqual(BigInt(basis.t.v));
      expect(Number.isSafeInteger(event.requestedAtMs)).toBe(true);
      expect(event.completed).toBe(true);
      expect(Number.isSafeInteger(event.completedAtMs)).toBe(true);
      expect(event.completedAtMs!).toBeGreaterThanOrEqual(event.requestedAtMs);
      // [DX-TH2] Why: tie the reported duration to this call while allowing clock-rate drift.
      // Rejected: the request timeout (an unrelated duration could fit it).
      expect(event.completedAtMs! - event.requestedAtMs).toBeLessThanOrEqual(elapsed * 1.02 + 5);
      expect(
        (await client.rows(db, { entityIds: ["indexed"], basis: { validAt: 0 } })).map(
          (r) => r.value_string,
        ),
      ).toEqual(["fresh-index-marker"]);
      await expect(
        client.request("POST", `/v2/db/${db}/request-index`, { waitMs: 0 }),
      ).rejects.toThrow();
      await expect(
        client.request("POST", `/v2/db/${db}/request-index`, { waitMs: 600001 }),
      ).rejects.toThrow();
    } finally {
      await client.delete(scope);
      client.close();
    }
  }, 60000);
});

// [DX-B3-M3] Why: a warm immutable row cache must never turn another client's retirement into a successful CAS.
// Rejected: a same-client stale test alone (it could know locally that the row was retired).
describe.skipIf(process.env["DATOMIC_INTEGRATION"] !== "1")(
  "optimistic conflict and fallback",
  () => {
    it("rejects a remotely moved stamp after optimistic replay and restarts entity-state reads before submission", async () => {
      const scope = DatabaseScope.test(`dxb3-remote-${randomUUID()}`);
      const clients = [0, 1].map(
        () =>
          new DatomicClient(process.env["DATOMIC_GATEWAY_URL"] ?? "http://127.0.0.1:8499", 10000),
      );
      const runtimes = clients.map((client) =>
        ManagedRuntime.make(
          Runtime.define({
            name: "DX-B3",
            storage: Layer.succeed(StorageAdapter, makeDatomicStorageAdapter(client, scope)),
            queries: Layer.succeed(QueryExecutor, makeDatomicQueryExecutor(client, scope)),
          }).layer({ scope, capabilities: Capabilities.none }),
        ),
      );
      try {
        const [a, b] = await Promise.all(runtimes.map((r) => r.runPromise(Triples)));
        const seed = await runtimes[0]!.runPromise(
          a!.transact([
            {
              op: "assert",
              entityId: EntityId.make("root"),
              attribute: Attribute.make(":dx/stamp"),
              value: { type: "integer", value: "0" },
            },
          ]),
        );
        const ops = [
          { op: "retract" as const, id: seed.triples[0]!.id },
          {
            op: "assert" as const,
            entityId: EntityId.make("root"),
            attribute: Attribute.make(":dx/stamp"),
            value: { type: "integer" as const, value: "1" },
          },
        ];
        await runtimes[1]!.runPromise(
          b!.transact(ops, {
            commandId: "remote-winner",
            preconditions: [{ _tag: "TripleLive", id: seed.triples[0]!.id }],
          }),
        );
        const spy = vi.spyOn(clients[0]!, "request");
        await expect(
          runtimes[0]!.runPromise(
            a!.transact(ops, {
              commandId: "remote-loser",
              preconditions: [{ _tag: "TripleLive", id: seed.triples[0]!.id }],
            }),
          ),
        ).rejects.toMatchObject({ _tag: "TransactionConflictError" });
        expect(spy.mock.calls.map((c) => c[1].split("/").at(-1))).toEqual([
          "transact",
          "begin",
          "release",
        ]);
        expect(clients[0]!.commitDiagnostics.conflicts).toBe(1);
        expect(clients[0]!.commitDiagnostics.replays).toBe(1);
        spy.mockClear();
        const written = await runtimes[0]!.runPromise(
          a!.transact(
            [
              {
                op: "assert",
                entityId: EntityId.make("empty"),
                attribute: Attribute.make(":dx/value"),
                value: { type: "string", value: "fresh" },
              },
            ],
            {
              commandId: "entity-state",
              preconditions: [
                { _tag: "EntityState", entityId: EntityId.make("empty"), tripleIds: [] },
              ],
            },
          ),
        );
        expect(written.position).toBeGreaterThan(seed.position);
        expect(spy.mock.calls.map((c) => c[1].split("/").at(-1))).toEqual([
          "begin",
          "read",
          "transact",
        ]);
        expect(clients[0]!.commitDiagnostics.optimisticFallbacks).toBe(1);
        spy.mockRestore();
      } finally {
        for (const r of runtimes) await r.dispose();
        await clients[0]!.delete(scope);
        for (const c of clients) c.close();
      }
    }, 30000);
  },
);
