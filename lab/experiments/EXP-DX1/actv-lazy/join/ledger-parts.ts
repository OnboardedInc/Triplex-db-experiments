import assert from "node:assert/strict";
import { W0, canonical, sha256 } from "../../../../bench/lib/w0-world.ts";
import { Documents, pack, unpack, type Op, type Row } from "../../notify1/store.ts";
import type { NoticeCandidate } from "./recorded.ts";
import { FrameTooLarge, frameEstimate } from "./frames.ts";
import { derivedSealOn } from "../../../../bench/lib/derived-seal.ts";

// [DX-ACT6] Why: a subject's notice ledger (the state of each of its notice work items) is one packed value, written
// whole with the subject's last deliveries. At about 200 owed forms that value alone exceeds the writer's bound (8 ms of
// estimated service, 64 KiB of estimated wire), so the frame was refused and settlement stopped. With
// `TX2_NOTICE_LEDGER=parts` (needs `TX2_SETTLE_FRAMES=bytes`) a ledger longer than one part is written as numbered parts
// before the subject's ledger head, and the head (which names the parts and the SHA-256 of the whole) is the closing
// piece: the ledger a reader sees switches from the earlier state to the new one in exactly one commit, the head's.
// Parts are ordinary units of the subject in the byte frames, so a frame never exceeds the bound, a restart in the
// middle recomputes the same parts (same old ledger, same release, same work items) and skips those the cursor already
// counts. A ledger that fits one part is written exactly as before (the same value under the same key), so the small
// release is unchanged with the option set. Unset, nothing here is used.
// Rejected: one row per item (two rows per changed item at 225 us of estimated service each: about 450 ms of writer
// time per subject at 1,000 owed forms, against about 75 ms in parts), and splitting the ledger by item across several
// commits (a reader would see a ledger half old and half new).
export type LedgerMode = "whole" | "parts";
// [DX-ERA4, fourth round] Under TX2_DERIVED_SEAL a whole ledger is sealed in one record that must fit one frame, so a
// subject owing 200 forms (era5/forms.ts) could only be stopped (LedgerFull), never served: the option therefore writes
// ledgers in parts by itself (with byte frames, frames.ts `frameMode`). `whole` can still be named, for the tests that
// show what it refuses. Without the option, unset is whole, exactly as before.
export function ledgerMode(value = process.env.TX2_NOTICE_LEDGER): LedgerMode {
  assert(value === undefined || value === "" || value === "parts" || value === "whole", "TX2_NOTICE_LEDGER is unset, parts or whole");
  if (value === "parts" || value === "whole") return value;
  return derivedSealOn() ? "parts" : "whole";
}
/** Characters of the packed ledger per part: one part with the cursor change is about 7.2 ms of estimated service. */
export const ledgerPartChars = 10240;
// [DX-ACT8, fifth review Y1] The frames are sized with the largest cursor and head any account can write, not with a
// sample: a 64-character epoch (the account's seal; `recorded.ts` refuses a longer one when it starts the cursor), every
// counter at the largest safe integer (`recorded.ts` checks each is one), and the longest subject ID a placement may
// have ("pl:" and 32 characters). So no counter an account reaches, however large or old, and no clock value can make
// a closing piece that was admitted at Publish exceed the writer's bound later. (The Z1 sizing used a 26-character
// epoch and six- to twelve-digit counters; a real 64-character seal at a large account's counters went 3 to 6 us over.)
const safe = Number.MAX_SAFE_INTEGER;
export const largestCursor = { epoch: "f".repeat(64), event: safe, start: safe, parent: "0".repeat(64), batch: safe,
  previous: "0".repeat(64), entries: safe, frames: "bytes", part: safe, ledger: "parts", erasureSeq: safe, archive: true };
export const longestSubject = "pl:" + "9".repeat(32);
/** The longest epoch a cursor may carry (an account's seal, a SHA-256 in hex). */
export const epochMax = 64;
/** The head's frame also retracts the old ledger's parts, beside the cursor change. A ledger is kept to as many parts as
 * that frame can retract within the writer's bound by the estimate in force (both its service and its wire limit, so
 * also under a calibrated TX2_SETTLE_COST): 10 by the default estimate (7,985 us; 11 would be 8,224), about 1,680 owed
 * notice items on the synthetic forms (60.8 packed characters each). So the next release can always replace it. */
export function ledgerPartsMax() {
  const db = new Documents({ scopeName: "ledger-parts-max" } as never, "settlement-notices-" + "x".repeat(24));
  const sha = "0".repeat(64);
  // [Y1] The cursor and head as large as they can be (above); retracted IDs longer than the SDK's (26 characters).
  const cursor = largestCursor;
  const head = (n: number): LedgerHead => ({ parts: n, event: safe, chars: n * ledgerPartChars, sha });
  const id = "f".repeat(40);
  const frame = (k: number) => [
    ...Array.from({ length: k }, () => ({ op: "retract" as const, id })),
    { op: "retract" as const, id },
    db.put(ledgerKey(longestSubject), head(k + 1)),
    { op: "retract" as const, id },
    db.put("notice-progress", cursor),
  ];
  let k = 0;
  while (k < 4096 && frameEstimate(frame(k + 1)).fits) k++;
  // A part itself (with the cursor change) must fit too, or nothing can be written in parts.
  const part = [db.put(ledgerPartKey(longestSubject, safe, safe), "A".repeat(ledgerPartChars)), { op: "retract" as const, id }, db.put("notice-progress", cursor)];
  assert(frameEstimate(part).fits, "One ledger part does not fit the writer's bound under this estimate");
  return Math.max(k, 1);
}
let partsMax: number | undefined;
export const ledgerKey = (subject: string) => "recorded-ledger:" + subject;
export const ledgerPartKey = (subject: string, event: number, i: number) =>
  "recorded-ledger-part:" + subject + ":" + event + ":" + i;
/** The head of a ledger written in parts. A ledger that fits one part keeps its old form: the packed string itself.
 * [DX-ERA4, second review N1] `form: "units"` (TX2_DERIVED_SEAL): each part is a packed list of one unit (a sealed
 * record of a chunk of the ledger's items, or the removed marker), so the gateway's check can read each part alone. */
export type LedgerHead = { parts: number; event: number; chars: number; sha: string; form?: "units" };
export type Ledger = { items: W0.ItemState[]; head?: Row<string | LedgerHead>; parts: Row<string>[] };

/** Every subject's ledger at `at`: the head and, for a ledger in parts, each part, joined and checked. */
export async function readLedgers(db: Pick<Documents, "rows">, subjects: readonly string[], at: number) {
  const heads = await db.rows<string | LedgerHead>(subjects.map(ledgerKey), at);
  const wanted: string[] = [];
  for (const s of subjects) {
    const h = heads.get(ledgerKey(s))?.value;
    if (h !== undefined && typeof h !== "string")
      for (let i = 0; i < h.parts; i++) wanted.push(ledgerPartKey(s, h.event, i));
  }
  const parts = new Map<string, Row<string>>();
  for (let i = 0; i < wanted.length; i += 64)
    for (const [k, r] of await db.rows<string>(wanted.slice(i, i + 64), at)) parts.set(k, r);
  const out = new Map<string, Ledger>();
  for (const s of subjects) {
    const head = heads.get(ledgerKey(s));
    if (!head) {
      out.set(s, { items: [], parts: [] });
      continue;
    }
    if (typeof head.value === "string") {
      out.set(s, { items: unpack<W0.ItemState[]>(head.value), head, parts: [] });
      continue;
    }
    const h = head.value,
      rows: Row<string>[] = [];
    // [DX-ACT8, fourth review Z1] A head may name one part: a ledger in parts that shrinks stays in parts.
    assert(Number.isSafeInteger(h.parts) && h.parts >= 1 && Number.isSafeInteger(h.event) && h.event >= 1);
    for (let i = 0; i < h.parts; i++) {
      const r = parts.get(ledgerPartKey(s, h.event, i));
      assert(r && typeof r.value === "string" && r.at <= head.at, "Ledger part missing under its head: " + s);
      rows.push(r);
    }
    const whole = rows.map((r) => r.value).join("");
    assert(whole.length === h.chars && sha256(whole) === h.sha, "Ledger parts differ from their head: " + s);
    // [DX-ERA4, second review N1] units: each part is its own packed list of units
    const items = h.form === "units" ? rows.flatMap((r) => unpack<W0.ItemState[]>(r.value)) : unpack<W0.ItemState[]>(whole);
    out.set(s, { items, head, parts: rows });
  }
  return out;
}

/** The ops that replace `old` by `items`: `parts` (written first, unreachable until the head) and `closing` (the head
 * change and the retraction of the old ledger's parts, in one commit). Pure; empty when the ledger does not change. */
export function ledgerChange(db: Documents, subject: string, event: number, old: Ledger, items: readonly W0.ItemState[]) {
  if (canonical(items) === canonical(old.items)) return { parts: [] as Op[], closing: [] as Op[] };
  const packed = pack(items),
    retire: Op[] = old.parts.map((r) => ({ op: "retract" as const, id: r.id }));
  // [DX-ACT8, fourth review Z1] Only a ledger not in parts is replaced by a whole value: then the closing piece is one
  // retraction and one value of at most a part (what `ledgerPartsMax` checks a part against). A ledger already in parts
  // stays in parts even when it shrinks to what one part holds (under the archive a ledger holds the items in force, so
  // it shrinks): its closing piece is then the retraction of its parts and a small head, the frame `ledgerPartsMax` was
  // sized for, never the old parts beside a packed ledger.
  if (packed.length <= ledgerPartChars && old.parts.length === 0)
    return { parts: [] as Op[], closing: [...retire, ...db.change(ledgerKey(subject), old.head, packed)] };
  const count = Math.max(1, Math.ceil(packed.length / ledgerPartChars));
  partsMax ??= ledgerPartsMax();
  if (count > partsMax)
    throw new FrameTooLarge(
      "Subject " + subject + ": its notice ledger needs " + count + " parts of " + ledgerPartChars + " characters (" +
        items.length + " items); at most " + partsMax + " can be replaced within the writer's bound",
    );
  const parts = Array.from({ length: count }, (_, i) =>
    db.put(ledgerPartKey(subject, event, i), packed.slice(i * ledgerPartChars, (i + 1) * ledgerPartChars)),
  );
  const head: LedgerHead = { parts: count, event, chars: packed.length, sha: sha256(packed) };
  return { parts: parts as Op[], closing: [...retire, ...db.change(ledgerKey(subject), old.head, head)] };
}

// [DX-ACT8, third review U9] The retired-item archive (the account setting `archive`, stored with every settings
// transition; follow-up 11 of PUBLISH-BESIDE-SAVES.md). Under it a subject's ledger holds only its items in force, and
// each retired item is one row of its own, keyed by subject and item ID (`retiredKey`). The kernel's fold is unchanged:
// its input is the ledger plus the archived rows of the work items that are not in the ledger (a retired item that comes
// back continues at its sequence + 1, as before), and its output is split: the items in force are the new ledger, the
// retired ones are written as archive rows. A row is only ever read by its key, and the ledger has priority over a row
// (a row left from an earlier retirement of an item now in force is not read). So a ledger is bounded by what one
// release can owe one subject, not by the account's history. Rejected: one archive value per subject (it grows with the
// history, the same lifetime limit one step later), and dropping retired items (a reappearing ID would restart at 1).
export const retiredKey = (subject: string, id: string) => "recorded-retired:" + subject + ":" + id;
// [DX-ACT8, fourth review Z4] An archive row holds no payload: the item's ID (a hash of its key, kind, rule and subject),
// its subject and its sequence, nothing else. The kernel's fold never reads a retired item's payload: an item that comes
// back is delivered at its sequence + 1 whatever its payload (RULINGS Q40h, case C78), and the payload it holds from
// then on is the new one. So every delivery and every item in force is the same as with the payload kept, and an archive
// row carries no value of a subject's facts: a removal on request has nothing to reach in it, and the removal line's
// sealing check can list the kind with the content-free ones. Rejected: keeping the payload (one more copy of a possibly
// protected value per retired item, for good) and sealing each row (a record per retired item, for a field never read).
/** A retired item as its archive row holds it. */
export const archivedItem = (it: W0.ItemState) => ({ id: it.id, retired: true as const, seq: it.seq, subject: it.subject });
/** [DX-ERA9, A1] Under TX2_DERIVED_SEAL a retired item's archive row also holds the subject's notice generation (absent
 * means 0): a subject forgotten after a removal (era4/DERIVED-COPIES.md 3.4) starts again at sequence 1 in a new
 * generation, so a row of an earlier generation must not continue an item's sequence. Still no payload, nothing of a
 * subject's facts: the ID (a hash of the item's key, kind, rule and subject), the subject, the sequence, the generation. */
export const archivedItemSealed = (it: W0.ItemState, generation: number) => ({ ...archivedItem(it), generation });
/** [DX-ERA9, A1] The archive rows of `subject` that belong to its current generation (a row with none is generation 0);
 * the others are left out of the fold, as if absent. */
export function rowsOfGeneration(archived: ReadonlyMap<string, Row<W0.ItemState>>, generation: number) {
  const out = new Map<string, Row<W0.ItemState>>();
  for (const [k, r] of archived) if (((r.value as { generation?: number }).generation ?? 0) === generation) out.set(k, r);
  return out;
}
/** An archive row read back as a kernel item state, its payload (which the fold never reads) the JSON `null`. */
const fromArchive = (v: { id: string; retired: true; seq: bigint; subject: string }): W0.ItemState =>
  ({ id: v.id, payload: "null", retired: true, seq: v.seq, subject: v.subject }) as W0.ItemState;
/** For checkers: `items` with each retired item's payload the JSON `null`, the form in which the archive keeps it.
 * Items in force are unchanged. */
export const comparable = (items: readonly W0.ItemState[]) =>
  items.map((i) => (i.retired ? ({ ...i, payload: "null" } as W0.ItemState) : i));
/** The item IDs whose archive rows a subject's fold needs: work items not in its ledger (to continue their sequence),
 * and ledger items not among its work items (they retire, or are retired, and move to their rows). */
export function retiredWanted(old: Ledger, work: readonly { id: string }[]) {
  const live = new Set(old.items.map((i) => i.id)),
    present = new Set(work.map((w) => w.id)),
    ids = new Set<string>();
  for (const id of present) if (!live.has(id)) ids.add(id);
  for (const id of live) if (!present.has(id)) ids.add(id);
  return [...ids].sort();
}
/** The archive rows of each subject's `ids` at `at`, keyed by `retiredKey`. */
export async function readRetired(db: Pick<Documents, "rows">, wanted: Iterable<readonly [string, readonly string[]]>, at: number) {
  const keys = [...wanted].flatMap(([subject, ids]) => ids.map((id) => retiredKey(subject, id)));
  const out = new Map<string, Row<W0.ItemState>>();
  for (let i = 0; i < keys.length; i += 64)
    for (const [k, r] of await db.rows<W0.ItemState>(keys.slice(i, i + 64), at)) out.set(k, r);
  return out;
}
/** The fold's input under the archive: the ledger's items and the archived state of each work item not in it. */
export function foldInput(subject: string, old: Ledger, work: readonly { id: string }[], archived: ReadonlyMap<string, Row<W0.ItemState>>) {
  const live = new Set(old.items.map((i) => i.id)),
    items = [...old.items];
  for (const w of work) {
    if (live.has(w.id)) continue;
    const r = archived.get(retiredKey(subject, w.id));
    if (!r) continue;
    assert(r.value.id === w.id && r.value.subject === subject && r.value.retired === true, "Archived item differs from its key: " + subject);
    items.push(fromArchive(r.value as never));
  }
  return items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
/**
 * Every subject's whole ledger state at `at` (its items in force and its retired items), for checkers: the ledger, and
 * the archive rows of `known(subject)` that are not in it. Every item a ledger ever held was delivered at least once, so
 * the IDs of a subject's deliveries (or an oracle's items) are enough. Without an archive it is `readLedgers`.
 */
export async function readFullLedgers(db: Pick<Documents, "rows">, subjects: readonly string[], at: number, known: (subject: string) => Iterable<string>) {
  const live = await readLedgers(db, subjects, at);
  const wanted = subjects.map((s) => {
    const ids = new Set(live.get(s)!.items.map((i) => i.id));
    return [s, [...new Set(known(s))].filter((id) => !ids.has(id))] as const;
  });
  const rows = await readRetired(db, wanted, at);
  const out = new Map<string, Ledger & { archived: number }>();
  for (const [s, ids] of wanted) {
    const l = live.get(s)!,
      extra = ids.flatMap((id) => {
        const r = rows.get(retiredKey(s, id));
        return r ? [fromArchive(r.value as never)] : [];
      });
    out.set(s, { ...l, archived: extra.length, items: [...l.items, ...extra].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) });
  }
  return out;
}

/** One subject's notice candidate for the byte frames: its deliveries, then (in parts mode) its ledger parts, as units;
 * the ledger head as the closing piece. `whole` keeps the earlier shape (the ledger change is the closing piece).
 * [U9] With `archived` (the archive rows `retiredWanted` names), the ledger written is the items in force only, and each
 * retired item's row is one more unit after the parts, always written (so a restart inside the subject counts the same
 * units); a row is written before the head, which is harmless: until the head the ledger still holds that item. */
export function noticeCandidate(
  db: Documents,
  subject: string,
  event: number,
  old: Ledger,
  result: { deliveries: W0.Delivery[]; state: { items: readonly W0.ItemState[] } },
  mode: LedgerMode,
  archived?: ReadonlyMap<string, Row<W0.ItemState>>,
): NoticeCandidate {
  if (archived) {
    assert(mode === "parts", "The retired-item archive writes ledgers in parts");
    const live = result.state.items.filter((i) => !i.retired),
      retire = result.state.items.filter((i) => i.retired);
    const change = ledgerChange(db, subject, event, old, live);
    const rows = retire.map((it) => db.change(retiredKey(subject, it.id), archived.get(retiredKey(subject, it.id)), archivedItem(it)));
    return {
      subject,
      units: [...result.deliveries, ...change.parts, ...rows],
      deliveries: result.deliveries.length,
      closing: change.closing.length > 0,
      ledger: change.closing,
    };
  }
  if (mode === "whole") {
    assert(old.parts.length === 0, "A ledger in parts needs TX2_NOTICE_LEDGER=parts");
    const ledger =
      canonical(result.state.items) !== canonical(old.items)
        ? db.change(ledgerKey(subject), old.head as Row<string> | undefined, pack(result.state.items))
        : [];
    return { subject, units: result.deliveries, deliveries: result.deliveries.length, closing: ledger.length > 0, ledger };
  }
  const change = ledgerChange(db, subject, event, old, result.state.items);
  return {
    subject,
    units: [...result.deliveries, ...change.parts],
    deliveries: result.deliveries.length,
    closing: change.closing.length > 0,
    ledger: change.closing,
  };
}

// [DX-ACT8, review F3] TX2_LEDGER_CAP_AT_PUBLISH=1 (default off): a Publish is refused when one subject could owe more
// notice items than the settlement in force can write for it: in parts, `ledgerPartsMax()` parts; whole, one value that
// fits one frame beside the cursor change. [Third review U9] Under the settings a ledger holds the items in force only
// (the archive above), so the count is one release's, not the account's history.
// Otherwise the release is acknowledged and its first ledger write is refused (`FrameTooLarge`), and since the cursor
// cannot pass it, every later release's notices in that account are never recorded. Unset: nothing here is used.
const sample = { scopeName: "ledger-capacity" } as never;
const longCursor = largestCursor;
let wholeMax: number | undefined;
/** The longest packed ledger one subject can have and still be written. */
export function ledgerCapacity(mode: LedgerMode) {
  if (mode === "parts") return (partsMax ??= ledgerPartsMax()) * ledgerPartChars;
  if (wholeMax === undefined) {
    const db = new Documents(sample, "settlement-notices-" + "x".repeat(24)),
      id = "f".repeat(40);
    const fits = (n: number) => frameEstimate([{ op: "retract" as const, id }, db.put(ledgerKey(longestSubject), "A".repeat(n)),
      { op: "retract" as const, id }, db.put("notice-progress", longCursor)]).fits;
    let lo = 0, hi = 4 << 20;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (fits(mid)) lo = mid;
      else hi = mid - 1;
    }
    wholeMax = lo;
  }
  return wholeMax;
}
/** The packed ledger of a subject that owes each of `items` ((rule, key) pairs), as the kernel writes one: items in id
 * order, a work item id is a 64-hex hash, its payload names the form and one of 31 due dates (the real ledgers' dates
 * spread less, so they pack smaller), its sequence is six digits; plus 3% for what the sample does not show. With the
 * base allowance this is 15%, 6.5% and 5.9% above the real ledger at 200, 1,000 and 1,500 owed synthetic forms
 * (act10/ledger-probe.ts). */
export function worstLedgerChars(items: readonly (readonly [string, string])[]) {
  return Math.ceil(pack(worstLedgerStates(items)).length * 1.03);
}
/** The ledger states `worstLedgerChars` packs. [DX-ERA9, F1] Shared with the sealed capacity (recorded.ts
 * `sealedLedgerParts`), which chunks them as the sealed writer does. */
export function worstLedgerStates(items: readonly (readonly [string, string])[]) {
  const subject = longestSubject;
  return items.map(([rule, key], k) => ({ id: "wi:" + sha256(canonical([subject, rule, key])),
    payload: canonical({ dueAt: "2026-11-" + String(1 + (k % 31) % 30).padStart(2, "0") + "T00:00:00.000000Z", form: key }),
    retired: false, seq: 999999n, subject })).sort((a, b) => (a.id < b.id ? -1 : 1)) as unknown as W0.ItemState[];
}
/** Every (rule, key) notice item the documents can give one subject: each notice policy one item, and an allowance of
 * two items per base rule (the base rules give at most one per rule and document on the held subjects). */
export function noticeItems(docs: readonly W0.ReleaseDoc[]) {
  const items = new Map<string, readonly [string, string]>();
  let rules = 0;
  for (const d of docs) {
    rules = Math.max(rules, d.rules?.length ?? 0);
    for (const p of d.policies ?? []) if (p.notice) items.set(p.id + " " + p.form, [p.id, p.form]);
  }
  const policies = items.size;
  for (let k = 0; k < 2 * rules; k++) items.set("base " + k, ["base:" + k, "form:base-" + k]);
  return { items: [...items.values()], policies, base: 2 * rules };
}
/** [DX-ERA4, second review N1] TX2_DERIVED_SEAL: the ops that replace `old` by `units` (sealed records of chunks of the
 * subject's ledger items, or removed markers). A list that packs within one part keeps the whole form (the ledger
 * document is the packed list); otherwise (ledger in parts) each unit is a part of its own, a packed list of one unit
 * that the gateway's check reads alone, and the head names them with `form: "units"`. The head's frame retracts the old
 * ledger's parts as in clear, so the same limit applies: at most `ledgerPartsMax()` parts. */
export function ledgerChangeUnits(
  db: Documents,
  subject: string,
  event: number,
  old: Ledger,
  units: readonly unknown[],
  mode: LedgerMode,
  kept: readonly string[] = [],
  keptIds = 0,
) {
  // `old.items` are the stored units (readLedgers does not open them): an empty ledger, or the same removed markers,
  // is no change; a sealed record is new on every seal
  if (!kept.length && canonical(units) === canonical(old.items)) return { parts: [] as Op[], closing: [] as Op[] };
  const retire: Op[] = old.parts.map((r) => ({ op: "retract" as const, id: r.id }));
  const packed = pack(units);
  // `kept`: this event's parts an earlier frame already wrote (the units' first ones, as stored): the ledger stays in
  // parts and those values are named by the head exactly as they are
  // [DX-ERA4, third review T2, with DX-ACT8's Z1] a ledger already in parts stays in parts, even at one part: the closing
  // piece is then the retraction of at most ledgerPartsMax() parts and a head, never a whole ledger beside them (a ledger
  // shrinks once DX-ACT8's retired-item archive is merged)
  if (!kept.length && (mode === "whole" || (packed.length <= ledgerPartChars && (old.parts.length === 0 || units.length === 0)))) {
    assert(mode === "parts" || old.parts.length === 0, "A ledger in parts needs TX2_NOTICE_LEDGER=parts");
    return { parts: [] as Op[], closing: [...retire, ...db.change(ledgerKey(subject), old.head, packed)] };
  }
  // [DX-ERA9, F1] at most as many parts as a later change can retract in its closing piece with everything that rides
  // with it at its largest (`sealedPartsMax`), the subject's kept set at least as large as the one written now
  const max = sealedPartsMax(Math.max(keptRoom, keptIds));
  if (units.length > max)
    throw new FrameTooLarge(
      "Subject " + subject + ": its sealed notice ledger needs " + units.length + " parts; at most " + max +
        " can be replaced within the writer's bound",
    );
  assert(mode === "parts" && kept.length <= units.length);
  const values = units.map((u, i) => (i < kept.length ? kept[i]! : pack([u])));
  const parts = values.map((v, i) => db.put(ledgerPartKey(subject, event, i), v));
  const joined = values.join("");
  const head: LedgerHead = { parts: values.length, event, chars: joined.length, sha: sha256(joined), form: "units" };
  return { parts: parts as Op[], closing: [...retire, ...db.change(ledgerKey(subject), old.head, head)] };
}
/** The sealed variant of noticeCandidate: deliveries (sealed each), then the ledger's parts, as units. */
export function noticeCandidateUnits(
  db: Documents,
  subject: string,
  event: number,
  old: Ledger,
  deliveries: W0.Delivery[],
  units: readonly unknown[],
  mode: LedgerMode,
  kept: readonly string[] = [],
  rows: readonly Op[][] = [],
  keptIds = 0,
): NoticeCandidate {
  const change = ledgerChangeUnits(db, subject, event, old, units, mode, kept, keptIds);
  // [DX-ERA9, A1] with the archive, each retired item's row is one more unit after the parts, always written, as in
  // clear (`noticeCandidate`): a row is written before the head, which is harmless (until the head the ledger holds it)
  return {
    subject,
    units: [...deliveries, ...change.parts, ...rows],
    deliveries: deliveries.length,
    closing: change.closing.length > 0,
    ledger: change.closing,
  };
}
/** [DX-ERA4, second review N1] Compressed bytes of ledger items per sealed chunk: with the record's 4-byte length it fills
 * the 8,192-byte size class, about 11,000 characters sealed, so a part with the cursor change fits the writer's bound
 * (`ledgerPartValueMax()`, 12,918 characters by the default estimate) with room for the header's names. */
export const ledgerChunkBytes = 8188;
/** The largest packed part (characters) one frame carries with the cursor change, by the estimate in force.
 * [DX-ERA9, F1] Priced with the Publish line's largest cursor and subject (Y1: a 64-character epoch, every counter at
 * the largest safe integer), not the 26-character epoch and six-digit counters it used. */
let partValueMax: number | undefined;
export function ledgerPartValueMax() {
  if (partValueMax !== undefined) return partValueMax;
  const db = new Documents({ scopeName: "ledger-parts-max" } as never, "settlement-notices-" + "x".repeat(24));
  const id = "f".repeat(40);
  const fits = (n: number) => frameEstimate([db.put(ledgerPartKey(longestSubject, safe, safe), "A".repeat(n)), { op: "retract" as const, id }, db.put("notice-progress", largestCursor)]).fits;
  let lo = ledgerPartChars, hi = 64 * 1024;
  while (lo < hi) { const m = Math.ceil((lo + hi) / 2); if (fits(m)) lo = m; else hi = m - 1; }
  return (partValueMax = lo);
}

// [DX-ERA9, F1] The sealed ledger's parts cap, priced with the real closing piece (the fourth review's agreed fix,
// `era5/REVIEW-4.md` section 3). A change of a sealed ledger in parts retracts every old part in the head's frame,
// beside the head change and the cursor change, and everything else that rides in that frame: the subject's notice
// generation (a retraction and a put, at the largest safe integer), its kept set (T1: a retraction and a put of the held
// expired-document notice IDs) and the retraction of a named stop. Every row ID 40 characters (the store's are 26), the
// head in the units form at the largest counters, the cursor the largest any account can write (Y1). The cap is the
// largest number of old parts for which that piece fits the writer's bound; a ledger is never written with more parts,
// so every ledger written can be changed again. With the archive on under the option (recorded.ts), a ledger holds the
// items in force only, so the cap bounds one release's items for a subject, and a Publish that one subject could not be
// recorded under is refused at the Publish (account.ts `ledgerCap`, `sealedLedgerParts`).
/** The kept set (held expired-document notice IDs) the cap leaves room for; a subject whose kept set is larger gets the
 * cap for its own kept set (fewer parts). */
export const keptRoom = 8;
const keptIdsOf = (n: number) => Array.from({ length: n }, (_, i) => "wi:" + sha256("kept-room:" + i));
/** The closing piece of a change of a sealed ledger of `oldParts` parts, with a kept set of `kept` IDs, priced at its
 * largest (the review's `cap.ts` method, with every field at its largest form). */
export function sealedClosingPiece(oldParts: number, kept: number): Op[] {
  const db = new Documents({ scopeName: "ledger-parts-max" } as never, "settlement-notices-" + "x".repeat(24));
  const id = "f".repeat(40), sha = "0".repeat(64);
  const row = <T,>(key: string, value: T): Row<T> => ({ key, id, at: safe, value }) as Row<T>;
  const head: LedgerHead = { parts: safe, event: safe, chars: safe, sha, form: "units" };
  const ids = keptIdsOf(kept);
  return [
    ...Array.from({ length: oldParts }, () => ({ op: "retract" as const, id })),
    ...db.change(ledgerKey(longestSubject), row(ledgerKey(longestSubject), head), head),
    ...db.change("notice-progress", row("notice-progress", largestCursor), largestCursor),
    ...db.change("recorded-generation:" + longestSubject, row("recorded-generation:" + longestSubject, safe), safe),
    ...db.change("recorded-kept:" + longestSubject, row("recorded-kept:" + longestSubject, ids), ids),
    { op: "retract" as const, id },
  ];
}
const sealedMax = new Map<number, number>();
/** The most parts a sealed ledger may have so that a later change of it fits one frame (`sealedClosingPiece`). */
export function sealedPartsMax(kept = keptRoom) {
  let k = sealedMax.get(kept);
  if (k !== undefined) return k;
  k = 0;
  while (k < 4096 && frameEstimate(sealedClosingPiece(k + 1, kept)).fits) k++;
  sealedMax.set(kept, k);
  return k;
}
