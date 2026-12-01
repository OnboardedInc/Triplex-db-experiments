// [DX-ACT11] The Publish line's writers after one removal on request, every option and switch off (NOTICES-AFTER-REMOVAL.md).
// Starts from the sixth review's era9/offseq.ts (exp/DX-ERA5-derived-copies-review-6 64d656ad4) and adds: two held,
// namespaced accounts A and B in ONE database beside the review's W0 account; the settlement of a release published before
// the removal; both removal rules (run.sh's RULE: `wide`, or `account` with TX2_REMOVAL_PER_ACCOUNT=1 on the gateway); a
// restart in the middle (fresh writer objects, and the recorder stopped after its first frame after the removal); the
// recorded notices checked against a fold of the line's own evaluations; and every value written after the removal checked
// for the removed values (the gateway's dump, packed values opened).
//   Lanes: `w0` (the review's W0 account: subjects 0 to 9, subject 0 holds a document whose protected expiry is the value
//   removed; OTHER, outside the roster, holds another protected expiry) in its own database; `A` and `B` (held accounts of
//   9 subjects each) in one held database whose `:person/note` is protected; the value removed there is a note under A's
//   names (A's bucket under the per-account rule), read by no release.
//   1. Every lane publishes R1 (owed), settles and records it, a recipient takes its packets; publishes R2 (left owed).
//   2. Two removals on request: subject 0's expiry in the W0 database, A's note in the held database.
//   3. Every lane, at once: reads its packets, delivers, settles R2, records R2 (stopped after its first frame); then
//      with every writer opened afresh (the restart): the same four, recording to the end; then R3 published, settled,
//      recorded and delivered.
//   4. Checks: the notices of each lane (the current packet chain's deliveries in order, and every subject's ledger)
//      against a fold of `notices.work` (W0.publish from empty; after a way-on, from the generation's snapshot); a second
//      delivery takes nothing; no read after the removal and no datom written after it holds a removed value.
// Printed: `ACT11 <step> <json>` lines and three verdicts:
//   ACT11_FAULT REPRODUCED|ABSENT      B (untouched by any removal) refused, by ErasureFrontierChanged, in all four at once
//                                      and after the restart (the filed fault; under `wide` also every lane);
//   ACT11_ISOLATION PASS|FAIL|N/A      under `account`: B's four and R3 all succeed, and B's notices exact (N/A: `wide`);
//   ACT11_WAYON PASS|FAIL              every lane's four and R3 succeed after the removal, its notices exact, a second
//                                      delivery takes nothing, and no removed value is read or written after the removal.
// Run by act11/run.sh (one container, one heavy token). Exit status 0 exactly when ACT11_FAULT is ABSENT and
// ACT11_ISOLATION is not FAIL.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { inflateRawSync } from "node:zlib";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, canonical, sha256, triplexValue } from "../../../bench/lib/w0-world.ts";
import { readErasure } from "../../../bench/lib/datomic-erasure.ts";
import { Documents, hash, unpack } from "../notify1/store.ts";
import { openStore, fact, type HeldSource, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { worldsAt } from "../actv-lazy/decision.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { readLedgers } from "../actv-lazy/join/ledger-parts.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";
import { keyFor } from "../scale1/decision/plan.ts";
import { facts as heldFacts, type Account } from "../scale2/population.ts";
import { command } from "../w1/group/workload.ts";

const [out, dumpDir] = process.argv.slice(2) as [string, string];
const RULE = process.env.ACT11_RULE as "wide" | "account";
const switches = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("TX2_")));
assert(out && dumpDir && (RULE === "wide" || RULE === "account"));
assert(Object.values(switches).every((v) => v === ""), "notices.ts runs with every TX2_ option and switch off");
const RUN = randomUUID().slice(0, 8);
const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const print = (step: string, data: object) => {
  console.log(("ACT11 " + step + " " + text(data)).slice(0, 2400));
  fs.appendFileSync(path.join(out, "act11.jsonl"), text({ step, ...data }) + "\n");
};
const dbOf = (s: Pick<Store, "scope">) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(s.scope))).toString("base64url");
const one = (e: unknown) => ((e as Error)?.name ?? "Error") + ": " + String((e as Error)?.message ?? e).replace(/\s+/g, " ").slice(0, 220);
const short = (e: unknown) => {
  const chain: string[] = [];
  for (let c: unknown = e, n = 0; c && n < 4; c = (c as { cause?: unknown }).cause, n++) chain.push(one(c));
  const where = String((e as Error)?.stack ?? "").split("\n").find((l) => /EXP-DX1\/(actv-lazy|notify1)\//.test(l))?.trim()
    .replace(/^at /, "").replace(/\(.*EXP-DX1\//, "(") ?? "";
  return chain.join(" <- ") + (where ? " @ " + where : "");
};
type Outcome = { ok: true; value: unknown } | { ok: false; error: string };
// every failure's whole chain and stack, for reading afterwards
const stacks = (e: unknown) => {
  const chain: unknown[] = [];
  for (let c: unknown = e, n = 0; c && n < 6; c = (c as { cause?: unknown }).cause, n++)
    chain.push({ name: (c as Error)?.name, message: String((c as Error)?.message ?? c).slice(0, 2000), stack: String((c as Error)?.stack ?? "").slice(0, 4000),
      data: typeof c === "object" ? text(Object.fromEntries(Object.entries(c as object).filter(([k]) => k !== "cause"))).slice(0, 2000) : undefined });
  return chain;
};
const attempt = async (f: () => Promise<unknown>): Promise<Outcome> =>
  f().then((v) => ({ ok: true as const, value: v }), (e) => {
    fs.appendFileSync(path.join(out, "errors.jsonl"), text({ at: new Date().toISOString(), chain: stacks(e) }) + "\n");
    return { ok: false as const, error: short(e) };
  });
const bySequence = (x: Outcome) => !x.ok && x.error.startsWith("ErasureFrontierChanged");
class Stop extends Error {}
const release = (forms: number) => largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`));
async function protect(db: string, attributes: string[]) {
  await peer.declareProtection(db, attributes, false);
  if (RULE === "account") await peer.request("POST", `/v2/db/${db}/removal-per-account`, {});
  const f = await peer.request<{ protected: boolean; seq: number; perAccount?: boolean }>("GET", `/v2/db/${db}/erasure-frontier?account=probe`);
  assert(f.protected && (RULE === "account") === (f.perAccount === true), "the database's removal rule is not " + RULE);
  return f;
}

// ---- Lanes --------------------------------------------------------------------------------------------------------
type Lane = {
  label: "w0" | "A" | "B";
  store: Store;
  a: JoinedAccount;
  account?: string;
  validTime: string;
  roster: string[];
  removed?: string;
  w: { values: Archive; noticeArchive: Archive; notices: RecordedNotices };
  r: number[];
};
const writers = async (a: JoinedAccount) => {
  const values = await Archive.open(a, new BulkQueue(1));
  const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
  return { values, noticeArchive, notices: new RecordedNotices(noticeArchive) };
};
const sink = await openStore(`lazy-act11-sink-${RUN}`);
const sinkDocs = new Documents(sink.comp, "sink");

// The W0 lane (the review's): subjects 0 to 9; subject 0's document expiry is the value removed.
const W0_REMOVED = "2023-07-19";
const wStore = await openStore(`lazy-act11-w0-${RUN}`);
const w0db = dbOf(wStore);
print("protect-w0", await protect(w0db, ["docType", "expiresOn"]));
const SUBJECTS = Array.from({ length: 10 }, (_, i) => W0.placementId(i)), OTHER = W0.placementId(12);
const seed = (e: string, a: string, v: string | number) => ({ op: "assert" as const, entityId: e, attribute: a, value: triplexValue(a, v), validFrom: 0 });
const w0Facts = (s: string, expires?: string) => [
  seed(s, "startDate", "2026-10-01"), seed(s, "bgcStatus", "clear"), seed(s, "weeklyMinutes", 2400), seed(s, "location", "loc:a11"),
  seed(s, "payRateCents", 1660), seed(s, "baselinePayRateCents", 1660),
  ...(expires ? [seed(s, "documents", s + "/doc:a"), seed(s + "/doc:a", "docType", "ead"), seed(s + "/doc:a", "expiresOn", expires)] : []),
];
await wStore.input("act11-seed", { kind: "baseline", at: valid }, [
  fact(rosterRoot(0), "lazy/members", SUBJECTS), fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
  seed("loc:a11", "jurisdiction", "jur:a11"), seed("loc:a11", "localMinWageCents", 1700), seed("jur:a11", "stateMinWageCents", 1650),
  ...SUBJECTS.flatMap((s, i) => w0Facts(s, i === 0 ? W0_REMOVED : i === 3 ? "2031-01-01" : undefined)), ...w0Facts(OTHER, "2025-11-30"),
]);
const wA = new JoinedAccount(wStore);
await wA.install(SUBJECTS, valid);

// The held database: accounts A and B (9 subjects each); `:person/note` protected; A's note is the value removed.
const HELD_REMOVED = "act11-note-" + RUN;
const heldName = "dx-scale-decision-" + randomUUID() + "-0";
const created = await peer.create(String(runtimeApi.DatabaseScope.test(heldName)), "lean", true, 35_000);
const heldDb = created.db;
print("protect-held", await protect(heldDb, [":person/note"]));
const accounts: Account[] = [20, 21].map((index) => ({ index, key: keyFor(index), kind: "publish" as const, people: 9 }));
for (const acct of accounts) {
  const rows = Array.from({ length: acct.people }, (_, i) => heldFacts(acct, i)).flat();
  await peer.transact(heldDb, { ...command("act11/load/" + RUN + "/" + acct.key, rows as never, [], false), groupAccount: acct.key } as never);
}
const NOTE = "acct/" + accounts[0]!.key + "/act11-note";
await peer.transact(heldDb, { ...command("act11/note/" + RUN, [{ e: NOTE, a: ":person/note", v: { type: "string", value: HELD_REMOVED } }] as never, [], false),
  groupAccount: accounts[0]!.key } as never);
const loaded = await peer.begin(heldDb).then(async (b) => (await peer.release(heldDb, b.handle), b.position));
const heldLane = async (label: "A" | "B", acct: Account): Promise<Lane> => {
  const held: HeldSource = {
    account: acct.key, prefix: "acct/" + acct.key + "/", people: acct.people, cut: loaded,
    seal: sha256(canonical(["act11", RUN, acct.key])), namespace: true, verifyThrough: async () => {}, committed: () => {},
  };
  const store = await openStore(heldName, "act2-deep", "write", held);
  const a = new JoinedAccount(store);
  await a.installHeld(W0.POPULATION_VALID_TIME);
  return { label, store, a, account: acct.key, validTime: W0.POPULATION_VALID_TIME, roster: [], w: await writers(a), r: [],
    ...(label === "A" ? { removed: HELD_REMOVED } : {}) };
};
const lanes: Lane[] = [
  { label: "w0", store: wStore, a: wA, validTime: valid, roster: SUBJECTS, removed: W0_REMOVED, w: await writers(wA), r: [] },
  await heldLane("A", accounts[0]!),
  await heldLane("B", accounts[1]!),
];
const publish = async (l: Lane, tag: string, forms: number) => {
  await l.a.publish(`act11-${l.label}-${tag}-${RUN}`, release(forms), l.validTime, "owed", undefined,
    l.label === "w0" ? { sources: "census" } : {});
  const n = (await l.a.notices.observe()).value.sequence;
  l.r.push(n);
  return n;
};
const frontierOf = async (l: Lane) => (await readErasure(l.store.comp, RULE === "account" ? l.account : undefined)) ?? null;

// ---- 1. Before the removals -----------------------------------------------------------------------------------------
const before: Record<string, unknown> = {};
for (const l of lanes) {
  const r1 = await publish(l, "r1", 2);
  const settle = await attempt(() => l.w.values.runValues(r1).then((p) => p.status));
  const record = await attempt(() => l.w.notices.record(r1).then(() => "recorded"));
  const at = await l.w.noticeArchive.store.head();
  const packets = await attempt(async () => (await l.w.notices.packets(at)).length);
  const deliver = await attempt(() => l.w.notices.deliver(sinkDocs, at));
  const r2 = await publish(l, "r2", 3);
  // A and B: R2's values settled one frame before the removal (a release whose settlement the removal interrupts);
  // w0: R2's values not started (a release whose settlement starts after the removal).
  let frames = 0;
  const r2Started = l.label === "w0" ? undefined : await attempt(() => l.w.values.runValues(r2, async () => {
    if (++frames === 1) throw new Stop("one frame");
  }).then((p) => p.status, (e) => { if (e instanceof Stop) return "one frame stored"; throw e; }));
  before[l.label] = { r1, settle, record, packets, deliver, r2, r2Started, frontier: await frontierOf(l) };
}
print("before-removal", before);

// ---- 2. The removals ------------------------------------------------------------------------------------------------
const removeOne = async (db: string, entity: string, attribute: string, tag: string) => {
  const ids = (await peer.rows(db, { entityIds: [entity] })).filter((r) => r.attribute === attribute).map((r) => r.id);
  assert.equal(ids.length, 1, "one assertion to remove: " + entity + " " + attribute);
  const erased = await peer.erase(db, "act11-remove-" + tag + "-" + RUN, ids.map((id) => ({ id })));
  return { entity, attribute, assertion: ids[0], seq: erased.seq, position: erased.position, t: Number(erased.t) };
};
const removals = [
  await removeOne(w0db, SUBJECTS[0] + "/doc:a", "expiresOn", "w0"),
  await removeOne(heldDb, NOTE, ":person/note", "held"),
];
await sleep(1500); // shred grace 0: the keys go at once; this is only the authority's file write
print("removals", { removals, frontiers: Object.fromEntries(await Promise.all(lanes.map(async (l) => [l.label, await frontierOf(l)]))) });
// What a read of the subject whose value was removed, and of one beside it, answers now (W0: subject 0's document)
{
  const head = await wStore.head();
  print("reads-after-removal", {
    w0Subject0: await attempt(async () => (await worldsAt(wStore, "w0", [SUBJECTS[0]!], { tx: head, validTime: valid }))[0]!.facts.length),
    w0Subject1: await attempt(async () => (await worldsAt(wStore, "w0", [SUBJECTS[1]!], { tx: head, validTime: valid }))[0]!.facts.length),
    w0Subject0AtR1: await attempt(async () => (await worldsAt(wStore, "w0", [SUBJECTS[0]!], { tx: (await wA.notices.event(1, head)).at, validTime: valid }))[0]!.facts.length),
  });
}

// ---- 3. Afterwards: at once (the recorder stopped after its first frame), then after a restart ---------------------
const afterwards = async (l: Lane, label: string) => {
  const at = await l.w.noticeArchive.store.head();
  const r2 = l.r[1]!;
  let frames = 0;
  const stopFirst = label === "at-once" ? async () => { if (++frames === 1) throw new Stop("restart in the middle"); } : undefined;
  return {
    frontier: await frontierOf(l),
    readPackets: await attempt(async () => (await l.w.notices.packets(at)).length),
    deliver: await attempt(async () => l.w.notices.deliver(sinkDocs, await l.w.noticeArchive.store.head())),
    settleR2: await attempt(() => l.w.values.runValues(r2).then((p) => p.status)),
    recordR2: await attempt(() => l.w.notices.record(r2, stopFirst).then(() => "recorded", (e) => {
      if (e instanceof Stop) return "stopped after its first frame";
      throw e;
    })),
  };
};
const after: Record<string, Record<string, Record<string, Outcome | unknown>>> = {};
for (const l of lanes) (after[l.label] ??= {})["at-once"] = await afterwards(l, "at-once");
print("after-at-once", Object.fromEntries(lanes.map((l) => [l.label, after[l.label]!["at-once"]])));
await sleep(2000);
for (const l of lanes) {
  await Promise.all([l.w.values.close(), l.w.noticeArchive.close()]);
  l.w = await writers(l.a);
}
for (const l of lanes) {
  const x = await afterwards(l, "restart");
  // a delivery of what the recorder wrote after the restart, then a second delivery, which must take nothing
  const deliverAfter = await attempt(async () => l.w.notices.deliver(sinkDocs, await l.w.noticeArchive.store.head()));
  const deliverAgain = await attempt(async () => l.w.notices.deliver(sinkDocs, await l.w.noticeArchive.store.head()));
  // R3 (a Publish after the removal) and what follows it: reported; judged in ACT11_R3, not in the way-on verdict.
  const r3 = await attempt(() => publish(l, "r3", 4));
  const third = r3.ok ? {
    settleR3: await attempt(() => l.w.values.runValues(r3.value as number).then((p) => p.status)),
    recordR3: await attempt(() => l.w.notices.record(r3.value as number).then(() => "recorded")),
    deliverR3: await attempt(async () => l.w.notices.deliver(sinkDocs, await l.w.noticeArchive.store.head())),
    deliverR3Again: await attempt(async () => l.w.notices.deliver(sinkDocs, await l.w.noticeArchive.store.head())),
    // R2, displaced by R3: a release refused for its interrupted values is now superseded
    settleR2Again: await attempt(() => l.w.values.runValues(l.r[1]!).then((p) => p.status)),
  } : {};
  after[l.label]!["restart"] = { ...x, deliverAfter, deliverAgain, publishR3: r3, ...third };
}
print("after-restart", Object.fromEntries(lanes.map((l) => [l.label, after[l.label]!["restart"]])));

// ---- 4. Checks ------------------------------------------------------------------------------------------------------
// The notices of a lane against a fold of the line's own evaluations. Generation 0: every event from 1, from empty
// ledgers. A cursor in a later generation (a way on after a removal) names its snapshot event L: every census subject's
// items at L from empty, then the events after L.
type Cursor = { event: number; start: number; batch: number; entries: number; generation?: number; snapshot?: number };
async function exact(l: Lane) {
  const at = await l.w.noticeArchive.store.head();
  const db = l.w.noticeArchive.db;
  const cursor = (await db.get<Cursor>("notice-progress", at)).value;
  const head = await l.store.head();
  const census = l.label === "w0" ? l.roster : Array.from({ length: 9 }, (_, i) => W0.placementId(i));
  const ledgers = new Map<string, W0.ItemState[]>();
  const expected: W0.Delivery[] = [];
  const fold = async (n: number, ids: string[]) => {
    const e = await l.a.notices.event(n, head);
    const work = await l.a.notices.work(e, ids, head);
    ids.forEach((subject, i) => {
      const r = W0.publish({ items: ledgers.get(subject) ?? [], subjects: [], pending: [] },
        [{ subject, release: e.value.nextHash, basis: { tx: BigInt(e.at), validTime: e.value.validTime }, workItems: work[i]! }]);
      expected.push(...r.deliveries);
      if (r.state.items.length || ledgers.has(subject)) ledgers.set(subject, [...r.state.items]);
    });
  };
  const first = cursor.snapshot ?? 1;
  if (cursor.snapshot !== undefined) await fold(cursor.snapshot, census);
  for (let n = cursor.snapshot !== undefined ? first + 1 : 1; n < cursor.event; n++)
    await fold(n, await l.a.noticeSelection(await l.a.notices.event(n, head)));
  const got = (await l.w.notices.packets(at)).flatMap((p) => p.deliveries);
  const stored = await readLedgers(db, census, at);
  const ledgerDiff = census.filter((s) => canonical(stored.get(s)!.items) !== canonical(ledgers.get(s) ?? []));
  const removed = l.removed;
  const carries = (v: unknown) => removed !== undefined && text(v).includes(removed);
  return {
    generation: cursor.generation ?? 0, snapshot: cursor.snapshot ?? null, event: cursor.event, packets: cursor.batch,
    deliveries: got.length, expected: expected.length, same: canonical(got) === canonical(expected), ledgerDiff: ledgerDiff.length,
    removedInDeliveries: got.filter(carries).length, removedInLedgers: census.filter((s) => carries(stored.get(s)!.items)).length,
  };
}
const checks: Record<string, unknown> = {};
for (const l of lanes) checks[l.label] = await attempt(() => exact(l));
// R2's settled values (when settled): no removed value.
for (const l of lanes) {
  const r2 = l.r[1]!;
  (checks as Record<string, unknown>)[l.label + "-r2-values"] = await attempt(async () => {
    const s = await l.w.values.stored(r2);
    return { status: s.frontier.status, rows: s.output.length, removed: l.removed !== undefined && text(s.output).includes(l.removed) };
  });
}
print("checks", checks);

// Every datom asserted after the removals (the gateway's dump, history included): string values, and packed notice values
// opened (deflate, base64), searched for each removed value.
async function dump() {
  const marker = path.join(dumpDir, "dump-done-0");
  fs.writeFileSync(path.join(dumpDir, "dump-request-0"), "1");
  for (let i = 0; i < 600 && !fs.existsSync(marker); i++) await sleep(200);
  assert(fs.existsSync(marker), "the gateway did not dump");
  const opened = (v: string): string[] => {
    const outs = [v];
    try {
      const j = JSON.parse(v);
      if (typeof j === "string" && /^[A-Za-z0-9+/=]{8,}$/.test(j)) outs.push(inflateRawSync(Buffer.from(j, "base64")).toString());
    } catch { /* not a packed value */ }
    return outs;
  };
  const lines = fs.readFileSync(path.join(dumpDir, "dump-0.jsonl"), "utf8").split("\n").filter(Boolean);
  const hits: Record<string, { before: number; after: number; afterAttrs: string[] }> = {};
  const byDb = new Map([[w0db, removals[0]!], [heldDb, removals[1]!]]);
  for (const v of [W0_REMOVED, HELD_REMOVED]) hits[v] = { before: 0, after: 0, afterAttrs: [] };
  for (const line of lines) {
    const d = JSON.parse(line) as { db: string; a: string; v: string; t: number; added: boolean };
    const r = byDb.get(d.db);
    for (const v of [W0_REMOVED, HELD_REMOVED]) {
      if (!opened(d.v).some((x) => x.includes(v))) continue;
      const later = r !== undefined && d.added && d.t > r.t;
      if (later) {
        hits[v]!.after++;
        if (hits[v]!.afterAttrs.length < 8) hits[v]!.afterAttrs.push(d.db.slice(0, 12) + " " + d.a);
      } else hits[v]!.before++;
    }
  }
  return { datoms: lines.length, hits };
}
const dumped = await attempt(dump);
print("dump", dumped);

// ---- Verdicts -------------------------------------------------------------------------------------------------------
const B = after["B"]!;
const fourOf = (x: Record<string, unknown>) => [x.readPackets, x.deliver, x.settleR2, x.recordR2] as Outcome[];
const fault = (before["B"] as { record: Outcome }).record.ok && ["at-once", "restart"].every((k) => fourOf(B[k]!).every(bySequence));
console.log("ACT11_FAULT " + (fault ? "REPRODUCED" : "ABSENT"));
const exactOk = (label: string) => {
  const c = checks[label] as Outcome;
  const v = c.ok ? (c.value as { same: boolean; ledgerDiff: number; removedInDeliveries: number; removedInLedgers: number }) : undefined;
  return !!v && v.same && v.ledgerDiff === 0 && v.removedInDeliveries === 0 && v.removedInLedgers === 0;
};
const allOk = (x: Record<string, unknown>, keys: string[]) => keys.every((k) => (x[k] as Outcome | undefined)?.ok === true);
const four = ["readPackets", "deliver", "settleR2", "recordR2"];
const r3Keys = ["publishR3", "settleR3", "recordR3", "deliverR3", "deliverR3Again"];
const zero = (x: unknown) => (x as Outcome | undefined)?.ok === true && (x as { value: unknown }).value === 0;
const isolation = RULE === "wide" ? "N/A"
  : allOk(B["at-once"]!, four) && allOk(B["restart"]!, [...four, "deliverAfter", ...r3Keys]) && zero(B["restart"]!.deliverAgain) &&
      zero(B["restart"]!.deliverR3Again) && exactOk("B") ? "PASS" : "FAIL";
console.log("ACT11_ISOLATION " + isolation);
// The way on, per lane, after the restart: the packets read, delivered, a second delivery takes nothing, R2's notices
// recorded and exact, R2's values settled, or (values interrupted by a removal that reached the account) refused with
// the typed answer and superseded once R3 displaced it; nothing removed read or written after the removal.
const settled = (x: Record<string, unknown>) => {
  const r = x.settleR2 as Outcome;
  if (r.ok) return r.value === "stored";
  const again = x.settleR2Again as Outcome | undefined;
  return r.error.startsWith("ReleaseSettlementStale") && (again === undefined || (again.ok && again.value === "superseded"));
};
const wayonLane = (l: Lane) => {
  const x = after[l.label]!["restart"]!;
  const values = checks[l.label + "-r2-values"] as Outcome;
  return allOk(x, ["readPackets", "deliver", "recordR2"]) && zero(x.deliverAgain) && settled(x) && exactOk(l.label) &&
    (!values.ok || !(values.value as { removed: boolean }).removed);
};
const wayon = lanes.every(wayonLane) && dumped.ok &&
  Object.values((dumped.value as { hits: Record<string, { after: number }> }).hits).every((h) => h.after === 0);
console.log("ACT11_WAYON " + (wayon ? "PASS" : "FAIL") + " " + lanes.map((l) => l.label + "=" + (wayonLane(l) ? "pass" : "fail")).join(" "));
console.log("ACT11_R3 " + lanes.map((l) => l.label + "=" + (allOk(after[l.label]!["restart"]!, r3Keys) &&
  zero(after[l.label]!["restart"]!.deliverR3Again) ? "ok" : "refused")).join(" "));
peer.close();
// The exit status carries the part (a) verdict: 0 exactly when ACT11_FAULT is ABSENT and ACT11_ISOLATION is not FAIL. Under
// `wide` with part (a) only, the fault remains (the database-wide rule reaches every account; part (b) is the way on), so
// the exit status is 1 there by design; ACT11_WAYON and ACT11_R3 are reported.
process.exit(!fault && isolation !== "FAIL" ? 0 : 1);
