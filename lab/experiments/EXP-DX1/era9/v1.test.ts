// [DX-ERA9, second pass, V1 and item 3] The sealed ledger with no cap: no gateway, no database. The ops are built as the
// recorder builds them (ledger-parts.ts) and priced by the writer's own estimate with TX2_DERIVED_SEAL=1 (frames.ts
// `frameEstimate`, each retraction priced with the row the store sends). A small in-memory store applies them, so the
// ledger, its kept set and its stale parts are read back as the recorder reads them (`readLedgers`, `staleKeys`).
// Fails when the head's frame could not be written for some ledger or kept set, when a unit could not fit a frame, or
// when a ledger read back differs from what was written.
//   node --disable-warning=ExperimentalWarning --experimental-transform-types --test lab/experiments/EXP-DX1/era9/v1.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { Documents, frameSentFields, pack, sentBytes, type Op, type Row } from "../notify1/store.ts";
import { frameEstimate } from "../actv-lazy/join/frames.ts";
import {
  headKey, keptPartIds, largestCursor, ledgerCapacity, ledgerChangeUnits, ledgerKey, ledgerPartChars, ledgerPartKey,
  ledgerPartsMax, ledgerPartValueMax, legacyKeptKey,
  longestSubject, noticeItems, previousClosingPiece, previousPartsMax, readLedgers, sealedClosingPiece, sealedItemBytesMax,
  staleKeys, staleUnits, worstLedgerStates, type Ledger, type LedgerHead,
} from "../actv-lazy/join/ledger-parts.ts";
import { ledgerChunkData } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { W0, canonical, sha256 } from "../../../bench/lib/w0-world.ts";

process.env.TX2_DERIVED_SEAL = "1";
/** The compressed bytes of one item as a chunk of its own (what a part holds at least). */
const sealedItemBytes = (it: W0.ItemState) => ledgerChunkData({ start: Number.MAX_SAFE_INTEGER, items: [it] }).length;
const safe = Number.MAX_SAFE_INTEGER;
const db = new Documents({ scopeName: "v1-test" } as never, "settlement-notices-" + "x".repeat(24));
const S = longestSubject;
// sealed bytes do not compress, and `pack` compresses, so a unit is pseudo-random text as large as a part may hold
const noise = (n: number, seed: string) => {
  let s = "";
  for (let k = 0; s.length < n; k++) s += Buffer.from(sha256(seed + ":" + k), "hex").toString("base64url");
  return s.slice(0, n);
};
// the writer reseals a chunk smaller when its part (the unit packed alone) would exceed ledgerPartValueMax (recorded.ts)
const unit = (i: number, tag = "u") => {
  for (let n = ledgerPartValueMax() - 40; ; n -= 16) {
    const u = "tdx2." + noise(n, tag + i);
    if (pack([u]).length <= ledgerPartValueMax()) return u;
  }
};
const units = (n: number, tag = "u") => Array.from({ length: n }, (_, i) => unit(i, tag));
const keptIds = (n: number, tag = "k") => Array.from({ length: n }, (_, i) => "wi:" + sha256(tag + i)).sort();
const cursorRow = { key: "notice-progress", id: "f".repeat(40), at: safe, value: largestCursor } as Row<unknown>;
const cursorChange = () => db.change("notice-progress", cursorRow, largestCursor);
const generationChange = () => db.change("recorded-generation:" + S, { key: "recorded-generation:" + S, id: "f".repeat(40), at: safe, value: safe } as Row<number>, safe);
const stopRetraction = () => db.retraction({ key: "recorded-stopped:" + S, id: "f".repeat(40), value: { at: safe, code: "EvaluationFailed" } });

/** A store of rows by key (one live row per key), applying ops as a commit does. */
class Mem {
  rows = new Map<string, Row<unknown>>();
  n = 0;
  apply(ops: readonly Op[]) {
    for (const o of ops) {
      if (o.op === "retract") {
        const k = [...this.rows].find(([, r]) => r.id === o.id)?.[0];
        assert(k !== undefined, "a retraction of a row that is not live");
        this.rows.delete(k);
      } else {
        const k = o.entityId.slice(db.prefix.length);
        assert(!this.rows.has(k), "two live rows for " + k);
        this.rows.set(k, { key: k, id: "r" + ++this.n, at: this.n, value: JSON.parse(o.value.value) });
      }
    }
  }
  async rowsOf<T>(keys: string[]) {
    return new Map(keys.flatMap((k) => (this.rows.has(k) ? [[k, this.rows.get(k)! as Row<T>] as const] : [])));
  }
  get reader() {
    return { rows: <T,>(keys: string[], _at: number) => this.rowsOf<T>(keys) } as Pick<Documents, "rows">;
  }
}
/** One change of subject S at `event`, as the recorder writes it: its units (parts, kept parts, stale retractions) in
 * frames of their own beside the cursor change, then the head's frame (the closing piece, a generation change and a
 * named stop's retraction beside it). Each frame priced; returns the largest estimate. */
async function change(mem: Mem, event: number, ledgerUnits: readonly string[], kept: readonly string[]) {
  const old = (await readLedgers(mem.reader, [S], 0)).get(S)!;
  const keptBefore = old.fresh ? old.kept! : ((mem.rows.get(legacyKeptKey(S))?.value as string[] | undefined) ?? []);
  const keys = staleKeys(S, old);
  const stale = staleUnits(db, keys, await mem.rowsOf(keys));
  const c = ledgerChangeUnits(db, S, event, old, ledgerUnits, [], kept, keptBefore);
  let worst = 0;
  const unitsOut = [...c.parts.map((o) => [o]), ...c.keptParts.map((o) => [o]), ...(c.closing.length ? stale : [])];
  for (const u of unitsOut) {
    const e = frameEstimate([...u, ...cursorChange()]);
    assert(e.fits, "a unit does not fit a frame with the cursor change: " + e.us + " us, " + e.wire + " bytes");
    worst = Math.max(worst, e.us);
    mem.apply(u);
  }
  if (c.closing.length) {
    const head = frameEstimate([...c.closing, ...generationChange(), stopRetraction(), ...cursorChange()]);
    assert(head.fits && head.us <= frameEstimate(sealedClosingPiece()).us + 1, "the head's frame is over its price: " + head.us);
    mem.apply(c.closing);
  }
  return { worst, staleUnits: stale.length, changed: c.closing.length > 0 };
}

test("the head's frame fits at its largest, with every retraction priced with the row it sends", () => {
  const e = frameEstimate(sealedClosingPiece());
  assert(e.fits, "the head's frame: " + e.us + " us");
  console.log("V1_TEST head " + JSON.stringify({ us: e.us, wire: e.wire, sealedItemBytesMax: sealedItemBytesMax(),
    partValueMax: ledgerPartValueMax(), keptPartIds }));
});

test("the first pass's cap under the corrected price (reported, not used)", () => {
  const caps = Object.fromEntries([0, 8, 9, 10, 25, 26, 41, 42, 57, 58].map((k) => [k, previousPartsMax(k)]));
  const piece = frameEstimate(previousClosingPiece(1, 8));
  console.log("V1_TEST previous-cap " + JSON.stringify({ caps, onePartKept8: { us: piece.us, wire: piece.wire, fits: piece.fits } }));
});

test("every option off, the clear caps by the estimate in force, and what the corrected price would make of them (reported)", () => {
  // the one branch's own caps: computed with the option unset (its estimate, unchanged by this branch)
  delete process.env.TX2_DERIVED_SEAL;
  const before = { wholeMax: ledgerCapacity("whole"), partsMax: ledgerPartsMax() };
  process.env.TX2_DERIVED_SEAL = "1";
  // the same frames, each retraction noted with the row it sends, priced with the correction on
  const row = (key: string, value: unknown) => ({ key, id: "f".repeat(40), value });
  const cursor = () => [db.retraction(row("notice-progress", largestCursor)), db.put("notice-progress", largestCursor)];
  const whole = (n: number) => frameEstimate([db.retraction(row(ledgerKey(S), "A".repeat(n))), db.put(ledgerKey(S), "A".repeat(n)), ...cursor()]).fits;
  let lo = 0, hi = 1 << 20;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (whole(m)) lo = m; else hi = m - 1; }
  const head = (n: number) => ({ parts: n, event: safe, chars: n * ledgerPartChars, sha: "0".repeat(64) });
  const parts = (k: number) => [...Array.from({ length: k }, (_, i) => db.retraction(row(ledgerPartKey(S, safe, i), "A".repeat(ledgerPartChars)))),
    db.retraction(row(ledgerKey(S), head(k))), db.put(ledgerKey(S), head(k + 1)), ...cursor()];
  let k = 0;
  while (k < 64 && frameEstimate(parts(k + 1)).fits) k++;
  console.log("V1_TEST clear-caps " + JSON.stringify({ everyOptionOff: before, ifPricedWithWhatIsSent: { wholeMax: lo, partsMax: k } }));
  // every option off: one subject's whole ledger at the largest the check admits, replaced by one as large, beside the
  // cursor change: the one branch's estimate, and the bytes counted as sent less the smallest margin era9/price.ts
  // measured between the count and the bytes sent (2,991)
  delete process.env.TX2_DERIVED_SEAL;
  const v = "A".repeat(before.wholeMax);
  const e = frameEstimate([{ op: "retract", id: "f".repeat(26) }, db.put(ledgerKey(S), v), { op: "retract", id: "f".repeat(26) }, db.put("notice-progress", largestCursor)]);
  process.env.TX2_DERIVED_SEAL = "1";
  const counted = frameSentFields + 2 * sentBytes(db.prefix + ledgerKey(S), canonical(v)) + 2 * sentBytes(db.prefix + "notice-progress", canonical(largestCursor)) - 2991;
  console.log("V1_TEST whole-at-the-cap " + JSON.stringify({ ledgerChars: before.wholeMax, estimatedWire: e.wire, estimatedUs: e.us, countedLessMargin: counted,
    usWithThem: e.us + Math.ceil((70 * Math.max(0, counted - e.wire)) / 1024) }));
});

for (const docs of [0, 9, 10, 25, 26, 57, 58, 100, 200]) {
  test(`a subject holding ${docs} expired-document notices, its ledger at 1, 6 and 20 parts and back to 1, is never refused`, async () => {
    const mem = new Mem();
    let event = 1, worst = 0;
    for (const [n, tag] of [[1, "a"], [6, "b"], [20, "c"], [1, "d"]] as const) {
      const r = await change(mem, event++, units(n, tag), keptIds(docs));
      worst = Math.max(worst, r.worst);
      const l = (await readLedgers(mem.reader, [S], 0)).get(S)!;
      assert.equal(canonical(l.items), canonical(units(n, tag)));
      assert.deepEqual(l.kept, keptIds(docs));
      assert.equal(l.parts.length, n);
    }
    // the stored rows: one head, its parts and kept parts, the stale ones of the head before it, nothing older
    const keys = [...mem.rows.keys()];
    assert.deepEqual(keys.filter((k) => k.startsWith("recorded-ledger-part:")).map((k) => k.split(":").at(-2)).sort(),
      [...Array(20).fill("3"), "4"]);
    assert.equal(keys.filter((k) => k.startsWith("recorded-kept-part:")).length, 2 * Math.ceil(docs / keptPartIds));
    console.log("V1_TEST docs " + JSON.stringify({ docs, keptParts: Math.ceil(docs / keptPartIds), worstUnitUs: worst }));
  });
}

test("a first-pass ledger (a packed head, or a head in parts beside a kept row of 100 IDs) changes, and its rows are retracted at the next change", async () => {
  for (const legacy of ["packed", "parts"] as const) {
    const mem = new Mem();
    // the largest packed head the first pass wrote is one part's characters (10,240)
    if (legacy === "packed") mem.apply([db.put(ledgerKey(S), pack(["tdx2." + noise(10_000, "P")]))]);
    else {
      const vals = units(4, "L").map((u) => pack([u]));
      mem.apply(vals.map((v, i) => db.put(ledgerPartKey(S, 7, i), v)));
      const joined = vals.join("");
      mem.apply([db.put(ledgerKey(S), { parts: 4, event: 7, chars: joined.length, sha: sha256(joined), form: "units" } satisfies LedgerHead)]);
    }
    mem.apply([db.put(legacyKeptKey(S), keptIds(100, "L"))]);
    const r1 = await change(mem, 8, units(2, "x"), keptIds(100, "L"));
    assert(r1.changed && r1.staleUnits === 0, "the first change has nothing stale yet");
    assert(mem.rows.has(ledgerKey(S)) && mem.rows.has(legacyKeptKey(S)), "the first pass's rows stay until the next change");
    const l = (await readLedgers(mem.reader, [S], 0)).get(S)!;
    assert(l.fresh && l.kept!.length === 100);
    if (legacy === "parts") assert.deepEqual((l.head!.value as LedgerHead).stale, { event: 7, parts: 4, kept: 0 });
    const r2 = await change(mem, 9, units(2, "y"), keptIds(100, "L"));
    assert(r2.changed);
    assert(!mem.rows.has(ledgerKey(S)) && !mem.rows.has(legacyKeptKey(S)), "the first pass's rows retracted");
    assert(![...mem.rows.keys()].some((k) => k.includes(":7:")), "the first pass's parts retracted");
  }
});

test("a restart inside a subject: the stale units are the same in number when some were already retracted", async () => {
  const mem = new Mem();
  await change(mem, 1, units(3, "a"), keptIds(200));
  await change(mem, 2, units(3, "b"), keptIds(200));
  const old = (await readLedgers(mem.reader, [S], 0)).get(S)!;
  const keys = staleKeys(S, old);
  const before = staleUnits(db, keys, await mem.rowsOf(keys));
  mem.apply(before[0]!); // the first one landed before the restart
  const after = staleUnits(db, keys, await mem.rowsOf(keys));
  assert.equal(after.length, before.length);
  assert.equal(after[0]!.length, 0);
  assert.equal(after.filter((u) => u.length).length, before.filter((u) => u.length).length - 1);
});

test("the Publish has no limit to refuse: the largest item W0 allows packs far under what a part holds", () => {
  // W0's form IDs are "form:" and at most 32 of [a-z0-9-] (packages/w0/src/release.ts FORM_ID), 8,192 policies at most;
  // an item's payload names its form and a due date (worstLedgerStates), and an expired-document notice's a document
  // type and a date (packages/w0/src/kernel.ts DOCEXP)
  const items = (forms: number) => noticeItems([largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`))]).items;
  const longest = Array.from({ length: 64 }, (_, k): [string, string] => ["pol:" + noise(32, "p" + k).toLowerCase().replace(/[^a-z0-9-]/g, "a"),
    "form:" + noise(32, "f" + k).toLowerCase().replace(/[^a-z0-9-]/g, "z")]);
  const largest = (xs: readonly (readonly [string, string])[]) => Math.max(...worstLedgerStates(xs).map(sealedItemBytes));
  const docexp = sealedItemBytes({ id: "wi:" + "f".repeat(64), payload: '{"docType":"passport","expiresOn":"2026-12-31"}', retired: false,
    seq: 999999n, subject: S } as unknown as W0.ItemState);
  const most = Math.max(largest(items(8192)), largest(longest), docexp);
  assert(most * 10 < sealedItemBytesMax());
  console.log("V1_TEST publish " + JSON.stringify({ largestItemAt8192Forms: largest(items(8192)), longestFormIds: largest(longest),
    expiredDocument: docexp, limit: sealedItemBytesMax() }));
});
