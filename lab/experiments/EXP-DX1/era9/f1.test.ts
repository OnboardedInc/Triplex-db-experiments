// [DX-ERA9, F1] The sealed ledger's parts cap, priced with the real closing piece: no gateway, no database; the ops are
// built as the recorder builds them and priced by the writer's own estimate (frames.ts `frameEstimate`, the bound the
// recorder's split check applies). Fails when a ledger the writer may write could not be changed again in one frame.
//   node --disable-warning=ExperimentalWarning --experimental-transform-types --test lab/experiments/EXP-DX1/era9/f1.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { Documents, type Op, type Row } from "../notify1/store.ts";
import { FrameTooLarge, frameEstimate } from "../actv-lazy/join/frames.ts";
import {
  keptRoom, largestCursor, ledgerChangeUnits, ledgerChunkBytes, ledgerKey, ledgerPartValueMax, ledgerPartsMax,
  longestSubject, noticeItems, sealedClosingPiece, sealedPartsMax, worstLedgerStates, type Ledger, type LedgerHead,
} from "../actv-lazy/join/ledger-parts.ts";
import { ledgerChunkData, ledgerChunks, sealedLedgerParts } from "../actv-lazy/join/recorded.ts";
import { largeRelease, parseShape } from "../actv-lazy/join/large-release.ts";
import { W0, sha256 } from "../../../bench/lib/w0-world.ts";

const safe = Number.MAX_SAFE_INTEGER;
const db = new Documents({ scopeName: "f1-test" } as never, "settlement-notices-" + "x".repeat(24));
const id = "f".repeat(40);
const row = <T,>(key: string, value: T): Row<T> => ({ key, id, at: safe, value }) as Row<T>;
// a sealed unit as large as a part may hold (the writer reseals a chunk smaller when its part would not fit); sealed
// bytes do not compress, and `pack` compresses, so the unit is pseudo-random text
const noise = (n: number, seed: string) => {
  let s = "";
  for (let k = 0; s.length < n; k++) s += Buffer.from(sha256(seed + ":" + k), "hex").toString("base64url");
  return s.slice(0, n);
};
const unit = (i: number) => "tdx2." + noise(ledgerPartValueMax() - 40, "unit" + i);
const oldLedger = (parts: number): Ledger => ({
  items: Array.from({ length: parts }, (_, i) => "old-" + i) as never,
  head: row<LedgerHead>(ledgerKey(longestSubject), { parts, event: safe, chars: safe, sha: "0".repeat(64), form: "units" }) as never,
  parts: Array.from({ length: parts }, (_, i) => row("p" + i, "x")),
});
const keptIds = (n: number) => Array.from({ length: n }, (_, i) => "wi:" + sha256("t" + i));
/** The closing piece exactly as the recorder builds it (recorded.ts `sealedCandidates`): the ledger change from
 * `ledgerChangeUnits`, the generation and kept-set changes, a named stop retracted, and the cursor change. */
function recorderPiece(oldParts: number, newParts: number, kept: number): Op[] {
  const change = ledgerChangeUnits(db, longestSubject, safe, oldLedger(oldParts), Array.from({ length: newParts }, (_, i) => unit(i)), "parts", [], kept);
  return [
    ...change.closing,
    ...db.change("recorded-generation:" + longestSubject, row("g", safe), safe),
    ...db.change("recorded-kept:" + longestSubject, row("k", keptIds(kept)), keptIds(kept)),
    { op: "retract", id },
    ...db.change("notice-progress", row("notice-progress", largestCursor), largestCursor),
  ];
}

test("the cap: a ledger of sealedPartsMax() parts can be changed again with everything at its largest, one more cannot", () => {
  const max = sealedPartsMax();
  assert(max >= 2, "a subject owing 200 forms takes 2 parts");
  assert(frameEstimate(sealedClosingPiece(max, keptRoom)).fits);
  assert(!frameEstimate(sealedClosingPiece(max + 1, keptRoom)).fits);
  // the recorder's own piece, from a ledger at the cap to one at the cap, is within the priced one
  for (const k of [0, 1, keptRoom]) {
    const real = frameEstimate(recorderPiece(max, max, k));
    assert(real.fits, "the recorder's closing piece at the cap does not fit (kept " + k + "): " + real.us + " us");
    assert(real.us <= frameEstimate(sealedClosingPiece(max, keptRoom)).us + 1);
  }
  console.log(JSON.stringify({ sealedPartsMax: max, keptRoom, ledgerPartsMax: ledgerPartsMax(),
    us: frameEstimate(sealedClosingPiece(max, keptRoom)).us, next: frameEstimate(sealedClosingPiece(max + 1, keptRoom)).us }));
});

test("the writer never writes more parts than the cap, and fewer for a kept set larger than the room", () => {
  const max = sealedPartsMax();
  assert.doesNotThrow(() => ledgerChangeUnits(db, longestSubject, safe, oldLedger(0), Array.from({ length: max }, (_, i) => unit(i)), "parts", [], keptRoom));
  assert.throws(() => ledgerChangeUnits(db, longestSubject, safe, oldLedger(0), Array.from({ length: max + 1 }, (_, i) => unit(i)), "parts", [], 0),
    (e: unknown) => e instanceof FrameTooLarge && /ledger needs/.test((e as Error).message));
  const big = 4 * keptRoom, fewer = sealedPartsMax(big);
  assert(fewer < max);
  assert(frameEstimate(recorderPiece(fewer, fewer, big)).fits);
  assert.throws(() => ledgerChangeUnits(db, longestSubject, safe, oldLedger(0), Array.from({ length: fewer + 1 }, (_, i) => unit(i)), "parts", [], big),
    (e: unknown) => e instanceof FrameTooLarge);
});

test("a part: the largest sealed chunk fits with the largest cursor (Y1)", () => {
  const max = ledgerPartValueMax();
  const chunk = ledgerChunkData({ start: 0, items: [] }).length; // header only; a full chunk is ledgerChunkBytes
  assert(chunk < ledgerChunkBytes);
  // a sealed record of ledgerChunkBytes compressed bytes is about 11,400 characters (base64 of the record and its header)
  assert(max >= 11_600, "a part of a full chunk (about 11,400 characters) must fit: " + max);
  const part = [db.put("recorded-ledger-part:" + longestSubject + ":" + safe + ":" + safe, "A".repeat(max)), { op: "retract", id },
    db.put("notice-progress", largestCursor)];
  assert(frameEstimate(part).fits);
});

test("the Publish's capacity: 200 forms fit, and the largest release that fits is found", () => {
  const parts = (forms: number) => sealedLedgerParts(worstLedgerStates(noticeItems([largeRelease(W0.R1.doc, parseShape(`forms=${forms},policies=${forms},permille=1000`))]).items));
  assert(parts(200) <= sealedPartsMax(), "a subject owing 200 forms must keep working: " + parts(200) + " parts");
  let fit = 200;
  while (parts(fit + 10) <= sealedPartsMax()) fit += 10;
  // the chunking the writer does on the same states agrees with the count
  const states = worstLedgerStates(noticeItems([largeRelease(W0.R1.doc, parseShape(`forms=${fit},policies=${fit},permille=1000`))]).items);
  assert(ledgerChunks(states, ledgerChunkBytes).length <= sealedPartsMax());
  console.log(JSON.stringify({ forms200Parts: parts(200), largestFormsThatFit: fit, partsAtIt: parts(fit), partsAfter: parts(fit + 10) }));
});
