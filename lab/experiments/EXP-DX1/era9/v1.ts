// [DX-ERA9, second pass, V1 and item 3] No subject is stopped at a release the Publish accepted, whatever its expired
// documents, and every settlement frame is priced at least at the bytes it sends. The account of era9/f1r.ts (W0 format,
// subjects X, Y, Z; Y holds one expired document, Z none; the setting declared on every database; the archive and
// ledgers in parts by the option itself), X holding D expired documents. Cases (V1_CASES, comma separated):
//   docs:F:D     releases of F, F-1 and 20 forms, each settled and recorded.
//   grow:F:D:D2  the review's grow case: X holds D at a release of F forms, then D2 (its other documents expired by
//                then) at releases of F-1, 20 and 21 forms published later: its kept set grows in one event.
//   kept:F:D     the review's kept case: a release of F forms; every one of X's document values removed (keys
//                deleted); releases of F-1, F-2, 20 and 21 forms: X keeps its D notices (the owner's rule) and is
//                recorded at each.
//   big:F:D      a release of F forms (the clear cap allows about 1,680 owed items: a release accepted before the option
//                and let through by F1's exemption), then F-10 (a subset of it: the exemption's shape), then 20.
//   legacy:F:D   the way out: the first phase runs the FIRST pass's code (commit 08d819c81, era9/v1-old.ts) against the
//                same gateway: a release of 20 forms (X's ledger packed in its head, its kept set in its own row) and
//                one of F forms, at which X (D >= 58) is stopped LedgerFull; then this code: releases of F-1 and 20
//                forms, no removal. X is recorded at the first, and the first pass's rows are retracted at the second.
// After every release each subject's state is printed (`V1_STATE`: parts, kept set from the head, the first pass's kept
// row, a named stop, generation). Checked, each a line `V1_CHECK <case> <check> ok|FAILED <detail>`: every release
// settled and recorded; no `recorded-stopped:` row for any subject after any release this code recorded; X's kept set
// as expected (D, D2, or D after the removal); and over every settlement frame (DX_ACT7_FRAME_COUNTERS=1) no request
// larger than the frame's estimated wire (`V1_FRAMES`). Then `V1_VERDICT OK|FAILED`, the pass mark; the exit status is
// 0 exactly when it is OK. Run by era5/run.sh: ERA5_DRIVER=../era9/v1.ts ERA5_EXTRA_ENV="DX_ACT7_FRAME_COUNTERS=1".
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { runtimeApi } from "../../../bench/lib/triplex.ts";
import { W0, triplexValue } from "../../../bench/lib/w0-world.ts";
import { derivedSealOn } from "../../../bench/lib/derived-seal.ts";
import { readLedgers } from "../actv-lazy/join/ledger-parts.ts";
import { openStore, fact, type Store } from "../actv-lazy/store.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import { Archive } from "../actv-lazy/join/archive.ts";
import { BulkQueue, frameCounters } from "../actv-lazy/join/bulk.ts";
import { RecordedNotices } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { valid } from "../actv-lazy/fixture.ts";
import { rosterRoot, rosterSeal } from "../actv-lazy/read.ts";

const [out, dumpDir] = process.argv.slice(2) as [string, string];
assert(out && derivedSealOn() && process.env.DX_ACT7_FRAME_COUNTERS === "1", "v1.ts runs with TX2_DERIVED_SEAL=1 and DX_ACT7_FRAME_COUNTERS=1");
const RUN = randomUUID().slice(0, 8);
const peer = new DatomicClient(process.env.DATOMIC_URL!, 600_000);
const text = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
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
const LATER = "2027-01-04T12:00:00.000000Z";
let ok = true;
const check = (c: string, name: string, pass: boolean, detail: unknown = "") => {
  if (!pass) ok = false;
  console.log("V1_CHECK " + c + " " + name + " " + (pass ? "ok" : "FAILED " + text(detail).slice(0, 600)));
};

type Acc = Awaited<ReturnType<typeof open>>;
/** The account's three databases and writers; with `xDocs`, seeded and installed (X's first `expired` documents expired
 * before the basis, the rest by LATER). */
async function open(name: string, xDocs?: { total: number; expired: number }) {
  const store = await openStore(name);
  const a = new JoinedAccount(store);
  let xd: string[] = docsOf(X, xDocs?.total ?? 0);
  if (xDocs) {
    await peer.declareProtection(dbOf(store), ["docType", "expiresOn"], true);
    await requireSealed(store);
    const docs = xd.map((id, k) => ({ id, type: "ead", expires: k < xDocs.expired ? "2025-12-" + String(10 + (k % 18)).padStart(2, "0")
      : "2026-12-" + String(1 + ((k - xDocs.expired) % 28)).padStart(2, "0") }));
    await store.input("v1-seed", { kind: "baseline", at: valid }, [
      fact(rosterRoot(0), "lazy/members", SUBJECTS), fact("members/seal", "lazy/roster-seal", rosterSeal(SUBJECTS)),
      seed("loc:era5", "jurisdiction", "jur:era5"), seed("loc:era5", "localMinWageCents", 1700), seed("jur:era5", "stateMinWageCents", 1650),
      ...facts(X, docs), ...facts(Y, [{ id: Y + "/doc:a", type: "ead", expires: "2025-12-29" }]),
      ...facts(Z, [{ id: Z + "/doc:a", type: "ead", expires: "2027-08-15" }]),
    ]);
    await a.install(SUBJECTS, valid);
  }
  const values = await Archive.open(a, new BulkQueue(1));
  const noticeArchive = await Archive.open(a, new BulkQueue(1), "notices");
  if (xDocs) (await requireSealed(values.store), await requireSealed(noticeArchive.store));
  return { store, a, values, noticeArchive, notices: new RecordedNotices(noticeArchive), xDocs: xd };
}
const closeAll = async (acc: Acc) => { for (const s of [acc.store, acc.values.store, acc.noticeArchive.store]) await s.close().catch(() => {}); };
const state = async (acc: Acc) => {
  const at = await acc.noticeArchive.store.head();
  const led = await readLedgers(acc.noticeArchive.db, SUBJECTS, at);
  const docs = await acc.noticeArchive.db.rows<unknown>(SUBJECTS.flatMap((s) => ["recorded-generation:" + s, "recorded-stopped:" + s, "recorded-kept:" + s]), at);
  return Object.fromEntries(SUBJECTS.map((s) => [s, {
    parts: led.get(s)?.parts.length ?? 0,
    head: led.get(s)?.fresh ? "own" : led.get(s)?.head === undefined ? null : "first-pass",
    kept: led.get(s)?.kept?.length ?? null,
    keptRow: ((docs.get("recorded-kept:" + s)?.value as string[] | undefined) ?? null)?.length ?? null,
    stopped: docs.get("recorded-stopped:" + s)?.value ?? null,
    generation: (docs.get("recorded-generation:" + s)?.value as number | undefined) ?? 0,
  }]));
};
/** Publish, settle and record one release; report and check the state after it. */
async function step(c: string, acc: Acc, tag: string, forms: number, at = valid, keptX?: number) {
  let settlement: unknown = null, recorder: unknown = null;
  const seq = await acc.a.publish(`v1-${c}-${tag}-${RUN}`, release(forms), at, "owed", undefined, { sources: "census" })
    .then(async () => (await acc.a.notices.observe()).value.sequence, (e) => "REFUSED " + (e as Error).constructor.name + ": " + short(e));
  if (typeof seq === "number") {
    settlement = await acc.values.runValues(seq).then((p) => p.status, (e) => "FAILED: " + short(e));
    recorder = await acc.notices.record(seq).then(() => "recorded", (e) => "FAILED: " + short(e));
  }
  const s = await state(acc);
  console.log("V1_STATE " + c + " " + text({ release: tag, forms, at: at === valid ? "basis" : "later", publish: typeof seq === "number" ? "accepted" : seq, settlement, recorder, state: s }).slice(0, 2400));
  check(c, "release-" + tag + "-recorded", typeof seq === "number" && settlement === "stored" && recorder === "recorded", { seq, settlement, recorder });
  const stopped = SUBJECTS.filter((x) => s[x]!.stopped !== null);
  check(c, "release-" + tag + "-no-stop", stopped.length === 0, { stopped: Object.fromEntries(stopped.map((x) => [x, s[x]!.stopped])) });
  if (keptX !== undefined) check(c, "release-" + tag + "-x-kept-" + keptX, s[X]!.kept === keptX, { kept: s[X]!.kept });
  return s;
}
const keyFile = (id: string) => "assertion-" + createHash("sha256").update(id).digest("hex") + ".key";
const keyFiles = () => (fs.existsSync(path.join(dumpDir, "authority")) ? fs.readdirSync(path.join(dumpDir, "authority"), { recursive: true }).map(String) : []);
async function remove(acc: Acc, entities: string[], attrs: string[], tag: string) {
  const db = dbOf(acc.store);
  const rows = await peer.rows(db, { entityIds: entities });
  const ids = rows.filter((r) => attrs.includes(r.attribute)).map((r) => r.id);
  const erased = await peer.erase(db, "v1-remove-" + tag + "-" + RUN, ids.map((id) => ({ id })));
  let gone = false;
  for (let i = 0; i < 150 && !gone; i++) {
    gone = ids.every((id) => !keyFiles().some((f) => f.endsWith(keyFile(id))));
    if (!gone) await sleep(200);
  }
  return { seq: erased.seq, assertions: ids.length, keysGone: gone };
}
/** The first pass's source (08d819c81), for the legacy case's first phase: its lab files, with this checkout's built
 * packages and installed dependencies, and era9/v1-old.ts copied in. */
function firstPassTree() {
  const repo = process.cwd(), tree = path.join(out, "first-pass");
  if (fs.existsSync(path.join(tree, "lab"))) return tree;
  fs.mkdirSync(tree, { recursive: true });
  // the folders v1-old.ts reaches through its imports at that commit (lab/bench/lib and these of EXP-DX1)
  const dirs = ["act1", "act2", "actv-delta", "actv-lazy", "import1", "int1", "notify1", "scale1"].map((d) => "lab/experiments/EXP-DX1/" + d);
  const tar = execFileSync("git", ["-C", repo, "archive", "08d819c81", "lab/bench", ...dirs], { maxBuffer: 256 << 20 });
  execFileSync("tar", ["-x", "-C", tree], { input: tar });
  // The account's stamp (join/index.ts `selector`) hashes account.ts among its files, and of those only account.ts
  // differs between the first pass and this head: the copy runs this head's account.ts (the first pass's differs in its
  // Publish cap only, which the first phase's releases pass), so the account is stamped as this build stamps it and the
  // second phase runs on it without a re-enrolment (an install()-enrolled account cannot be re-stamped). The recorder,
  // the ledger, the frames and the estimate are the first pass's.
  fs.copyFileSync(path.join(repo, "lab/experiments/EXP-DX1/actv-lazy/join/account.ts"), path.join(tree, "lab/experiments/EXP-DX1/actv-lazy/join/account.ts"));
  fs.symlinkSync(path.join(repo, "packages"), path.join(tree, "packages"));
  fs.symlinkSync(path.join(repo, "node_modules"), path.join(tree, "node_modules"));
  fs.mkdirSync(path.join(tree, "lab/experiments/EXP-DX1/era9"), { recursive: true });
  fs.copyFileSync(path.join(repo, "lab/experiments/EXP-DX1/era9/v1-old.ts"), path.join(tree, "lab/experiments/EXP-DX1/era9/v1-old.ts"));
  return tree;
}

for (const spec of (process.env.V1_CASES ?? "docs:640:58").split(",").filter(Boolean)) {
  const [kind, n, d, d2] = spec.split(":");
  const F = Number(n), D = Number(d ?? 0);
  const t = performance.now();
  try {
    if (kind === "docs") {
      const acc = await open(`lazy-era9-v1-${kind}-${F}-${D}-${RUN}`, { total: D, expired: D });
      await step(spec, acc, "1", F, valid, D);
      await step(spec, acc, "2", F - 1, valid, D);
      await step(spec, acc, "3", 20, valid, D);
      await closeAll(acc);
    } else if (kind === "grow") {
      const D2 = Number(d2);
      const acc = await open(`lazy-era9-v1-${kind}-${F}-${D}-${D2}-${RUN}`, { total: D2, expired: D });
      await step(spec, acc, "1", F, valid, D);
      for (const [tag, forms] of [["2", F - 1], ["small-20", 20], ["small-21", 21]] as const) await step(spec, acc, tag, forms, LATER, D2);
      await closeAll(acc);
    } else if (kind === "kept") {
      const acc = await open(`lazy-era9-v1-${kind}-${F}-${D}-${RUN}`, { total: D, expired: D });
      await step(spec, acc, "1", F, valid, D);
      const removal = await remove(acc, acc.xDocs, ["docType", "expiresOn"], "x");
      console.log("V1_STATE " + spec + " " + text({ removal }));
      check(spec, "removal-keys-gone", removal.keysGone && removal.assertions === 2 * D, removal);
      for (const [tag, forms] of [["2", F - 1], ["3", F - 2], ["small-20", 20], ["small-21", 21]] as const) await step(spec, acc, tag, forms, valid, D);
      await closeAll(acc);
    } else if (kind === "big") {
      const acc = await open(`lazy-era9-v1-${kind}-${F}-${D}-${RUN}`, { total: D, expired: D });
      await step(spec, acc, "1", F, valid, D);
      await step(spec, acc, "2-subset", F - 10, valid, D);
      await step(spec, acc, "3", 20, valid, D);
      await closeAll(acc);
    } else if (kind === "legacy") {
      const name = `lazy-era9-v1-${kind}-${F}-${D}-${RUN}`;
      const tree = firstPassTree();
      const first = spawnSync(process.execPath, ["--no-warnings", "--experimental-transform-types",
        path.join(tree, "lab/experiments/EXP-DX1/era9/v1-old.ts"), name, String(F), String(D)], { cwd: tree, encoding: "utf8", maxBuffer: 64 << 20 });
      fs.writeFileSync(path.join(out, "v1-old-" + D + ".log"), (first.stdout ?? "") + (first.stderr ?? ""));
      const line = (first.stdout ?? "").split("\n").find((l) => l.startsWith("V1_OLD "));
      console.log((line ?? "V1_OLD none, exit " + first.status).slice(0, 2400));
      const old = line ? JSON.parse(line.slice(7)) : undefined;
      // under the first pass X is stopped at release B (its kept set leaves its ledger no parts), Y holds its kept row
      const xAtB = old?.steps?.[1]?.state?.[X], yAtB = old?.steps?.[1]?.state?.[Y];
      check(spec, "first-pass-x-stopped", first.status === 0 && typeof xAtB?.stopped?.code === "string", { status: first.status, x: xAtB });
      check(spec, "first-pass-y-kept-row", yAtB?.kept === 1 && typeof yAtB?.head === "string", yAtB);
      // this code, no removal: X recorded at the next release (its stop retracted); the first pass's rows stay until
      // each subject's next change, then are retracted
      const acc = await open(name);
      const s1 = await step(spec, acc, "C", F - 1, valid, D);
      check(spec, "c-heads-own-first-pass-rows-stay", SUBJECTS.every((x) => s1[x]!.head === "own") && s1[Y]!.keptRow === 1, s1);
      const s2 = await step(spec, acc, "D", 20, valid, D);
      check(spec, "d-first-pass-rows-retracted", SUBJECTS.every((x) => s2[x]!.keptRow === null && s2[x]!.head === "own"), s2);
      await closeAll(acc);
      fs.rmSync(tree, { recursive: true, force: true });
    } else check(spec, "known-case", false, spec);
  } catch (e) {
    check(spec, "ran", false, short(e));
  }
  console.log("V1_SECONDS " + spec + " " + Math.round((performance.now() - t) / 100) / 10);
}
const priced = frameCounters.filter((c) => c.estimate !== null);
const over = priced.filter((c) => c.requestBytes > c.estimate!.wire);
const frames = {
  frames: priced.length, notice: priced.filter((c) => c.kind === "notice").length, sentMoreThanWire: over.length,
  maxUs: Math.max(0, ...priced.map((c) => c.estimate!.us)), over8000: priced.filter((c) => c.estimate!.us > 8000).length,
  maxRequestBytes: Math.max(0, ...priced.map((c) => c.requestBytes)),
  minWireMargin: Math.min(...priced.map((c) => c.estimate!.wire - c.requestBytes)),
  minSentMargin: Math.min(...priced.map((c) => (c.estimate!.sent ?? 0) - c.requestBytes)),
  worst: over.slice(0, 3).map((c) => ({ kind: c.kind, ops: c.estimate!.ops, wire: c.estimate!.wire, requestBytes: c.requestBytes, byKind: c.byKind })),
};
console.log("V1_FRAMES " + text(frames));
fs.writeFileSync(path.join(out, "v1-frames.jsonl"), priced.map((c) => text({ kind: c.kind, ops: c.estimate!.ops, us: c.estimate!.us,
  wire: c.estimate!.wire, sent: c.estimate!.sent, requestBytes: c.requestBytes, byKind: c.byKind, datoms: c.datoms })).join("\n") + "\n");
check("frames", "no-request-over-its-estimate", over.length === 0 && priced.length > 0, frames);
check("frames", "none-over-the-bound", frames.over8000 === 0, frames.over8000);
console.log("V1_VERDICT " + (ok ? "OK" : "FAILED"));
peer.close();
process.exit(ok ? 0 : 1);
