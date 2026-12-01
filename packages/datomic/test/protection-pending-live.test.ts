import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Effect, ManagedRuntime } from "effect";
import { expect, it, vi } from "vitest";
import { EntityId, Triples } from "@triplex-build/triplex";
import { Capabilities, DatabaseScope } from "@triplex-build/triplex/runtime";
import { DatomicClient, DatomicHttpError, makeDatomicRuntime } from "../src/index.js";
import { databaseName } from "../src/scopeName.js";

const controlDir = process.env["DATOMIC_PENDING_CONTROL_DIR"];
const url = process.env["DATOMIC_GATEWAY_URL"];
const attribute = ":sdk2-pending";

async function waitForDeclaration(file: string, db: string) {
  const deadline = performance.now() + 10_000;
  for (;;) {
    try {
      expect(await readFile(file, "utf8")).toBe(db);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || performance.now() >= deadline)
        throw error;
      await sleep(20);
    }
  }
}

// [DX-SDK2] Why: hold the real history check after the pending CAS until HTTP returns its refusal.
// Rejected: racing a fixed sleep against the declaration, which can allow the test to miss the pending state.
it.skipIf(process.env["DATOMIC_INTEGRATION"] !== "1" || !controlDir || !url)(
  "retries a command that arrives between a live declaration's policy steps",
  async () => {
    const scope = DatabaseScope.test(`pending-sdk-${randomUUID()}`);
    const db = databaseName(scope);
    const control = new DatomicClient(url!);
    const runtime = ManagedRuntime.make(
      makeDatomicRuntime({ url: url!, layout: "lean", perAccountRemoval: true }).layer({
        scope,
        capabilities: Capabilities.none,
      }),
    );
    const release = join(controlDir!, `${db}.release`);
    const operations: string[] = [];
    const outcome: number[] = [];
    const original = DatomicClient.prototype.transact;
    const capture = vi
      .spyOn(DatomicClient.prototype, "transact")
      .mockImplementation(async function (this: DatomicClient, scope, input) {
        expect(scope).toBe(db);
        operations.push(input.operationId);
        try {
          const ack = await original.call(this, scope, input);
          outcome.push(200);
          return ack;
        } catch (error) {
          expect(error).toBeInstanceOf(DatomicHttpError);
          expect(error).toMatchObject({
            status: 409,
            code: "ProtectedAttributePending",
            retryAfterMs: 1000,
          });
          outcome.push(409);
          await writeFile(release, db, { flag: "wx" });
          throw error;
        }
      });
    let declaration: Promise<unknown> | undefined;
    try {
      await control.create(scope, "lean", process.env["DATOMIC_PENDING_CLIENT_CLOCKS"] !== "1");
      const triples = await runtime.runPromise(Triples);
      await control.declareProtection(db, [":initial"]);
      await expect(
        control.request("POST", `/v2/db/${db}/removal-per-account`, {}),
      ).resolves.toMatchObject({ database: db, perAccount: true });
      declaration = control.declareProtection(db, [":initial", attribute]);
      void declaration.catch(() => undefined);
      await waitForDeclaration(join(controlDir!, `${db}.entered`), db);

      const entityId = EntityId.make("acct/a/pending-save");
      const commandId = "pending-save";
      const value = { type: "string", value: "the saved value" } as const;
      const receipt = await Effect.runPromise(
        triples.transact([{ op: "assert", entityId, attribute, value }], { commandId }),
      );
      await expect(declaration).resolves.toMatchObject({ database: db, added: [attribute] });
      expect(outcome).toEqual([409, 200]);
      expect(operations).toEqual([operations[0], operations[0]]);
      const facts = await Effect.runPromise(triples.entity(entityId));
      expect(facts).toHaveLength(1);
      expect(facts[0]).toMatchObject({ attribute, value });
      await expect(
        Effect.runPromise(triples.transactionByCommand(commandId)),
      ).resolves.toMatchObject({ txId: receipt.txId });
    } finally {
      if (declaration) {
        await writeFile(release, db, { flag: "wx" }).catch(() => undefined);
        await declaration.catch(() => undefined);
      }
      capture.mockRestore();
      await runtime.dispose();
      try {
        expect((await control.delete(scope)).deleted).toBe(true);
      } finally {
        control.close();
      }
    }
  },
  35_000,
);
