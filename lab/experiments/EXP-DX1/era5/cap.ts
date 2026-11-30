// [DX-ERA5, fourth review, question 3] What sets the sealed ledger's parts cap, computed with the writer's own code: the
// closing piece of a sealed ledger change in parts (ledger-parts.ts `ledgerChangeUnits`: the old ledger's parts retracted
// and the head changed, in one frame, beside the cursor change), priced by the writer's own estimate (frames.ts
// `frameEstimate`, the bound the recorder's split check applies before a split subject is written). No gateway, no
// database: the ops are built exactly as the recorder builds them and only priced.
//   node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/era5/cap.ts
// Prints one JSON line per case and a verdict line. Diagnostic arithmetic of the estimate, not a measurement.
import { Documents, type Row } from "../notify1/store.ts";
import { frameEstimate, frameBoundUs } from "../actv-lazy/join/frames.ts";
import { ledgerChangeUnits, ledgerKey, ledgerPartsMax, type Ledger, type LedgerHead } from "../actv-lazy/join/ledger-parts.ts";

const db = new Documents({ scopeName: "cap-review" } as never, "settlement-notices-" + "x".repeat(24));
const hex = (c: string) => c.repeat(64);
const subject = "pl:s00000017";
// A row ID: the store's are 26 characters (its triple IDs, e.g. 01M8PSJNCEPZATM3EK8080XS6Q); the writer's own sizing and
// split check assume 40. CAP_ID_LEN chooses (default 26).
const ID_LEN = Number(process.env.CAP_ID_LEN ?? 26);
const rid = (i: number) => ("r" + String(i).padStart(ID_LEN - 1, "0")).slice(0, ID_LEN);
type Cursor = Record<string, unknown>;
// The recorder's cursor (recorded.ts `Cursor`, as noticeFrame writes it): the epoch is the account's seal (64 hex, the
// only form the setting's check accepts), parent and previous 64-hex hashes, the counters as named.
const cursor = (c: { event: number; start: number; batch: number; entries: number; erasureSeq: number; part: number }): Cursor => ({
  epoch: hex("e"), event: c.event, start: c.start, parent: hex("p"), batch: c.batch, previous: hex("q"), entries: c.entries,
  erasureSeq: c.erasureSeq, frames: "bytes", part: c.part, ledger: "parts",
});
const counters = {
  // a toy account in these gates: a few releases, thousands of deliveries
  test: { event: 3, start: 0, batch: 60, entries: 4000, erasureSeq: 2, part: 0 },
  // one deep account of a million subjects after four years: a deadline event a day (the fourth round's calendar), the
  // subject's index in the event, 200 forms owed by each subject at each of a few releases a year
  real: { event: 1500, start: 999999, batch: 40000000, entries: 4000000000, erasureSeq: 250000, part: 0 },
  // the writer's own sizing cursor's counters (ledger-parts.ts ledgerPartsMax), with a real 64-hex epoch
  sizing: { event: 999999, start: 999999, batch: 999999999, entries: 999999999999, erasureSeq: 999999, part: 999999 },
};
/** The closing piece of a change from a ledger of `oldParts` sealed parts to one of `newParts`, with `kept` held notice
 * IDs changed beside it (T1's recorded-kept, written with the ledger when it changes), and the cursor change. */
function closing(oldParts: number, newParts: number, cur: Cursor, kept: number, extra: "none" | "put" | "change" = "none") {
  const parts: Row<string>[] = Array.from({ length: oldParts }, (_, i) => ({ key: "p" + i, id: rid(i), at: 1, value: "x" }));
  const head: Row<LedgerHead> = { key: ledgerKey(subject), id: rid(9000), at: 1,
    value: { parts: oldParts, event: 2, chars: oldParts * 11400, sha: hex("s"), form: "units" } };
  const old: Ledger = { items: Array.from({ length: oldParts }, (_, i) => "old-" + i) as never, head: head as never, parts };
  // each new unit a sealed chunk of about 11,400 characters (the size class the writer fills; its content is not priced
  // in the closing piece, which names the parts only by the head's count, length and hash)
  const units = Array.from({ length: newParts }, (_, i) => "tdx2." + "A".repeat(11395 - String(i).length) + i);
  const change = ledgerChangeUnits(db, subject, 3, old, units, "parts");
  const ops = [...change.closing];
  // the kept set's first write is a put (recorded.ts 731: db.change with no row before)
  if (kept) ops.push(...db.change("recorded-kept:" + subject, undefined,
    Array.from({ length: kept }, (_, i) => String(i).padStart(64, "0"))));
  // the generation written with the ledger (recorded.ts 722-725): its first write is a put (absent means 0), a later
  // one a retraction and a put
  if (extra !== "none") ops.push(...db.change("recorded-generation:" + subject,
    extra === "change" ? ({ key: "g", id: rid(9003), at: 1, value: 1 } as never) : undefined, 2));
  const row = { key: "notice-progress", id: rid(9002), at: 1, value: cur } as Row<Cursor>;
  ops.push(...db.change("notice-progress", row, cur));
  return frameEstimate(ops);
}
const out = (o: unknown) => console.log(JSON.stringify(o));
const max = ledgerPartsMax();
out({ kind: "parts-max", ledgerPartsMax: max, frameBoundUs, idLength: ID_LEN });
const verdict: Record<string, unknown> = { ledgerPartsMax: max };
for (const [name, c] of Object.entries(counters)) {
  const cur = cursor(c);
  // the kept set (T1) as a first write (kept 1, a put) or a change; the generation as none, a first write or a change
  for (const [kept, extra] of [[0, "none"], [0, "put"], [0, "change"], [1, "none"], [1, "put"]] as const) {
    const rows: Record<string, unknown>[] = [];
    let largestChangeable = 0;
    for (let k = 1; k <= max; k++) {
      const same = closing(k, k, cur, kept, extra);
      rows.push({ oldParts: k, us: same.us, wire: same.wire, fits: same.fits });
      if (same.fits) largestChangeable = k;
    }
    // growing from max-1 parts to max parts retracts max-1 parts: allowed exactly when (max-1)-part changes fit
    const grow = closing(max - 1, max, cur, kept, extra);
    out({ kind: "closing", counters: name, cursorChars: JSON.stringify(cur).length, kept, generation: extra, largestChangeable,
      growToMax: { us: grow.us, fits: grow.fits }, rows });
    verdict[`${name}:kept${kept}:generation-${extra}`] = { largestChangeable, growToMaxFits: grow.fits };
  }
}
out({ kind: "verdict", ...verdict });
