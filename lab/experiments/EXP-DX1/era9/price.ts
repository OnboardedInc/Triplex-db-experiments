// [DX-ERA9, second pass, item 3] The frame price against the bytes the SDK is given. One W0 account (subjects X, Y, Z;
// X holds D expired documents), three releases settled and recorded in turn: F forms, F-1 forms, then S forms (a ledger
// that shrinks: the old one retracted beside a small new one). With DX_ACT7_FRAME_COUNTERS=1 every settlement frame's
// estimate (`frames.ts` `frameEstimate`: wire = 4,096 + 3 x the canonical JSON of its ops) is paired with the request the
// SDK was given (`requestBytes`), split into the rows it asserts and the rows it retracts (`bulk.ts`).
// PRICE_CASES: comma-separated F:D:S (default 200:10:20). Runs on either arm of era5/run.sh: with the option (on), or
// with every option off (off, with ERA5_EXTRA_ENV="TX2_SETTLE_FRAMES= TX2_SETTLE_PRECONDITION= DX_ACT7_FRAME_COUNTERS=1"
// for the default count frames and whole ledgers).
// Printed: `PRICE_FRAMES <kind> <json>` per frame kind (frames, how many sent more bytes than their estimated wire, the
// largest excess, the three largest by excess with their split), and `PRICE_VERDICT agree|under <n>`: agree when no frame
// sent more bytes than its estimated wire. Exit status: 1 when PRICE_REQUIRE_AGREE=1 and the verdict is not agree, or a
// case failed; else 0 (the off arm measures, it does not judge).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, triplexValue } from "../../../bench/lib/w0-world.ts";
import { derivedSealOn } from "../../../bench/lib/derived-seal.ts";
import { readLedgers } from "../actv-lazy/join/ledger-parts.ts";
import { openStore, fact, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue, frameCounters, type FrameCounter } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";

const [out] = process.argv.slice(2) as [string];
assert(out && process.env.DX_ACT7_FRAME_COUNTERS === "1", "price.ts runs with DX_ACT7_FRAME_COUNTERS=1");
const RUN = randomUUID().slice(0, 8);
const sealed = derivedSealOn();
const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const dbOf = (s: Pick<Store, "scope">) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(s.scope))).toString("base64url");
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

let failed = 0;
for (const spec of (process.env.PRICE_CASES ?? "200:10:20").split(",").filter(Boolean)) {
  const [F, D, S] = spec.split(":").map(Number) as [number, number, number];
  try {
    const store = await openStore(`lazy-era9-price-${F}-${D}-${S}-${RUN}`);
    if (sealed) {
      await peer.declareProtection(dbOf(store), ["docType", "expiresOn"], true);
      await peer.request("POST", `/v2/db/${dbOf(store)}/derived-seal-required`, {});
    }
    const a = new JoinedAccount(store);
    const xd = docsOf(X, D).map((id, k) => ({ id, type: "ead", expires: "2025-12-" + String(10 + (k % 18)).padStart(2, "0") }));
    await store.input("era9-price-seed", { kind: "baseline", at: valid }, [
      fact(rosterRoot(0), "lazy/members", SUBJECTS), fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
      seed("loc:era5", "jurisdiction", "jur:era5"), seed("loc:era5", "localMinWageCents", 1700), seed("jur:era5", "stateMinWageCents", 1650),
      ...facts(X, xd), ...facts(Y, [{ id: Y + "/doc:a", type: "ead", expires: "2025-12-29" }]),
      ...facts(Z, [{ id: Z + "/doc:a", type: "ead", expires: "2027-08-15" }]),
    ]);
    await a.install(SUBJECTS, valid);
    const values = await Archive.open(a, new BulkQueue(1));
    const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
    const notices = new RecordedNotices(noticeArchive);
    for (const [tag, forms] of [["1", F], ["2", F - 1], ["3", S]] as const) {
      await a.publish(`price-${tag}-${RUN}`, release(forms), valid, "owed", undefined, { sources: "census" });
      const seq = (await a.notices.observe()).value.sequence;
      const settlement = await values.runValues(seq).then((p) => p.status, (e) => "FAILED: " + short(e));
      const recorder = await notices.record(seq).then(() => "recorded", (e) => "FAILED: " + short(e));
      const at = await noticeArchive.store.head();
      const led = await readLedgers(noticeArchive.db, SUBJECTS, at);
      const parts = Object.fromEntries(SUBJECTS.map((s) => [s, led.get(s)?.parts.length ?? 0]));
      if (String(settlement).startsWith("FAILED") || recorder !== "recorded") failed++;
      console.log("PRICE_STEP " + spec + " " + text({ release: tag, forms, settlement, recorder, parts }));
    }
    for (const s of [store, values.store, noticeArchive.store]) await s.close().catch(() => {});
  } catch (e) {
    failed++;
    console.log("PRICE_CASE " + spec + " ERROR " + short(e));
  }
}
// Every frame with an estimate: what it priced and what was sent. The model's own wire coefficient (bulk.ts `bulkUs`:
// 70 us per KiB) re-prices a frame that sent more than its estimated wire.
const priced = frameCounters.filter((c): c is FrameCounter & { estimate: NonNullable<FrameCounter["estimate"]> } => c.estimate !== null);
fs.writeFileSync(path.join(out, "price-frames.jsonl"), priced.map((c) => text({ kind: c.kind, ops: c.estimate.ops, us: c.estimate.us,
  wire: c.estimate.wire, requestBytes: c.requestBytes, rows: c.rows, asserted: c.asserted, assertedBytes: c.assertedBytes,
  retracted: c.retracted, retractedBytes: c.retractedBytes, retractedFieldsMax: c.retractedFieldsMax, byKind: c.byKind, datoms: c.datoms })).join("\n") + "\n");
let under = 0;
for (const kind of ["activation", "notice"] as const) {
  const xs = priced.filter((c) => c.kind === kind).map((c) => {
    const over = c.requestBytes - c.estimate.wire;
    return { c, over, us: c.estimate.us + Math.max(0, Math.ceil((70 * over) / 1024)) };
  });
  const bad = xs.filter((x) => x.over > 0);
  under += bad.length;
  const top = [...xs].sort((p, q) => q.over - p.over).slice(0, 3).map(({ c, over, us }) => ({ ops: c.estimate.ops,
    estimateUs: c.estimate.us, wire: c.estimate.wire, opsBytes: Math.round((c.estimate.wire - 4096) / 3), requestBytes: c.requestBytes,
    over, usWithBytes: us, asserted: c.asserted, assertedBytes: c.assertedBytes, retracted: c.retracted, retractedBytes: c.retractedBytes, retractedFieldsMax: c.retractedFieldsMax }));
  console.log("PRICE_FRAMES " + kind + " " + text({ frames: xs.length, sentMoreThanWire: bad.length,
    maxOver: Math.max(0, ...xs.map((x) => x.over)), maxUsWithBytes: Math.max(0, ...xs.map((x) => x.us)),
    overBoundWithBytes: xs.filter((x) => x.us > 8000).length, maxRequestBytes: Math.max(0, ...xs.map((x) => x.c.requestBytes)),
    retractedFieldsMax: Math.max(0, ...xs.map((x) => x.c.retractedFieldsMax)),
    // per kind of row over every frame: rows, and the most bytes one row has besides its value
    byKind: Object.fromEntries(["asserted", "retracted", "change", "changed-entity", "journal"].map((k) => [k, {
      rows: xs.reduce((n, x) => n + (x.c.byKind[k]?.[0] ?? 0), 0), fieldsMax: Math.max(0, ...xs.map((x) => x.c.byKind[k]?.[3] ?? 0)) }])),
    // the rest of a request: its bytes besides its rows (lists, claims, the request's own fields), at most
    // under the option: the bytes the estimate counts as sent (notify1/store.ts `sentBytes`) less the bytes sent, at least
    sentMarginMin: xs.some((x) => x.c.estimate.sent) ? Math.min(...xs.map((x) => (x.c.estimate.sent ?? 0) - x.c.requestBytes)) : null,
    otherMax: Math.max(0, ...xs.map((x) => x.c.requestBytes - Object.values(x.c.byKind).reduce((n, k) => n + k[1], 0))),
    journalMax: Math.max(0, ...xs.map((x) => x.c.byKind["journal"]?.[1] ?? 0)), top }));
}
const verdict = under === 0 ? "agree" : "under " + under;
console.log("PRICE_VERDICT " + verdict + (failed ? " (" + failed + " steps failed)" : ""));
peer.close();
process.exit((process.env.PRICE_REQUIRE_AGREE === "1" && under > 0) || failed ? 1 : 0);
