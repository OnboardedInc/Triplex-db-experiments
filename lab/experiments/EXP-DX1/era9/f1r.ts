// [DX-ERA5, sixth review, question 2 (F1)] The builder's era9/f1.ts account (W0 format, subjects X, Y, Z, the setting
// declared on every database, TX2_NOTICE_LEDGER=parts, the archive on by the option), with this review's cases
// (F1R_CASES, comma separated). After every release each subject's ledger parts, named stop, generation and kept set
// are printed (`F1R_STATE`), and the largest notice frame so far by the writer's own estimate (DX_ACT7_FRAME_COUNTERS=1).
//   kept:F:D   X holds D documents whose expiry dates are past (D expired-document notices). Release F forms, recorded;
//              every one of X's document values removed (keys deleted); then releases of F-1 and F-2 forms, then 20 and
//              21 forms, each settled and recorded: is X named LedgerFull, at which releases, and does a small release
//              get it out (the builder's residue 1: a kept set that grows past the room at the cap).
//   grow:F:D:D2  X holds D expired documents at release 1 (F forms) and D2 at the next releases, published later, when
//              its other documents have expired too (its kept set grows in one event at the cap: the builder's residue
//              1 as it names it); then F-1 forms, then 20, 21 and 22 forms: is X stopped at each, and how.
//   stored:F   a Publish of F forms over the sealed cap stored at once (`stored`, the default storage of a Publish
//              that is not owed), then recorded: is it refused, or accepted and its subjects stopped.
//   over:F     the builder's over case, and every database's head before and after the refused Publish (nothing
//              written means no transaction in any of the three databases), the answer's class and code.
//   gens:F     F forms through two removals: X's document type removed, a release of F-1 forms; X's expiry date
//              removed, a release of F-2 forms; Y's type removed, a release of F-3 forms: each subject's generations,
//              stops and parts, and every delivery of X opened at the end (old generations removed, the last open).
// Printed: `F1R_STATE <case> <stage> <json>` lines, `F1R_FRAMES <json>`, and per case `F1R_CASE <case> <json>`. No
// verdict of its own: the review reads the states. Run by era5/run.sh: ERA5_DRIVER=../era9/f1r.ts
// ERA5_EXTRA_ENV="TX2_NOTICE_LEDGER=parts DX_ACT7_FRAME_COUNTERS=1".
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, triplexValue } from "../../../bench/lib/w0-world.ts";
import { derivedSealOn, isRemoved, open, placeOf } from "../../../bench/lib/derived-seal.ts";
import { readLedgers, sealedPartsMax } from "../actv-lazy/join/ledger-parts.ts";
import { openStore, fact, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue, frameCounters } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";

const [out, dumpDir] = process.argv.slice(2) as [string, string];
assert(out && derivedSealOn() && process.env.TX2_NOTICE_LEDGER === "parts", "f1r.ts runs with TX2_DERIVED_SEAL=1 and TX2_NOTICE_LEDGER=parts");
const RUN = randomUUID().slice(0, 8);
const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const log = (kind: string, data: object = {}) => {
  const line = text({ kind, at: new Date().toISOString(), ...data });
  fs.appendFileSync(path.join(out, "f1r.jsonl"), line + "\n");
};
const dbOf = (s: Pick<Store, "scope">) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(s.scope))).toString("base64url");
const requireSealed = (s: Pick<Store, "scope">) => peer.request("POST", `/v2/db/${dbOf(s)}/derived-seal-required`, {});
const short = (e: unknown) => String((e as Error).message ?? e).replace(/\s+/g, " ").slice(0, 300);
const X = W0.placementId(0), Y = W0.placementId(1), Z = W0.placementId(2);
const SUBJECTS = [X, Y, Z];
const seed = (e: string, a: string, v: string | number) => ({ op: "assert" as const, entityId: e, attribute: a, value: triplexValue(a, v), validFrom: 0 });
const letter = (k: number) => String.fromCharCode(97 + k);
const docsOf = (s: string, n: number) => Array.from({ length: n }, (_, k) => s + "/doc:" + (k < 26 ? letter(k) : letter(Math.floor(k / 26)) + letter(k % 26)));
const facts = (s: string, docs: { id: string; type: string; expires: string }[]) => [
  seed(s, "startDate", "2026-10-01"), seed(s, "bgcStatus", "clear"), seed(s, "weeklyMinutes", 2400), seed(s, "location", "loc:era5"),
  seed(s, "payRateCents", 1660), seed(s, "baselinePayRateCents", 1660),
  ...docs.flatMap((d) => [seed(s, "documents", d.id), seed(d.id, "docType", d.type), seed(d.id, "expiresOn", d.expires)]),
];
const release = (forms: number) => largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`));

async function account(tag: string, xDocs: number, xLater = 0) {
  const store = await openStore(`lazy-era5r6-f1r-${tag}-${RUN}`);
  await peer.declareProtection(dbOf(store), ["docType", "expiresOn"], true);
  await requireSealed(store);
  const a = new JoinedAccount(store);
  // X's documents expired before the basis (each gives an expired-document notice); Y's one expired; Z's valid.
  // `xLater` more of X's documents expire between the basis and LATER (the grow case: they expire by its releases).
  const xd = docsOf(X, xDocs + xLater).map((id, k) => ({ id, type: "ead",
    expires: k < xDocs ? "2025-12-" + String(10 + k).padStart(2, "0") : "2026-12-" + String(1 + ((k - xDocs) % 28)).padStart(2, "0") }));
  await store.input("era5r6-seed", { kind: "baseline", at: valid }, [
    fact(rosterRoot(0), "lazy/members", SUBJECTS), fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
    seed("loc:era5", "jurisdiction", "jur:era5"), seed("loc:era5", "localMinWageCents", 1700), seed("jur:era5", "stateMinWageCents", 1650),
    ...facts(X, xd), ...facts(Y, [{ id: Y + "/doc:a", type: "ead", expires: "2025-12-29" }]),
    ...facts(Z, [{ id: Z + "/doc:a", type: "ead", expires: "2027-08-15" }]),
  ]);
  await a.install(SUBJECTS, valid);
  const values = await Archive.open(a, new BulkQueue(1));
  const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
  await requireSealed(values.store);
  await requireSealed(noticeArchive.store);
  return { store, a, values, noticeArchive, notices: new RecordedNotices(noticeArchive), xDocs: xd.map((d) => d.id) };
}
type Acc = Awaited<ReturnType<typeof account>>;
const LATER = "2027-01-04T12:00:00.000000Z";
const publish = async (acc: Acc, tag: string, forms: number, storage: "owed" | "stored" = "owed", at = valid) => {
  await acc.a.publish(`f1r-${tag}-${RUN}`, release(forms), at, storage, undefined, { sources: "census" });
  return (await acc.a.notices.observe()).value.sequence;
};
const step = async (acc: Acc, seq: number) => ({
  settlement: await acc.values.runValues(seq).then((p) => p.status, (e) => "FAILED: " + short(e)),
  recorder: await acc.notices.record(seq).then(() => "recorded", (e) => "FAILED: " + short(e)),
});
const state = async (acc: Acc) => {
  const at = await acc.noticeArchive.store.head();
  const led = await readLedgers(acc.noticeArchive.db, SUBJECTS, at);
  const docs = await acc.noticeArchive.db.rows<unknown>(SUBJECTS.flatMap((s) => ["recorded-generation:" + s, "recorded-stopped:" + s, "recorded-kept:" + s]), at);
  return Object.fromEntries(SUBJECTS.map((s) => [s, {
    parts: led.get(s)?.parts.length ?? 0,
    generation: (docs.get("recorded-generation:" + s)?.value as number | undefined) ?? 0,
    stopped: docs.get("recorded-stopped:" + s)?.value ?? null,
    kept: ((docs.get("recorded-kept:" + s)?.value as string[] | undefined) ?? []).length,
  }]));
};
const report = async (c: string, stage: string, acc: Acc, extra: object = {}) => {
  const s = await state(acc);
  const line = { stage, ...extra, state: s };
  console.log("F1R_STATE " + c + " " + text(line).slice(0, 1800));
  log("state", { case: c, ...line });
  return s;
};
const keyFile = (id: string) => "assertion-" + createHash("sha256").update(id).digest("hex") + ".key";
const keyFiles = () => (fs.existsSync(path.join(dumpDir, "authority")) ? fs.readdirSync(path.join(dumpDir, "authority"), { recursive: true }).map(String) : []);
const remove = async (acc: Acc, entities: string[], attrs: string[], tag: string) => {
  const db = dbOf(acc.store);
  const rows = await peer.rows(db, { entityIds: entities });
  const ids = rows.filter((r) => attrs.includes(r.attribute)).map((r) => r.id);
  const erased = await peer.erase(db, "f1r-remove-" + tag + "-" + RUN, ids.map((id) => ({ id })));
  let gone = false;
  for (let i = 0; i < 150 && !gone; i++) {
    gone = ids.every((id) => !keyFiles().some((f) => f.endsWith(keyFile(id))));
    if (!gone) await sleep(200);
  }
  return { seq: erased.seq, assertions: ids.length, keysGone: gone };
};
const heads = async (acc: Acc) => ({ source: await acc.store.head(), settlement: await acc.values.store.head(), notices: await acc.noticeArchive.store.head() });
const closeAll = async (acc: Acc) => { for (const s of [acc.store, acc.values.store, acc.noticeArchive.store]) await s.close().catch(() => {}); };
const cap = sealedPartsMax();

for (const spec of (process.env.F1R_CASES ?? "kept:600:10,over:700,stored:700,gens:200").split(",").filter(Boolean)) {
  const [kind, n, d] = spec.split(":");
  const F = Number(n);
  const t = performance.now();
  try {
    if (kind === "kept") {
      const acc = await account(`${kind}-${F}-${d}`, Number(d));
      const r1 = await step(acc, await publish(acc, "1", F));
      await report(spec, "after-release-1", acc, { r1 });
      const removal = await remove(acc, acc.xDocs, ["docType", "expiresOn"], "x");
      const stages: [string, number][] = [["2", F - 1], ["3", F - 2], ["small-20", 20], ["small-21", 21]];
      for (const [tag, forms] of stages) {
        const seq = await publish(acc, tag, forms).catch((e) => "REFUSED " + short(e));
        const r = typeof seq === "number" ? await step(acc, seq) : { publish: seq };
        await report(spec, "after-release-" + tag, acc, { forms, removal, r });
      }
      await closeAll(acc);
    } else if (kind === "grow") {
      // X holds D expired documents at release 1 (F forms, at the basis), and D2 at the next releases (published at
      // LATER, when its other documents have expired too): its kept set grows from D to D2 in one event while its
      // ledger is at the cap. Then smaller releases at LATER: does one get X out, or is it stopped at every event?
      const d2 = Number(spec.split(":")[3]);
      const acc = await account(`${kind}-${F}-${d}-${d2}`, Number(d), d2 - Number(d));
      const r1 = await step(acc, await publish(acc, "1", F));
      await report(spec, "after-release-1", acc, { r1 });
      const stages: [string, number][] = [["2", F - 1], ["small-20", 20], ["small-21", 21], ["small-22", 22]];
      for (const [tag, forms] of stages) {
        const seq = await publish(acc, tag, forms, "owed", LATER).catch((e) => "REFUSED " + short(e));
        const r = typeof seq === "number" ? await step(acc, seq) : { publish: seq };
        await report(spec, "after-release-" + tag, acc, { forms, at: LATER, r });
      }
      await closeAll(acc);
    } else if (kind === "stored") {
      const acc = await account(`${kind}-${F}`, 1);
      const answer = await publish(acc, "stored", F, "stored").then((seq) => "accepted at " + seq, (e) => "REFUSED " + (e as Error).constructor.name + ": " + short(e));
      const seq = (await acc.a.notices.observe().catch(() => undefined))?.value.sequence;
      const r = typeof seq === "number" && answer.startsWith("accepted") ? await step(acc, seq) : null;
      await report(spec, "after-stored-publish", acc, { answer, r });
      await closeAll(acc);
    } else if (kind === "over") {
      const acc = await account(`${kind}-${F}`, 1);
      const r1 = await step(acc, await publish(acc, "first-200", 200));
      const before = await heads(acc);
      const seqBefore = (await acc.a.notices.observe()).value.sequence;
      const answer = await publish(acc, "over", F).then((seq) => "accepted at " + seq, (e) => "REFUSED " + (e as Error).constructor.name + ": " + short(e));
      const after = await heads(acc);
      const seqAfter = (await acc.a.notices.observe()).value.sequence;
      // the publisher's next Publish, within the cap, goes through and records
      const r3 = await step(acc, await publish(acc, "next-200", 199));
      const line = { r1, answer, heads: { before, after }, sequence: [seqBefore, seqAfter], next: r3 };
      console.log("F1R_CASE " + spec + " " + text(line).slice(0, 1800));
      log("case", { case: spec, ...line });
      await report(spec, "after-next", acc);
      await closeAll(acc);
    } else if (kind === "gens") {
      const acc = await account(`${kind}-${F}`, 1);
      await report(spec, "after-release-1", acc, { r: await step(acc, await publish(acc, "1", F)) });
      const rm1 = await remove(acc, acc.xDocs, ["docType"], "x-type");
      await report(spec, "after-release-2", acc, { removal: rm1, r: await step(acc, await publish(acc, "2", F - 1)) });
      const rm2 = await remove(acc, acc.xDocs, ["expiresOn"], "x-expiry");
      await report(spec, "after-release-3", acc, { removal: rm2, r: await step(acc, await publish(acc, "3", F - 2)) });
      const rm3 = await remove(acc, [Y + "/doc:a"], ["docType"], "y-type");
      await report(spec, "after-release-4", acc, { removal: rm3, r: await step(acc, await publish(acc, "4", F - 3)) });
      // every delivery of X recorded, opened now: by generation, removed or open
      const opened = await acc.notices.openedPackets(await acc.noticeArchive.store.head());
      const byGen: Record<string, { open: number; removed: number; seqs: Record<string, number> }> = {};
      for (const p of opened) for (const dl of p.deliveries as any[]) {
        if (dl.subject !== X) continue;
        const g = (byGen[String(dl.generation ?? 0)] ??= { open: 0, removed: 0, seqs: {} });
        if (dl.removed !== undefined) g.removed++;
        else { g.open++; g.seqs[String(dl.seq)] = (g.seqs[String(dl.seq)] ?? 0) + 1; }
      }
      const line = { removals: [rm1.seq, rm2.seq, rm3.seq], xDeliveriesByGeneration: byGen };
      console.log("F1R_CASE " + spec + " " + text(line).slice(0, 1800));
      log("case", { case: spec, ...line });
      await closeAll(acc);
    }
  } catch (e) {
    console.log("F1R_CASE " + spec + " ERROR " + short(e));
  }
  console.log("F1R_SECONDS " + spec + " " + Math.round((performance.now() - t) / 100) / 10);
}
const notice = frameCounters.filter((c) => c.kind === "notice" && c.estimate);
const frames = { notice: notice.length, maxUs: Math.max(0, ...notice.map((c) => c.estimate!.us)),
  atLeast7900: notice.filter((c) => c.estimate!.us >= 7900).length, over8000: notice.filter((c) => c.estimate!.us > 8000).length,
  top: notice.sort((p, q) => q.estimate!.us - p.estimate!.us).slice(0, 3).map((c) => ({ us: c.estimate!.us, ops: c.estimate!.ops, rows: c.rows, requestBytes: c.requestBytes, datoms: c.datoms })) };
console.log("F1R_FRAMES " + text(frames));
// every notice frame: the writer's estimate (its rows are ops x 5 + 16) beside the datoms the transaction wrote
fs.writeFileSync(path.join(out, "f1r-frames.jsonl"), notice.map((c) => text({ us: c.estimate!.us, ops: c.estimate!.ops,
  estimatedRows: c.estimate!.ops * 5 + 16, wire: c.estimate!.wire, rows: c.rows, requestBytes: c.requestBytes, datoms: c.datoms })).join("\n") + "\n");
log("frames", { cap, frames, run: RUN });
peer.close();
process.exit(0);
