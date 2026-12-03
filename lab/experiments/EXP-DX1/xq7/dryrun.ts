// [DX-XQ7] Mac dry run of xq7/server.ts (code paths only; nothing measured): seeds 1,000 loader-shaped subjects of
// account-003 on this toy stack, writes a demo-style ready file, runs server.ts with small overrides.
//   bash lab/experiments/EXP-DX1/xq7/gate.sh "$PWD" NEW_OUT_DIR dryrun.ts (the question reader beside the main reader)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Effect, Layer, ManagedRuntime } from "effect";

const REPO = path.resolve(import.meta.dirname, "../../../..");
const dist = (pkg: string, file: string) => pathToFileURL(path.join(REPO, "packages", pkg, "dist", file)).href;
const core: any = await import(dist("core", "index.js"));
const runtimeApi: any = await import(dist("core", "runtime/index.js"));
const datomic: any = await import(dist("datomic", "index.js"));
const [out, writeUrl, readUrl, questionUrl, prefix] = process.argv.slice(2);
assert(out && writeUrl && readUrl && questionUrl && prefix);
fs.mkdirSync(out, { recursive: true });
const scope = runtimeApi.DatabaseScope.test(`xq7-dry-${process.pid}`);
const writer = new datomic.DatomicClient(writeUrl, 600_000);
const { db } = await writer.create(scope, "lean");
const rt = ManagedRuntime.make(runtimeApi.Runtime.define({
  name: "datomic",
  storage: Layer.succeed(runtimeApi.StorageAdapter, datomic.makeDatomicStorageAdapter(writer, scope, { layout: "lean", serverRecordTime: true })),
  queries: Layer.succeed(runtimeApi.QueryExecutor, datomic.makeDatomicQueryExecutor(writer, scope)),
}).layer({ scope, capabilities: runtimeApi.Capabilities.none })) as any;
const pad = (n: number) => String(n).padStart(8, "0");
for (const acct of ["account-003", "account-001", "account-002"])
  for (let i = 0; i < 1000; i += 200)
    await rt.runPromise(Effect.flatMap(core.Triples, (t: any) => t.transact(Array.from({ length: 200 }, (_, k) => [
      { op: "assert", entityId: `acct/${acct}/pl:${pad(i + k)}`, entityType: "Subject", attribute: ":person/status", value: { type: "string", value: (i + k) % 2 ? "a" : "b" }, validFrom: 0 },
      { op: "assert", entityId: `acct/${acct}/pl:${pad(i + k)}:p0`, entityType: "Placement", attribute: ":placement/x", value: { type: "string", value: "p" }, validFrom: 0 },
    ]).flat(), { actor: "xq7-dry" })));
const old = Number((await writer.basis(db)).position.v);
// [DX-SRV4] DX_XQ7_PLAN=index: the stack runs with DX_CROSS_INDEX=1; declare the server's deep-6 declaration and backfill
// it here, as xq1/server.ts backfill does on the server copy, so the index route answers the count on this toy.
if (process.env.DX_XQ7_PLAN === "index") {
  const post = async (route: string, body: unknown) => {
    const r = await fetch(`${writeUrl}/v2/db/${db}/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const answer = await r.json();
    assert.equal(r.status, 200, `${route}: ${JSON.stringify(answer)}`);
    return answer;
  };
  await post("index-declaration", JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../xq1/declarations/deep-6.json"), "utf8")));
  const built: any = await post("index-backfill", { batchDatoms: 4000, expectHead: old });
  console.log("[xq7-dry] index backfilled: " + JSON.stringify({ added: built.added, batches: built.batches, sealed: built.sealed }));
}
const ready = { version: "triplex-demo-ready/1", prefix, database: db, writePort: Number(new URL(writeUrl).port), readPort: Number(new URL(readUrl).port) };
fs.writeFileSync(path.join(out, "ready.json"), JSON.stringify(ready));
execFileSync("node", ["--no-warnings", "--experimental-transform-types", path.join(import.meta.dirname, "server.ts"), path.join(out, "ready.json"), path.join(out, "server"), questionUrl],
  { stdio: "inherit", env: { ...process.env, DX_XQ7_OLD: String(old), DX_XQ7_SERVER_SUBJECTS: "1000", DX_XQ7_WINDOW_S: "5", DX_XQ7_HOT: "200",
    ...(process.env.DX_XQ7_PLAN === "index" ? { DX_XQ7_WARM: "1" } : {}) } });
await rt.dispose();
// [DX-SRV4] A new client for the cleanup: the first one's kept-alive socket sat idle through server.ts's run (minutes
// with the index plan) and the gateway had closed it ("socket hang up" on the delete, SRV4's first toy run).
writer.close();
const cleanup = new datomic.DatomicClient(writeUrl, 600_000);
await cleanup.delete(scope);
cleanup.close();
