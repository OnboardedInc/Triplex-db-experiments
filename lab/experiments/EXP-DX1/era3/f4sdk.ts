// [DX-ERA3 ninth review, part B questions 7 and 8 (case F, F4)] Through the SDK, on a gateway allowed to turn the
// replay rule on (TX2_REMOVAL_REPLAY_RULE=1) and the stamp requirement (TX2_REMOVAL_STAMP_REQUIRED=1), database-wide:
//   1. a database whose rule is on (turned on at its declaration) and whose stamp requirement is off: N fresh clients,
//      each saving one protected value of a subject never removed (no removal anywhere): what /health counts
//      (removalStampMissing), and what each sent;
//   2. the same database with the stamp requirement turned on: a fresh client's first save of a never-removed subject's
//      protected value, then its second; a client that read first;
//   3. a removal of a1, then a fresh client saving a1's protected value three times (case F under the requirement).
//   tsx f4sdk.ts GATEWAY_URL OUT_DIR
import { writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { Effect, ManagedRuntime } from "effect";
import { Triples, EntityId, string } from "../../../../packages/core/dist/index.js";
import { Capabilities, DatabaseScope } from "../../../../packages/core/dist/runtime/index.js";
import { makeDatomicRuntime, DatomicClient } from "../../../../packages/datomic/src/index.ts";

const [G, out] = process.argv.slice(2) as [string, string];
const trace: Record<string, unknown>[] = [];
const proxy = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    const target = new URL(req.url ?? "/", G);
    const up = httpRequest(target, { method: req.method, headers: { ...req.headers, host: target.host } }, (r) => {
      const back: Buffer[] = [];
      r.on("data", (c: Buffer) => back.push(c));
      r.on("end", () => {
        const answer = Buffer.concat(back);
        let sent: any, got: any;
        try { sent = body.length ? JSON.parse(body.toString("utf8")) : undefined; } catch { sent = undefined; }
        try { got = answer.length ? JSON.parse(answer.toString("utf8")) : undefined; } catch { got = undefined; }
        trace.push({ client: req.headers["x-era3-client"] ?? null, method: req.method, route: (req.url ?? "").split("?")[0]!.split("/").slice(4).join("/") || req.url,
          status: r.statusCode, code: got?.code,
          frame: sent && typeof sent === "object" ? Object.fromEntries(["sourceK", "frameSourceK", "removalSeen"].filter((k) => k in sent).map((k) => [k, sent[k]])) : undefined,
          stamp: r.headers["x-triplex-removal-stamp"] ?? null });
        const headers = { ...r.headers };
        delete headers["transfer-encoding"];
        res.writeHead(r.statusCode ?? 502, { ...headers, "content-length": String(answer.length) });
        res.end(answer);
      });
    });
    up.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
    up.end(body);
  });
});
await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", () => done()));
const a = proxy.address();
const P = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
const post = async (path: string, body: unknown) => {
  const r = await fetch(`${G}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};
const health = async () => ((await (await fetch(`${G}/health`)).json()) as Record<string, unknown>)["removalStampMissing"] ?? 0;
const scope = DatabaseScope.test(`era3-f4-${Date.now()}`);
const app = () => {
  const definition = makeDatomicRuntime({ url: P, layout: "lean" });
  const runtime = ManagedRuntime.make(definition.layer({ scope, capabilities: Capabilities.none }) as never);
  return (e: any) => (runtime as any).runPromise(Effect.match(e, {
    onFailure: (error: any) => ({ ok: false, code: error?.cause?.code, status: error?.cause?.status }),
    onSuccess: () => ({ ok: true }),
  }));
};
const save = (id: string, value: string) => Effect.flatMap(Effect.service(Triples), (t: any) =>
  t.transact([{ op: "assert", entityId: EntityId.make(id), attribute: ":person/secret", value: string(value) }]));
const read = (id: string) => Effect.flatMap(Effect.service(Triples), (t: any) => t.entity(EntityId.make(id)));
const admin = new DatomicClient(G);
const db = (await admin.create(scope, "lean", true)).db;
const result: Record<string, unknown> = {};
result["declared"] = (await post(`/v2/db/${db}/protection`, { attributes: [":person/secret"], sealed: true })).status;
// 1. requirement off: N fresh clients, never-removed subjects
const N = 5;
const h0 = await health();
const fresh: unknown[] = [];
for (let i = 0; i < N; i++) fresh.push(await app()(save(`acct/b/s${i}`, `SECRET-fresh-${i}`)));
result["part1"] = { freshSaves: fresh, removalStampMissingBefore: h0, after: await health() };
// 2. requirement on
result["requirementOn"] = await post(`/v2/db/${db}/removal-stamp-required`, {});
const w = app();
const w1 = await w(save("acct/b/w", "SECRET-w-1")), w2 = await w(save("acct/b/w", "SECRET-w-2"));
const r = app();
const r0 = await r(read("acct/b/r")), r1 = await r(save("acct/b/r", "SECRET-r-1"));
result["part2"] = { freshFirst: w1, freshSecond: w2, readFirstThenSave: [r0, r1], removalStampMissing: await health() };
// 3. a removal, then a fresh client writes the removed subject's protected value (case F under the requirement)
await app()(save("acct/a/one", "SECRET-a1-before"));
result["removal"] = (await post(`/v2/db/${db}/erase`, { commandId: `f4-rm-${Date.now()}`, selectors: [{ entityId: "acct/a/one", attribute: ":person/secret" }] })).status;
const f = app();
result["part3"] = { first: await f(save("acct/a/one", "SECRET-f-1")), second: await f(save("acct/a/one", "SECRET-f-2")), third: await f(save("acct/a/one", "SECRET-f-3")) };
result["trace"] = trace.filter((t) => String(t["route"]).includes("transact") || String(t["route"]).includes("basis") || String(t["route"]).includes("erasure"));
writeFileSync(`${out}/f4sdk.json`, JSON.stringify(result, null, 1));
console.log("ERA3_F4SDK", JSON.stringify({ ...result, trace: undefined }));
await admin.delete(scope).catch(() => undefined);
process.exit(0);
