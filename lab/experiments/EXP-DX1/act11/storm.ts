// [DX-ACT11 (b)] Removals arriving faster than a restarted stream's snapshot completes (NOTICES-AFTER-REMOVAL.md 3.6).
// Every option off, the database-wide rule (or `account`, where removals outside every account prefix reach every
// account the same way). One W0 account of ACT11_SUBJECTS subjects (default 100) in its own database, document type and
// expiry protected (plain); 40 documents outside its roster hold protected expiries, the values removed.
//   1. R1 published, settled, recorded.
//   2. Baseline: one removal, then the recorder records R1 again (the restart and its snapshot): its time, frames and
//      requests.
//   3. The storm: a removal every `interval` ms (a quarter of the baseline snapshot, at least 50 ms) for six baseline
//      snapshots (at most 60 s), while a recorder records R1 in a loop (a frame refused by a removal that landed in its
//      flight is a typed refusal; the next turn restarts). Counted: restarts begun (distinct `restart` values seen in the
//      cursor), snapshots completed during the storm, the refusals by kind.
//   4. After the storm: the recorder records R1 once more; its time.
// Printed: `ACT11 <step> <json>` and `ACT11_STORM STARVED|NOT-STARVED <numbers>` (starved: no snapshot completed while
// removals came faster than one snapshot), `ACT11_STORM_AFTER completed|failed <ms>`. Exit status 0 exactly when the
// recorder completed after the storm.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, triplexValue } from "../../../bench/lib/w0-world.ts";
import { openStore, fact, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";
import { width } from "../notify1/census.ts";

const [out] = process.argv.slice(2) as [string];
const RULE = process.env.ACT11_RULE as "wide" | "account";
assert(out && (RULE === "wide" || RULE === "account"));
assert(Object.entries(process.env).filter(([k]) => k.startsWith("TX2_")).every(([, v]) => v === ""), "every TX2_ variable empty");
const RUN = randomUUID().slice(0, 8);
const N = Number(process.env.ACT11_SUBJECTS ?? 100), K = 40;
const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
let requests = 0;
{
  const original = DatomicClient.prototype.request;
  DatomicClient.prototype.request = function (this: DatomicClient, ...args: Parameters<DatomicClient["request"]>) {
    requests++;
    return original.apply(this, args) as never;
  } as DatomicClient["request"];
}
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const print = (step: string, data: object) => {
  console.log(("ACT11 " + step + " " + text(data)).slice(0, 2400));
  fs.appendFileSync(path.join(out, "storm.jsonl"), text({ step, ...data }) + "\n");
};
const dbOf = (s: Pick<Store, "scope">) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(s.scope))).toString("base64url");
const store = await openStore(`lazy-act11-storm-${RUN}`);
const db = dbOf(store);
await peer.declareProtection(db, ["docType", "expiresOn"], false);
if (RULE === "account") await peer.request("POST", `/v2/db/${db}/removal-per-account`, {});
const SUBJECTS = Array.from({ length: N }, (_, i) => W0.placementId(i));
const OTHERS = Array.from({ length: K }, (_, k) => W0.placementId(N + 10 + k));
const seed = (e: string, a: string, v: string | number) => ({ op: "assert" as const, entityId: e, attribute: a, value: triplexValue(a, v), validFrom: 0 });
const w0Facts = (s: string, expires?: string) => [
  seed(s, "startDate", "2026-10-01"), seed(s, "bgcStatus", "clear"), seed(s, "weeklyMinutes", 2400), seed(s, "location", "loc:st"),
  seed(s, "payRateCents", 1660), seed(s, "baselinePayRateCents", 1660),
  ...(expires ? [seed(s, "documents", s + "/doc:a"), seed(s + "/doc:a", "docType", "ead"), seed(s + "/doc:a", "expiresOn", expires)] : []),
];
await store.input("storm-seed", { kind: "baseline", at: valid }, [
  // the roster in pages of the census width (64), as the account's install reads it
  ...Array.from({ length: Math.ceil(SUBJECTS.length / width) }, (_, j) =>
    fact(rosterRoot(j), "lazy/members", SUBJECTS.slice(j * width, j * width + width))),
  fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
  seed("loc:st", "jurisdiction", "jur:st"), seed("loc:st", "localMinWageCents", 1700), seed("jur:st", "stateMinWageCents", 1650),
  ...SUBJECTS.flatMap((s, i) => w0Facts(s, i % 5 === 0 ? "2023-07-19" : undefined)), ...OTHERS.flatMap((s) => w0Facts(s, "2025-11-30")),
]);
const a = new JoinedAccount(store);
await a.install(SUBJECTS, valid);
const values = await Archive.open(a, new BulkQueue(1));
const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
const notices = new RecordedNotices(noticeArchive);
await a.publish("storm-r1-" + RUN, largeRelease(W0.R1.doc, parseShape("forms=2,policies=2,permille=1000")), valid, "owed", undefined, { sources: "census" });
const r1 = (await a.notices.observe()).value.sequence;
assert.equal((await values.runValues(r1)).status, "stored");
await notices.record(r1);
let k = 0;
const removeNext = async () => {
  const id = OTHERS[k++]! + "/doc:a";
  const ids = (await peer.rows(db, { entityIds: [id] })).filter((r) => r.attribute === "expiresOn").map((r) => r.id);
  return peer.erase(db, "storm-remove-" + k + "-" + RUN, ids.map((x) => ({ id: x })));
};
type Cursor = { event: number; restart?: number; since?: number };
const cursor = async () => (await noticeArchive.db.get<Cursor>("notice-progress", await noticeArchive.store.head())).value;

// 2. baseline
await removeNext();
const [q0, f0, t0] = [requests, noticeArchive.admitted.frames, performance.now()];
await notices.record(r1);
const baseline = { ms: Math.round(performance.now() - t0), frames: noticeArchive.admitted.frames - f0, requests: requests - q0,
  census: N, cursor: await cursor() };
print("baseline", baseline);

// 3. the storm
const interval = Math.max(50, Math.floor(baseline.ms / 4));
const duration = Math.min(60_000, baseline.ms * 6);
let storming = true;
const removals: { asked: number; at: number; seq: number }[] = [];
const tStorm = performance.now();
const remover = (async () => {
  while (performance.now() - tStorm < duration && k < K) {
    const asked = Math.round(performance.now() - tStorm);
    const r = await removeNext();
    removals.push({ asked, at: Math.round(performance.now() - tStorm), seq: r.seq });
    await sleep(interval);
  }
  storming = false;
})();
const restarts = new Set<number>();
let completed = 0;
const refusals: Record<string, number> = {};
const firstMessages: Record<string, string> = {};
// every record() call: when it started and ended (ms into the storm), and how it ended
const calls: { t0: number; t1: number; ok: boolean; kind?: string; restart?: number }[] = [];
while (storming) {
  const t0 = Math.round(performance.now() - tStorm);
  let ok = false, kind: string | undefined;
  try {
    await notices.record(r1);
    ok = true;
    if (storming) completed++;
  } catch (e) {
    // each refusal by its kind: the error's name and the first words of its message (and of its cause, for a ReadError)
    const err = e as Error & { cause?: unknown };
    const cause = err?.cause instanceof Error ? " <- " + err.cause.message : "";
    kind = (err?.name ?? "Error") + ": " + String(err?.message ?? "").split(/[@(]/)[0]!.trim().slice(0, 80);
    refusals[kind] = (refusals[kind] ?? 0) + 1;
    firstMessages[kind] ??= (String(err?.message ?? "") + cause).slice(0, 300);
  }
  const c = await cursor();
  if (c.restart !== undefined) restarts.add(c.restart);
  calls.push({ t0, t1: Math.round(performance.now() - tStorm), ok, ...(kind ? { kind } : {}), ...(c.restart !== undefined ? { restart: c.restart } : {}) });
}
await remover;
const storm = { interval, durationMs: Math.round(performance.now() - tStorm), removals: removals.length,
  restartsBegun: restarts.size, snapshotsCompleted: completed, refusals, firstMessages, lastRemovalSeq: removals.at(-1)?.seq ?? null };
print("storm", storm);
// each completion during the storm: the removal-free window it ran in (the last removal committed before it ended, the
// next one after it)
const completions = calls.filter((c) => c.ok && c.t1 <= (removals.at(-1)?.at ?? 0) + interval).map((c) => {
  const before = removals.filter((r) => r.at <= c.t1).at(-1), after = removals.find((r) => r.at > c.t1);
  return { ...c, lastRemovalBefore: before ?? null, nextRemoval: after ?? null,
    quietMsBeforeEnd: before ? c.t1 - before.at : null };
});
const gaps = removals.slice(1).map((r, i) => r.at - removals[i]!.at);
print("storm-detail", { removals, calls, completions, gapMs: { min: Math.min(...gaps), max: Math.max(...gaps),
  mean: Math.round(gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length)) } });
const starved = completed === 0 && interval < baseline.ms;
console.log("ACT11_STORM " + (starved ? "STARVED" : "NOT-STARVED") + " " + text({ census: N, snapshotMs: baseline.ms, interval,
  removals: storm.removals, restartsBegun: storm.restartsBegun, snapshotsCompleted: completed }));

// 4. after the storm
const t1 = performance.now();
let after = "completed";
try { await notices.record(r1); } catch (e) { after = "failed " + String((e as Error)?.name); }
const c = await cursor();
print("after-storm", { after, ms: Math.round(performance.now() - t1), cursor: c });
console.log("ACT11_STORM_AFTER " + after + " " + Math.round(performance.now() - t1) + "ms restart=" + c.restart);
peer.close();
// The exit status carries the recovery (the starvation is a stated limit, printed): 0 exactly when the recorder
// completed once the removals stopped.
process.exit(after === "completed" ? 0 : 1);
