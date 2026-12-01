// [DX-ERA7R, review 2: V5 and question 3] era7/review/fleet2.sh's driver, against fleet gateway A. A sealed database,
// three subjects' protected values (a1, b1, c1), a removal of a1, 1.5 s later a removal of c1; with MODE=b-only gateway
// A is then stopped (only B's worker remains); with MODE=both saves keep going on A every 50 ms. The key store is read
// before the removals and at three points: 0.7 s after a1's grace ended (c1 still inside its grace), 2.5 s after c1's
// grace ended, and at the end. Prints ERA7R_FLEET2 with each point and the rules' verdicts:
//   removed keys deleted after the grace (by then), never before it (c1 at the first point), no other key deleted.
// Exits 0 exactly when all three hold.
//   tsx fleet2.ts GATEWAY_A_URL OUT_DIR   (FLEET2_STORE, FLEET2_MODE, FLEET2_AUTHORITY, FLEET2_PG, FLEET2_A)
import { writeFileSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { Effect, ManagedRuntime } from "effect";
import { Triples, EntityId, string } from "../../../../../packages/core/dist/index.js";
import { Capabilities, DatabaseScope } from "../../../../../packages/core/dist/runtime/index.js";
import { makeDatomicRuntime, DatomicClient } from "../../../../../packages/datomic/src/index.ts";

const [G, out] = process.argv.slice(2) as [string, string];
const store = process.env["FLEET2_STORE"]!, mode = process.env["FLEET2_MODE"]!;
const GRACE = 4000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const post = async (path: string, body: unknown) => {
  const r = await fetch(`${G}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> };
};
const scope = DatabaseScope.test(`era7r-fleet2-${Date.now()}`);
const runtime = ManagedRuntime.make(makeDatomicRuntime({ url: G, layout: "lean" }).layer({ scope, capabilities: Capabilities.none }) as never);
const run = (e: any) => (runtime as any).runPromise(Effect.match(e, {
  onFailure: (error: any) => ({ ok: false, code: error?.cause?.code, status: error?.cause?.status }),
  onSuccess: (value: unknown) => ({ ok: true, value: JSON.stringify(value, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : typeof v === "bigint" ? String(v) : v)) }),
}));
const admin = new DatomicClient(G);
const db = (await admin.create(scope, "lean", true)).db;
const result: Record<string, unknown> = { store, mode };
result["declare"] = (await post(`/v2/db/${db}/protection`, { attributes: [":person/secret"], sealed: true })).status;
const ids = { a1: EntityId.make("acct/a/one"), b1: EntityId.make("acct/b/one"), c1: EntityId.make("acct/c/one") };
result["save"] = await run(Effect.flatMap(Effect.service(Triples), (t: any) => t.transact(
  Object.entries(ids).map(([k, e]) => ({ op: "assert", entityId: e, attribute: ":person/secret", value: string(`V-${k}-${Date.now()}`) })))));

// the key store: file names (the file authority) or key handles (PostgreSQL), and the removals' identities' keys
const psql = (q: string) => execFileSync("docker", ["exec", process.env["FLEET2_PG"]!, "psql", "-XtA", "-U", "postgres", "-c", q], { encoding: "utf8" })
  .split("\n").map((l) => l.trim()).filter(Boolean);
const keys = (): Set<string> => {
  if (store === "shared") return new Set(psql(`SELECT id FROM triplex_removal.keys WHERE scope='${db}'`));
  const dir = `${process.env["FLEET2_AUTHORITY"]}/${sha(db)}`;
  return new Set(existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith("assertion-")) : []);
};
const removalKeys = (seq: number): string[] => {
  const text = store === "shared"
    ? psql(`SELECT payload FROM triplex_removal.records WHERE scope='${db}' AND record='erase-${seq}.json'`)[0]
    : readFileSync(`${process.env["FLEET2_AUTHORITY"]}/${sha(db)}/erase-${seq}.json`, "utf8");
  const entry = JSON.parse(text ?? "{}");
  return (entry.identities ?? []).map((i: any) => store === "shared" ? i.keyHandle : `assertion-${sha(i.assertionId)}.key`).filter(Boolean);
};
const before = keys();
result["keysBefore"] = before.size;

// saves on A while the workers pass (MODE=both)
const latencies: number[] = []; const saveFailures: unknown[] = []; let saving = mode === "both";
const saver = (async () => {
  let n = 0;
  while (saving) {
    const t0 = performance.now();
    const r = await run(Effect.flatMap(Effect.service(Triples), (t: any) => t.transact([
      { op: "assert", entityId: EntityId.make(`acct/s/${n++}`), attribute: ":person/secret", value: string(`S-${n}`) }])));
    latencies.push(performance.now() - t0);
    if (!r.ok) saveFailures.push(r);
    await sleep(50);
  }
})();

const rm1 = await post(`/v2/db/${db}/erase`, { commandId: `f2-rm1-${Date.now()}`, selectors: [{ entityId: "acct/a/one", attribute: ":person/secret" }] });
const t1 = Date.now();
await sleep(1500);
const rm2 = await post(`/v2/db/${db}/erase`, { commandId: `f2-rm2-${Date.now()}`, selectors: [{ entityId: "acct/c/one", attribute: ":person/secret" }] });
const t2 = Date.now();
result["removals"] = [[rm1.status, rm1.body["seq"]], [rm2.status, rm2.body["seq"]]];
const k1 = removalKeys(Number(rm1.body["seq"])), k2 = removalKeys(Number(rm2.body["seq"]));
result["removedKeys"] = [k1.length, k2.length];
if (mode === "b-only") { execFileSync("docker", ["stop", "-t", "2", process.env["FLEET2_A"]!]); result["aStopped"] = Date.now() - t2; }
const point = (label: string) => {
  const now = keys();
  return { label, at: { sinceRm1: Date.now() - t1, sinceRm2: Date.now() - t2 },
           rm1Left: k1.filter((k) => now.has(k)).length, rm2Left: k2.filter((k) => now.has(k)).length,
           othersGone: [...before].filter((k) => !now.has(k) && !k1.includes(k) && !k2.includes(k)).length, total: now.size };
};
await sleep(Math.max(0, t1 + GRACE + 700 - Date.now()));
const p1 = point("rm1 grace over by 0.7 s, rm2 inside its grace");
await sleep(Math.max(0, t2 + GRACE + 2500 - Date.now()));
const p2 = point("rm2 grace over by 2.5 s");
saving = false; await saver;
const p3 = point("end");
result["points"] = [p1, p2, p3];
if (mode === "both") {
  const read = await run(Effect.flatMap(Effect.service(Triples), (t: any) => t.entity(ids.b1)));
  result["b1Answered"] = read.ok && String(read.value ?? "").includes("V-b1-");
  const sorted = [...latencies].sort((a, b) => a - b);
  result["saves"] = { n: latencies.length, failures: saveFailures.length, p50ms: Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0),
                      maxms: Math.round(sorted[sorted.length - 1] ?? 0) };
}
result["rules"] = {
  removedKeysDeletedAfterGrace: p1.rm1Left === 0 && p2.rm2Left === 0,
  noKeyInsideGraceDeleted: p1.rm2Left === k2.length,
  noOtherKeyDeleted: p1.othersGone === 0 && p2.othersGone === 0 && p3.othersGone === 0,
};
writeFileSync(`${out}/fleet2.json`, JSON.stringify(result, null, 1));
console.log("ERA7R_FLEET2", JSON.stringify(result));
// the exit status is the verdict: 0 exactly when the three rules hold (on the one branch, the fault, it is 1)
process.exit(Object.values(result["rules"] as Record<string, boolean>).every(Boolean) ? 0 : 1);
