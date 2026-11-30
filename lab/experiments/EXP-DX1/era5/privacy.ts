// [DX-ERA5, fourth review, question 7] A removed value is never answered from a derived copy, at any pin, on any route,
// on the gateway that took the removal and on one that did not. On a stack (era5/stack-deep.sh, ERA5_STACK_DRIVER=
// privacy.ts): a transactor, PostgreSQL, a write gateway W and a read gateway R, every option of the derived line on.
// One held, namespaced deep account (SCALE1's person, DEEP_PEOPLE subjects (default 2), document expiry dates protected and sealed,
// the setting declared everywhere); a release of DEEP_FORMS owed forms settled and recorded through W. Then R is
// warmed: every route of every database read and every sealed record found opened through R (its caches hold what a
// busy read gateway holds). Then subject 0's document dates are removed on request through W, and at once (R first,
// then W), and again after 3 s: every route of the three databases (source, settlement archive, notice archive) read on
// both gateways at the head, with history, and pinned at the position before the removal (with and without history);
// every sealed record found is opened on both gateways for the place its header names. Counted: each needle (the removed
// dates and the end of day the calendar would derive from them) per gateway, route and pin; each record of subject 0 that
// still opens; each record of another subject that does not.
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
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { ledgerMode } from "../actv-lazy/join/ledger-parts.ts";

const [out] = process.argv.slice(2);
assert(out && derivedSealOn() && ledgerMode() === "parts" && process.env.DATOMIC_READ_URL, "privacy.ts: option on, ledgers in parts, DATOMIC_READ_URL");
const RUN = randomUUID().slice(0, 8);
// two subjects by default: SCALE1 gives every account the same dates, and its third subject holds subject 0's
const PEOPLE = Number(process.env.DEEP_PEOPLE ?? 2);
const F = Number(process.env.DEEP_FORMS ?? 30);
const W = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const R = new DatomicClient(process.env.DATOMIC_READ_URL!, 600_000);
const gateways = { R, W } as const;
const log = (kind: string, data: object = {}) => {
  const line = JSON.stringify({ kind, at: new Date().toISOString(), ...data });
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
await joined.publish("privacy:" + RUN, largeRelease(W0.R1.doc, parseShape(`forms=${F},policies=${F},permille=1000`)), validTime, "owed");
const seq = (await joined.notices.observe()).value.sequence;
const settlement = await values.runValues(seq).then((p: any) => p.status, (e: unknown) => "FAILED: " + short(e));
const recorder = await new RecordedNotices(noticeArchive).record(seq).then(() => "recorded", (e: unknown) => "FAILED: " + short(e));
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
  // needles in clear, per route
  const clear: Record<string, Record<string, number>> = {};
  for (const [n, needle] of Object.entries(needles))
    for (const [where, t] of texts) if (t.includes(needle)) ((clear[n] ??= {})[where] = (clear[n]![where] ?? 0) + 1);
  // every sealed record found, opened on this gateway for its header's place
  const wires = [...new Set(texts.flatMap(([, t]) => t.match(wireRe) ?? []))];
  const opened = { subject0Open: 0, subject0Removed: 0, otherOpen: 0, otherRemoved: 0, other: 0, needleInOpened: 0 };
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
      else if (v && typeof v === "object" && ("value" in (v as object) || "bytes" in (v as object))) mine ? opened.subject0Open++ : opened.otherOpen++;
      else opened.other++;
      if (Object.values(needles).some((n) => text.includes(n))) opened.needleInOpened++;
    });
  }
  return { gateway: g, texts: texts.length, sealedRecords: wires.length, clear, opened, refused };
}

const before: Record<string, number> = {};
for (const [label, db] of Object.entries(dbs)) before[label] = (await W.begin(db).then(async (b) => { await W.release(db, b.handle); return b.position; }));
const warm = await scan("R", before);
log("warm-R", { ...warm, sample });
const fileRows = person(a, 0).filter((f) => f.a === ":file/expiresOn").map((f) => f.e);
const prefixed = [...new Set(fileRows)].map((e) => (e.startsWith("acct/") ? e : "acct/" + key + "/" + e));
const ids = (await W.rows(src, { entityIds: prefixed })).filter((r) => r.attribute === ":file/expiresOn").map((r) => r.id);
const t0 = performance.now();
const erased = await W.erase(src, "privacy/" + RUN, ids.map((id) => ({ id })));
log("removal", { seq: erased.seq, assertions: ids.length, ms: Math.round(performance.now() - t0) });
const results: unknown[] = [];
for (const when of ["at-once", "after-3s"]) {
  if (when === "after-3s") await new Promise((r) => setTimeout(r, 3000));
  for (const g of ["R", "W"] as const) {
    const s = await scan(g, before);
    log("scan", { when, ...s });
    results.push({ when, ...s });
  }
}
type S = Awaited<ReturnType<typeof scan>> & { when: string };
const verdict = (results as S[]).map((s) => ({ when: s.when, gateway: s.gateway, needlePlaces: Object.values(s.clear).reduce((n, m) => n + Object.keys(m).length, 0),
  subject0StillOpens: s.opened.subject0Open, othersRemoved: s.opened.otherRemoved, needleInOpened: s.opened.needleInOpened, refused: Object.keys(s.refused) }));
log("verdict", { run: RUN, removal: erased.seq, warmOpened: warm.opened, verdict });
for (const s of [store, values.store, noticeArchive.store]) await (s as any).close().catch(() => {});
process.exit((results as S[]).every((s) => s.opened.subject0Open === 0 && s.opened.needleInOpened === 0) ? 0 : 1);
