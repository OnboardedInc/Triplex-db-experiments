// [DX-ACT11 (b)] What a restarted notice stream's frames send, against their estimate (the derived copies line's finding,
// `exp/DX-ERA9-derived-option-fixes` cf0807f26, era9/OPTION-FIXES.md 4.2; its era9/price.ts method). One W0 account in
// its own database, document type and expiry protected (plain); OTHER, outside the roster, holds the expiry removed.
// Per case F:D:N (F forms, subject X holds D expired documents, N roster subjects: X, then Y, Z, ...):
//   1. R1 (F forms) published, settled and recorded: the ordinary frames.
//   2. OTHER's expiry removed; the recorder records R1 again: the restart, its snapshot frames (every subject's new
//      ledger beside the retraction of its old one, and the cursor).
//   3. R2 (F-1 forms) published, settled, recorded: the restarted stream's next frames.
//   4. R3 (2 forms) published, settled, recorded: a ledger that shrinks (the old one retracted beside a small new one).
// With DX_ACT7_FRAME_COUNTERS=1 every settlement and notice frame's estimate (`frames.ts` `frameEstimate`) is paired with
// the request the SDK was given (`bulk.ts` `requestBytes`). Priced with the bytes sent at the model's own wire
// coefficient (`bulk.ts` `bulkUs`: 70 us per KiB): the estimate's us plus 70 us per KiB sent above its estimated wire.
// Printed: `PRICE11 <case> <phase> <json>` per phase and frame kind (frames, how many sent more than their estimated
// wire, the largest excess, the largest us priced with the bytes, how many over 8,000 us, the largest request), the
// largest whole ledger written (its packed characters) and `PRICE11_STEP` lines (each step's outcome). It measures; it
// does not judge: exit 0 unless a case could not be set up.
// Arms (act11/run.sh, ACT11_DRIVER=price.ts): every option off; or with ACT11_CLIENT_ENV="TX2_SETTLE_FRAMES=bytes
// TX2_NOTICE_LEDGER=parts" (the Publish line's two switches). PRICE11_CASES: comma-separated F:D:N. PRICE11_NO_REMOVAL=1:
// the control without the removal and the restart.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, triplexValue } from "../../../bench/lib/w0-world.ts";
import { openStore, fact, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue, frameCounters, type FrameCounter } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { readLedgers } from "../actv-lazy/join/ledger-parts.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";

const [out] = process.argv.slice(2) as [string];
assert(out && process.env.DX_ACT7_FRAME_COUNTERS === "1", "price.ts runs with DX_ACT7_FRAME_COUNTERS=1");
const RUN = randomUUID().slice(0, 8);
const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const dbOf = (s: Pick<Store, "scope">) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(s.scope))).toString("base64url");
const short = (e: unknown) => String((e as Error)?.message ?? e).replace(/\s+/g, " ").slice(0, 240);
const seed = (e: string, a: string, v: string | number) => ({ op: "assert" as const, entityId: e, attribute: a, value: triplexValue(a, v), validFrom: 0 });
const letter = (k: number) => String.fromCharCode(97 + k);
const docsOf = (s: string, n: number) => Array.from({ length: n }, (_, k) => s + "/doc:" + (k < 26 ? letter(k) : letter(Math.floor(k / 26)) + letter(k % 26)));
const facts = (s: string, docs: { id: string; type: string; expires: string }[]) => [
  seed(s, "startDate", "2026-10-01"), seed(s, "bgcStatus", "clear"), seed(s, "weeklyMinutes", 2400), seed(s, "location", "loc:p11"),
  seed(s, "payRateCents", 1660), seed(s, "baselinePayRateCents", 1660),
  ...docs.flatMap((d) => [seed(s, "documents", d.id), seed(d.id, "docType", d.type), seed(d.id, "expiresOn", d.expires)]),
];
const release = (forms: number) => largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`));
const settings = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => k.startsWith("TX2_") && v));

type Priced = FrameCounter & { estimate: NonNullable<FrameCounter["estimate"]> };
const summary = (xs: Priced[]) => {
  const rows = xs.map((c) => {
    const over = c.requestBytes - c.estimate.wire;
    return { over, us: c.estimate.us + Math.max(0, Math.ceil((70 * over) / 1024)), c };
  });
  const top = [...rows].sort((p, q) => q.over - p.over)[0];
  return { frames: rows.length, sentMoreThanWire: rows.filter((x) => x.over > 0).length,
    maxOver: Math.max(0, ...rows.map((x) => x.over)), maxEstimateUs: Math.max(0, ...rows.map((x) => x.c.estimate.us)),
    maxUsWithBytes: Math.max(0, ...rows.map((x) => x.us)), overBoundWithBytes: rows.filter((x) => x.us > 8000).length,
    maxRequestBytes: Math.max(0, ...rows.map((x) => x.c.requestBytes)),
    worst: top ? { ops: top.c.estimate.ops, wire: top.c.estimate.wire, requestBytes: top.c.requestBytes,
      estimateUs: top.c.estimate.us, usWithBytes: top.us } : null };
};

let broken = 0;
for (const spec of (process.env.PRICE11_CASES ?? "20:10:3").split(",").filter(Boolean)) {
  const [F, D, N] = spec.split(":").map(Number) as [number, number, number];
  assert(F >= 3 && D >= 0 && N >= 1 && N <= 64);
  const mark: Record<string, number> = {};
  try {
    const store = await openStore(`lazy-act11-price-${F}-${D}-${N}-${RUN}`);
    const db = dbOf(store);
    await peer.declareProtection(db, ["docType", "expiresOn"], false);
    const SUBJECTS = Array.from({ length: N }, (_, i) => W0.placementId(i)), OTHER = W0.placementId(N + 10);
    const X = SUBJECTS[0]!;
    const xd = docsOf(X, D).map((id, k) => ({ id, type: "ead", expires: "2025-12-" + String(10 + (k % 18)).padStart(2, "0") }));
    await store.input("act11-price-seed", { kind: "baseline", at: valid }, [
      fact(rosterRoot(0), "lazy/members", SUBJECTS), fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
      seed("loc:p11", "jurisdiction", "jur:p11"), seed("loc:p11", "localMinWageCents", 1700), seed("jur:p11", "stateMinWageCents", 1650),
      ...facts(X, xd),
      ...SUBJECTS.slice(1).flatMap((s, i) => facts(s, [{ id: s + "/doc:a", type: "ead", expires: i % 2 ? "2027-08-15" : "2025-12-29" }])),
      ...facts(OTHER, [{ id: OTHER + "/doc:a", type: "ead", expires: "2019-02-13" }]),
    ]);
    const a = new JoinedAccount(store);
    await a.install(SUBJECTS, valid);
    const values = await Archive.open(a, new BulkQueue(1));
    const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
    const notices = new RecordedNotices(noticeArchive);
    const ledgerChars = async () => {
      const led = await readLedgers(noticeArchive.db, SUBJECTS, await noticeArchive.store.head());
      return Math.max(0, ...SUBJECTS.map((s) => {
        const l = led.get(s)!;
        return l.parts.length ? l.parts.reduce((n, p) => n + String(p.value).length, 0) : typeof l.head?.value === "string" ? l.head.value.length : 0;
      }));
    };
    const step = async (tag: string, forms: number) => {
      await a.publish(`act11-price-${tag}-${RUN}`, release(forms), valid, "owed", undefined, { sources: "census" });
      const seq = (await a.notices.observe()).value.sequence;
      const settlement = await values.runValues(seq).then((p) => p.status, (e) => "FAILED: " + short(e));
      const recorder = await notices.record(seq).then(() => "recorded", (e) => "FAILED: " + short(e));
      console.log("PRICE11_STEP " + spec + " " + text({ release: tag, forms, settlement, recorder, ledgerChars: await ledgerChars() }));
      return seq;
    };
    mark.start = frameCounters.length;
    const r1 = await step("r1", F);
    mark.removal = frameCounters.length;
    // PRICE11_NO_REMOVAL=1: the control, the same releases with no removal (no restart; the next frames retract R1's
    // ledgers instead of the snapshot's)
    if (process.env.PRICE11_NO_REMOVAL !== "1") {
      const ids = (await peer.rows(db, { entityIds: [OTHER + "/doc:a"] })).filter((r) => r.attribute === "expiresOn").map((r) => r.id);
      const erased = await peer.erase(db, "act11-price-remove-" + RUN, ids.map((id) => ({ id })));
      const restart = await notices.record(r1).then(() => "recorded", (e) => "FAILED: " + short(e));
      console.log("PRICE11_STEP " + spec + " " + text({ release: "restart", removalSeq: erased.seq, recorder: restart, ledgerChars: await ledgerChars() }));
    }
    mark.snapshot = frameCounters.length;
    await step("r2", F - 1);
    mark.r2 = frameCounters.length;
    await step("r3", 2);
    mark.end = frameCounters.length;
    for (const s of [store, values.store, noticeArchive.store]) await s.close().catch(() => {});
  } catch (e) {
    broken++;
    console.log("PRICE11_CASE " + spec + " ERROR " + short(e));
    mark.end ??= frameCounters.length;
  }
  const phases: [string, number | undefined, number | undefined][] = [["r1", mark.start, mark.removal],
    ["restart-snapshot", mark.removal, mark.snapshot], ["r2-after", mark.snapshot, mark.r2], ["r3-shrinks", mark.r2, mark.end]];
  for (const [phase, lo, hi] of phases) {
    if (lo === undefined || hi === undefined) continue;
    const xs = frameCounters.slice(lo, hi).filter((c): c is Priced => c.estimate !== null);
    for (const kind of ["activation", "notice"] as const) {
      const line = { settings, ...summary(xs.filter((c) => c.kind === kind)) };
      console.log("PRICE11 " + spec + " " + phase + " " + kind + " " + text(line));
      fs.appendFileSync(path.join(out, "price11.jsonl"), text({ spec, phase, kind, ...line }) + "\n");
    }
  }
}
peer.close();
process.exit(broken ? 1 : 0);
