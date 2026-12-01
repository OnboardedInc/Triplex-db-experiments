import assert from "node:assert/strict";
import { canonical } from "../../../../bench/lib/w0-world.ts";
import { bulkUs, bulkWireLimit } from "./bulk.ts";
import { frameSentFields, sentBytes, sentOfRetraction } from "../../notify1/store.ts";

// [DX-ACT4] Why: the two settlement writers packed a fixed number of subjects per frame (16 values, 4 notices), so a
// release that owes many forms made every frame exceed the writer's own bound and settlement stopped at the first one.
// `TX2_SETTLE_FRAMES=bytes` fills each frame subject by subject up to that same bound, splits a subject whose changes
// alone exceed it, and stores each subject's changes without the full answer beside them. Unset, both writers are
// exactly as before. Rejected: raising the bound (it caps how long one frame holds the single writer, which live saves
// wait behind) or a fixed smaller subject count (it would still fail for a larger release).
export type FrameMode = "count" | "bytes";
export function frameMode(value = process.env.TX2_SETTLE_FRAMES): FrameMode {
  assert(value === undefined || value === "" || value === "bytes", "TX2_SETTLE_FRAMES is unset or bytes");
  // [DX-ERA4, fourth round] under TX2_DERIVED_SEAL frames are byte-sized by themselves (ledgers in parts need them:
  // ledger-parts.ts `ledgerMode`); without the option, unset is count, exactly as before
  return value === "bytes" || process.env["TX2_DERIVED_SEAL"] === "1" ? "bytes" : "count";
}

/** The writer's own bound, as `Archive.write` checks it before a frame is queued. */
export const frameBoundUs = 8000;
// [DX-ACT7] Why: the estimate a frame is admitted by (`bulkUs`: 3,500 µs per transaction, 45 µs per estimated row, 70 µs
// per KiB of estimated wire) is a conservative model, never measured against the transactor's own serial apply. The
// bound (8 ms of estimated service, what one frame may hold the single writer for while a live save waits) stays; the
// model's three coefficients can be set from a server's measurement with TX2_SETTLE_COST=FIXED_US,ROW_US,KIB_US (whole
// numbers), so a frame holds as much as the measured service allows. Unset: exactly `bulkUs`. Safe to change between
// frames: every frame follows the durable progress row and commits only while it is unchanged, so a retried frame built
// with other coefficients is refused if the first one landed. Rejected: raising the 8 ms bound (it is the live save's
// wait) and changing the coefficients by default before the server measures them (settlement-cost run in act7/RUN2.md).
type Cost = { fixedUs: number; rowUs: number; kibUs: number };
export function settleCost(value = process.env.TX2_SETTLE_COST): Cost | undefined {
  if (value === undefined || value === "") return undefined;
  const parts = value.split(",").map(Number);
  assert(parts.length === 3 && parts.every((x) => Number.isSafeInteger(x) && x >= 0) && parts[0]! >= 500,
    "TX2_SETTLE_COST is FIXED_US,ROW_US,KIB_US (whole numbers, fixed at least 500)");
  return { fixedUs: parts[0]!, rowUs: parts[1]!, kibUs: parts[2]! };
}
const cost = settleCost();
// [DX-ERA9, second pass, item 3] Why: the estimate's wire is 4,096 bytes and 3 x the canonical JSON of the ops, which
// prices a retraction as `{op: "retract", id}`; the SDK sends the retracted row back whole and the journal's change
// record carries its value again, so a frame that retracts a sealed ledger's parts (about 11 KB each) sent up to 114,616
// bytes against 19,120 estimated (the sixth review; 111,072 against 8,989 in era9/price.ts). Under TX2_DERIVED_SEAL the
// wire is also never below what the SDK sends (notify1/store.ts `sentBytes`: per op its fields, its entity, its value as
// the row and as the change record hold it; each retraction's noted when it is built, `Documents.retraction`, and a
// retraction without that note is refused here), so no frame is priced below its bytes. Unset: exactly as before (with
// every option off the settlement frames are counted, not filled by this estimate, which only checks them).
// Rejected: replacing the 3 x term (it would price large assertions lower than before, which the transactor's time on a
// server has not been measured against), and correcting it with every option off (it would change which frames the one
// branch accepts, outside this option).
const assertSent = new WeakMap<object, number>();
function sentOf(o: { op?: unknown; entityId?: unknown; value?: { value?: unknown } }) {
  if (o.op === "retract") {
    const b = sentOfRetraction(o);
    assert(b !== undefined, "A retraction priced without the row it sends (notify1/store.ts Documents.retraction)");
    return b;
  }
  let b = assertSent.get(o);
  if (b === undefined) {
    const v = o.value?.value;
    assertSent.set(o, (b = sentBytes(String(o.entityId ?? ""), typeof v === "string" ? v : canonical(o.value ?? null))));
  }
  return b;
}
export function frameEstimate(ops: readonly unknown[]) {
  let wire = 4096 + 3 * Buffer.byteLength(canonical(ops));
  let sent = 0;
  if (process.env["TX2_DERIVED_SEAL"] === "1") {
    sent = frameSentFields;
    for (const o of ops) sent += sentOf(o as never);
    wire = Math.max(wire, sent);
  }
  const rows = ops.length * 5 + 16;
  const us = cost ? cost.fixedUs + cost.rowUs * rows + Math.ceil((cost.kibUs * wire) / 1024) : bulkUs(rows, wire);
  return { wire, us, rows: ops.length, fits: wire < bulkWireLimit && us <= frameBoundUs, sent };
}

/** A frame's candidates are the rest of the current census page of 64 subjects (frames never cross a page, so one
 * page read serves them). The writers keep the page's evaluated subjects in memory, keyed by the release, the removal
 * sequence and the page, so each subject is read and evaluated once per page however many frames the page takes; the
 * frame itself depends only on the durable progress and the data, so a retried frame is the same frame. */
export function windowOf(start: number, size: number, width: number) {
  const begin = Math.floor(start / width) * width;
  return { begin, end: Math.min(begin + width, size) };
}

/** One candidate subject: its units in order (changed values, or notice deliveries) and whether it has a closing
 * piece that must travel with its last units (the notice ledger change; values have none). */
export type Candidate<U> = { subject: string; units: readonly U[]; closing: boolean };
/** A piece of a frame: units [from, to) of candidate `index`, with its closing piece when `close`. */
export type Piece = { index: number; from: number; to: number; close: boolean };
export type Filled = {
  pieces: Piece[];
  /** Candidates fully written by this frame (the frame's end is candidate `advance` at unit `tail`). */
  advance: number;
  tail: number;
  split: boolean;
};
export class FrameTooLarge extends Error {}

/**
 * The frame rule. Subjects are taken in census order. The frame takes the longest run of whole subjects (each with its
 * remaining units and its closing piece) that, built exactly as it will be written, stays within the writer's bound;
 * the next frame starts at the first subject left out. If that subject is the first one in the frame with anything to
 * write, it alone exceeds the bound and is split: this frame also takes the longest run of its next units that fits
 * (without its closing piece), and the next frame continues it at the following unit. The closing piece goes in the
 * frame that holds the subject's last unit, or in a frame of its own after it. A single unit, or a closing piece alone,
 * that exceeds the bound is refused as before (FrameTooLarge). Both runs are found by doubling then bisection over the
 * candidate count and the unit count; every frame returned was itself checked against the bound.
 */
export function fillFrame<U>(
  candidates: readonly Candidate<U>[],
  part: number,
  fits: (pieces: readonly Piece[]) => boolean,
): Filled {
  assert(candidates.length >= 1 && part >= 0 && part <= candidates[0]!.units.length);
  const whole = (index: number): Piece => ({
    index,
    from: index === 0 ? part : 0,
    to: candidates[index]!.units.length,
    close: true,
  });
  const run = (k: number) => Array.from({ length: k }, (_, i) => whole(i));
  // Gallop (1, 2, 4, ...) then bisect, so the work follows the frame's size rather than the page's.
  let lo = 0,
    hi = 1;
  while (hi <= candidates.length && fits(run(hi))) {
    lo = hi;
    hi *= 2;
  }
  hi = Math.min(hi - 1, candidates.length);
  while (lo < hi) {
    const k = Math.ceil((lo + hi) / 2);
    if (fits(run(k))) lo = k;
    else hi = k - 1;
  }
  const pieces = run(lo);
  if (lo === candidates.length) return { pieces, advance: lo, tail: 0, split: false };
  const content = (p: Piece) => p.to > p.from || (p.close && candidates[p.index]!.closing);
  const from = lo === 0 ? part : 0;
  if (pieces.some(content)) return { pieces, advance: lo, tail: from, split: false };
  // Candidate `lo` alone exceeds the bound: the longest run of its next units that fits.
  const c = candidates[lo]!,
    remaining = c.units.length - from;
  let m = 0,
    top = 1;
  while (top <= remaining && fits([...pieces, { index: lo, from, to: from + top, close: false }])) {
    m = top;
    top *= 2;
  }
  top = Math.min(top - 1, remaining);
  while (m < top) {
    const t = Math.ceil((m + top) / 2);
    if (fits([...pieces, { index: lo, from, to: from + t, close: false }])) m = t;
    else top = t - 1;
  }
  if (m === 0)
    // [DX-ERA4, third review T2] named, so a writer under subject stops can stop that subject alone
    throw Object.assign(
      new FrameTooLarge("Subject " + c.subject + (remaining ? ": one unit" : ": its closing piece") + " alone exceeds the writer's bound"),
      { subject: c.subject },
    );
  pieces.push({ index: lo, from, to: from + m, close: false });
  return { pieces, advance: lo, tail: from + m, split: true };
}

// [DX-ACT5] Why: every settlement frame used to commit only if the whole database's head was still the one the frame
// read (one database holds every account), so beside live saves in any account frames were refused and retried. A
// frame's content depends only on the release's own cut and the writer's own durable progress (SETTLEMENT-LIVE.md
// section 2), so `TX2_SETTLE_PRECONDITION=progress` makes a frame commit only if its writer's progress row (the release's
// values progress, or the account's notice cursor) still holds exactly the facts the frame followed. Unset or `head`,
// unchanged. Rejected: a per-subject check (a save after the release's cut cannot change any frame's content) and
// keeping the head check for the first frame only (at 394 saves/s in one database it would almost never commit).
export type Precondition = "head" | "progress";
export function preconditionMode(value = process.env.TX2_SETTLE_PRECONDITION): Precondition {
  assert(
    value === undefined || value === "" || value === "head" || value === "progress",
    "TX2_SETTLE_PRECONDITION is unset, head or progress",
  );
  return value === "progress" ? "progress" : "head";
}
