// [DX-ERA9, A1] The option (TX2_DERIVED_SEAL) with the Publish line's retired-item archive (U9), end to end: one held,
// namespaced account in the deep format (SCALE1's person, as era5/deep-remove.ts), its document expiry dates protected
// and sealed, the setting declared on every database, and the account's settings turned on at the first Publish
// (TX2_LEDGER_CAP_AT_PUBLISH=1 in this process: the transition stores `ledger: "parts", archive: true`). Three releases:
//   R1  F owed forms: settled and recorded (every subject's ledger in sealed parts, the items in force);
//   R2  F2 < F forms: settled and recorded; the dropped forms' items retire and move to archive rows;
//   then subject 0's document dates removed on request (keys deleted);
//   R3  F forms again: the dropped forms come back. Subject 0 was forgotten (a record of it opens as removed): its items
//       start again at sequence 1 in a new generation, whatever its archive rows say; subject 1 was not: its items that
//       come back continue their archived sequence (+1).
// Checked, each a line `ARCHIVE_CHECK <name> ok|FAILED <detail>`, and `ARCHIVE_VERDICT OK|FAILED` (the pass mark, with
// exit 0 exactly when OK):
//   recorded        every release recorded with no error (before this fix the recorder asserted at every event);
//   cursor-archive  the cursor carries `archive: true` after R1;
//   rows-written    R2 wrote archive rows for subjects 0 and 1 (the retired items), and the ledgers hold the items in
//                   force only (no retired item in an opened ledger);
//   rows-form       every archive row read is exactly {id, retired: true, seq >= 1, subject, generation} with the ID
//                   and subject of its key;
//   no-clear-value  no archive row and no ledger part holds one of subject 0's document dates as text, before or after
//                   the removal (the rows are content-free; the parts are sealed);
//   removed-after   after the removal, before R3: every unit of subject 0's ledger opens as removed, every delivery of
//                   subject 0 recorded before the removal opens as removed; subject 1's open;
//   forgotten       after R3: subject 0's generation is the removal's sequence and every item it holds is at sequence 1,
//                   although its archive rows of generation 0 name higher sequences for some of them;
//   continued       after R3: subject 1's items that came back continue from their archive rows (sequence row + 1).
// Run by era5/run.sh: ERA5_DRIVER=../era9/archive.ts ERA5_EXTRA_ENV="TX2_NOTICE_LEDGER=parts TX2_LEDGER_CAP_AT_PUBLISH=1"
// (ARCHIVE_FORMS=F,F2, default 200,20; ARCHIVE_PEOPLE default 3). Counts are the result; times are diagnostic (Mac).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, canonical, sha256 } from "../../../bench/lib/w0-world.ts";
import { counters, derivedSealOn, isRemoved, open, placeOf } from "../../../bench/lib/derived-seal.ts";
import { person, keyFor } from "../scale1/decision/plan.ts";
import { command } from "../w1/group/workload.ts";
import { openStore } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices, ledgerChunkOf, type SealedDelivery } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { readLedgers, readRetired, retiredKey } from "../actv-lazy/join/ledger-parts.ts";

const [out] = process.argv.slice(2);
assert(out && derivedSealOn() && process.env.TX2_NOTICE_LEDGER === "parts" && process.env.TX2_LEDGER_CAP_AT_PUBLISH === "1",
  "archive.ts runs with TX2_DERIVED_SEAL=1, TX2_NOTICE_LEDGER=parts and TX2_LEDGER_CAP_AT_PUBLISH=1");
const RUN = randomUUID().slice(0, 8);
const PEOPLE = Number(process.env.ARCHIVE_PEOPLE ?? 3);
const [F, F2] = (process.env.ARCHIVE_FORMS ?? "200,20").split(",").map(Number) as [number, number];
assert(F2 < F);
const writer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const log = (kind: string, data: object = {}) => {
  const line = text({ kind, at: new Date().toISOString(), ...data });
  console.log(line);
  fs.appendFileSync(path.join(out, "archive.jsonl"), line + "\n");
};
const checks: [string, boolean, unknown][] = [];
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const check = (name: string, ok: boolean, detail: unknown = {}) => {
  checks.push([name, ok, detail]);
  console.log("ARCHIVE_CHECK " + name + " " + (ok ? "ok" : "FAILED") + " " + text(detail).slice(0, 1500));
};
const dbOf = (scope: string) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(scope))).toString("base64url");
const short = (e: unknown) => String((e as Error).message ?? e).replace(/\s+/g, " ").slice(0, 300);
const validTime = W0.POPULATION_VALID_TIME;
const release = (forms: number) => largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`));
type Item = { id: string; seq: string | number | bigint; retired: boolean };

// accounts whose subject 0 owes forms (a start date) and holds a protected document date
const a = Array.from({ length: 400 }, (_, k) => k).find((k) =>
  person(k, 0).some((f) => f.a === ":person/custom-start") && person(k, 0).some((f) => f.a === ":file/expiresOn"))!;
const t0 = performance.now();
const name = "dx-scale-decision-" + randomUUID() + "-0";
const created = await writer.create(String(runtimeApi.DatabaseScope.test(name)), "lean", true, 35_000);
assert(created.created && created.strictRecordClocks);
const db = created.db;
await writer.declareProtection(db, [":file/expiresOn"], true);
const key = keyFor(a);
for (let i = 0; i < PEOPLE; i++)
  await writer.transact(db, { ...command("era9-archive/load/" + RUN + "/" + i, person(a, i) as never, [], false), groupAccount: key } as never);
await writer.request("POST", `/v2/db/${db}/request-index`, { waitMs: 600_000 });
await writer.request("POST", `/v2/db/${db}/derived-seal-required`, {});
const begin = await writer.begin(db);
await writer.release(db, begin.handle);
const descriptor = { account: key, prefix: "acct/" + key + "/", people: PEOPLE, cut: begin.position,
  seal: sha256(canonical(["era9-archive", RUN, key, F])), namespace: true, verifyThrough: async () => {}, committed: () => {} };
const store = await openStore(name, "act2-deep", "write", descriptor);
const joined = new JoinedAccount(store);
await joined.installHeld(validTime);
const values = await Archive.open(joined, new BulkQueue(1));
const noticeArchive = await Archive.open(joined, new BulkQueue(1), "notices");
for (const s of [values.store, noticeArchive.store]) await writer.request("POST", `/v2/db/${dbOf(s.scope)}/derived-seal-required`, {});
const notices = new RecordedNotices(noticeArchive);
const comp = (store as any).comp;
const S = Array.from({ length: PEOPLE }, (_, i) => W0.placementId(i));
const [S0, S1] = [S[0]!, S[1]!];
// subject 0's protected document dates, as text (what must never appear in clear in the archive)
const dates = [...new Set(person(a, 0).filter((f) => f.a === ":file/expiresOn")
  .flatMap((f) => text(f.v).match(/\d{4}-\d{2}-\d{2}/g) ?? []))];
log("setup", { account: key, forms: [F, F2, F], people: PEOPLE, subject0Dates: dates.length });

const stepRelease = async (tag: string, forms: number) => {
  await joined.publish("era9-archive-" + tag + ":" + RUN, release(forms), validTime, "owed");
  const seq = (await joined.notices.observe()).value.sequence;
  const settlement = await values.runValues(seq).then((p: any) => p.status, (e: unknown) => "FAILED: " + short(e));
  const recorder = await notices.record(seq).then(() => "recorded", (e: unknown) => "FAILED: " + short(e));
  return { seq, settlement, recorder };
};
/** A subject's ledger opened: its items (with sequence and retired flag), units, units opened as removed, its parts' raw
 * text, and its generation. */
const ledgerOf = async (s: string) => {
  const at = await noticeArchive.store.head();
  const l = (await readLedgers(noticeArchive.db, [s], at)).get(s)!;
  const generation = (await noticeArchive.db.rows<number>(["recorded-generation:" + s], at)).get("recorded-generation:" + s)?.value ?? 0;
  if (!l.head) return { items: [] as Item[], units: 0, removed: 0, raw: [] as string[], generation };
  const o = await open(comp.backend!.url, l.items, l.items.map(() => placeOf(comp, s)));
  const items: Item[] = [];
  let removed = 0;
  for (const v of o) {
    const b = (v as { bytes?: Buffer } | null)?.bytes;
    if (Buffer.isBuffer(b)) items.push(...(ledgerChunkOf(b).items as unknown as Item[]));
    else if (isRemoved(v)) removed++;
    else items.push(JSON.parse(String(v)) as Item);
  }
  const raw = [typeof l.head.value === "string" ? l.head.value : JSON.stringify(l.head.value), ...l.parts.map((r) => r.value)];
  return { items, units: l.items.length, removed, raw, generation };
};
const seen = new Map<string, Set<string>>(S.map((s) => [s, new Set<string>()]));
const remember = (s: string, items: Item[]) => items.forEach((it) => seen.get(s)!.add(it.id));
const rowsOf = async () => {
  const at = await noticeArchive.store.head();
  const rows = await readRetired(noticeArchive.db, S.map((s) => [s, [...seen.get(s)!]] as const), at);
  return [...rows.entries()].map(([k, r]) => ({ key: k, value: r.value as unknown as Record<string, unknown> }));
};
const hasDate = (text: string) => dates.some((d) => text.includes(d));
const cursorOf = async () => (await noticeArchive.db.rows<Record<string, unknown>>(["notice-progress"], await noticeArchive.store.head())).get("notice-progress")?.value;

const r1 = await stepRelease("r1", F);
const after1 = Object.fromEntries(await Promise.all(S.map(async (s) => [s, await ledgerOf(s)] as const)));
for (const s of S) remember(s, after1[s]!.items);
const cursor1 = await cursorOf();
const r2 = await stepRelease("r2", F2);
const after2 = Object.fromEntries(await Promise.all(S.map(async (s) => [s, await ledgerOf(s)] as const)));
for (const s of S) remember(s, after2[s]!.items);
const rows2 = await rowsOf();
// the removal of subject 0's document dates (keys deleted by the file authority)
const fileRows = person(a, 0).filter((f) => f.a === ":file/expiresOn").map((f) => f.e);
const prefixed = [...new Set(fileRows)].map((e) => (e.startsWith("acct/") ? e : "acct/" + key + "/" + e));
const live = await writer.rows(db, { entityIds: prefixed });
const ids = live.filter((r) => r.attribute === ":file/expiresOn").map((r) => r.id);
const erased = await writer.erase(db, "era9-archive/" + RUN, ids.map((id) => ({ id })));
await new Promise((r) => setTimeout(r, 3000));
const removed = { s0: await ledgerOf(S0), s1: await ledgerOf(S1) };
const packetsAt = await noticeArchive.store.head();
const opened = await notices.openedPackets(packetsAt);
const deliveries = { s0: { readable: 0, removed: 0 }, s1: { readable: 0, removed: 0 } };
for (const p of opened) for (const d of p.deliveries as unknown as (SealedDelivery & { removed?: unknown })[]) {
  const who = d.subject === S0 ? "s0" : d.subject === S1 ? "s1" : undefined;
  if (who) (d as { removed?: unknown }).removed !== undefined ? deliveries[who].removed++ : deliveries[who].readable++;
}
const r3 = await stepRelease("r3", F);
const after3 = Object.fromEntries(await Promise.all(S.map(async (s) => [s, await ledgerOf(s)] as const)));
const rows3 = await rowsOf();

// ---- the checks ----
check("recorded", [r1, r2, r3].every((r) => r.recorder === "recorded" && !String(r.settlement).startsWith("FAILED")), { r1, r2, r3 });
check("cursor-archive", cursor1?.archive === true, { cursor: cursor1 });
const rowsBy = (rows: { key: string }[], s: string) => rows.filter((r) => r.key.startsWith(retiredKey(s, ""))).length;
const retiredInLedger = S.reduce((n, s) => n + after2[s]!.items.filter((i) => i.retired).length + after3[s]!.items.filter((i) => i.retired).length, 0);
check("rows-written", rowsBy(rows2, S0) > 0 && rowsBy(rows2, S1) > 0 && retiredInLedger === 0 &&
  after2[S0]!.items.length < after1[S0]!.items.length,
  { rowsAfterR2: { s0: rowsBy(rows2, S0), s1: rowsBy(rows2, S1) }, retiredInLedger,
    itemsInForce: { r1: after1[S0]!.items.length, r2: after2[S0]!.items.length, r3: after3[S0]!.items.length },
    parts: { r1: after1[S0]!.units, r2: after2[S0]!.units, r3: after3[S0]!.units } });
const badForm = [...rows2, ...rows3].filter(({ key, value }) => {
  const m = key.match(/^recorded-retired:(pl:[^:]+):(wi:[0-9a-f]{64})$/);
  return !m || Object.keys(value).sort().join(",") !== "generation,id,retired,seq,subject" || value.retired !== true ||
    Number(value.seq) < 1 || value.subject !== m[1] || value.id !== m[2] || !Number.isSafeInteger(value.generation);
});
check("rows-form", badForm.length === 0 && rows2.length > 0, { rows: rows2.length + rows3.length, bad: badForm.slice(0, 3) });
const clearIn = [
  ...[...rows2, ...rows3].filter((r) => hasDate(text(r.value))).map((r) => r.key),
  ...[after1, after2, after3].flatMap((m) => S.flatMap((s) => m[s]!.raw.filter(hasDate).map(() => "ledger of " + s))),
  ...[removed.s0, removed.s1].flatMap((l) => l.raw.filter(hasDate).map(() => "ledger after the removal")),
];
check("no-clear-value", dates.length > 0 && clearIn.length === 0, { dates: dates.length, found: clearIn.slice(0, 5) });
check("removed-after", erased.seq > 0 && removed.s0.units > 0 && removed.s0.removed === removed.s0.units &&
  removed.s1.removed === 0 && deliveries.s0.removed > 0 && deliveries.s0.readable === 0 && deliveries.s1.removed === 0,
  { removal: erased.seq, s0: { units: removed.s0.units, removed: removed.s0.removed }, s1: { units: removed.s1.units, removed: removed.s1.removed }, deliveries });
const rows0 = new Map(rows2.filter((r) => r.key.startsWith(retiredKey(S0, ""))).map((r) => [r.value.id as string, Number(r.value.seq)]));
const s0back = after3[S0]!.items.filter((i) => rows0.has(i.id));
check("forgotten", after3[S0]!.generation === erased.seq && after3[S0]!.items.length > 0 &&
  after3[S0]!.items.every((i) => Number(i.seq) === 1) && s0back.length > 0,
  { generation: after3[S0]!.generation, removal: erased.seq, items: after3[S0]!.items.length,
    backWithAnOlderRow: s0back.length, seqs: [...new Set(after3[S0]!.items.map((i) => Number(i.seq)))] });
const rows1 = new Map(rows2.filter((r) => r.key.startsWith(retiredKey(S1, ""))).map((r) => [r.value.id as string, Number(r.value.seq)]));
const s1back = after3[S1]!.items.filter((i) => rows1.has(i.id));
check("continued", after3[S1]!.generation === 0 && s1back.length > 0 && s1back.every((i) => Number(i.seq) === rows1.get(i.id)! + 1),
  { back: s1back.length, wrong: s1back.filter((i) => Number(i.seq) !== rows1.get(i.id)! + 1).slice(0, 3) });

const ok = checks.every(([, k]) => k);
log("verdict", { ok, checks: checks.map(([n, k]) => [n, k]), seconds: Math.round((performance.now() - t0) / 100) / 10, sealCounters: counters, run: RUN });
console.log("ARCHIVE_VERDICT " + (ok ? "OK" : "FAILED"));
for (const s of [store, values.store, noticeArchive.store]) await (s as any).close().catch(() => {});
writer.close();
process.exit(ok ? 0 : 1);
