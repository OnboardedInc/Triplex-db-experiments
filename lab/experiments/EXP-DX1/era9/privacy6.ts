// [DX-ERA5, sixth review, question 1 (A1)] The fourth review's era5/privacy.ts with the notice archive: under
// TX2_DERIVED_SEAL the archive is on for every account (DX-ERA9 F1), so retired items become clear rows. On a stack
// (era9/stack-privacy6.sh): a transactor, PostgreSQL, a write gateway W and a read gateway R, every option of the
// derived line on. One held, namespaced deep account (SCALE1's generator, DEEP_PEOPLE of its subjects (default 2), document expiry
// dates protected and sealed, the setting declared everywhere). Releases through W: R1 of F owed forms, R2 of F2 < F
// (items retire into archive rows), each settled and recorded. A consumer reads every packet of R1 (opened) before the
// removal; R2's packets stay unread. R is warmed (every route of every database read, every sealed record opened).
// Then subject 0's document dates are removed on request through W; at once (R, then W), after 3 s, and after R3 (F
// forms again, settled and recorded: subject 0 restarts in a new generation): every route of the three databases read
// on both gateways at the head, with history, and pinned before the removal (with and without history); every sealed
// record found opened on both gateways for its header's place. Counted: each needle (the removed dates, as text, and
// the end of day derived from them) per gateway, route and pin; each record of subject 0 that still opens; each record
// of another subject that does not; every archive row found (any JSON object with "retired":true, packed or not) and
// whether its keys are exactly {id, retired, seq, subject[, generation]}; and the consumer: of the packets after R1, the
// deliveries of subject 0 that open as removed (not applied), those that open (their generation and sequence), and how
// many of those name an item the consumer already had from R1 (delivered again), and whether packets come in order.
// ARCHIVE_FORMS=F,F2 (default 200,20). Exit 0 exactly when every check holds (A1_VERDICT OK).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, canonical, sha256 } from "../../../bench/lib/w0-world.ts";
import { derivedSealOn, isRemoved, open } from "../../../bench/lib/derived-seal.ts";
import { person, keyFor } from "../scale1/decision/plan.ts";
import { command } from "../w1/group/workload.ts";
import { openStore } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue, frameCounters } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { ledgerMode, readLedgers, sealedPartsMax } from "../actv-lazy/join/ledger-parts.ts";

const [out] = process.argv.slice(2);
assert(out && derivedSealOn() && ledgerMode() === "parts" && process.env.DATOMIC_READ_URL, "privacy.ts: option on, ledgers in parts, DATOMIC_READ_URL");
const RUN = randomUUID().slice(0, 8);
// two subjects by default: SCALE1 gives every account the same dates, and its third subject holds subject 0's
const PEOPLE = Number(process.env.DEEP_PEOPLE ?? 2);
const [F, F2] = (process.env.ARCHIVE_FORMS ?? "200,20").split(",").map(Number) as [number, number];
assert(F2 < F);
const W = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const R = new DatomicClient(process.env.DATOMIC_READ_URL!, 600_000);
const gateways = { R, W } as const;
const log = (kind: string, data: object = {}) => {
  const line = JSON.stringify({ kind, at: new Date().toISOString(), ...data }, (_, x) => (typeof x === "bigint" ? x.toString() : x));
  console.log(line.slice(0, 4000));
  fs.appendFileSync(path.join(out, "privacy.jsonl"), line + "\n");
};
const dbOf = (scope: string) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(scope))).toString("base64url");
const short = (e: unknown) => String((e as Error).message ?? e).replace(/\s+/g, " ").slice(0, 300);
const validTime = W0.POPULATION_VALID_TIME;
const wireRe = /tdx[12]\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const headerOf = (w: string) => JSON.parse(Buffer.from(w.split(".")[1]!, "base64url").toString()) as { d: string; p?: string; k: string[] };
const subjectOf = (place: string | undefined) => (place ? place.slice(place.lastIndexOf("|") + 1) : "");

// candidates: accounts whose subject 0 owes forms (a start date) and holds protected document dates that no other
// subject of the account holds (so a needle found is subject 0's)
const datesOf = (i: number, j: number) => person(i, j).filter((f) => f.a === ":file/expiresOn").map((f) => String((f.v as { value?: unknown } | null)?.value ?? f.v).slice(0, 10));
const a = Array.from({ length: 400 }, (_, i) => i).find((i) =>
  person(i, 0).some((f) => f.a === ":person/custom-start") && datesOf(i, 0).length > 0 &&
  datesOf(i, 0).every((d) => Array.from({ length: PEOPLE - 1 }, (_, j) => datesOf(i, j + 1)).flat().every((k) => k !== d)))!;
assert(a !== undefined, "no account whose subject 0 holds dates of its own");
const key = keyFor(a);
const name = "dx-scale-decision-" + randomUUID() + "-0";
const created = await W.create(String(runtimeApi.DatabaseScope.test(name)), "lean", true, 35_000);
const src = created.db;
await W.declareProtection(src, [":file/expiresOn"], true);
// PRIVACY_MOVE=1 (stack-privacy.sh PRIVACY_COMMIT=1): the source database moved per account; with the commit boundary
// allowed on the gateways its removals then take effect at their commit
const moved = process.env.PRIVACY_MOVE === "1" ? await W.request("POST", `/v2/db/${src}/removal-per-account`, {}) : null;
for (let i = 0; i < PEOPLE; i++)
  await W.transact(src, { ...command("privacy/load/" + RUN + "/" + i, person(a, i) as never, [], false), groupAccount: key } as never);
await W.request("POST", `/v2/db/${src}/request-index`, { waitMs: 600_000 });
await W.request("POST", `/v2/db/${src}/derived-seal-required`, {});
const begin = await W.begin(src);
await W.release(src, begin.handle);
const store = await openStore(name, "act2-deep", "write", { account: key, prefix: "acct/" + key + "/", people: PEOPLE, cut: begin.position,
  seal: sha256(canonical(["privacy", RUN, key, F])), namespace: true, verifyThrough: async () => {}, committed: () => {} } as never);
const joined = new JoinedAccount(store);
await joined.installHeld(validTime);
const values = await Archive.open(joined, new BulkQueue(1));
const noticeArchive = await Archive.open(joined, new BulkQueue(1), "notices");
for (const s of [values.store, noticeArchive.store]) await W.request("POST", `/v2/db/${dbOf(s.scope)}/derived-seal-required`, {});
const recorded = new RecordedNotices(noticeArchive);
const stepRelease = async (tag: string, forms: number) => {
  await joined.publish("privacy6-" + tag + ":" + RUN, largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`)), validTime, "owed");
  const seq = (await joined.notices.observe()).value.sequence;
  const settlement = await values.runValues(seq).then((p: any) => p.status, (e: unknown) => "FAILED: " + short(e));
  const recorder = await recorded.record(seq).then(() => "recorded", (e: unknown) => "FAILED: " + short(e));
  // each subject's ledger parts, named stop and generation after this release (F1: at most the cap, no stop)
  const at = await noticeArchive.store.head();
  const subjects = Array.from({ length: PEOPLE }, (_, i) => W0.placementId(i));
  const led = await readLedgers(noticeArchive.db, subjects, at);
  const docs = await noticeArchive.db.rows<unknown>(subjects.flatMap((s) => ["recorded-stopped:" + s, "recorded-generation:" + s]), at);
  const ledgers = Object.fromEntries(subjects.map((s) => [s, { parts: led.get(s)?.parts.length ?? 0,
    stopped: docs.get("recorded-stopped:" + s)?.value ?? null, generation: docs.get("recorded-generation:" + s)?.value ?? 0 }]));
  // the largest notice frame the writer wrote so far, by its own estimate (DX_ACT7_FRAME_COUNTERS=1)
  const notice = frameCounters.filter((c) => c.kind === "notice" && c.estimate);
  const top = notice.reduce((m, c) => (c.estimate!.us > (m?.estimate!.us ?? -1) ? c : m), undefined as (typeof notice)[number] | undefined);
  const frames = { notice: notice.length, maxUs: top?.estimate?.us ?? null, maxOps: top?.estimate?.ops ?? null, maxRows: top?.rows ?? null,
    maxRequestBytes: top?.requestBytes ?? null, maxDatoms: top?.datoms ?? null, atLeast7900: notice.filter((c) => c.estimate!.us >= 7900).length,
    over8000: notice.filter((c) => c.estimate!.us > 8000).length };
  log("release", { tag, forms, seq, settlement, recorder, cap: sealedPartsMax(), ledgers, frames });
  return { tag, seq, settlement, recorder, ledgers };
};
const r1 = await stepRelease("r1", F);
// the consumer reads every packet of R1, opened (subject 0's deliveries before the removal)
const s0 = W0.placementId(0);
const packets1 = await recorded.openedPackets(await noticeArchive.store.head());
const lastBatch1 = Math.max(0, ...packets1.map((p: any) => Number(p.batch)));
const had = new Set<string>();
for (const p of packets1) for (const d of p.deliveries as any[]) if (d.subject === s0 && d.id) had.add(d.id);
const r2 = await stepRelease("r2", F2);
const settlement = [r1.settlement, r2.settlement].join(","), recorder = [r1.recorder, r2.recorder].join(",");
const named = { source: src, settlement: dbOf(values.store.scope), notices: dbOf(noticeArchive.store.scope) } as const;
// the held deep layout keeps the archives in the source database: scan each database once
const dbs: Record<string, string> = {};
for (const [label, db] of Object.entries(named)) if (!Object.values(dbs).includes(db)) dbs[label] = db;
// a deep fact's value is {type, value}
const valueOf = (v: unknown) => String((v as { value?: unknown } | null)?.value ?? v);
const removedDates = [...new Set(person(a, 0).filter((f) => f.a === ":file/expiresOn").map((f) => valueOf(f.v)))];
const keptDates = [...new Set(Array.from({ length: PEOPLE - 1 }, (_, i) => person(a, i + 1)).flat().filter((f) => f.a === ":file/expiresOn").map((f) => valueOf(f.v)))];
const dayAfter = (d: string) => { const t = new Date(d.slice(0, 10) + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10) + "T00:00:00"; };
const needles: Record<string, string> = {};
for (const d of removedDates) { needles["date:" + d] = d.slice(0, 10); needles["end-of-day:" + d] = dayAfter(d); }
log("setup", { moved, databases: Object.keys(dbs), account: key, people: PEOPLE, forms: F, settlement, recorder, dbs, removedDates, keptDates: keptDates.length, needles });
assert(removedDates.every((d) => !keptDates.some((k) => k.slice(0, 10) === d.slice(0, 10))), "a kept subject holds the same date: choose another account");

// ---- one scan: every route of every database on one gateway at the given pins; every sealed record found opened ------
const sample: Record<string, unknown> = {};
async function scan(g: keyof typeof gateways, before: Record<string, number>) {
  const c = gateways[g];
  const texts: [string, string][] = [];
  const add = (where: string, v: unknown) => texts.push([where, typeof v === "string" ? v : JSON.stringify(v)]);
  const refused: Record<string, string> = {};
  const tryAdd = async (where: string, f: () => Promise<unknown>) => { try { add(where, await f()); } catch (e) { refused[where] = short(e).slice(0, 120); } };
  for (const [label, db] of Object.entries(dbs)) {
    const page = await c.request<{ transactions: [string, number, string[]][] }>("POST", `/v2/db/${db}/transactions`, { after: 0, limit: 1000 }).catch((e) => (refused[`transactions:${label}`] = short(e), { transactions: [] }));
    add(`transactions:${label}`, page);
    const entities = new Set<string>();
    // every entity a transaction names: the changed-entity rows, and any cell that is a derived document's or a
    // subject's entity ID (the held deep layout keeps the archives' documents in the source database)
    const take = (x: unknown) => { if (typeof x === "string" && (x.startsWith("notice:v1:") || x.startsWith("acct/"))) entities.add(x); };
    for (const [txId, , rows] of page.transactions) {
      for (const t of rows) {
        let cells: unknown[] = [];
        try { cells = JSON.parse(t.slice(t.indexOf("["))) as unknown[]; } catch { continue; }
        if (cells[3] === ":_tx/changed-entity" && typeof cells[5] === "string") entities.add(cells[5]);
        for (const x of cells) take(x);
      }
      await tryAdd(`journal:${label}`, () => c.request("POST", `/v2/db/${db}/journal`, { txId }));
    }
    sample[`${g}:${label}`] = { transactions: page.transactions.length, entities: entities.size,
      firstRow: String(page.transactions.at(-1)?.[2]?.[0] ?? "").slice(0, 300) };
    const list = [...entities];
    for (let i = 0; i < list.length; i += 100) {
      const chunk = list.slice(i, i + 100);
      await tryAdd(`rows-head:${label}`, () => c.rows(db, { entityIds: chunk }));
      await tryAdd(`rows-history:${label}`, () => c.rows(db, { entityIds: chunk, history: true }));
      await tryAdd(`rows-pinned-before-removal:${label}`, () => c.rows(db, { entityIds: chunk, basis: { recordedPosition: before[label]! } } as never));
      await tryAdd(`rows-pinned-before-removal-history:${label}`, () => c.rows(db, { entityIds: chunk, history: true, basis: { recordedPosition: before[label]! } } as never));
    }
  }
  // a document written packed (notify1/store.ts `pack`: base64 of deflated canonical JSON) is read inflated, two levels
  const inflateAll = (list: [string, string][]) => {
    const more: [string, string][] = [];
    for (const [where, t] of list)
      for (const m of t.matchAll(/([A-Za-z0-9+\/]{24,}={0,2})/g)) {
        try {
          const x = inflateRawSync(Buffer.from(m[1]!, "base64")).toString();
          if (x.startsWith("{") || x.startsWith("[") || x.startsWith('"')) more.push([where + "+inflated", x]);
        } catch { /* not a packed value */ }
      }
    return more;
  };
  const inflated = inflateAll(texts);
  texts.push(...inflated, ...inflateAll(inflated));
  // [sixth review] every archive row found: a JSON object holding "retired":true, its keys exactly the row's
  const rows = { found: 0, bad: [] as string[], generations: {} as Record<string, number> };
  const seenRows = new Set<string>();
  for (const [, t] of texts)
    for (const m of t.matchAll(/\{[^{}]*\\?"retired\\?":true[^{}]*\}/g)) {
      const raw = m[0]!.replace(/\\"/g, '"');
      if (seenRows.has(raw)) continue;
      seenRows.add(raw);
      let o: Record<string, unknown>;
      try { o = JSON.parse(raw); } catch { rows.bad.push("unparsed: " + raw.slice(0, 120)); continue; }
      rows.found++;
      const keys = Object.keys(o).sort().join(",");
      if (!["id,retired,seq,subject", "generation,id,retired,seq,subject"].includes(keys) || typeof o.subject !== "string" ||
          !/^wi:[0-9a-f]{64}$/.test(String(o.id)) || !Number.isSafeInteger(Number(o.seq)))
        rows.bad.push(raw.slice(0, 160));
      const g = String(o.generation ?? 0);
      rows.generations[g] = (rows.generations[g] ?? 0) + 1;
    }
  // needles in clear, per route
  const clear: Record<string, Record<string, number>> = {};
  for (const [n, needle] of Object.entries(needles))
    for (const [where, t] of texts) if (t.includes(needle)) ((clear[n] ??= {})[where] = (clear[n]![where] ?? 0) + 1);
  // every sealed record found, opened on this gateway for its header's place
  const wires = [...new Set(texts.flatMap(([, t]) => t.match(wireRe) ?? []))];
  const opened = { subject0Open: 0, subject0Removed: 0, otherOpen: 0, otherRemoved: 0, other: 0, needleInOpened: 0 };
  const s0Open: string[] = [];
  const s0 = W0.placementId(0);
  const byDb = new Map<string, string[]>();
  for (const w of wires) { const d = headerOf(w).d; byDb.set(d, [...(byDb.get(d) ?? []), w]); }
  for (const [d, list] of byDb) for (let i = 0; i < list.length; i += 256) {
    const chunk = list.slice(i, i + 256);
    let vals: unknown[];
    try {
      const r = await c.request<{ items: unknown[] }>("POST", `/v2/db/${d}/derived-open`, { items: chunk.map((w) => ({ record: w, place: headerOf(w).p })) });
      vals = r.items;
    } catch (e) { refused["derived-open:" + d.slice(0, 12)] = short(e).slice(0, 160); continue; }
    vals.forEach((v, j) => {
      const mine = subjectOf(headerOf(chunk[j]!).p) === s0;
      const removed = v !== null && typeof v === "object" && "removed" in (v as object);
      let text = JSON.stringify(v);
      // a ledger chunk opens to bytes (compressed canonical JSON): look inside it
      const b = (v as { bytes?: string } | null)?.bytes;
      if (typeof b === "string") { try { text += inflateRawSync(Buffer.from(b, "base64")).toString(); } catch { text += "<bytes not inflatable>"; } }
      if (removed) mine ? opened.subject0Removed++ : opened.otherRemoved++;
      else if (v && typeof v === "object" && ("value" in (v as object) || "bytes" in (v as object))) {
        mine ? opened.subject0Open++ : opened.otherOpen++;
        if (mine) s0Open.push(chunk[j]!);
      }
      else opened.other++;
      if (Object.values(needles).some((n) => text.includes(n))) opened.needleInOpened++;
    });
  }
  return { gateway: g, texts: texts.length, sealedRecords: wires.length, clear, opened, refused, rows, wires, s0Open };
}

const before: Record<string, number> = {};
for (const [label, db] of Object.entries(dbs)) before[label] = (await W.begin(db).then(async (b) => { await W.release(db, b.handle); return b.position; }));
const brief = (s: Awaited<ReturnType<typeof scan>>) => { const { wires, s0Open, ...rest } = s; return { ...rest, s0OpenCount: s0Open.length }; };
const warm = await scan("R", before);
log("warm-R", { ...brief(warm), sample });
const fileRows = person(a, 0).filter((f) => f.a === ":file/expiresOn").map((f) => f.e);
const prefixed = [...new Set(fileRows)].map((e) => (e.startsWith("acct/") ? e : "acct/" + key + "/" + e));
const ids = (await W.rows(src, { entityIds: prefixed })).filter((r) => r.attribute === ":file/expiresOn").map((r) => r.id);
const t0 = performance.now();
const erased = await W.erase(src, "privacy/" + RUN, ids.map((id) => ({ id })));
log("removal", { seq: erased.seq, assertions: ids.length, ms: Math.round(performance.now() - t0) });
type S = Awaited<ReturnType<typeof scan>> & { when: string };
const results: S[] = [];
const scanBoth = async (when: string) => {
  for (const g of ["R", "W"] as const) {
    const s = await scan(g, before);
    log("scan", { when, ...brief(s) });
    results.push({ when, ...s });
  }
};
await scanBoth("at-once");
await new Promise((r) => setTimeout(r, 3000));
await scanBoth("after-3s");
// every sealed record that existed at the removal (found by the first scans)
const oldWires = new Set(results.flatMap((s) => s.wires));
const r3 = await stepRelease("r3", F);
await scanBoth("after-r3");
// the consumer: the packets after R1, opened now (after R3)
const packetsAll = await recorded.openedPackets(await noticeArchive.store.head());
const later = packetsAll.filter((p: any) => Number(p.batch) > lastBatch1);
const batches = packetsAll.map((p: any) => Number(p.batch));
const consumer = { packetsBefore: packets1.length, packetsAfter: later.length, inOrder: batches.every((b, i) => i === 0 || b === batches[i - 1]! + 1),
  s0Removed: 0, s0Applied: 0, s0Again: 0, s0Generations: {} as Record<string, number>, s0Seqs: {} as Record<string, number>, otherRemoved: 0, otherApplied: 0 };
for (const p of later) for (const d of p.deliveries as any[]) {
  const removed = d.removed !== undefined;
  if (d.subject !== s0) { removed ? consumer.otherRemoved++ : consumer.otherApplied++; continue; }
  if (removed) { consumer.s0Removed++; continue; }
  consumer.s0Applied++;
  const g = String(d.generation ?? 0); consumer.s0Generations[g] = (consumer.s0Generations[g] ?? 0) + 1;
  const q = String(d.seq); consumer.s0Seqs[q] = (consumer.s0Seqs[q] ?? 0) + 1;
  if (had.has(d.id)) consumer.s0Again++;
  if (JSON.stringify(d, (_, x) => (typeof x === "bigint" ? x.toString() : x)).match(new RegExp(Object.values(needles).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"))))
    (consumer as any).needleInDelivery = ((consumer as any).needleInDelivery ?? 0) + 1;
}
const generation0 = (await noticeArchive.db.rows<number>(["recorded-generation:" + s0], await noticeArchive.store.head())).get("recorded-generation:" + s0)?.value ?? 0;
const verdict = results.map((s) => ({ when: s.when, gateway: s.gateway,
  needlePlaces: Object.values(s.clear).reduce((n, m) => n + Object.keys(m).length, 0),
  oldSubject0StillOpens: s.s0Open.filter((w) => oldWires.has(w)).length, subject0Opens: s.opened.subject0Open,
  othersRemoved: s.opened.otherRemoved, needleInOpened: s.opened.needleInOpened, rows: s.rows.found, badRows: s.rows.bad.length,
  rowGenerations: s.rows.generations, refused: Object.keys(s.refused) }));
const ok = verdict.every((v) => v.needlePlaces === 0 && v.oldSubject0StillOpens === 0 && v.needleInOpened === 0 && v.badRows === 0 && v.othersRemoved === 0) &&
  verdict.some((v) => v.rows > 0) && r3.recorder === "recorded" && generation0 === erased.seq &&
  consumer.inOrder && !(consumer as any).needleInDelivery &&
  [r1, r2, r3].every((r) => r.recorder === "recorded" && Object.values(r.ledgers).every((l: any) => l.stopped === null && l.parts <= sealedPartsMax()));
log("verdict", { run: RUN, removal: erased.seq, r3, generation0, consumer, warmOpened: warm.opened, verdict, ok });
console.log("A1_VERDICT " + (ok ? "OK" : "FAILED"));
for (const s of [store, values.store, noticeArchive.store]) await (s as any).close().catch(() => {});
process.exit(ok ? 0 : 1);
