// [DX-RT2 review 2, question 6] The smallest reproduction of the journal builder's fuzz finding, through the product
// path (TriplesLive over the Datomic adapter), every option off, with each /transact answer counted at a proxy:
//   save 1: assert X on (s, a), then retract-pattern (s, a) in the same save: TriplesLive flushes the assert first and
//           the adapter's in-transaction query sends the staged rows, so the pattern retires X too (born retired);
//   save 2: retract X by ID (a client that, like the fuzz's model, still holds X as live).
// Prints what the SDK reported for each save, the answers the gateway gave, and what every read route shows for s.
//   node patrepro.mjs <gateway url> <work dir> <server|client>
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import http from "node:http";
import { core, datomic, Effect, openProduct } from "../s2/product.ts";

const [url, work, clock] = process.argv.slice(2);
assert(url && work && (clock === "server" || clock === "client"), "usage: patrepro <url> <work> <server|client>");
const out = (m: unknown) => { const l = `RT2R2_REPRO ${JSON.stringify(m)}`; console.log(l); appendFileSync(`${work}/repro.jsonl`, l + "\n"); };
const answers: Array<{ status: number | undefined; code: string; retiredRows: number }> = [];
const upstream = new URL(url);
const proxied = await new Promise<string>((resolve) => {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const transact = req.method === "POST" && /\/transact$/.test(req.url ?? "");
      const o = http.request({ host: upstream.hostname, port: upstream.port, method: req.method, path: req.url, headers: req.headers }, (answer) => {
        const back: Buffer[] = [];
        answer.on("data", (c) => back.push(c));
        answer.on("end", () => {
          if (transact) {
            let code = ""; let retiredRows = -1;
            try { code = JSON.parse(Buffer.concat(back).toString("utf8"))?.code ?? ""; } catch {}
            try { const b = JSON.parse(body.toString("utf8")); retiredRows = (b.rows ?? []).filter((r: any) => !(b.newIds ?? []).includes(r.id?.v ?? r.id)).length; } catch {}
            answers.push({ status: answer.statusCode, code, retiredRows });
          }
          res.writeHead(answer.statusCode ?? 502, answer.headers); res.end(Buffer.concat(back));
        });
      });
      o.on("error", () => req.socket.destroy());
      o.end(body);
    });
  });
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as any).port}`));
});
const options: Record<string, unknown> = { orderedSaves: true, saveSizeRule: true, severalOwners: true, creationSaves: true,
  ...(clock === "client" ? { serverRecordTime: false } : {}) };
const store = await openProduct(proxied, `rt2r2-repro-${clock}`, options);
const s = "acct/a1/subject/r1", a = ":t/s";
const read = async () => {
  const live = await store.run(Effect.flatMap(core.Triples, (t: any) => t.entity(s))) as any[];
  return live.map((t) => ({ id: t.id, value: t.value?.value }));
};
const run = async (label: string, ops: any[]) => {
  answers.length = 0;
  const exit = await store.exit(Effect.flatMap(core.Triples, (t: any) => t.transact(ops, { commandId: `repro-${clock}-${label}` })));
  const r = { label, outcome: exit._tag, triples: exit._tag === "Success" ? exit.value.triples.map((t: any) => t.id) : undefined,
    retracted: exit._tag === "Success" ? exit.value.retracted : undefined, cause: exit._tag === "Success" ? undefined : String(exit.cause).slice(0, 300),
    answers: [...answers], diagnostics: { ...(store.client?.commitDiagnostics ?? {}) }, liveAfter: await read() };
  out(r);
  return r;
};
const s0 = await run("save 0: assert W (an earlier live row on s, a)", [{ op: "assert", entityId: s, attribute: a, value: { type: "string", value: "w" }, entityType: "subject", validFrom: 0 }]);
const s1 = await run("save 1: assert X, then retract-pattern (s, a)", [
  { op: "assert", entityId: s, attribute: a, value: { type: "string", value: "x" }, entityType: "subject", validFrom: 0 },
  { op: "retract-pattern", pattern: { entityId: s, attribute: a } }]);
const x = s1.triples?.[0];
await run("save 2: retract X by ID", [{ op: "retract", id: x }]);
await run("save 3: assert Y", [{ op: "assert", entityId: s, attribute: a, value: { type: "string", value: "y" }, entityType: "subject", validFrom: 0 }]);
const direct = new datomic.DatomicClient(url, 60_000);
const byId = await direct.rows(store.db, { pattern: {}, history: true, id: x })
  .then((rows: any[]) => rows.map((r) => ({ id: r.id, retracted_at: r.retracted_at, retract_tx_id: r.retract_tx_id, tx_id: r.tx_id })), (e: any) => ({ error: String(e?.code ?? e) }));
out({ done: true, w: s0.triples?.[0], x, xHistory: byId });
direct.close(); await store.close();
process.exit(0);
