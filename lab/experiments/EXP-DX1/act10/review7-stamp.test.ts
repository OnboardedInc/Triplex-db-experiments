// [DX-ACT10, seventh review] B2's fix (the re-stamp also guarded on the release log and the calendar root), attacked
// with more seeds and both orders. Copied from review6-stamp.test.ts (the sixth review's S1). The harness (one
// build's classes, a fresh database with one held account) is round6.test.ts's, copied. Real code over memstore.ts, in
// process, diagnostic only. Needs another build of this checkout (act10/stamp-trees.sh):
//   STAMP_A=<out>/comment/lab/experiments/EXP-DX1 node --experimental-strip-types --test lab/experiments/EXP-DX1/act10/review7-stamp.test.ts
// S2: the re-stamp racing a `schedule` by the old build, as the sixth review's S1, in 240 seeds and both orders.
import assert from "node:assert/strict";
import { test } from "node:test";
import { W0 } from "../../../bench/lib/w0-world.ts";
import { JoinedAccount } from "../actv-lazy/join/account.ts";
import type { Permits } from "../actv-lazy/join/account-settings.ts";
import { selector } from "../actv-lazy/join/index.ts";
import { heldAccount, MemDb, memStore, Proc, seedAccount } from "./memstore.ts";

const validTime = W0.POPULATION_VALID_TIME;
const NONE: Permits = { accountKeys: false, frameGuards: false, ledgerCap: false };
const STAMP_A = process.env.STAMP_A;
let serial = 0;
process.env.TX2_PUBLISH_BESIDE = "1";
process.env.TX2_ENROL_BESIDE_SAVES = "1";
for (const k of ["TX2_ACCOUNT_KEYS", "TX2_SETTLE_FRAME_GUARDS", "TX2_LEDGER_CAP_AT_PUBLISH", "TX2_NOTICE_LEDGER", "TX2_RELEASE_DOCS"]) delete process.env[k];
type Build = { name: string; JoinedAccount: any; selector: string };
const here: Build = { name: "this", JoinedAccount, selector };
async function world(people = 2, maxYield = 0) {
  const db = new MemDb("act10-r6s-" + ++serial + "-" + process.pid, 6900 + serial);
  db.maxYield = maxYield;
  const cut = await seedAccount(db, "acct-u", people);
  const held = heldAccount("acct-u", people, cut);
  const proc = (name: string) => { const p = new Proc(db, name); p.permits = NONE; return p; };
  const account = (b: Build, name: string) => new b.JoinedAccount(memStore(proc(name), held) as any);
  return { db, held, proc, account };
}
const journal = async (db: MemDb) => (await db.comp.feedPage(0, 1_000_000)).transactions as any[];
const outcome = (p: Promise<any>) => p.then((v) => ({ ok: true as const, value: v }), (e: any) => ({ ok: false as const, error: String(e?.constructor?.name),
  message: String(e?.message).split("\n")[0]!.slice(0, 200) }));

test("S2: the re-stamp racing the old build's schedule, 240 seeds, both orders (either side given a head start of 0 to 40 turns), every store yield from 1 to 6", { skip: !STAMP_A }, async () => {
  const A: Build = { name: "comment", JoinedAccount: (await import(STAMP_A + "/actv-lazy/join/account.ts")).JoinedAccount,
    selector: (await import(STAMP_A + "/actv-lazy/join/index.ts")).selector };
  const effective = "2026-12-01T00:00:00.000000Z";
  const counts = { seeds: 0, both: 0, scheduleOnly: 0, restampOnly: 0, neither: 0, restampRefusedNamingIt: 0, scheduleRefused: 0 };
  const bad: unknown[] = [];
  for (let seed = 0; seed < 240; seed++) {
    const w = await world(2, 0);
    await w.account(A, "a-enrol").installHeld(validTime);
    w.db.maxYield = 1 + (seed % 6);
    const lag = Math.floor(seed / 6) % 41, restampFirst = seed % 2 === 0;
    const wait = async () => { for (let k = 0; k < lag; k++) await new Promise((r) => setImmediate(r)); };
    const sch = async () => { if (restampFirst) await wait(); return outcome(w.account(A, "a-schedule").schedule("sched-" + seed, W0.R2.doc, validTime, effective)); };
    const rst = async () => { if (!restampFirst) await wait(); return outcome(w.account(here, "b-restamp").restamp()); };
    const [s1, r1] = await Promise.all([sch(), rst()]);
    w.db.maxYield = 0;
    const txs = await journal(w.db);
    const scheduled = txs.filter((t) => String(t.commandId).includes("sched-" + seed) && t.actor === "lazy/join").length;
    const restamped = txs.filter((t) => String(t.commandId).startsWith("account-restamp:")).length;
    counts.seeds++;
    if (scheduled && restamped) { counts.both++; bad.push({ seed, s1, r1 }); }
    else if (scheduled) counts.scheduleOnly++;
    else if (restamped) counts.restampOnly++;
    else counts.neither++;
    if (!r1.ok && r1.error === "RestampRefused" && /scheduled releases at/.test(r1.message)) counts.restampRefusedNamingIt++;
    if (!s1.ok) counts.scheduleRefused++;
  }
  console.log("[S2] " + JSON.stringify(counts));
  if (process.env.ACT10_R7_OUT) (await import("node:fs")).appendFileSync(process.env.ACT10_R7_OUT, "[S2] " + JSON.stringify(counts) + "\n");
  assert.equal(counts.both, 0, "both landed: " + JSON.stringify(bad.slice(0, 3)));
});
