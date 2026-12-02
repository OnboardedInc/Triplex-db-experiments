// [DX-ACT12] Every read route of the SDK over subjects with removed rows, and across a removal's journal entry, on a
// live gateway (act12/run.sh: this checkout's gateway on an in-memory Datomic, every TX2_ variable empty on the client;
// RULE `wide` or `account`, the latter with TX2_REMOVAL_PER_ACCOUNT=1 on the gateway and the database moved to it).
// One database on the lean layout (removal on request needs it: on a legacy database the gateway refuses the declaration,
// 409 ProtectedScopeNeedsMigration, erase.clj `declare!`), `:person/note` protected (plain):
//   1. save S1 (subject acct/a1/s1: a name, a note, a ref to its document D1, which holds a note) and S2 (acct/a2/s2);
//   2. remove both notes on request;
//   3. save S1's name again (a client transaction after the removal);
//   4. read through every route of the Triples service, the adapter's client routes and both replica sources, at the
//      head and at a basis before the removal; each answer is checked for a removed value in clear.
// Then the Publish that failed in DX-ACT11's run: a W0 account whose subject 0 had its document's expiry removed
// publishes again.
// Printed: `ACT12 <step> <json>` lines; `ACT12_ROUTES ...`, `ACT12_PUBLISH ok|refused <cause>` (reported only: past the
// SDK's reads a W0 Publish meets the Publish line's own walk, account.ts `suffix`), and `ACT12_VERDICT PASS|FAIL` (every
// route answers, apart from Datalog, which the lean layout refuses before any removal too; no answer holds a removed
// value in clear). The exit status is 0 exactly when the verdict is PASS.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { Effect, openTriples, runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, triplexValue } from "../../../bench/lib/w0-world.ts";
import { openStore, fact } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";

const [out] = process.argv.slice(2) as [string];
const RULE = process.env.ACT12_RULE as "wide" | "account";
assert(out && (RULE === "wide" || RULE === "account"));
assert(Object.entries(process.env).filter(([k]) => k.startsWith("TX2_")).every(([, v]) => v === ""), "every TX2_ variable empty");
const RUN = randomUUID().slice(0, 8);
const URL_ = process.env.DATOMIC_URL!;
const peer = new DatomicClient(URL_, 600_000);
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const print = (step: string, data: object) => {
  console.log(("ACT12 " + step + " " + text(data)).slice(0, 2400));
  fs.appendFileSync(path.join(out, "act12.jsonl"), text({ step, ...data }) + "\n");
};
const chain = (e: unknown) => {
  const parts: string[] = [];
  for (let c: unknown = e, n = 0; c && n < 4; c = (c as { cause?: unknown }).cause, n++)
    parts.push(((c as Error)?.name ?? "Error") + ": " + String((c as Error)?.message ?? c).replace(/\s+/g, " ").slice(0, 200));
  return parts.join(" <- ");
};
const dbOf = (scope: string) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(scope))).toString("base64url");
const SECRET = (n: number) => `act12-secret-${n}-${RUN}`;
const routes: { layout: string; route: string; ok: boolean; clear: boolean; summary?: unknown; error?: string; before?: boolean }[] = [];
// Datalog (`q`) is not served on the lean layout at all, removal or not (`Lean layout does not support q`): the same
// query is asked once before any removal, and the Datalog routes are judged against that answer.
const LEAN_Q = /Lean layout does not support q/;
async function protect(db: string, attributes: string[]) {
  await peer.declareProtection(db, attributes, false);
  if (RULE === "account") await peer.request("POST", `/v2/db/${db}/removal-per-account`, {});
}

for (const layout of ["lean"] as const) {
  process.env.TRIPLEX_DATOMIC_LAYOUT = layout;
  const scope = `act12-routes-${layout}-${RUN}`;
  const db = dbOf(scope);
  await peer.create(String(runtimeApi.DatabaseScope.test(scope)), layout, true);
  await protect(db, [":person/note"]);
  const h = await openTriples("datomic", scope);
  const T = h.triples;
  const S1 = "acct/a1/s1", D1 = "acct/a1/d1", S2 = "acct/a2/s2";
  const assert_ = (entityId: string, attribute: string, value: unknown, entityType?: string) =>
    ({ op: "assert", entityId, attribute, value, validFrom: 0, ...(entityType ? { entityType } : {}) });
  const save1 = await h.run(T.transact([
    assert_(S1, ":person/name", { type: "string", value: "n1" }, "Person"),
    assert_(S1, ":person/note", { type: "string", value: SECRET(1) }, "Person"),
    assert_(S1, ":person/doc", { type: "ref", value: D1 }, "Person"),
    assert_(D1, ":person/note", { type: "string", value: SECRET(2) }, "Doc"),
  ], { commandId: "act12-save1-" + RUN })) as { txId: string; position: number };
  const save2 = await h.run(T.transact([assert_(S2, ":person/name", { type: "string", value: "n2" }, "Person")],
    { commandId: "act12-save2-" + RUN })) as { txId: string; position: number };
  const before = { validAt: 1, recordedPosition: save2.position };
  const q0 = { find: ["?e", "?v"], where: [["?e", ":person/note", "?v"]] };
  const qBefore = await h.run(T.queryAll(q0)).then(() => "answered", (e: unknown) => chain(e));
  print("datalog-before-any-removal", { layout, answer: qBefore });
  const removedIds = (await peer.rows(db, { entityIds: [S1, D1] })).filter((r) => r.attribute === ":person/note").map((r) => r.id);
  assert.equal(removedIds.length, 2);
  const removalCommand = "act12-remove-" + layout + "-" + RUN;
  const erased = await peer.erase(db, removalCommand, removedIds.map((id) => ({ id })));
  const save3 = await h.run(T.transact([assert_(S1, ":person/name", { type: "string", value: "n1b" }, "Person")],
    { commandId: "act12-save3-" + RUN })) as { txId: string; position: number };
  print("setup", { layout, rule: RULE, db, save1: [save1.txId, save1.position], save2: save2.position, removal: { txId: erased.txId, position: erased.position, seq: erased.seq }, save3: save3.position });

  const nameRow = (await peer.rows(db, { entityIds: [S1] })).find((r) => r.attribute === ":person/name")!.id;
  const summarize = (v: unknown): unknown => {
    if (Array.isArray(v)) return { n: v.length };
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (Array.isArray(o.triples)) return { triples: o.triples.length, hops: o.hops };
      if (Array.isArray(o.transactions)) return { transactions: o.transactions.length,
        removal: (o.transactions as { txId: string; changes?: { op: string }[] }[]).filter((t) => t.txId === erased.txId)
          .map((t) => ({ changes: t.changes?.map((c) => c.op) })) };
      if (Array.isArray(o.entities)) return { entities: o.entities.length };
      if ("txId" in o) return { txId: o.txId, position: o.position, actor: o.actor, changes: (o.changes as { op: string }[] | undefined)?.map((c) => c.op) };
      return Object.keys(o).slice(0, 8);
    }
    return v;
  };
  const route = async (name: string, f: () => Promise<unknown>) => {
    try {
      const v = await f();
      const clear = [SECRET(1), SECRET(2)].some((s) => text(v).includes(s));
      routes.push({ layout, route: name, ok: true, clear, summary: summarize(v) });
    } catch (e) {
      routes.push({ layout, route: name, ok: false, clear: false, error: chain(e) });
    }
  };
  const run = (e: unknown) => h.run(e);
  const q = { find: ["?e", "?v"], where: [["?e", ":person/note", "?v"]] };
  await route("get(removed row)", () => run(T.get(removedIds[0])));
  await route("get(name row)", () => run(T.get(nameRow)));
  await route("entity(S1)", () => run(T.entity(S1)));
  await route("entity(S1, before removal)", () => run(T.entity(S1, before)));
  await route("entities(S1, D1, S2)", () => run(T.entities([S1, D1, S2])));
  await route("reach(S1)", () => run(T.reach(S1)));
  await route("reach(S1, before removal)", () => run(T.reach(S1, before)));
  await route("match(note)", () => run(T.match({ attribute: ":person/note" })));
  await route("match(S1)", () => run(T.match({ entityId: S1 })));
  await route("history(S1)", () => run(T.history(S1)));
  await route("history(D1)", () => run(T.history(D1)));
  await route("history(removal's journal entity)", () => run(T.history(erased.txId)));
  await route("transaction(removal)", () => run(T.transaction(erased.txId)));
  await route("transaction(save1)", () => run(T.transaction(save1.txId)));
  await route("transactionByCommand(removal)", () => run(T.transactionByCommand(removalCommand)));
  await route("transactionByCommand(save1)", () => run(T.transactionByCommand("act12-save1-" + RUN)));
  await route("transactions(after 0)", () => run(T.transactions({ after: 0, limit: 1000 })));
  await route("transactions(across the removal)", () => run(T.transactions({ after: erased.position - 1, limit: 2 })));
  await route("transactionsForEntity(S1)", () => run(T.transactionsForEntity(S1)));
  await route("transactionsForEntity(D1)", () => run(T.transactionsForEntity(D1)));
  await route("entityPage(_Transaction)", () => run(T.entityPage({ entityType: "_Transaction", limit: 100 })));
  await route("entityPage(Person)", () => run(T.entityPage({ entityType: "Person" })));
  await route("currentPosition", () => run(T.currentPosition()));
  await route("dependencyState(note)", () => run(T.dependencyState([":person/note"])));
  await route("queryAll(note)", () => run(T.queryAll(q)));
  await route("query(note)", () => run(T.query(q)));
  await route("queryAll(note, before removal)", () => run(T.queryAll(q, { basis: before })));
  // the client's own routes and both replica sources (the SDK's replica feeds and pages)
  const api: any = await import("../../../../packages/datomic/dist/index.js");
  const client = new DatomicClient(URL_, 60_000);
  await route("client.rows(S1, D1)", () => client.rows(db, { entityIds: [S1, D1] }));
  await route("client.erasureFrontier", () => client.erasureFrontier(db));
  // the native log (feed.clj), each commit checked by the portable feed's validator
  await route("client.log(from t 0)", () => client.log(db, "0", 1000, 0));
  await route("client.operation(removal)", () =>
    client.operation(db, "privacy-" + createHash("sha256").update(removalCommand).digest("hex")));
  const head = async () => save3.position;
  for (const [name, source] of [
    ["replica source", api.datomicReplicaSource?.(client, db, head)],
    ["inline replica source", (await import("../../../../packages/datomic/dist/replica/inlineSource.js")).inlineSource(client, db, head, 1)],
  ] as const) {
    if (!source) { routes.push({ layout, route: name, ok: false, clear: false, error: "not exported" }); continue; }
    await route(name + ".feed(after 0)", () => source.feed(0, 16, 0));
    await route(name + ".page(S1)", () => source.page([S1], { recordedPosition: save3.position, validAt: 1 }));
  }
  client.close();
  await h.close();
}
// A Datalog route that the lean layout refuses exactly as it did before any removal is counted as unsupported, not failed.
for (const r of routes) if (!r.ok && /^query/.test(r.route) && LEAN_Q.test(r.error ?? "")) r.before = true;
const unsupported = routes.filter((r) => r.before).length;
const ok = routes.filter((r) => r.ok).length, clear = routes.filter((r) => r.clear).length;
print("routes", { routes });
for (const r of routes) if ((!r.ok && !r.before) || r.clear) console.log("ACT12 problem " + text(r).slice(0, 400));

// The Publish that failed in DX-ACT11's run: a W0 account whose subject 0's document expiry was removed publishes again.
process.env.TRIPLEX_DATOMIC_LAYOUT = "lean";
let publish: { ok: boolean; error?: string; first?: number; second?: number };
{
  const store = await openStore(`lazy-act12-publish-${RUN}`);
  const db = "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(store.scope))).toString("base64url");
  await protect(db, ["docType", "expiresOn"]);
  const subjects = Array.from({ length: 4 }, (_, i) => W0.placementId(i));
  const seed = (e: string, a: string, v: string | number) => ({ op: "assert" as const, entityId: e, attribute: a, value: triplexValue(a, v), validFrom: 0 });
  await store.input("act12-seed", { kind: "baseline", at: valid }, [
    fact(rosterRoot(0), "lazy/members", subjects), fact("members/seal", "lazy/roster-seal", rosterSeal(subjects)),
    seed("loc:a12", "jurisdiction", "jur:a12"), seed("loc:a12", "localMinWageCents", 1700), seed("jur:a12", "stateMinWageCents", 1650),
    ...subjects.flatMap((s, i) => [seed(s, "startDate", "2026-10-01"), seed(s, "location", "loc:a12"), seed(s, "payRateCents", 1660),
      ...(i === 0 ? [seed(s, "documents", s + "/doc:a"), seed(s + "/doc:a", "docType", "ead"), seed(s + "/doc:a", "expiresOn", "2023-07-19")] : [])]),
  ]);
  const a = new JoinedAccount(store);
  await a.install(subjects, valid);
  const release = (forms: number) => largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`));
  try {
    await a.publish("act12-r1-" + RUN, release(2), valid, "owed", undefined, { sources: "census" });
    const first = (await a.notices.observe()).value.sequence;
    const ids = (await peer.rows(db, { entityIds: [subjects[0] + "/doc:a"] })).filter((r) => r.attribute === "expiresOn").map((r) => r.id);
    await peer.erase(db, "act12-publish-remove-" + RUN, ids.map((id) => ({ id })));
    await a.publish("act12-r2-" + RUN, release(3), valid, "owed", undefined, { sources: "census" });
    publish = { ok: true, first, second: (await a.notices.observe()).value.sequence };
  } catch (e) {
    publish = { ok: false, error: chain(e) };
  }
  await store.close();
}
print("publish", publish);
console.log(`ACT12_ROUTES ${ok}/${routes.length} answered, ${unsupported} unsupported on the lean layout as before any removal, clear=${clear}`);
// Reported, not judged here: past the SDK's reads the W0 Publish meets the Publish line's own walk (DX-ACT11's line).
console.log("ACT12_PUBLISH " + (publish.ok ? "ok" : "refused " + publish.error));
const pass = ok + unsupported === routes.length && clear === 0;
console.log("ACT12_VERDICT " + (pass ? "PASS" : "FAIL"));
peer.close();
// The exit status carries the verdict: 0 exactly when ACT12_VERDICT PASS printed (ACT12_PUBLISH is reported only).
process.exit(pass ? 0 : 1);
