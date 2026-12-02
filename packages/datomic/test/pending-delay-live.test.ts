import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { Effect, ManagedRuntime } from "effect";
import { expect, it, vi } from "vitest";
import { EntityId, Triples } from "@triplex-build/triplex";
import { Capabilities, DatabaseScope, WriteError } from "@triplex-build/triplex/runtime";
import { DatomicClient, isProtectedAttributePending, makeDatomicRuntime } from "../src/index.js";
import { databaseName } from "../src/scopeName.js";

const endpoint = process.env["DATOMIC_PENDING_DELAY_LIVE"];
const clientClock = process.env["DATOMIC_PENDING_DELAY_CLOCK"] === "client";
const attribute = ":fixture/sdk7-pending";

// [DX-SDK7] Why: verify the typed delay and the durable command against the real gateway.
// Rejected: treating a stub's receipt as proof of the stored fact and journal.
it.skipIf(!endpoint)(
  `waits during a live declaration and resubmits the same command with ${clientClock ? "client" : "server"} record time`,
  async () => {
    const url = endpoint!;
    const scope = DatabaseScope.test(`sdk7-pending-${randomUUID()}`);
    const db = databaseName(scope);
    const barrier = `${url}/test/sdk7/declaration/${db}`;
    const client = new DatomicClient(url);
    const runtime = ManagedRuntime.make(
      makeDatomicRuntime({ url, layout: "lean" }).layer({ scope, capabilities: Capabilities.none }),
    );
    const capture = vi.spyOn(DatomicClient.prototype, "request");
    const sends = () =>
      capture.mock.calls.filter(
        ([method, path]) => method === "POST" && path === `/v1/db/${db}/transact`,
      );
    let declaration: ReturnType<DatomicClient["declareProtection"]> | undefined;
    try {
      await expect(client.create(scope, "lean", !clientClock)).resolves.toMatchObject({
        db,
        strictRecordClocks: !clientClock,
      });
      const triples = await runtime.runPromise(Triples);
      await client.declareProtection(db, [":fixture/initial"]);
      await expect(
        client.request("POST", `/v2/db/${db}/removal-per-account`, {}),
      ).resolves.toMatchObject({ database: db, perAccount: true });
      declaration = client.declareProtection(db, [":fixture/initial", attribute]);
      void declaration.catch(() => undefined);
      await expect
        .poll(
          async () => {
            const response = await fetch(barrier, { signal: AbortSignal.timeout(2_000) });
            return response.ok ? response.text() : response.status;
          },
          { timeout: 12_000 },
        )
        .toBe(db);

      const entityId = EntityId.make("acct/sample/pending");
      const value = { type: "string", value: "example" } as const;
      const commandId = "sdk7-live-save";
      const save = () =>
        triples.transact([{ op: "assert", entityId, attribute, value }], { commandId });
      const error = await Effect.runPromise(Effect.flip(save()));
      expect(error).toBeInstanceOf(WriteError);
      const cause = (error as WriteError).cause;
      if (!isProtectedAttributePending(cause))
        throw new Error("Expected pending declaration", { cause });
      expect(cause.retryAfterMs).toBe(1_000);
      expect(sends()).toHaveLength(1);
      expect(sends()[0]?.[2]).toMatchObject({ assignRecordTime: !clientClock });
      await expect(
        client.request("POST", `/v1/db/${db}/claim`, { commandId }),
      ).resolves.toMatchObject({ txId: null });
      expect(
        (await fetch(barrier, { method: "POST", signal: AbortSignal.timeout(2_000) })).status,
      ).toBe(204);
      await expect(declaration).resolves.toMatchObject({ database: db, added: [attribute] });
      await wait(cause.retryAfterMs);

      const receipt = await Effect.runPromise(save());
      expect(sends()).toHaveLength(2);
      expect(await Effect.runPromise(triples.entity(entityId))).toEqual([
        expect.objectContaining({ attribute, value }),
      ]);
      await expect(
        Effect.runPromise(triples.transactionByCommand(commandId)),
      ).resolves.toMatchObject({
        txId: receipt.txId,
        position: receipt.position,
        changes: [expect.objectContaining({ entityId, attribute })],
      });
      expect(
        (await Effect.runPromise(triples.transactions())).transactions.map((tx) => tx.txId),
      ).toEqual([receipt.txId]);
    } finally {
      if (declaration) {
        await fetch(barrier, { method: "POST", signal: AbortSignal.timeout(2_000) }).catch(
          () => undefined,
        );
        await declaration.catch(() => undefined);
      }
      capture.mockRestore();
      try {
        await runtime.dispose();
        expect((await client.delete(scope)).deleted).toBe(true);
      } finally {
        client.close();
      }
    }
  },
  45_000,
);
