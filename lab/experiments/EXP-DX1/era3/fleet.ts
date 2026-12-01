// [DX-ERA3 ninth review, part B question 10] Removal on request on one gateway, the same workload whatever its entry
// point (era3/gwdrive.sh ENTRY=serve or ENTRY=fleet, failover option B's fleet gateway): a sealed database, two
// subjects' protected values, a removal of a1's, a wait past the key grace (TRIPLEX_ERASURE_SHRED_GRACE_MS in the
// gateway's environment), then a1 read on every route the SDK uses and over plain HTTP. gwdrive.sh lists the key store's
// files at the end, so the two entry points' key stores can be compared.
//   tsx fleet.ts GATEWAY_URL OUT_DIR WAIT_MS
import { writeFileSync } from "node:fs";
import { Effect, ManagedRuntime } from "effect";
import { Triples, EntityId, string } from "../../../../packages/core/dist/index.js";
import { Capabilities, DatabaseScope } from "../../../../packages/core/dist/runtime/index.js";
import { makeDatomicRuntime, DatomicClient } from "../../../../packages/datomic/src/index.ts";

const [G, out, waitText] = process.argv.slice(2) as [string, string, string];
const waitMs = Number(waitText ?? "4000");
const post = async (path: string, body: unknown) => {
  const r = await fetch(`${G}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> };
};
const scope = DatabaseScope.test(`era3-fleet-${Date.now()}`);
const runtime = ManagedRuntime.make(makeDatomicRuntime({ url: G, layout: "lean" }).layer({ scope, capabilities: Capabilities.none }) as never);
const run = (e: any) => (runtime as any).runPromise(Effect.match(e, {
  onFailure: (error: any) => ({ ok: false, code: error?.cause?.code, status: error?.cause?.status }),
  onSuccess: (value: unknown) => ({ ok: true, value: JSON.stringify(value, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : typeof v === "bigint" ? String(v) : v)) }),
}));
const a1 = EntityId.make("acct/a/one"), b1 = EntityId.make("acct/b/one");
const S1 = `SECRET-a1-${Date.now()}`, SB = `SECRET-b1-${Date.now()}`;
const admin = new DatomicClient(G);
const result: Record<string, unknown> = {};
const db = (await admin.create(scope, "lean", true)).db;
result["declare"] = await post(`/v2/db/${db}/protection`, { attributes: [":person/secret"], sealed: true });
result["save"] = await run(Effect.flatMap(Effect.service(Triples), (t: any) => t.transact([
  { op: "assert", entityId: a1, attribute: ":person/secret", value: string(S1) },
  { op: "assert", entityId: b1, attribute: ":person/secret", value: string(SB) }])));
const before = await run(Effect.flatMap(Effect.service(Triples), (t: any) => t.entity(a1)));
result["answeredBefore"] = String(before.value ?? "").includes(S1);
const removal = await post(`/v2/db/${db}/erase`, { commandId: `fleet-rm-${Date.now()}`, selectors: [{ entityId: "acct/a/one", attribute: ":person/secret" }] });
result["removal"] = { status: removal.status, code: removal.body["code"], seq: removal.body["seq"] };
await new Promise((r) => setTimeout(r, waitMs));
const entity = await run(Effect.flatMap(Effect.service(Triples), (t: any) => t.entity(a1)));
const reach = await run(Effect.flatMap(Effect.service(Triples), (t: any) => t.reach(a1)));
const history = await post(`/v1/db/${db}/read`, { entityIds: ["acct/a/one"], history: true });
const frontier = await (await fetch(`${G}/v2/db/${db}/erasure-frontier`)).json().catch(() => null);
const bEntity = await run(Effect.flatMap(Effect.service(Triples), (t: any) => t.entity(b1)));
result["after"] = {
  entity: [entity.ok, String(entity.value ?? "").includes(S1)], reach: [reach.ok, String(reach.value ?? "").includes(S1)],
  history: [history.status, JSON.stringify(history.body).includes(S1)], frontier,
  b1Answered: String(bEntity.value ?? "").includes(SB),
};
result["health"] = await (await fetch(`${G}/health`)).json().catch(() => null);
writeFileSync(`${out}/fleet.json`, JSON.stringify(result, null, 1));
console.log("ERA3_FLEET", JSON.stringify(result));
process.exit(0);
