// [DX-ACT10, sixth review] The re-stamp route (Y2's fix) against the old build's other account writes. The harness (one
// build's classes, a fresh database with one held account) is round6.test.ts's, copied. Real code over memstore.ts, in
// process, diagnostic only. Needs another build of this checkout (act10/stamp-trees.sh):
//   STAMP_A=<out>/comment/lab/experiments/EXP-DX1 node --experimental-strip-types --test lab/experiments/EXP-DX1/act10/review6-stamp.test.ts
// S1: the re-stamp racing a `schedule` by the old build (interleaved, 24 seeds). The re-stamp refuses while a scheduled
// release is not past (`owes().scheduled`), and is guarded on `join-meta`, the notice tail and the origin row only;
// `schedule` writes the release log and the calendar, none of those three. Whether an account ends re-stamped while it
// holds a release the old build scheduled, and what the new build then does with it at its instant.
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

test("S1: the re-stamp racing a schedule by the old build (interleaved): can the account end re-stamped while it holds the old build's scheduled release?", { skip: !STAMP_A }, async () => {
  const A: Build = { name: "comment", JoinedAccount: (await import(STAMP_A + "/actv-lazy/join/account.ts")).JoinedAccount,
    selector: (await import(STAMP_A + "/actv-lazy/join/index.ts")).selector };
  assert.notEqual(A.selector, selector);
  const effective = "2026-12-01T00:00:00.000000Z";
  const rows: Record<string, unknown>[] = [];
  for (let seed = 0; seed < 24; seed++) {
    const w = await world(2, 0);
    await w.account(A, "a-enrol").installHeld(validTime);
    w.db.maxYield = 1 + (seed % 6);
    const lag = (seed % 2) * (3 + seed);
    const late = async () => { for (let k = 0; k < lag; k++) await new Promise((r) => setImmediate(r)); return outcome(w.account(here, "b-restamp").restamp()); };
    const [sch, restamp] = await Promise.all([outcome(w.account(A, "a-schedule").schedule("sched-" + seed, W0.R2.doc, validTime, effective)), late()]);
    w.db.maxYield = 0;
    const txs = await journal(w.db);
    const scheduled = txs.filter((t) => String(t.commandId).includes("sched-" + seed) && t.actor === "lazy/join").length;
    const restamped = txs.filter((t) => String(t.commandId).startsWith("account-restamp:")).length;
    const status = await w.account(here, "b-status").stampStatus();
    const row: Record<string, unknown> = { seed, schedule: sch.ok ? "scheduled" : sch.error, restamp: restamp.ok ? (restamp.value.restamped ? "restamped" : "no-op") : restamp.error,
      scheduledLanded: scheduled, restampLanded: restamped, currentAfter: status.current, owesScheduledAfter: status.owes.scheduled };
    // Both landed: the new build now owns an account holding a release the old build scheduled. Its instant: the new
    // build's tick activates it (under its own code) and publishes the activation.
    if (scheduled && restamped) {
      const later = "2026-12-02T00:00:00.000000Z";
      row.newBuildAdvance = (await outcome(w.account(here, "b-advance").advance(later))).ok ? "advanced" : "refused";
      const after = await w.account(here, "b-status-2").stampStatus();
      row.owesScheduledAtEnd = after.owes.scheduled;
      const tail = (await w.account(here, "b-tail").notices.observe()).value.sequence;
      row.tailAtEnd = tail;
    }
    rows.push(row);
  }
  console.log("[S1] " + JSON.stringify(rows));
  const both = rows.filter((r) => r.scheduledLanded && r.restampLanded);
  console.log("[S1-summary] " + JSON.stringify({ seeds: rows.length, both: both.length, scheduleOnly: rows.filter((r) => r.scheduledLanded && !r.restampLanded).length,
    restampOnly: rows.filter((r) => !r.scheduledLanded && r.restampLanded).length }));
  // The rule the re-stamp states: it never moves an account that owes work under its stamp (a scheduled release not past).
  assert.equal(both.length, 0, "the account ended re-stamped while it held the old build's scheduled release in " + both.length + " of 24 seeds");
});
