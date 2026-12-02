import { Effect, Option } from "effect";
import { createServer, type Server } from "node:http";
import { afterEach, expect, it } from "vitest";
import { DatabaseScope, type TripleRow } from "@triplex-build/triplex/runtime";
import { DatomicClient } from "../src/DatomicClient.js";
import { makeDatomicStorageAdapter } from "../src/DatomicStorageAdapter.js";
import { decodeEntity } from "../src/reach.js";
import { encodeRowText, rowTextColumns } from "../src/rowText.js";
import { packValue } from "../src/rows.js";
import { databaseName } from "../src/scopeName.js";
import { decodeReplicaRows } from "../src/replica/decodeRows.js";
import { datomicReplicaSource } from "../src/replica/source.js";

// [DX-ACT12] A removal on request is a transaction of the journal, written by the gateway in its own form: its ID is
// `_tx/erase-<UUID>`, and its journal entity holds rows `<txId>/row/<n>` (erase.clj `journal-rows`: position, instant,
// actor "privacy-erasure", command ID, each changed entity, one `erase` change per removed value). Every SDK reader that
// decodes a journal page met it and failed: the reach decoder branded its `tx_id` as a TransactionId, whose pattern
// was `_tx/<ULID>` ("Schema validation failed"). These cases build that journal entry exactly as the gateway encodes
// it and read it through the journal page decoder, the adapter's transaction feed, the replica source's feed and the
// replica row decoder; and a removed value's row (the erased marker) through the reach decoder.
const removal = "_tx/erase-5ae9d1a2-4da6-48e3-b52e-75eaca0f1d2e";
const client = "_tx/01ARZ3NDEKTSV4RRFFQ69G5FAV";
const stamp = 1_796_120_719_894;
const base = (tx: string, i: number, position: number): Omit<TripleRow, "value_type"> => ({
  id: `${tx}/row/${i}`,
  entity_id: tx,
  attribute: "",
  value_string: null,
  value_number: null,
  value_boolean: null,
  value_datetime: null,
  value_json: null,
  recorded_at: stamp,
  recorded_position: position,
  valid_from: 0,
  valid_to: null,
  created_by: null,
  retracted_at: null,
  retracted_position: null,
  retract_tx_id: null,
  entity_type: "_Transaction",
  schema_version: 0,
  tx_id: tx,
} as never);
/** The journal rows of one transaction, as the gateway encodes a removal's (erase.clj `journal-rows`). */
function journal(tx: string, position: number, actor: string, entity: string, op: "erase" | "assert") {
  const values: [string, Parameters<typeof packValue>[0]][] = [
    [":_tx/position", { type: "number", value: position }],
    [":_tx/instant", { type: "datetime", value: stamp }],
    [":_tx/actor", { type: "string", value: actor }],
    [":_tx/command-id", { type: "string", value: "remove-" + position }],
    [":_tx/changed-entity", { type: "ref", value: entity }],
    [":_tx/change", { type: "json", value: op === "erase"
      ? { op, entityId: entity, attribute: ":person/note", tripleId: "01M8RJ68A946HX0Y07E8CYVZ6C", validFrom: 0, validTo: null, erasureSeq: 1 }
      : { op, entityId: entity, attribute: ":person/note", tripleId: "01M8RJ68A946HX0Y07E8CYVZ6D", validFrom: 0, validTo: null } }],
  ];
  return values.map(([attribute, value], i) =>
    encodeRowText({ ...base(tx, i, position), attribute, ...packValue(value) } as TripleRow));
}
const removedRows = journal(removal, 9, "privacy-erasure", "subject-1", "erase");

it("the journal decoder reads a removal's transaction (its own ID, its own row IDs)", () => {
  const entity = decodeEntity(removal, 9, removedRows);
  expect(entity.rows.map((r) => r.attribute)).toEqual([
    ":_tx/position", ":_tx/instant", ":_tx/actor", ":_tx/command-id", ":_tx/changed-entity", ":_tx/change",
  ]);
  for (const r of entity.rows) expect(Option.getOrNull(r.txId)).toBe(removal);
});

it("a removed value's row (the erased marker, its assertion's own tx) reads as erased", () => {
  const marker = { type: "erased", valueType: "string", erasedAt: stamp, erasureTxId: removal };
  // the gateway writes the marker row itself (privacy.clj `masked`); the SDK's encoder refuses to write one, so the
  // row goes in its column form (which the reach decoder also reads)
  const row: Record<string, unknown> = {
    ...base(client, 0, 3), id: "01M8RJ68A946HX0Y07E8CYVZ6C", entity_id: "subject-1", attribute: ":person/note",
    entity_type: null, schema_version: 1, value_type: "erased", value_json: JSON.stringify(marker),
  };
  const columns = rowTextColumns.map((c) => (c === "recorded_position" ? String(row[c]).padStart(16, "0") : row[c]));
  const read = decodeEntity("subject-1", 3, [columns]).rows[0]!;
  expect(read.value).toEqual(marker);
  expect(Option.getOrNull(read.txId)).toBe(client);
});

it("the replica row decoder reads a removal's journal entity", () => {
  const rows = decodeReplicaRows(removal, 9, removedRows, 9);
  expect(rows.map((r) => r.publicMetadata.txId)).toEqual(Array(6).fill(removal));
});

let server: Server | undefined;
afterEach(() => server?.close());
async function journalGateway(): Promise<string> {
  const page = { head: 9, transactions: [[client, 8, journal(client, 8, "app", "subject-1", "assert")], [removal, 9, removedRows]] };
  server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(req.url?.endsWith("/transactions") ? 200 : 404, { "content-type": "application/json" });
      res.end(JSON.stringify(req.url?.endsWith("/transactions") ? page : { code: "Unexpected" }));
    });
  });
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", () => done()));
  const address = server.address();
  return `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
}

it("the adapter's transaction feed reads across a removal", async () => {
  const url = await journalGateway();
  const scope = DatabaseScope.test("DX-ACT12-removal-transaction");
  const adapter = makeDatomicStorageAdapter(new DatomicClient(url, 5000), scope, {});
  const page = await Effect.runPromise(adapter.getTransactionsAfter!(7, 10, 0));
  expect(page?.map((t) => [t.txId, t.triples.length])).toEqual([[client, 6], [removal, 6]]);
});

// The inline source's feed needs the gateway's inline replacement rows; it is covered by the live routes run
// (lab/experiments/EXP-DX1/act12/routes.ts).
it("the replica source's feed reads across a removal", async () => {
  const url = await journalGateway();
  const db = databaseName(DatabaseScope.test("DX-ACT12-removal-transaction"));
  const page = await datomicReplicaSource(new DatomicClient(url, 5000), db, async () => 9).feed(7, 16, 0);
  expect(page.transactions).toEqual([{ position: 8, entities: ["subject-1"] }, { position: 9, entities: ["subject-1"] }]);
});
