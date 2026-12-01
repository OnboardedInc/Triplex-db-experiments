// [DX-RT1 review R1-1] Eight first saves at once against a gateway that has just started: the standing form of the
// review's race (which unloads the namespace in process). Creates eight scopes (lean, strict clocks), then sends one
// valid SDK-built save to each at the same moment: four through clients that opened their scope (the compact map,
// the check's text-mode path) and four through clients that never did (rows mode, the check's decode path). Prints
// one JSON line {"ok": n, "refused": [...]}; exit 1 unless all eight are stored.
//   node first-saves.mjs <gateway URL> <round>
import { DatomicClient } from "../../../../packages/datomic/src/DatomicClient.js";
import { packValue } from "../../../../packages/datomic/src/rows.js";
import { DatabaseScope } from "../../../../packages/core/dist/runtime/index.js";

const [url, round] = [process.argv[2]!, process.argv[3] ?? "0"];
// Any failure before the saves (creating a scope, opening it) is recorded as this round's, never lost.
const setupFailed = (e: unknown): never => {
  process.stdout.write(JSON.stringify({ round, ok: 0, refused: [], setupFailed: String((e as Error)?.message ?? e).slice(0, 160) }) + "\n");
  process.exit(1);
};
const scopes = await Promise.all(
  Array.from({ length: 8 }, async (_, i) => {
    const creator = new DatomicClient(url, 60_000);
    try {
      const created = await creator.create(DatabaseScope.test(`rt1-first-${round}-${i}-${process.pid}`), "lean", true, 60_000);
      return created.db as string;
    } finally {
      creator.close();
    }
  }),
).catch(setupFailed);
// Phase 1: every client ready (the even ones have opened their scope, so they send the compact map).
const clients = await Promise.all(
  scopes.map(async (_db, i) => {
    const client = new DatomicClient(url, 60_000);
    if (i % 2 === 0) await client.create(DatabaseScope.test(`rt1-first-${round}-${i}-${process.pid}`), "lean", true, 60_000);
    return client;
  }),
).catch(setupFailed);
const now = Date.now();
const input = (i: number) => {
  const tx = `_tx/first-${round}-${i}`;
  const row = {
    id: `first-${round}-${i}-row`, entity_id: `acct/rt1/subject/first-${i}`, attribute: ":a/f0",
    ...packValue({ type: "string", value: `the first save ${i}` }),
    recorded_at: now, recorded_position: 1, valid_from: now, valid_to: null, created_by: null,
    retracted_at: null, retracted_position: null, retract_tx_id: null, entity_type: null, schema_version: 1, tx_id: tx,
  };
  return { sourceK: 0, position: 1, operationId: `op-first-${round}-${i}`, attemptId: `at-${round}-${i}`,
    rows: [row as any], newIds: [row.id], claims: [{ commandId: `cmd-first-${round}-${i}`, txId: tx, timestamp: now }] };
};
// Phase 2: the eight saves released together.
const results = await Promise.all(
  clients.map(async (client, i) => {
    try {
      await client.transact(scopes[i]!, input(i));
      return null;
    } catch (e) {
      const err = e as { status?: number; code?: string; message?: string };
      return { save: i, mode: i % 2 === 0 ? "compact" : "rows", status: err.status ?? null, code: err.code ?? null,
        message: String(err.message ?? e).slice(0, 160) };
    } finally {
      client.close();
    }
  }),
);
const refused = results.filter((r) => r !== null);
process.stdout.write(JSON.stringify({ round, ok: 8 - refused.length, refused }) + "\n");
process.exit(refused.length === 0 ? 0 : 1);
