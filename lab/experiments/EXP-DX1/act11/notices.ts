// [DX-ACT11] The Publish line's writers after one removal on request, every option and switch off (NOTICES-AFTER-REMOVAL.md).
// Starts from the sixth review's era9/offseq.ts (exp/DX-ERA5-derived-copies-review-6 64d656ad4) and adds: two held,
// namespaced accounts A and B in ONE database beside the review's W0 account; the settlement of a release published before
// the removal, both interrupted and not started; both removal rules (run.sh's RULE: `wide`, or `account` with
// TX2_REMOVAL_PER_ACCOUNT=1 on the gateway); a restart in the middle (the recorder stopped after its first frame after
// the removal, then every writer opened afresh); the recorded notices checked against a fold of the line's own
// evaluations; every datom written after the removal checked for the removed values (the gateway's dump, packed values
// opened); every release record checked for a protected value; and what the restart cost (frames, requests,
// re-delivered items).
//   Lanes: w0 has ACT11_SUBJECTS subjects (default 20: two settlement frames of 16 and five notice frames of 4 a
//   release); A and B have 20 each, so R2's values are interrupted after their first frame of 16. Releases R1, R2, R3
//   have 2, 3, 4 forms and at most 3 policies (a count frame of 16 held subjects under 4 policies is refused by the
//   archive's own estimate, "Bulk batch exceeds W1 service estimate"; a frame this branch does not change):
//   `w0`, the review's W0 account in its own database, document type and expiry protected (plain); the value removed is
//   OTHER's document expiry (OTHER, outside the roster, in the same database); subject 0 also has an expired
//   document whose protected expiry reaches its notice payloads; OTHER, outside the roster, holds another expiry.
//   `A` and `B`, held namespaced accounts in ONE held database, `:person/note` protected (plain); the value removed is a
//   note under A's names (A's bucket under the per-account rule), read by no release.
//   1. Every lane publishes R1 (owed), settles, records and delivers it; publishes R2 (owed). A and B settle R2's first
//      frame (values interrupted by the removal); w0 leaves R2's values unstarted.
//   2. Two removals on request: OTHER's document expiry (W0 database), A's note (held database).
//   3. Every lane, at once: reads its packets, delivers, settles R2, records R2 stopped after its first frame. Then every
//      writer opened afresh (the restart): the four again, recording to the end; a delivery, a second delivery (takes
//      nothing); R3 published, settled, recorded, delivered twice; R2 settled again.
//   4. Checks: notices against the fold; R2's settled values; the release records; the dump.
// Printed: `ACT11 <step> <json>` lines and the verdicts:
//   ACT11_FAULT REPRODUCED|ABSENT    B refused by ErasureFrontierChanged in all four, at once and after the restart (the
//                                    filed fault: under `account` B is untouched by the removals);
//   ACT11_ISOLATION PASS|FAIL|N/A    `account` only: B's four, the deliveries and R3 succeed, a second delivery takes
//                                    nothing, B's notices exact;
//   ACT11_WAYON PASS|FAIL <lanes>    every lane after the restart: packets read, delivered, a second delivery takes
//                                    nothing, R2 recorded and exact; R2's values stored, or (interrupted) refused with
//                                    ReleaseSettlementStale and superseded once R3 displaced it; no removed value read
//                                    or written after the removal; no protected value in a release record;
//   ACT11_R3 <lanes>                 the Publish after the removal and what follows it (reported);
//   ACT11_RECORDS CLEAN|NOT-CLEAN    every release record owed, no protected value and no other subject value in it
//                                    (a constant of the releases' own definitions set apart); part of ACT11_WAYON;
//   ACT11_COST <lanes>               the restart's frames, requests and re-delivered items, with the census size;
//   ACT11_W0_ROSTER_REMOVAL ...      reported: after everything above, subject 0's document expiry removed; what the
//                                    W0 recorder and a Publish answer, and whether anything written after it holds it.
// Run by act11/run.sh (one container, one heavy token). Exit status 0 exactly when ACT11_FAULT is ABSENT, ACT11_WAYON is
// PASS and ACT11_ISOLATION is not FAIL.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { inflateRawSync } from "node:zlib";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, canonical, sha256, triplexValue } from "../../../bench/lib/w0-world.ts";
import { ErasureChanged, readErasure } from "../../../bench/lib/datomic-erasure.ts";
import { Documents, hash, unpack } from "../notify1/store.ts";
import { openStore, fact, namesOf, value, type HeldSource, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { worldsAt } from "../actv-lazy/decision.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { readLedgers } from "../actv-lazy/join/ledger-parts.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";
import { width } from "../notify1/census.ts";
import { keyFor } from "../scale1/decision/plan.ts";
import { facts as heldFacts, type Account } from "../scale2/population.ts";
import { command } from "../w1/group/workload.ts";

const [out, dumpDir] = process.argv.slice(2) as [string, string];
export const RULE = process.env.ACT11_RULE as "wide" | "account";
const switches = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("TX2_")));
assert(out && dumpDir && (RULE === "wide" || RULE === "account"));
assert(Object.values(switches).every((v) => v === ""), "notices.ts runs with every TX2_ option and switch off");
const RUN = randomUUID().slice(0, 8);
export const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
export const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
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
export const release = (forms: number) =>
  largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${Math.min(forms, 3)},permille=1000`));
export async function protect(db: string, attributes: string[]) {
  await peer.declareProtection(db, attributes, false);
  if (RULE === "account") await peer.request("POST", `/v2/db/${db}/removal-per-account`, {});
  const f = await peer.request<{ protected: boolean; seq: number; perAccount?: boolean }>("GET", `/v2/db/${db}/erasure-frontier?account=probe`);
  assert(f.protected && (RULE === "account") === (f.perAccount === true), "the database's removal rule is not " + RULE);
  return f;
}

export const removeOne = async (db: string, entity: string, attribute: string, tag: string) => {
  const ids = (await peer.rows(db, { entityIds: [entity] })).filter((r) => r.attribute === attribute).map((r) => r.id);
  assert.equal(ids.length, 1, "one assertion to remove: " + entity + " " + attribute);
  const erased = await peer.erase(db, "act11-remove-" + tag + "-" + RUN, ids.map((id) => ({ id })));
  return { entity, attribute, assertion: ids[0], seq: erased.seq, position: erased.position, t: Number(erased.t) };
};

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
if (import.meta.main) {
  // Every request this process sends to the gateway, counted (the restart's cost).
  let requests = 0;
  {
    const original = DatomicClient.prototype.request;
    DatomicClient.prototype.request = function (this: DatomicClient, ...args: Parameters<DatomicClient["request"]>) {
      requests++;
      return original.apply(this, args) as never;
    } as DatomicClient["request"];
  }
  const sink = await openStore(`lazy-act11-sink-${RUN}`);
  const sinkDocs = new Documents(sink.comp, "sink");

  // The W0 lane (the review's): subjects 0 to N-1. The value removed is OTHER's document expiry: OTHER is outside the
  // roster, so the removal moves the database's sequence (every W0 stamp goes stale under either rule: OTHER is outside
  // every account) without changing any roster subject's world. A roster subject's read value cannot be the one: W0 admits
  // a removed value only on `ssn` (schema.ts: an erased marker elsewhere is W0.E_VALUE), and an account's install refuses
  // `ssn` input ("Protected input requires a retention ruling"); the last step (`w0-roster-removal`) shows what a removal
  // of a read value does instead (NOTICES-AFTER-REMOVAL.md section 0). Subject 0 keeps an expired document whose
  // protected expiry reaches its notice payloads.
  const W0_REMOVED = "2019-02-13";
  const W0_EXPIRY = "2023-07-19";
  const wStore = await openStore(`lazy-act11-w0-${RUN}`);
  const w0db = dbOf(wStore);
  print("protect-w0", await protect(w0db, ["docType", "expiresOn"]));
  const N = Number(process.env.ACT11_SUBJECTS ?? 20);
  assert(Number.isSafeInteger(N) && N >= 4 && N <= 2000);
  const SUBJECTS = Array.from({ length: N }, (_, i) => W0.placementId(i)), OTHER = W0.placementId(N + 10);
  const seed = (e: string, a: string, v: string | number) => ({ op: "assert" as const, entityId: e, attribute: a, value: triplexValue(a, v), validFrom: 0 });
  const w0Facts = (s: string, expires?: string) => [
    seed(s, "startDate", "2026-10-01"), seed(s, "bgcStatus", "clear"), seed(s, "weeklyMinutes", 2400), seed(s, "location", "loc:a11"),
    seed(s, "payRateCents", 1660), seed(s, "baselinePayRateCents", 1660),
    ...(expires ? [seed(s, "documents", s + "/doc:a"), seed(s + "/doc:a", "docType", "ead"), seed(s + "/doc:a", "expiresOn", expires)] : []),
  ];
  await wStore.input("act11-seed", { kind: "baseline", at: valid }, [
    // the roster in pages of the census width (64), as the account's install reads it
    ...Array.from({ length: Math.ceil(SUBJECTS.length / width) }, (_, j) =>
      fact(rosterRoot(j), "lazy/members", SUBJECTS.slice(j * width, j * width + width))),
    fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
    seed("loc:a11", "jurisdiction", "jur:a11"), seed("loc:a11", "localMinWageCents", 1700), seed("jur:a11", "stateMinWageCents", 1650),
    ...SUBJECTS.flatMap((s, i) => w0Facts(s, i === 0 ? W0_EXPIRY : i === 3 ? "2031-01-01" : undefined)), ...w0Facts(OTHER, W0_REMOVED),
  ]);
  const wA = new JoinedAccount(wStore);
  await wA.install(SUBJECTS, valid);

  // The held database: accounts A and B (9 subjects each); `:person/note` protected; A's note is the value removed.
  const HELD_REMOVED = "act11-note-" + RUN;
  const heldName = "dx-scale-decision-" + randomUUID() + "-0";
  const created = await peer.create(String(runtimeApi.DatabaseScope.test(heldName)), "lean", true, 35_000);
  const heldDb = created.db;
  print("protect-held", await protect(heldDb, [":person/note"]));
  const HELD_PEOPLE = 20;
  const accounts: Account[] = [20, 21].map((index) => ({ index, key: keyFor(index), kind: "publish" as const, people: HELD_PEOPLE }));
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
  // [DX-ACT11D] Why: reproduce the review's first-next schedule with a real settled protected value and published
  // removal. Rejected: draining the iterator (its final check can fail after an earlier row has already escaped).
  async function settledReadCase(scope: "same-account" | "unscoped") {
    const name = "dx-scale-decision-" + randomUUID() + "-0";
    const { db } = await peer.create(String(runtimeApi.DatabaseScope.test(name)), "lean", true, 35_000);
    const attribute = ":file/expiresOn", expiry = "2023-07-21";
    const initial = await protect(db, [attribute]);
    const acct: Account = { index: 22, key: keyFor(22), kind: "publish", people: 2 };
    const prefix = `acct/${acct.key}/`;
    const first = heldFacts(acct, 0);
    const file = first.find((r) => r.a === attribute)!;
    file.v = { type: "string", value: expiry };
    await peer.transact(db, { ...command("act11/stream/seed", [...first, ...heldFacts(acct, 1)] as never, [], false), groupAccount: acct.key } as never);
    const entity = scope === "same-account" ? file.e : "act11-unscoped-expiry";
    if (scope === "unscoped") {
      // The held world's inputs are namespaced. Store the same expiry separately to advance the unscoped frontier.
      await peer.transact(db, command("act11/stream/unscoped", [{ ...file, e: entity }] as never, [], false));
    }
    const pin = await peer.begin(db);
    await peer.release(db, pin.handle);
    const store = await openStore(name, "act2-deep", "write", {
      account: acct.key, prefix, people: acct.people, cut: pin.position, namespace: true,
      seal: sha256(canonical(["act11-stream", RUN, scope])), verifyThrough: async () => {}, committed: () => {},
    });
    const account = new JoinedAccount(store);
    await account.installHeld(valid);
    await account.publish("act11-stream-publish", release(2), valid, "owed");
    const sequence = (await account.notices.observe()).value.sequence;
    assert.equal((await account.receipt(sequence)).marker.storage, "owed");
    const archive = await Archive.open(account, new BulkQueue(1), "values", "bytes");
    assert.equal((await archive.runValues(sequence)).status, "stored");
    const recorded = new RecordedNotices(await Archive.open(account, new BulkQueue(1), "notices"));
    const { at: packetAt } = await recorded.record(sequence);
    const packets = await recorded.packets(packetAt);
    assert(text(packets).includes(expiry), "the recorded packets must contain the protected expiry");
    const inFlight = archive.storedStream(sequence);
    const firstRow = await inFlight.next();
    assert(!firstRow.done && text(firstRow.value.changes).includes(expiry), "the first settled change must contain the protected expiry");

    const removal = await removeOne(db, entity, attribute, scope);
    const frontier = await peer.request<{ seq: number; accountSeq?: number; unscopedSeq?: number }>(
      "GET", `/v2/db/${db}/erasure-frontier?account=${encodeURIComponent(acct.key)}`,
    );
    assert(removal.seq > initial.seq);
    assert.equal(frontier.seq, removal.seq);
    if (RULE === "account") assert.equal(scope === "same-account" ? frontier.accountSeq : frontier.unscopedSeq, removal.seq);

    let pageReads = 0, packetReads = 0;
    const pages = archive.db.rows.bind(archive.db), packetRows = recorded.archive.db.rows.bind(recorded.archive.db);
    archive.db.rows = (keys, at) => {
      if (keys.some((key) => key.startsWith("answer:"))) pageReads++;
      return pages(keys, at);
    };
    recorded.archive.db.rows = (keys, at) => {
      if (keys.some((key) => key.startsWith("recorded-notices:"))) packetReads++;
      return packetRows(keys, at);
    };
    const classify = async (read: () => Promise<unknown>) => {
      try {
        const result = await read();
        return { result: "returned", containsExpiry: text(result)?.includes(expiry) ?? false };
      } catch (err) {
        if (!(err instanceof ErasureChanged)) throw err;
        return { result: err.name };
      }
    };
    const stream = archive.storedStream(sequence);
    const firstAfter = await classify(() => stream.next());
    const nextInFlight = await classify(() => inFlight.next());
    await stream.return();
    await inFlight.return();
    const materialized = await classify(() => archive.stored(sequence));
    const oldPackets = await classify(() => recorded.packets(packetAt));
    const refused = (x: { result: string }) => x.result === "ErasureFrontierChanged";
    const pass = [firstAfter, nextInFlight, materialized, oldPackets].every(refused) && pageReads === 0 && packetReads === 0;
    console.log(`ACT11_SETTLED_READ ${RULE} ${scope} ${pass ? "PASS" : "FAIL"} ${text({ firstAfter, nextInFlight, materialized, oldPackets, pageReads, packetReads, sequence, removal, frontier })}`);
    return pass;
  }

  const settledReadCases = [await settledReadCase("same-account")];
  if (RULE === "account") settledReadCases.push(await settledReadCase("unscoped"));

  async function laterBatchCase() {
    const name = "dx-scale-decision-" + randomUUID() + "-0";
    const { db } = await peer.create(String(runtimeApi.DatabaseScope.test(name)), "lean", true, 35_000);
    const attribute = ":file/expiresOn", expiry = "2023-07-21";
    const initial = await protect(db, [attribute]);
    const acct: Account = { index: 22, key: keyFor(22), kind: "publish", people: 2 };
    const first = heldFacts(acct, 0);
    const file = first.find((r) => r.a === attribute)!;
    file.v = { type: "string", value: expiry };
    await peer.transact(db, { ...command("act11/later-batch/seed", [...first, ...heldFacts(acct, 1)] as never, [], false), groupAccount: acct.key } as never);
    const pin = await peer.begin(db);
    await peer.release(db, pin.handle);
    const store = await openStore(name, "act2-deep", "write", {
      account: acct.key, prefix: `acct/${acct.key}/`, people: acct.people, cut: pin.position, namespace: true,
      seal: sha256(canonical(["act11-later-batch", RUN])), verifyThrough: async () => {}, committed: () => {},
    });
    const account = new JoinedAccount(store);
    await account.installHeld(valid);
    const document = largeRelease(W0.R1.doc, parseShape("forms=2048,policies=2048,permille=1000,fields=1"));
    await account.publish("act11-later-batch-publish", document, valid, "owed");
    const sequence = (await account.notices.observe()).value.sequence;
    assert.equal((await account.receipt(sequence)).marker.storage, "owed");
    const archive = await Archive.open(account, new BulkQueue(1), "values", "bytes");
    const progress = await archive.runValues(sequence);
    assert.equal(progress.status, "stored");
    const batchSize = 32;
    assert(progress.frame! > batchSize, `later batch needs more than ${batchSize} frames, got ${progress.frame} for ${acct.people} subjects`);

    const pageLoads: string[][] = [];
    const rows = archive.db.rows.bind(archive.db);
    archive.db.rows = (keys, at) => {
      if (keys.some((key) => key.startsWith(`answer:${sequence}:f`))) pageLoads.push([...keys]);
      return rows(keys, at);
    };
    // [DX-ORD4] Why: split the second subject across batches so the next call after the first yield needs more pages.
    // Rejected: adding more subjects with small rows (the in-batch check would stop either build on that next call).
    const control = archive.storedStream(sequence);
    const controlFirst = await control.next();
    assert(!controlFirst.done && pageLoads.length === 1);
    assert.equal(pageLoads[0]?.length, batchSize);
    const controlSecond = await control.next();
    assert(!controlSecond.done && controlSecond.value.subject !== controlFirst.value.subject);
    assert.equal(pageLoads.length, 2);
    assert.equal(pageLoads[1]?.[0], `answer:${sequence}:f${batchSize + 1}`);
    await control.return();
    pageLoads.length = 0;

    const stream = archive.storedStream(sequence);
    const firstRow = await stream.next();
    assert(!firstRow.done && text(firstRow.value.changes).includes(expiry));
    assert.deepEqual(firstRow.value, controlFirst.value);
    assert.equal(pageLoads.length, 1);
    assert.equal(pageLoads[0]?.length, batchSize);
    const removal = await removeOne(db, file.e, attribute, "later-batch");
    const frontier = await peer.request<{ seq: number; accountSeq?: number }>(
      "GET", `/v2/db/${db}/erasure-frontier?account=${encodeURIComponent(acct.key)}`,
    );
    assert.equal(removal.seq, frontier.seq);
    assert(removal.seq > initial.seq);
    if (RULE === "account") assert.equal(frontier.accountSeq, removal.seq);

    let result = "returned";
    try {
      await stream.next();
    } catch (e) {
      if (!(e instanceof ErasureChanged)) throw e;
      result = e.name;
    } finally {
      await stream.return();
    }
    const after = pageLoads.slice(1);
    const pass = result === "ErasureFrontierChanged" && after.length === 0;
    console.log(`ACT11_LATER_BATCH ${RULE} ${pass ? "PASS" : "FAIL"} ${text({ result, pageLoadsAfterMove: after.length, firstLoadAfterMove: after[0]?.[0], frames: progress.frame, sequence, removalSeq: removal.seq })}`);
    return pass;
  }

  const laterBatch = await laterBatchCase();

  const removals = [
    await removeOne(w0db, OTHER + "/doc:a", "expiresOn", "w0"),
    await removeOne(heldDb, NOTE, ":person/note", "held"),
  ];
  await sleep(1500); // shred grace 0: the keys go at once; this is only the authority's file write
  print("removals", { removals, frontiers: Object.fromEntries(await Promise.all(lanes.map(async (l) => [l.label, await frontierOf(l)]))) });
  // What a read of roster subjects answers now (the W0 removal was OTHER's, outside the roster)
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
    const frontier = await frontierOf(l);
    const readPackets = await attempt(async () => (await l.w.notices.packets(at)).length);
    const deliver = await attempt(async () => l.w.notices.deliver(sinkDocs, await l.w.noticeArchive.store.head()));
    const settleR2 = await attempt(() => l.w.values.runValues(r2).then((p) => p.status));
    const [q0, f0] = [requests, l.w.noticeArchive.admitted.frames];
    const recordR2 = await attempt(() => l.w.notices.record(r2, stopFirst).then(() => "recorded", (e) => {
      if (e instanceof Stop) return "stopped after its first frame";
      throw e;
    }));
    return { frontier, readPackets, deliver, settleR2, recordR2,
      recordCost: { requests: requests - q0, frames: l.w.noticeArchive.admitted.frames - f0 } };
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
  // The notices of a lane against a fold of the line's own evaluations. A stream that never restarted: every event from 1,
  // from empty ledgers. A restarted stream (the way on after a removal) names its snapshot event L (`since`): every census
  // subject's items at L from empty, then the events after L.
  type Cursor = { event: number; start: number; batch: number; entries: number; restart?: number; since?: number };
  async function exact(l: Lane) {
    const at = await l.w.noticeArchive.store.head();
    const db = l.w.noticeArchive.db;
    const cursor = (await db.get<Cursor>("notice-progress", at)).value;
    const head = await l.store.head();
    const census = l.label === "w0" ? l.roster : Array.from({ length: HELD_PEOPLE }, (_, i) => W0.placementId(i));
    const ledgers = new Map<string, W0.ItemState[]>();
    const expected: W0.Delivery[] = [];
    const fold = async (n: number, all: string[]) => {
      const e = await l.a.notices.event(n, head);
      // the line reads at most one census page (64 subjects) of worlds at a time
      for (let lo = 0; lo < all.length; lo += width) await foldPage(e, all.slice(lo, lo + width));
    };
    const foldPage = async (e: Awaited<ReturnType<typeof l.a.notices.event>>, ids: string[]) => {
      const work = await l.a.notices.work(e, ids, head);
      ids.forEach((subject, i) => {
        const r = W0.publish({ items: ledgers.get(subject) ?? [], subjects: [], pending: [] },
          [{ subject, release: e.value.nextHash, basis: { tx: BigInt(e.at), validTime: e.value.validTime }, workItems: work[i]! }]);
        expected.push(...r.deliveries);
        if (r.state.items.length || ledgers.has(subject)) ledgers.set(subject, [...r.state.items]);
      });
    };
    const first = cursor.since ?? 1;
    if (cursor.since !== undefined) await fold(cursor.since, census);
    for (let n = cursor.since !== undefined ? first + 1 : 1; n < cursor.event; n++)
      await fold(n, await l.a.noticeSelection(await l.a.notices.event(n, head)));
    const got = (await l.w.notices.packets(at)).flatMap((p) => p.deliveries);
    const stored = await readLedgers(db, census, at);
    const ledgerDiff = census.filter((s) => canonical(stored.get(s)!.items) !== canonical(ledgers.get(s) ?? []));
    const removed = l.removed;
    const carries = (v: unknown) => removed !== undefined && text(v).includes(removed);
    return {
      restart: cursor.restart ?? null, since: cursor.since ?? null, event: cursor.event, packets: cursor.batch,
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
  // dump(n, values, byDb): the gateway's n-th dump; a value counts as written after the removal when its datom was asserted
  // after the removal byDb names for that datom's database.
  async function dump(n = 0, values = [W0_REMOVED, HELD_REMOVED],
    byDb = new Map<string, { t: number }>([[w0db, removals[0]!], [heldDb, removals[1]!]])) {
    const marker = path.join(dumpDir, "dump-done-" + n);
    fs.writeFileSync(path.join(dumpDir, "dump-request-" + n), "1");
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
    const lines = fs.readFileSync(path.join(dumpDir, "dump-" + n + ".jsonl"), "utf8").split("\n").filter(Boolean);
    const hits: Record<string, { before: number; after: number; afterAttrs: string[] }> = {};
    for (const v of values) hits[v] = { before: 0, after: 0, afterAttrs: [] };
    for (const line of lines) {
      const d = JSON.parse(line) as { db: string; a: string; v: string; t: number; added: boolean };
      const r = byDb.get(d.db);
      for (const v of values) {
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
  const dumped = await attempt(() => dump());
  print("dump", dumped);

  // Every release record of every lane (each owed): its fields, and whether any protected value, removed or not, or any
  // other string value of the lane's subjects appears in it as a value (the Publish's census shape, a release whose
  // subjects have an expired document, and the releases published after the removal).
  const protectedValues: Record<string, string[]> = { w0: [W0_REMOVED, W0_EXPIRY, "2031-01-01"], A: [HELD_REMOVED], B: [] };
  const subjectStrings = (l: Lane) => new Set(l.label === "w0"
    ? ["2026-10-01", "clear", "loc:a11", "jur:a11", "ead", W0_REMOVED, W0_EXPIRY, "2031-01-01"]
    : Array.from({ length: HELD_PEOPLE }, (_, i) => heldFacts(accounts[l.label === "A" ? 0 : 1]!, i)).flat()
        .filter((f: any) => f.v?.type === "string").map((f: any) => String(f.v.value)));
  const leaves = (v: unknown, out: string[] = []): string[] => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) for (const x of v) leaves(x, out);
    else if (v && typeof v === "object") for (const x of Object.values(v)) leaves(x, out);
    return out;
  };
  // A string that is also a constant of the releases' own definitions (a document type such as "ead") is the release's,
  // not a subject's: it is set apart (`definitionStrings`), and every other subject string found is a subject value.
  const definitionStrings = new Set([2, 3, 4].flatMap((forms) => leaves(release(forms))));
  const records: Record<string, unknown> = {};
  for (const l of lanes) {
    const rows = await l.store.rows([namesOf(l.store).RELEASE], await l.store.head());
    const markers = rows.map((r) => value(r) as Record<string, unknown>);
    const strings = subjectStrings(l);
    records[l.label] = {
      // the shapes: w0's releases select by census and read subject 0's expired document; A's and B's read the held
      // account's own source (no census option); the derived copies line's kept sets do not exist with every option off
      shape: l.label === "w0" ? "census, expired documents" : "held, native source",
      releases: markers.map((m) => ({ seq: m.seq, storage: m.storage, keys: Object.keys(m).sort(),
        protectedValues: protectedValues[l.label]!.filter((p) => text(m).includes(p)),
        subjectValues: [...new Set(leaves(m).filter((x) => strings.has(x) && !definitionStrings.has(x)))],
        definitionConstants: [...new Set(leaves(m).filter((x) => strings.has(x) && definitionStrings.has(x)))] })),
    };
  }
  print("release-records", records);
  // Condition 5: every release record owed, and none holds a protected value or any other subject value.
  const recordsClean = Object.values(records).every((r: any) => r.releases.length > 0 && r.releases.every((m: any) =>
    m.storage === "owed" && m.protectedValues.length === 0 && m.subjectValues.length === 0));
  console.log("ACT11_RECORDS " + (recordsClean ? "CLEAN" : "NOT-CLEAN") + " " + lanes.map((l) =>
    l.label + "=" + (records[l.label] as any).releases.length + " records").join(" "));

  // What the restart cost per lane: the recorder's requests and frames while it restarted and recorded R2 (at once, then
  // after the restart), and the deliveries its snapshot sent again.
  const cost: Record<string, unknown> = {};
  for (const l of lanes) {
    const c = [after[l.label]!["at-once"]!, after[l.label]!["restart"]!].map((x: any) => x.recordCost ?? { requests: 0, frames: 0 });
    const packets = await l.w.notices.packets(await l.w.noticeArchive.store.head()).catch(() => [] as any[]);
    cost[l.label] = { census: l.label === "w0" ? N : HELD_PEOPLE, requests: c[0].requests + c[1].requests, frames: c[0].frames + c[1].frames,
      snapshotPackets: packets.filter((p: any) => p.snapshot).length,
      redelivered: packets.filter((p: any) => p.snapshot).reduce((n: number, p: any) => n + p.deliveries.length, 0),
      stream: packets[0]?.restart ?? null };
  }
  print("cost", cost);

  // ---- The W0 roster removal (reported, not judged) ---------------------------------------------------------------------
  // A removal of a value a roster subject's rules read: subject 0's document expiry, which reached its notice payloads.
  // With every option off W0 evaluates no removed value outside `ssn` (W0.E_VALUE), so the restarted stream's snapshot
  // cannot evaluate subject 0. Printed: what the recorder answers, and whether any datom asserted after this removal holds
  // the value (the gateway's second dump).
  {
    const w = lanes[0]!;
    const rosterRemoval = await attempt(() => removeOne(w0db, SUBJECTS[0]! + "/doc:a", "expiresOn", "w0-roster"));
    const recordAfter = await attempt(() => w.w.notices.record(w.r.at(-1)!).then(() => "recorded"));
    const recordAgain = await attempt(() => w.w.notices.record(w.r.at(-1)!).then(() => "recorded"));
    const publishAfter = await attempt(() => publish(w, "r4", 2));
    const dump1 = rosterRemoval.ok ? await attempt(() => dump(1, [W0_EXPIRY], new Map([[w0db, rosterRemoval.value as { t: number }]])))
      : { ok: false, error: "no removal" };
    print("w0-roster-removal", { rosterRemoval, recordAfter, recordAgain, publishAfter, dump1 });
    const brief = (o: Outcome) => (o.ok ? "ok" : o.error.split(" <- ")[0]!.slice(0, 120));
    console.log("ACT11_W0_ROSTER_REMOVAL record=" + brief(recordAfter) + " again=" + brief(recordAgain) + " publish=" +
      brief(publishAfter) + " writtenAfter=" + (dump1.ok ? (dump1.value as any).hits[W0_EXPIRY].after : "dump failed"));
  }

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
    : allOk(B["at-once"]!, four) && allOk(B["restart"]!, [...four, ...r3Keys]) && zero(B["restart"]!.deliverAgain) &&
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
    return allOk(x, ["readPackets", "deliver", "recordR2", "deliverAfter"]) && zero(x.deliverAgain) && settled(x) && exactOk(l.label) &&
      (!values.ok || !(values.value as { removed: boolean }).removed);
  };
  const wayon = lanes.every(wayonLane) && recordsClean && dumped.ok &&
    Object.values((dumped.value as { hits: Record<string, { after: number }> }).hits).every((h) => h.after === 0);
  console.log("ACT11_WAYON " + (wayon ? "PASS" : "FAIL") + " " + lanes.map((l) => l.label + "=" + (wayonLane(l) ? "pass" : "fail")).join(" "));
  console.log("ACT11_R3 " + lanes.map((l) => l.label + "=" + (allOk(after[l.label]!["restart"]!, r3Keys) &&
    zero(after[l.label]!["restart"]!.deliverR3Again) ? "ok" : "refused")).join(" "));
  console.log("ACT11_COST " + text(cost));
  peer.close();
  // The exit status carries the verdict: 0 exactly when the fault is absent, every lane goes on (ACT11_WAYON PASS) and,
  // under `account`, B is untouched (ACT11_ISOLATION PASS). On the base it is 1, by design.
  process.exit(!fault && wayon && isolation !== "FAIL" && settledReadCases.every(Boolean) && laterBatch ? 0 : 1);
}
