// [DX-ERA5, sixth review addendum] Every option and switch off (TX2_DERIVED_SEAL unset, count frames, the head
// precondition, the database-wide removal rule): what one removal on request does to the recorded notices of an account
// that took no part in it. Account B is a W0 account (subjects X, Y, Z, holding no protected value) on a database whose
// document type and expiry are protected (declared before the first save). Another subject's document (OTHER, not in
// B's roster: another account's data in the same database, which the database-wide rule cannot tell apart) holds a
// protected expiry.
//   1. B publishes R1 (owed), settles and records it, a recipient receives its packets; B publishes R2 (not settled).
//   2. OTHER's expiry is removed on request (B's data untouched).
//   3. B, at once and again after 3 s with every writer object opened afresh (a restart): reads its recorded packets,
//      delivers them, settles R2, records R2, publishes R3, settles and records R3.
// Printed: `OFFSEQ <step> <json>` lines and `OFFSEQ_VERDICT REPRODUCED|NOT-REPRODUCED` (reproduced: everything worked
// before the removal, and after it, at once and after the restart, B's recorded packets cannot be read or delivered,
// R2's values cannot be settled and its notices cannot be recorded, each refused by the removal sequence's check,
// ErasureFrontierChanged). R3 is reported, not judged. Run by era5/run.sh off:
//   ERA5_DRIVER=../era9/offseq.ts ERA5_EXTRA_ENV="TX2_SETTLE_FRAMES= TX2_SETTLE_PRECONDITION=" bash era5/run.sh OUT off
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, triplexValue } from "../../../bench/lib/w0-world.ts";
import { derivedSealOn } from "../../../bench/lib/derived-seal.ts";
import { readErasure } from "../../../bench/lib/datomic-erasure.ts";
import { Documents } from "../notify1/store.ts";
import { openStore, fact, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";

const [out, dumpDir] = process.argv.slice(2) as [string, string];
const switches = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("TX2_")));
assert(out && !derivedSealOn() && Object.values(switches).every((v) => v === ""), "offseq.ts runs with every TX2_ option and switch off");
const RUN = randomUUID().slice(0, 8);
const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const print = (step: string, data: object) => {
  const line = "OFFSEQ " + step + " " + text(data);
  console.log(line.slice(0, 2000));
  fs.appendFileSync(path.join(out, "offseq.jsonl"), text({ step, ...data }) + "\n");
};
const dbOf = (s: Pick<Store, "scope">) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(s.scope))).toString("base64url");
// an error, its causes (the gateway's answer is the innermost) and the first frame of the lab's code that raised it
const one = (e: unknown) => ((e as Error)?.name ?? "Error") + ": " + String((e as Error)?.message ?? e).replace(/\s+/g, " ").slice(0, 200);
const short = (e: unknown) => {
  const chain: string[] = [];
  for (let c: unknown = e, n = 0; c && n < 4; c = (c as { cause?: unknown }).cause, n++) chain.push(one(c));
  const where = String((e as Error)?.stack ?? "").split("\n").find((l) => /EXP-DX1\/(actv-lazy|notify1)\//.test(l))?.trim().replace(/^at /, "").replace(/\(.*EXP-DX1\//, "(") ?? "";
  return chain.join(" <- ") + (where ? " @ " + where : "");
};
const attempt = async <T,>(f: () => Promise<T>) => f().then((v) => ({ ok: true as const, value: v }), (e) => ({ ok: false as const, error: short(e) }));
const X = W0.placementId(0), Y = W0.placementId(1), Z = W0.placementId(2), OTHER = W0.placementId(9);
const SUBJECTS = [X, Y, Z];
const seed = (e: string, a: string, v: string | number) => ({ op: "assert" as const, entityId: e, attribute: a, value: triplexValue(a, v), validFrom: 0 });
// B's subjects hold no protected value (so the removal is of nothing B read).
const facts = (s: string, expires?: string) => [
  seed(s, "startDate", "2026-10-01"), seed(s, "bgcStatus", "clear"), seed(s, "weeklyMinutes", 2400), seed(s, "location", "loc:off"),
  seed(s, "payRateCents", 1660), seed(s, "baselinePayRateCents", 1660),
  ...(expires ? [seed(s, "documents", s + "/doc:a"), seed(s + "/doc:a", "docType", "ead"), seed(s + "/doc:a", "expiresOn", expires)] : []),
];
const release = (forms: number) => largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`));

const store = await openStore(`lazy-era5r6-offseq-${RUN}`);
// Plain protection (not sealed): with every option off the gateway refuses every in-transaction preview on a database
// whose protection is sealed (storage.clj `read-rows`: 409 ProtectedPreviewUnavailable unless TX2_DERIVED_SEAL's
// preview allows it), so the Publish line cannot even install a census there (the first two attempts, `r6b/offseq-first`
// and `r6b/offseq-second`, stopped at installCensus with that 409).
await peer.declareProtection(dbOf(store), ["docType", "expiresOn"], false);
const sink = await openStore(`lazy-era5r6-offseq-sink-${RUN}`);
const sinkDocs = new Documents(sink.comp, "sink");
const a = new JoinedAccount(store);
await store.input("offseq-seed", { kind: "baseline", at: valid }, [
  fact(rosterRoot(0), "lazy/members", SUBJECTS), fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
  seed("loc:off", "jurisdiction", "jur:off"), seed("loc:off", "localMinWageCents", 1700), seed("jur:off", "stateMinWageCents", 1650),
  ...facts(X), ...facts(Y), ...facts(Z), ...facts(OTHER, "2025-11-30"),
]);
await a.install(SUBJECTS, valid);
const writers = async () => {
  const values = await Archive.open(a, new BulkQueue(1));
  const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
  return { values, noticeArchive, notices: new RecordedNotices(noticeArchive) };
};
let w = await writers();
const publish = async (tag: string, forms: number) => {
  await a.publish(`offseq-${tag}-${RUN}`, release(forms), valid, "owed", undefined, { sources: "census" });
  return (await a.notices.observe()).value.sequence;
};
const frontier = async () => (await readErasure(store.comp))?.seq ?? null;
print("switches", { switches, derivedSeal: derivedSealOn(), frames: "count (TX2_SETTLE_FRAMES empty)", precondition: "head" });

// 1. before the removal
const r1 = await publish("r1", 20);
const before = {
  frontier: await frontier(),
  r1: { sequence: r1, settle: await attempt(() => w.values.runValues(r1).then((p) => p.status)),
        record: await attempt(() => w.notices.record(r1).then(() => "recorded")) },
  packets: await attempt(async () => (await w.notices.packets(await w.noticeArchive.store.head())).length),
  deliver: await attempt(async () => w.notices.deliver(sinkDocs, await w.noticeArchive.store.head())),
};
const r2 = await publish("r2", 21);
print("before-removal", { ...before, r2: { sequence: r2, settled: false } });

// 2. the removal on request of OTHER's expiry (not B's data)
const db = dbOf(store);
const ids = (await peer.rows(db, { entityIds: [OTHER + "/doc:a"] })).filter((r) => r.attribute === "expiresOn").map((r) => r.id);
const erased = await peer.erase(db, "offseq-remove-" + RUN, ids.map((id) => ({ id })));
const keyFile = (id: string) => "assertion-" + createHash("sha256").update(id).digest("hex") + ".key";
const keyFiles = () => (fs.existsSync(path.join(dumpDir, "authority")) ? fs.readdirSync(path.join(dumpDir, "authority"), { recursive: true }).map(String) : []);
let gone = false;
for (let i = 0; i < 150 && !gone; i++) {
  gone = ids.every((id) => !keyFiles().some((f) => f.endsWith(keyFile(id))));
  if (!gone) await sleep(200);
}
print("removal", { of: "OTHER's expiresOn (not in B's roster)", assertions: ids.length, seq: erased.seq, keysGone: gone, frontier: await frontier() });

// 3. B afterwards: at once, then after 3 s with every writer opened afresh
const afterwards = async (label: string) => {
  const at = await w.noticeArchive.store.head();
  const r = {
    frontier: await frontier(),
    readPackets: await attempt(async () => (await w.notices.packets(at)).length),
    deliver: await attempt(() => w.notices.deliver(sinkDocs, at)),
    settleR2: await attempt(() => w.values.runValues(r2).then((p) => p.status)),
    recordR2: await attempt(() => w.notices.record(r2).then(() => "recorded")),
  };
  const r3 = await attempt(() => publish("r3-" + label, 22 + Number(label === "restart")));
  const s3 = r3.ok ? r3.value : undefined;
  const third = s3 === undefined ? {} : {
    settleR3: await attempt(() => w.values.runValues(s3).then((p) => p.status)),
    recordR3: await attempt(() => w.notices.record(s3).then(() => "recorded")),
  };
  print("after-" + label, { ...r, publishR3: r3, ...third });
  return { ...r, ...third };
};
const once = await afterwards("at-once");
await sleep(3000);
w = await writers();
const restart = await afterwards("restart");
const bySequence = (x: { ok: boolean; error?: string }) => !x.ok && x.error!.startsWith("ErasureFrontierChanged");
const reproduced = before.r1.settle.ok && before.r1.record.ok && before.packets.ok && before.deliver.ok &&
  [once, restart].every((r) => [r.readPackets, r.deliver, r.settleR2, r.recordR2].every(bySequence));
console.log("OFFSEQ_VERDICT " + (reproduced ? "REPRODUCED" : "NOT-REPRODUCED"));
peer.close();
process.exit(0);
