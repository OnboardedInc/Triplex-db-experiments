// [DX-RT2 review 2, question 2] What the store keeps as a retire record, for SDK-built saves: each case saves one fact
// through the product path (TriplesLive over the Datomic adapter, the SDK's own journal writer), then retires it by ID
// in a second save, and prints the change records the SDK sent (decoded from the request's row texts) beside the ones
// the store holds (the journal route, decoded the same way), for the assert save and the retire save. Every value
// family, plain and sealed attributes, bounded and open validity, with and without an entity type; the client's or
// the server's record clock (CLOCK), the compact map or rows mode (MODE). Run it on two trees and compare.
//   node retirepair.mjs <gateway url> <work dir> <server|client> <compact|rows>
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { core, datomic, Effect, openProduct } from "../s2/product.ts";

const [url, work, clock, mode] = process.argv.slice(2);
assert(url && work && (clock === "server" || clock === "client") && (mode === "compact" || mode === "rows"), "usage: retirepair <url> <work> <server|client> <compact|rows>");
const out = (m: unknown) => { const l = `RT2R2_PAIR ${JSON.stringify(m)}`; console.log(l); appendFileSync(`${work}/pairs.jsonl`, l + "\n"); };
const options: Record<string, unknown> = { orderedSaves: true, saveSizeRule: true, severalOwners: true, creationSaves: true,
  ...(clock === "client" ? { serverRecordTime: false } : {}) };
const store = await openProduct(url, `rt2r2-pair-${clock}-${mode}`, options);
const direct = new datomic.DatomicClient(url, 60_000);
const sealedAttributes = [":p/s", ":p/n", ":p/j", ":p/d", ":p/blob"];
const declared = await direct.declareProtection(store.db, sealedAttributes, true).then(() => "declared", (e: any) => `failed ${e?.code ?? e?.message ?? e}`);
if (mode === "rows") (store.client as any).layouts.delete(store.db);

const values: Array<[string, any]> = [
  ["string", { type: "string", value: "café \"q\" \\ / Å 😀" }],
  ["string-empty", { type: "string", value: "" }],
  ["number-2^69", { type: "number", value: 2 ** 69 }],
  ["number-1e21", { type: "number", value: 1e21 }],
  ["number-0.1+0.2", { type: "number", value: 0.1 + 0.2 }],
  ["number-1e-7", { type: "number", value: 1e-7 }],
  ["number-maxsafe", { type: "number", value: Number.MAX_SAFE_INTEGER }],
  ["number-5e-324", { type: "number", value: 5e-324 }],
  ["number-neg", { type: "number", value: -123456.789 }],
  ["integer", { type: "integer", value: "9223372036854775807" }],
  ["boolean", { type: "boolean", value: false }],
  ["datetime", { type: "datetime", value: 1764547200000 }],
  ["datetime-min", { type: "datetime", value: -8640000000000000 }],
  ["json", { type: "json", value: { n: 2 ** 69, a: [1e21, 0.1, 1e-7, -0.5], s: "é", deep: { k: [null, true, {}] } } }],
  ["blob", { type: "blob", value: "sha256:" + "ab".repeat(32), mimeType: "application/pdf", size: 4096, filename: "f.pdf" }],
  ["ref", { type: "ref", value: "acct/a1/subject/target" }],
];
const sealable: Record<string, string> = { string: ":p/s", "string-empty": ":p/s", "number-2^69": ":p/n", "number-1e21": ":p/n", "number-0.1+0.2": ":p/n",
  "number-1e-7": ":p/n", "number-maxsafe": ":p/n", "number-5e-324": ":p/n", "number-neg": ":p/n", json: ":p/j", datetime: ":p/d", "datetime-min": ":p/d", blob: ":p/blob" };

const sentChanges = (input: any) => {
  const texts: Record<string, string> = input?.rowTexts ?? {};
  const rows = Object.values(texts).map((t) => datomic.decodeRowText(t));
  return rows.filter((r: any) => r.entity_type === "_Transaction" && r.attribute === ":_tx/change").map((r: any) => r.value_json);
};
const storedChanges = async (txId: string) => {
  const page = await direct.request("POST", `/v2/db/${store.db}/journal`, { txId });
  const rows = (page.rows ?? []).map((t: string) => datomic.decodeRowText(t));
  return rows.filter((r: any) => r.attribute === ":_tx/change").map((r: any) => r.value_json);
};

let k = 0;
for (const [label, v] of values) {
  for (const sealed of [false, true]) {
    if (sealed && !sealable[label]) continue;
    for (const shape of ["open-typed", "bounded-untyped"]) {
      k++;
      const entityId = `acct/a1/subject/p${k}`;
      const attribute = sealed ? sealable[label]! : `:t/${label}`;
      const op = { op: "assert", entityId, attribute, value: v, validFrom: 1000.5,
        ...(shape === "open-typed" ? { entityType: "subject" } : { validTo: 9e15 }) };
      store.wire.length = 0;
      const first = await store.exit(Effect.flatMap(core.Triples, (s: any) => s.transact([op], { commandId: `pair-a-${clock}-${mode}-${k}` })));
      const firstWire = store.wire.find((w) => w.ack);
      if (first._tag !== "Success") { out({ k, label, sealed, shape, clock, mode, declared, first: String(first.cause).slice(0, 300) }); continue; }
      const id = first.value.triples[0].id;
      store.wire.length = 0;
      const second = await store.exit(Effect.flatMap(core.Triples, (s: any) => s.transact([{ op: "retract", id }], { commandId: `pair-r-${clock}-${mode}-${k}` })));
      const secondWire = store.wire.filter((w) => w.ack).at(-1);
      const conflicts = store.wire.filter((w) => w.error).map((w) => w.error);
      if (second._tag !== "Success") { out({ k, label, sealed, shape, clock, mode, declared, second: String(second.cause).slice(0, 300), conflicts }); continue; }
      out({ k, label, sealed, shape, clock, mode, declared, conflicts,
        assertSent: sentChanges(firstWire?.input), assertStored: await storedChanges(first.value.txId),
        retractSent: sentChanges(secondWire?.input), retractStored: await storedChanges(second.value.txId) });
    }
  }
}
direct.close(); await store.close();
out({ done: true, cases: k });
process.exit(0);
