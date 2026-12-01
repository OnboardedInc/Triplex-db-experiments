// [DX-ERA9, F1] A subject is never stopped for good at the sealed parts cap, and a Publish that one subject could not
// be recorded under is refused at the Publish. W0 format, subjects X, Y, Z (era5/ledgers.ts's account: Y's document has
// expired, so Y holds a kept expired-document notice), the setting declared on every database, TX2_NOTICE_LEDGER=parts,
// the archive on by the option itself (no account setting). Cases (F1_CASES, comma separated):
//   keep:F   a release of F forms, settled and recorded; X's and Y's document values removed (keys deleted); a second
//            release of F-1 forms (a different release, so the account has a new event; one item of each subject
//            retires): X and Y start again in a new generation (Y with its kept notice), Z goes on.
//   over:F   a release of F forms whose sealed ledger would exceed the cap: the Publish is refused (ReleaseTooLarge, a
//            typed answer) and nothing is written (the account's notice sequence does not move).
// keep at the largest release the cap admits (f1.test.ts: 660 synthetic forms, 4 parts) is the fourth review's stuck
// case: a ledger at the cap whose subject takes its first generation and its first kept set in the same event.
// Checked, each a line `F1_CHECK <case> <name> ok|FAILED <detail>`, then `F1_VERDICT OK|FAILED` (the pass mark; exit 0
// exactly when OK): every release recorded; no `recorded-stopped:` row for any subject; the ledgers at most at the cap;
// X and Y in a new generation after the second release; the over-cap Publish refused with ReleaseTooLarge.
// Run by era5/run.sh: ERA5_DRIVER=../era9/f1.ts ERA5_EXTRA_ENV="TX2_NOTICE_LEDGER=parts" F1_CASES=keep:200,keep:660,over:700
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, triplexValue } from "../../../bench/lib/w0-world.ts";
import { counters, derivedSealOn, isRemoved, open, placeOf } from "../../../bench/lib/derived-seal.ts";
import { readLedgers, sealedPartsMax } from "../actv-lazy/join/ledger-parts.ts";
import { openStore, fact, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";

const [out, dumpDir] = process.argv.slice(2) as [string, string];
assert(out && derivedSealOn() && process.env.TX2_NOTICE_LEDGER === "parts", "f1.ts runs with TX2_DERIVED_SEAL=1 and TX2_NOTICE_LEDGER=parts");
const RUN = randomUUID().slice(0, 8);
const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const log = (kind: string, data: object = {}) => {
  const line = text({ kind, at: new Date().toISOString(), ...data });
  console.log(line);
  fs.appendFileSync(path.join(out, "f1.jsonl"), line + "\n");
};
const results: boolean[] = [];
const check = (c: string, name: string, ok: boolean, detail: unknown = {}) => {
  results.push(ok);
  console.log("F1_CHECK " + c + " " + name + " " + (ok ? "ok" : "FAILED") + " " + text(detail).slice(0, 1500));
};
const dbOf = (s: Pick<Store, "scope">) => "s2-" + Buffer.from(String(runtimeApi.DatabaseScope.test(s.scope))).toString("base64url");
const requireSealed = (s: Pick<Store, "scope">) => peer.request("POST", `/v2/db/${dbOf(s)}/derived-seal-required`, {});
const short = (e: unknown) => String((e as Error).message ?? e).replace(/\s+/g, " ").slice(0, 400);
const X = W0.placementId(0), Y = W0.placementId(1), Z = W0.placementId(2);
const SUBJECTS = [X, Y, Z];
const docOf = (s: string) => s + "/doc:a";
const seed = (e: string, a: string, v: string | number) => ({ op: "assert" as const, entityId: e, attribute: a, value: triplexValue(a, v), validFrom: 0 });
const facts = (s: string, type: string, expires: string) => [
  seed(s, "startDate", "2026-10-01"), seed(s, "bgcStatus", "clear"), seed(s, "weeklyMinutes", 2400), seed(s, "location", "loc:era5"),
  seed(s, "payRateCents", 1660), seed(s, "baselinePayRateCents", 1660), seed(s, "documents", docOf(s)),
  seed(docOf(s), "docType", type), seed(docOf(s), "expiresOn", expires),
];
const release = (forms: number) => largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`));

async function account(tag: string) {
  const store = await openStore(`lazy-era9-f1-${tag}-${RUN}`);
  await peer.declareProtection(dbOf(store), ["docType", "expiresOn"], true);
  await requireSealed(store);
  const a = new JoinedAccount(store);
  await store.input("era9-seed", { kind: "baseline", at: valid }, [
    fact(rosterRoot(0), "lazy/members", SUBJECTS), fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
    seed("loc:era5", "jurisdiction", "jur:era5"), seed("loc:era5", "localMinWageCents", 1700), seed("jur:era5", "stateMinWageCents", 1650),
    ...facts(X, "visa", "2026-02-13"), ...facts(Y, "ead", "2025-12-29"), ...facts(Z, "ead", "2027-08-15"),
  ]);
  await a.install(SUBJECTS, valid);
  const values = await Archive.open(a, new BulkQueue(1));
  const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
  await requireSealed(values.store);
  await requireSealed(noticeArchive.store);
  return { store, a, values, noticeArchive, notices: new RecordedNotices(noticeArchive) };
}
type Acc = Awaited<ReturnType<typeof account>>;
const publish = async (acc: Acc, tag: string, forms: number) => {
  await acc.a.publish(`f1-${tag}-${RUN}`, release(forms), valid, "owed", undefined, { sources: "census" });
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
  type One = { parts: number; generation: number; stopped: unknown; kept: number };
  return Object.fromEntries(SUBJECTS.map((s) => [s, {
    parts: led.get(s)?.parts.length ?? 0,
    generation: (docs.get("recorded-generation:" + s)?.value as number | undefined) ?? 0,
    stopped: docs.get("recorded-stopped:" + s)?.value ?? null,
    kept: ((docs.get("recorded-kept:" + s)?.value as string[] | undefined) ?? []).length,
  } satisfies One])) as Record<string, One>;
};
/** A subject's ledger units, and how many open as removed. */
const removedOf = async (acc: Acc, s: string) => {
  const at = await acc.noticeArchive.store.head();
  const l = (await readLedgers(acc.noticeArchive.db, [s], at)).get(s)!;
  const comp = acc.noticeArchive.source.s.comp;
  const o = await open(comp.backend!.url, l.items, l.items.map(() => placeOf(comp, s)));
  return { units: l.items.length, removed: o.filter((v) => isRemoved(v)).length };
};
const cursorArchive = async (acc: Acc) => (await acc.noticeArchive.db.rows<Record<string, unknown>>(["notice-progress"], await acc.noticeArchive.store.head())).get("notice-progress")?.value?.archive === true;
const keyFile = (id: string) => "assertion-" + createHash("sha256").update(id).digest("hex") + ".key";
const keyFiles = () => (fs.existsSync(path.join(dumpDir, "authority")) ? fs.readdirSync(path.join(dumpDir, "authority"), { recursive: true }).map(String) : []);
const closeAll = async (acc: Acc) => { for (const s of [acc.store, acc.values.store, acc.noticeArchive.store]) await s.close().catch(() => {}); };
const cap = sealedPartsMax();

for (const spec of (process.env.F1_CASES ?? "keep:200,keep:660,over:700").split(",").filter(Boolean)) {
  const [kind, n] = spec.split(":");
  const F = Number(n);
  const t = performance.now();
  try {
    const acc = await account(`${kind}-${F}`);
    if (kind === "keep") {
      const seq1 = await publish(acc, "1", F);
      const first = await step(acc, seq1);
      const s1 = await state(acc);
      const db = dbOf(acc.store);
      const rows = await peer.rows(db, { entityIds: [docOf(X), docOf(Y)] });
      const ids = rows.filter((r) => r.attribute === "docType" || r.attribute === "expiresOn").map((r) => r.id);
      const erased = await peer.erase(db, "f1-remove-" + RUN + "-" + F, ids.map((id) => ({ id })));
      let gone = false;
      for (let i = 0; i < 150 && !gone; i++) {
        gone = ids.every((id) => !keyFiles().some((f) => f.endsWith(keyFile(id))));
        if (!gone) await sleep(200);
      }
      const removedUnits = await removedOf(acc, X);
      const seq2 = await publish(acc, "2", F - 1);
      const second = await step(acc, seq2);
      const s2 = await state(acc);
      const archived = await cursorArchive(acc);
      log("case", { spec, cap, first, second, removal: { seq: erased.seq, assertions: ids.length, keysGone: gone }, removedUnits, after1: s1, after2: s2, cursorArchive: archived, sequences: [seq1, seq2] });
      check(spec, "recorded", first.recorder === "recorded" && second.recorder === "recorded" &&
        ![first.settlement, second.settlement].some((x) => String(x).startsWith("FAILED")), { first, second });
      check(spec, "no-stop", SUBJECTS.every((s) => s1[s]!.stopped === null && s2[s]!.stopped === null),
        Object.fromEntries(SUBJECTS.map((s) => [s, [s1[s]!.stopped, s2[s]!.stopped]])));
      check(spec, "at-most-cap", SUBJECTS.every((s) => s1[s]!.parts <= cap && s2[s]!.parts <= cap),
        { cap, parts: Object.fromEntries(SUBJECTS.map((s) => [s, [s1[s]!.parts, s2[s]!.parts]])) });
      check(spec, "removed-before", gone && removedUnits.units > 0 && removedUnits.removed === removedUnits.units, { removal: erased.seq, keysGone: gone, X: removedUnits });
      check(spec, "new-generation", seq2 > seq1 && s2[X]!.generation === erased.seq && s2[Y]!.generation === erased.seq && s2[Z]!.generation === 0,
        { removal: erased.seq, sequences: [seq1, seq2], generations: Object.fromEntries(SUBJECTS.map((s) => [s, s2[s]!.generation])), keptY: [s1[Y]!.kept, s2[Y]!.kept] });
      check(spec, "archive-on", archived, {});
    } else if (kind === "over") {
      const before = (await acc.a.notices.observe().catch(() => undefined))?.value.sequence ?? 0;
      const refused = await publish(acc, "over", F).then((seq) => "accepted at " + seq, (e) => (e as Error).constructor.name + ": " + short(e));
      const after = (await acc.a.notices.observe().catch(() => undefined))?.value.sequence ?? 0;
      log("case", { spec, cap, refused, sequence: [before, after] });
      check(spec, "refused-typed", refused.startsWith("ReleaseTooLarge") && after === before, { refused, sequence: [before, after] });
    }
    await closeAll(acc);
  } catch (e) {
    check(spec, "ran", false, { error: short(e) });
  }
  log("seconds", { spec, seconds: Math.round((performance.now() - t) / 100) / 10 });
}
const ok = results.length > 0 && results.every(Boolean);
log("verdict", { ok, sealCounters: counters, run: RUN });
console.log("F1_VERDICT " + (ok ? "OK" : "FAILED"));
peer.close();
process.exit(ok ? 0 : 1);
