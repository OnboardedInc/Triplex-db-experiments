import {
  ErasureChanged,
  readErasure,
  recheckErasure,
  verifySameErasureAuthority,
} from "../../../../bench/lib/datomic-erasure.ts";
import assert from "node:assert/strict";
import { W0, canonical } from "../../../../bench/lib/w0-world.ts";
import { width } from "../../notify1/census.ts";
import type { Event } from "../../notify1/journal.ts";
import type { Packet } from "../../notify1/dispatcher.ts";
import { receiveOrdered } from "../../notify1/receiver.ts";
import { Documents, hash, pack, parse, unpack, type Op, type Row } from "../../notify1/store.ts";
import { Conflict } from "../store.ts";
import type { Archive } from "./archive.ts";
import { fillFrame, frameEstimate, type Candidate, type Piece } from "./frames.ts";
import type { JoinedAccount } from "./account.ts";
import {
  epochMax,
  foldInput,
  ledgerChunkBytes,
  ledgerMode,
  ledgerPartChars,
  ledgerPartKey,
  ledgerPartValueMax,
  noticeCandidate,
  noticeCandidateUnits,
  readLedgers,
  readRetired,
  retiredKey,
  retiredWanted,
  rowsOfGeneration,
  archivedItemSealed,
  legacyKeptKey,
  staleKeys,
  staleUnits,
  type Ledger,
  type LedgerMode,
} from "./ledger-parts.ts";
import { ledgerFor, originAt } from "./account-settings.ts";
import type { AccountSettings } from "../store.ts";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { FrameTooLarge } from "./frames.ts";
import {
  derivedSealOn,
  inputUnion,
  isRemoved,
  isSealed,
  namedInputs,
  open,
  outputInputs,
  placeOf,
  seal,
  servedCurrent,
  sealBySubject,
  subjectStopsOn,
  isFailed,
  type Removed,
  type StopCode,
} from "../../../../bench/lib/derived-seal.ts";

const step = 4;
assert(width % step === 0);
const stateKey = "notice-progress";
const packetKey = (n: number) => "recorded-notices:" + n;
// [DX-ERA4] TX2_DERIVED_SEAL=1: a subject's notice generation (written only when it changes; absent means 0), and a
// delivery as recorded: its subject and generation in clear, the delivery itself sealed (a string), clear when computed
// from no protected value (its canonical JSON), or the removed marker when its input was removed before it was sealed.
const generationKey = (subject: string) => "recorded-generation:" + subject;
// [DX-ERA4, third review T1, the owner's ruling of 2026-11-25] the work items a subject holds that read a removable value
// (DOCEXP's expired-document notices), as their ids only, sorted: written with the subject's ledger when it changes, in
// clear (an id is a hash of the subject, rule, kind and document key; it holds no value), so that after a removal of
// such a value the notice the subject held is kept (W0-1.2 7.0) although every sealed record of the subject is removed.
// [DX-ERA9, second pass, V1] Now in parts named by the subject's head (ledger-parts.ts `keptPartKey`), written as units
// before it; this row (the first pass's) is read only while the subject has no head of its own key.
const keptKey = legacyKeptKey;
// [DX-ERA4, third review T2] one subject never stops an account: a subject the recorder cannot record in an event (its
// evaluation failed, the gateway refused its seal, or its ledger or one of its units does not fit the writer's bound)
// gets this named stop, written as its closing piece, and the frame goes on past it; the next event tries it again, and
// a recording that succeeds retracts the stop. Under TX2_DERIVED_SEAL, or TX2_SUBJECT_STOP=1 in clear.
export const stoppedKey = (subject: string) => "recorded-stopped:" + subject;
type Stopped = Awaited<ReturnType<Documents["rows"]>>;
const stoppedCandidate = (db: Documents, subject: string, event: number, prior: Row<unknown> | undefined, code: StopCode): NoticeCandidate => ({
  subject, units: [], deliveries: 0, closing: true, ledger: db.change(stoppedKey(subject), prior as never, { at: event, code }),
});
/** A recorded subject's candidate, with its stop retracted when it had one. */
const cleared = (db: Documents, c: NoticeCandidate, prior: Row<unknown> | undefined): NoticeCandidate =>
  prior ? { ...c, closing: true, ledger: [...c.ledger, db.retraction(prior)] } : c;
const codeOf = (e: unknown): StopCode | undefined =>
  e instanceof FrameTooLarge ? (/ledger needs/.test(e.message) ? "LedgerFull" : "FrameTooLarge") : undefined;
const keptOf = (work: readonly W0.WorkItem[]) =>
  [...new Set(work.filter((w) => w.rule === "DOCEXP" && w.kind === "notify.document-expired").map((w) => w.id))].sort();
export type SealedDelivery = { subject: string; generation: number; sealed: string | Removed };
/** [DX-ERA4] Every subject's ledger opened: its readable items, what each names, and, when an item opens as removed,
 * the generation the subject takes (the removal's sequence). */
async function openLedgers(source: { backend?: { name: string; url: string }; scopeName?: string }, previous: Map<string, Ledger>, fallback: number) {
  const url = source.backend!.url;
  const flat: unknown[] = [],
    where: string[] = [];
  for (const [s, l] of previous) for (const it of l.items) (flat.push(it), where.push(s));
  const values = await open(url, flat, where.map((s) => placeOf(source, s)));
  const out = new Map<string, { items: W0.ItemState[]; named: Map<string, string[]>; forget?: number }>();
  for (const s of previous.keys()) out.set(s, { items: [], named: new Map() });
  values.forEach((v, j) => {
    const o = out.get(where[j]!)!;
    if (isRemoved(v)) {
      o.forget = Math.max(o.forget ?? 0, v.seq ?? fallback);
      return;
    }
    // [DX-ERA4, second review N1] a record of bytes is a chunk of the ledger: `{start, items}`, compressed canonical
    // JSON, the chunks of a subject contiguous in order (checked); each item names what its chunk was sealed under
    let items: W0.ItemState[];
    if (v !== null && typeof v === "object" && Buffer.isBuffer((v as { bytes?: Buffer }).bytes)) {
      const c = ledgerChunkOf((v as { bytes: Buffer }).bytes);
      assert(o.forget !== undefined || c.start === o.items.length, "A subject's ledger chunks are not contiguous: " + where[j]);
      items = c.items;
    } else items = [typeof v === "string" ? parse<W0.ItemState>(v) : (v as W0.ItemState)];
    for (const item of items) {
      o.items.push(item);
      o.named.set(item.id, namedInputs(flat[j]));
    }
  });
  return out;
}
/** [DX-ERA4, second review N1] A subject's ledger items, in order, in chunks whose compressed canonical JSON is at most
 * `budget` bytes (an item larger than that alone is a chunk of its own). Searched by doubling, then halving. */
export type LedgerChunk = { start: number; items: W0.ItemState[] };
export const ledgerChunkData = (c: LedgerChunk) => deflateRawSync(canonical(c), { level: 9 });
export const ledgerChunkOf = (b: Buffer) => {
  const c = parse<LedgerChunk>(inflateRawSync(b).toString());
  assert(Number.isSafeInteger(c.start) && c.start >= 0 && Array.isArray(c.items), "A ledger chunk is malformed");
  return c;
};
export function ledgerChunks(items: readonly W0.ItemState[], budget: number, from = 0): LedgerChunk[] {
  const out: LedgerChunk[] = [];
  const fits = (s: number, e: number) => ledgerChunkData({ start: s, items: items.slice(s, e) }).length <= budget;
  const n = items.length;
  let guess = 64;
  for (let s = from; s < n; ) {
    let good = s + 1,
      bad = n + 1,
      e = Math.min(n, s + guess);
    while (bad - good > 1) {
      if (fits(s, e)) good = Math.max(good, e);
      else bad = e;
      if (bad - good <= 1) break;
      e = bad === n + 1 ? Math.min(n, s + 2 * (good - s)) : Math.floor((good + bad) / 2);
    }
    out.push({ start: s, items: items.slice(s, good) });
    guess = good - s;
    s = good;
  }
  return out;
}
type Cursor = {
  epoch: string;
  event: number;
  start: number;
  parent: string;
  batch: number;
  previous: string;
  entries: number;
  erasureSeq?: number;
  // [DX-ACT4] Byte-sized frames only: `part` deliveries of subject `start` are already in packets (its ledger change
  // waits for its last part).
  frames?: "bytes";
  part?: number;
  // [DX-ACT6] Set when the event's ledgers are written in parts (TX2_NOTICE_LEDGER=parts); chosen at an event boundary,
  // so `part` counts the same units (deliveries, then ledger parts) after a restart.
  ledger?: "parts";
  // [DX-ACT8, third review U9] Set when the event's ledgers hold the items in force only and retired items are archived
  // (the account setting `archive`). Chosen at an event boundary and kept from then on: once the cursor carries it, every
  // later event archives too, whatever the origin says (a ledger without its archive would lose retired sequences).
  archive?: true;
};
/** A byte-framed packet may start and end inside one subject's deliveries (`part`, `tail`). */
type FramePacket = Packet & { part?: number; tail?: number };

/** [DX-ACT6] Units are the subject's deliveries, then (ledger in parts) its ledger parts; `deliveries` says where the
 * deliveries end. `ledger` is the closing piece: the ledger change, or in parts mode the head change. */
export type NoticeCandidate = Candidate<W0.Delivery | Op | Op[]> & { ledger: Op[]; deliveries: number };
/**
 * [DX-ACT4] The next byte-sized notice frame from the cursor `current` and the candidates read ahead from
 * `current.start`: the ops exactly as written and the next cursor. Pure, so the database-free check prices the frames.
 */
export function noticeFrame(
  db: Documents,
  prior: Awaited<ReturnType<Documents["row"]>> | undefined,
  current: Cursor,
  candidates: NoticeCandidate[],
  event: {
    account: string;
    position: number;
    recipe: string;
    next: string;
    size: number;
    erasureSeq?: number;
    ledger?: LedgerMode;
    archive?: boolean;
    /** [DX-ERA4, fourth round T2] the writer stops one subject at a time (subjectStopsOn): see the split check below */
    stops?: boolean;
  },
) {
  const part = current.part ?? 0;
  if (part) assert(part <= candidates[0]!.units.length, "A split subject's deliveries moved");
  const build = (pieces: readonly Piece[], cur: Cursor = current, last0: typeof prior = prior) => {
    const ops: Op[] = [],
      deliveries: W0.Delivery[] = [];
    for (const p of pieces) {
      const c = candidates[p.index]!;
      for (let j = p.from; j < p.to; j++)
        if (j < c.deliveries) deliveries.push(c.units[j] as W0.Delivery);
        else {
          const u = c.units[j] as Op | Op[];
          if (Array.isArray(u)) ops.push(...u); // [U9] an archive row (its change: a retraction and an assertion)
          else ops.push(u);
        }
      if (p.close) ops.push(...c.ledger);
    }
    const last = pieces.at(-1);
    const end = last ? cur.start + last.index + Number(last.close) : cur.start,
      tail = last && !last.close ? last.to : 0;
    const done = end === event.size && !tail;
    const seq = event.erasureSeq === undefined ? {} : { erasureSeq: event.erasureSeq };
    const packet: FramePacket | undefined = deliveries.length
      ? {
          account: event.account,
          epoch: cur.epoch,
          batch: cur.batch + 1,
          previous: cur.previous,
          event: cur.event,
          position: event.position,
          recipe: event.recipe,
          start: cur.start,
          through: end,
          ...(part ? { part } : {}),
          ...(tail ? { tail } : {}),
          deliveries,
          ...seq,
        }
      : undefined;
    const next: Cursor = {
      epoch: cur.epoch,
      batch: packet?.batch ?? cur.batch,
      previous: packet ? hash(packet) : cur.previous,
      event: cur.event + Number(done),
      start: done ? 0 : end,
      parent: done ? event.next : cur.parent,
      entries: cur.entries + deliveries.length,
      ...seq,
      frames: "bytes",
      part: tail,
      ...(event.ledger === "parts" ? { ledger: "parts" as const } : {}),
      ...(event.archive ? { archive: true as const } : {}),
    };
    // [DX-ACT8, fifth review Y1] Within what the frames are sized for (`largestCursor`): an epoch of at most 64
    // characters and counters that are safe integers. Refused here, at the account's first notice frame, never later.
    assert(next.epoch.length <= epochMax && [next.event, next.start, next.batch, next.entries, next.part ?? 0, next.erasureSeq ?? 0]
      .every((x) => Number.isSafeInteger(x) && x >= 0), "Notice cursor outside the sized bounds");
    ops.push(...db.change(stateKey, last0, next));
    if (packet) ops.push(db.put(packetKey(packet.batch), pack(packet)));
    return { next, ops, packet };
  };
  const filled = candidates.length
    ? fillFrame(candidates, part, (p) => frameEstimate(build(p).ops).fits)
    : { pieces: [], advance: 0, tail: 0, split: false };
  // [DX-ERA4, fourth round T2] A subject split over frames writes its deliveries first and its ledger (the closing piece)
  // last. If the closing piece alone cannot fit a frame, the last frame fails after the deliveries are written, and the
  // subject can be neither stopped (its deliveries would be written again) nor finished: the account stopped (a whole
  // ledger of 200 sealed forms). So when a split begins, under subject stops, the closing piece alone is priced first,
  // with the cursor's two growing counters at the most they can reach by then (a packet a frame, at most one frame a
  // unit; every delivery of the subjects up to this one) and the retraction of a cursor row (there is always one by
  // then, though not before the first frame of all); if it does not fit, the subject is refused here, before anything
  // of it is written, and the writer gives it its named stop (LedgerFull). The other fields of the cursor are the same
  // then (hashes and positions of fixed length, the subject's own end).
  if (event.stops && filled.split && (filled.advance > 0 || part === 0)) {
    const c = candidates[filled.advance]!;
    const most: Cursor = {
      ...current,
      batch: current.batch + c.units.length + 1,
      entries: current.entries + candidates.slice(0, filled.advance + 1).reduce((n, x) => n + x.deliveries, 0),
    };
    const row = prior ?? ({ key: stateKey, id: "f".repeat(40), at: 0, value: current } as unknown as NonNullable<typeof prior>);
    const alone = build([{ index: filled.advance, from: c.units.length, to: c.units.length, close: true }], most, row).ops;
    if (!frameEstimate(alone).fits)
      throw Object.assign(new FrameTooLarge("Subject " + c.subject + ": its ledger needs a frame larger than the writer's bound"), {
        subject: c.subject,
      });
  }
  return { ...build(filled.pieces), filled };
}
export type { Cursor };

// [DX-ACT1] Why: retain ordered notice debt for every accepted receipt, even if output settlement becomes obsolete. Rejected: coupling creation of individual notices to a recipient's availability.
export class RecordedNotices {
  private activation?: { id: string; subjects: string[] };
  private window?: { key: string; work: Map<string, Awaited<ReturnType<JoinedAccount["notices"]["work"]>>[number]> };
  /** [DX-ERA4, second review N1] Deliveries sealed for the page of subjects in progress (in memory only), so the later
   * frames of a page do not seal its deliveries again: by place, names and content. */
  private sealedDeliveries?: { page: string; map: Map<string, string | Removed> };
  readonly archive: Archive;
  /** [DX-ACT6] How new events write ledgers (an event already started keeps its own, named in the cursor). */
  ledger: LedgerMode;
  /** [DX-ACT8, second review] Whether this writer's mode was chosen explicitly (an argument or TX2_NOTICE_LEDGER): such
   * a writer refuses an account whose stored ledger mode differs; otherwise it writes with the stored mode. */
  private readonly explicit: boolean;
  constructor(archive: Archive, ledger?: LedgerMode) {
    this.archive = archive;
    this.explicit = ledger !== undefined || process.env.TX2_NOTICE_LEDGER !== undefined;
    ledger ??= ledgerMode();
    this.ledger = ledger;
    assert(ledger === "whole" || archive.frames === "bytes", "TX2_NOTICE_LEDGER=parts needs TX2_SETTLE_FRAMES=bytes");
  }

  private async page(e: Event, start: number, count = step) {
    const a = this.archive.source;
    if (e.value.kind === "activation") {
      if (this.activation?.id !== e.id)
        this.activation = { id: e.id, subjects: await a.noticeSelection(e) };
      const ids = this.activation.subjects;
      return { ids: ids.slice(start, start + count), size: ids.length };
    }
    this.activation = undefined;
    const begin = Math.floor(start / width) * width;
    const page = await a.notices.members(e, begin);
    const size =
      e.value.selection.kind === "subjects" ? e.value.selection.ids.length : e.value.census.count;
    return { ids: page.slice(start - begin, start - begin + count), size };
  }
  private async turn(through: number) {
    const b = this.archive,
      a = b.source,
      db = b.db;
    // [DX-ERA4] TX2_DERIVED_SEAL=1: the recorder goes on after any removal (a record computed from a removed value is
    // sealed under its key; section 3.4 of era4/DERIVED-COPIES.md); its frames carry the current frontier, read after the
    // cursor. Otherwise here, as before.
    const sealOn = derivedSealOn();
    assert(!sealOn || b.frames === "bytes", "TX2_DERIVED_SEAL needs TX2_SETTLE_FRAMES=bytes");
    let authority = sealOn ? undefined : await readErasure(a.s.comp);
    const sourceAt = await a.s.head(),
      at = await b.store.head(),
      tail = await a.notices.event(through, sourceAt);
    const prior = await db.row<Cursor>(stateKey, at),
      t = tail.value;
    const controls = await a.s.controls(sourceAt);
    assert(
      controls.generation === t.epoch && controls.masks.length === 0,
      "Protected source notice needs a retention rule",
    );
    const current: Cursor = prior?.value ?? {
      epoch: t.epoch,
      event: 1,
      start: 0,
      batch: 0,
      entries: 0,
      parent: hash([a.db.prefix, t.epoch, t.census]),
      previous: hash([a.db.prefix, t.epoch, "receiver-genesis"]),
    };
    assert(current.epoch === t.epoch);
    if (sealOn) authority = await readErasure(a.s.comp);
    else if (prior && current.erasureSeq !== authority?.seq)
      throw new ErasureChanged("Recorded notices belong to an earlier removal sequence");
    if (current.event > through) {
      assert(prior);
      return { current, at: prior.at };
    }
    const e = await a.notices.event(current.event, sourceAt);
    assert(e.value.parent === current.parent && e.value.epoch === current.epoch);
    // [DX-ACT4] The framing is chosen at an event boundary (an event started in one framing finishes in it).
    const atBoundary = current.start === 0 && !current.part;
    // [DX-ACT8, third review U9] So is the archive: the account's stored setting, or the cursor's from an earlier event
    // (it is never dropped). An event under the archive is written in byte frames whatever this writer's framing.
    // [Fourth review Z3] The settings are read at `at`, the position the frame's guards (the cursor and the origin row)
    // are read at, not at the source head read before it: a transition between the two reads would otherwise go
    // unseen by the decision yet not refuse the frame (its fence rewrites the cursor before `at`).
    const stored = atBoundary ? (await originAt(a.s, at)).settings : undefined;
    // [DX-ERA9, F1] Under TX2_DERIVED_SEAL the archive is on for every account (the fourth review's agreed fix): a sealed
    // ledger holds the items in force only, so its parts are bounded by what one release owes a subject, which the
    // Publish checks (account.ts `ledgerCap`), not by the account's history. From the next event boundary on, and kept.
    const archive = atBoundary
      ? stored?.archive === true || current.archive === true || derivedSealOn()
      : current.archive === true;
    if (atBoundary ? b.frames === "bytes" || archive : current.frames === "bytes")
      return this.byteFrame(through, e, current, prior, at, authority, stored, archive);
    const { ids, size } = await this.page(e, current.start);
    assert(current.start <= size && ids.length === Math.min(step, size - current.start));
    const key = (subject: string) => "recorded-ledger:" + subject;
    const [previous, items] = await Promise.all([
      db.rows<string>(ids.map(key), at),
      a.notices.work(e, ids, sourceAt),
    ]);
    const ops: Op[] = [],
      deliveries: W0.Delivery[] = [];
    for (const [i, subject] of ids.entries()) {
      const old = previous.get(key(subject));
      assert(old === undefined || typeof old.value === "string", "A ledger in parts needs byte frames");
      const before = old ? unpack<W0.ItemState[]>(old.value) : [];
      const result = W0.publish({ items: before, subjects: [], pending: [] }, [
        {
          subject,
          release: e.value.nextHash,
          basis: { tx: BigInt(e.at), validTime: e.value.validTime },
          workItems: items[i]!,
        },
      ]);
      if (canonical(result.state.items) !== canonical(before))
        ops.push(...db.change(key(subject), old, pack(result.state.items)));
      deliveries.push(...result.deliveries);
    }
    const end = current.start + ids.length,
      done = end === size;
    const packet: Packet | undefined = deliveries.length
      ? {
          account: a.db.prefix,
          epoch: current.epoch,
          batch: current.batch + 1,
          previous: current.previous,
          event: current.event,
          position: e.at,
          recipe: hash(e.value),
          start: current.start,
          through: end,
          deliveries,
          ...(authority ? { erasureSeq: authority.seq } : {}),
        }
      : undefined;
    const next: Cursor = {
      epoch: current.epoch,
      batch: packet?.batch ?? current.batch,
      previous: packet ? hash(packet) : current.previous,
      event: current.event + Number(done),
      start: done ? 0 : end,
      parent: done ? hash(e.value) : current.parent,
      entries: current.entries + deliveries.length,
      ...(authority ? { erasureSeq: authority.seq } : {}),
    };
    ops.push(...db.change(stateKey, prior, next));
    if (packet) ops.push(db.put(packetKey(packet.batch), pack(packet)));
    const ack = await b.write(
      "notice",
      "settled-notice:" + hash([a.s.scope, current, next]),
      ops,
      at,
      next,
      authority,
      { key: stateKey, prior },
    );
    return next.event > through ? { current: next, at: ack.position } : undefined;
  }
  // [DX-ACT4] One byte-sized frame of notice entries (frames.ts has the rule). Units are a subject's deliveries; its
  // ledger change is the closing piece and is written with its last deliveries. A subject whose deliveries alone exceed
  // the bound is split by delivery; until its last part is written its ledger keeps the earlier state, so a restart
  // works out the same deliveries again and skips the `part` already recorded.
  private async byteFrame(
    through: number,
    e: Event,
    current: Cursor,
    prior: Awaited<ReturnType<Documents["row"]>> | undefined,
    at: number,
    authority: Awaited<ReturnType<typeof readErasure>>,
    stored: AccountSettings | undefined,
    archive: boolean,
  ) {
    const b = this.archive,
      a = b.source,
      db = b.db;
    const sourceAt = await a.s.head();
    // The rest of the current page of 64 subjects; their work items (the read and evaluation) are kept for the page's
    // later frames, keyed by the event and the removal sequence. Ledgers are read fresh in every frame.
    const begin = Math.floor(current.start / width) * width;
    const { ids, size } = await this.page(e, current.start, begin + width - current.start);
    assert(current.start <= size && (ids.length >= 1 || current.start === size));
    const wkey = canonical([e.id, e.at, authority?.seq ?? null, begin]);
    if (this.window?.key !== wkey) this.window = { key: wkey, work: new Map() };
    const known = this.window.work,
      missing = ids.filter((id) => !known.has(id));
    // [DX-ACT6] Ledgers are read whole (a ledger in parts is joined and checked against its head); the mode is the
    // cursor's for an event already started, else this writer's.
    // [DX-ACT8, second review] A held account's stored ledger mode decides a new event's mode (`ledgerFor`).
    // [U2, U9] Under the settings, or a cursor that already archives, the ledgers are in parts with the archive.
    const fresh0 = current.start === 0 && !current.part;
    const own: LedgerMode = fresh0
      ? ledgerFor(stored ?? (archive ? { v: 1, ledger: "parts", archive: true } : undefined), this.ledger, this.explicit)
      : this.ledger;
    const mode: LedgerMode = archive || (fresh0 ? own === "parts" : current.ledger === "parts")
      ? "parts"
      : "whole";
    // [DX-ERA4, third review T1] the kept sets, read before the evaluation that may keep them
    // [DX-ERA9, second pass, V1] under the option a subject's kept set is in the parts its head names (read with the
    // ledgers), or the first pass's row while it has no head of its own key; so the ledgers are read first
    const keptRows = derivedSealOn() ? await db.rows<string[]>(ids.map(keptKey), at) : new Map();
    const ledgers = derivedSealOn() ? await readLedgers(db, ids, at) : undefined;
    const keptIn = new Map(ids.map((id) => [id,
      (ledgers?.get(id)?.fresh ? ledgers.get(id)!.kept! : (keptRows.get(keptKey(id))?.value ?? [])) as string[]]));
    const [previous, fresh] = await Promise.all([
      ledgers ?? readLedgers(db, ids, at),
      missing.length ? a.notices.work(e, missing, sourceAt, keptIn) : [],
    ]);
    for (const [i, id] of missing.entries()) known.set(id, fresh[i]!);
    const items = ids.map((id) => known.get(id)!);
    // [U9] The archive rows each subject's fold reads or replaces (none for a subject whose items in force did not move).
    // [DX-ERA9, A1] Under TX2_DERIVED_SEAL the sealed path reads them itself, once the ledgers are opened (their item IDs
    // are inside the sealed records); a subject whose evaluation failed (TX2_SUBJECT_STOP) has no work items to fold.
    const archived = archive && !derivedSealOn()
      ? await readRetired(db, ids.map((subject, i) => [subject, isFailed(items[i]) ? [] : retiredWanted(previous.get(subject)!, items[i]!)] as const), at)
      : undefined;
    const stopsOn = subjectStopsOn();
    const stopRows: Stopped = stopsOn ? await db.rows(ids.map(stoppedKey), at) : new Map();
    const stopPrior = (subject: string) => stopRows.get(stoppedKey(subject));
    const record = (subject: string, i: number, state: readonly W0.ItemState[]) =>
      W0.publish({ items: state, subjects: [], pending: [] }, [
        {
          subject,
          release: e.value.nextHash,
          basis: { tx: BigInt(e.at), validTime: e.value.validTime },
          workItems: items[i]!,
        },
      ]);
    const candidates = derivedSealOn()
      ? await this.sealedCandidates(ids, items, previous, at, current, mode, authority, record, keptIn, stopRows, archive)
      : ids.map((subject, i) => {
          const old = previous.get(subject)!;
          if (!stopsOn) {
            const input = archived ? foldInput(subject, old, items[i]!, archived) : old.items;
            return noticeCandidate(db, subject, current.event, old, record(subject, i, input), mode, archived);
          }
          const w = items[i] as unknown;
          if (isFailed(w)) return stoppedCandidate(db, subject, current.event, stopPrior(subject), w.failed);
          try {
            // [DX-ERA9, A1] with the archive, the fold and the rows exactly as without the stops
            const input = archived ? foldInput(subject, old, items[i]!, archived) : old.items;
            return cleared(db, noticeCandidate(db, subject, current.event, old, record(subject, i, input), mode, archived), stopPrior(subject));
          } catch (e) {
            const code = codeOf(e);
            if (!code) throw e;
            return stoppedCandidate(db, subject, current.event, stopPrior(subject), code);
          }
        });
    const frameOf = () => noticeFrame(db, prior, current, candidates, {
      account: a.db.prefix,
      position: e.at,
      recipe: hash(e.value),
      next: hash(e.value),
      size,
      ...(authority ? { erasureSeq: authority.seq } : {}),
      ledger: mode,
      archive,
      stops: stopsOn,
    });
    // [DX-ERA4, third review T2] a candidate one unit or closing piece of which alone exceeds the writer's bound: that
    // subject's named stop takes its place, and the frame is filled again. Not once part of it is written (a split
    // subject past its first frame): its deliveries would be written again; the split check in noticeFrame refuses a
    // closing piece that cannot fit before that. A stop itself refused is not retried.
    let framed: ReturnType<typeof frameOf>;
    const retried = new Set<string>();
    for (;;) {
      try {
        framed = frameOf();
        break;
      } catch (e) {
        const who = (e as { subject?: string }).subject;
        const k = who === undefined ? -1 : candidates.findIndex((c) => c.subject === who);
        if (!stopsOn || !(e instanceof FrameTooLarge) || k < 0 || retried.has(who!)) throw e;
        if (k === 0 && (current.part ?? 0) > 0) throw e;
        retried.add(who!);
        candidates[k] = stoppedCandidate(db, who!, current.event, stopPrior(who!), codeOf(e)!);
      }
    }
    const { next, ops } = framed;
    const ack = await b.write(
      "notice",
      "settled-notice:" + hash([a.s.scope, current, next]),
      ops,
      at,
      next,
      authority,
      { key: stateKey, prior },
    );
    return next.event > through ? { current: next, at: ack.position } : undefined;
  }
  /**
   * [DX-ERA4] TX2_DERIVED_SEAL=1: the frame's candidates with every delivery and ledger item sealed under the protected
   * assertions it was computed from: its subject's world, and what the item it continues named (DERIVED-COPIES.md 3.2).
   * A subject whose ledger holds a record that opens as removed is forgotten: its ledger is taken as empty and it takes a
   * new generation, the sequence of the removal (3.4). Deliveries carry `{subject, generation, sealed}`.
   */
  private async sealedCandidates(
    ids: string[],
    items: Awaited<ReturnType<JoinedAccount["notices"]["work"]>>,
    previous: Map<string, Ledger>,
    at: number,
    current: Cursor,
    mode: LedgerMode,
    authority: Awaited<ReturnType<typeof readErasure>>,
    record: (subject: string, i: number, state: readonly W0.ItemState[]) => ReturnType<typeof W0.publish>,
    keptIn: Map<string, string[]> = new Map(),
    stopRows: Stopped = new Map(),
    archive = false,
  ) {
    const stopPrior = (subject: string) => stopRows.get(stoppedKey(subject));
    // [DX-ERA4, third review T2] the subjects stopped in this event, and why
    const stops = new Map<string, StopCode>();
    ids.forEach((subject, i) => {
      const w = items[i] as unknown;
      if (isFailed(w)) stops.set(subject, w.failed);
    });
    const db = this.archive.db,
      source = this.archive.source.s.comp,
      event = current.event;
    // [DX-ERA9, A1] the archive is on for every account under the option, and with it ledgers are in parts
    assert(mode === "parts", "A sealed ledger is written in parts");
    const generations = await db.rows<number>(ids.map(generationKey), at);
    // [DX-ERA9, second pass, V1] the rows each subject's next change retracts as units (`staleKeys`: the parts its head
    // names as stale, and the first pass's head and kept-set rows once it has a head of its own key)
    const stale = ids.map((subject) => staleKeys(subject, previous.get(subject)!));
    const staleRows = new Map<string, Row<unknown>>();
    const staleFlat = stale.flat();
    for (let i = 0; i < staleFlat.length; i += 64)
      for (const [k, r] of await db.rows<unknown>(staleFlat.slice(i, i + 64), at)) staleRows.set(k, r);
    const opened = await openLedgers(source, previous, authority?.seq ?? 0);
    // [DX-ERA9, A1] The Publish line's retired-item archive (U9) under the option. The ledger holds the items in force
    // only, sealed in chunks as before; each retired item is a row of its own, content-free and in clear (its ID, subject,
    // sequence and the subject's generation: `archivedItemSealed`), written as a unit before the head, as in clear. The
    // rows a subject's fold reads or replaces are known only once its ledger is opened (the item IDs are inside the
    // sealed records), so they are read here. A forgotten subject (a record of it opened as removed) folds nothing: its
    // ledger is taken as empty and its rows are all of an earlier generation (`rowsOfGeneration` leaves them out), so its
    // items start again at sequence 1, exactly as without the archive (era4/DERIVED-COPIES.md 3.4).
    const archived = archive
      ? await readRetired(db, ids.map((subject, i) => {
          const o = opened.get(subject)!;
          const none = stops.has(subject) || o.forget !== undefined;
          return [subject, none ? [] : retiredWanted({ items: o.items, parts: [] }, items[i]!)] as const;
        }), at)
      : undefined;
    const plans = ids.map((subject, i) => {
      const o = opened.get(subject)!;
      const before = generations.get(generationKey(subject));
      const generation = o.forget === undefined ? (before?.value ?? 0) : o.forget;
      assert(generation >= (before?.value ?? 0), "A subject's notice generation went back");
      const input = o.forget !== undefined
        ? []
        : archived
          ? foldInput(subject, { items: o.items, parts: [] }, items[i]!, rowsOfGeneration(archived, generation))
          : o.items;
      const result = stops.has(subject)
        ? { deliveries: [] as W0.Delivery[], state: { items: o.items } }
        : record(subject, i, input);
      // a stopped subject's evaluation failed: no output, no world to name
      const inputs = stops.has(subject) ? [] : outputInputs(items[i]!);
      const named = (id: string) => inputUnion(inputs, o.forget === undefined ? (o.named.get(id) ?? []) : []);
      // [A1] with the archive: the items in force are the ledger; each retired one becomes its row (of this generation)
      const split = archived !== undefined && !stops.has(subject);
      const live = split ? result.state.items.filter((it) => !it.retired) : result.state.items;
      const rows: Op[][] = split
        ? result.state.items.filter((it) => it.retired).map((it) =>
            db.change(retiredKey(subject, it.id), archived.get(retiredKey(subject, it.id)), archivedItemSealed(it, generation)))
        : [];
      return { subject, generation, before, result, live, rows, named, forget: o.forget !== undefined };
    });
    // [DX-ERA4, second review N1] Deliveries are sealed one each. The ledger is sealed in chunks of items, one record of
    // bytes each (compressed canonical JSON), under what its items name and its subject's protected values (N3), so a
    // ledger in parts is one record per part and the gateway's check reads each part alone. A chunk whose part would
    // not fit the writer's bound with the cursor is resealed smaller (its subject's chunks with a lower budget).
    type Queued = { inputs: readonly string[]; value?: string; bytes?: Buffer; place: string; subject: string };
    // The subject at the cursor may have this event's first parts written by an earlier frame (or before a restart):
    // they are kept exactly as stored, and its items are chunked on from where they end, so every part a head names
    // comes from one sealing (a part is never sealed twice). A kept part that opens as removed ends the ledger there:
    // the subject is forgotten at its next event.
    const kept = new Map<number, { values: string[]; units: (string | Removed)[]; from: number }>();
    const first = plans[0];
    const unitsWritten = first && mode === "parts" ? Math.max(0, (current.part ?? 0) - first.result.deliveries.length) : 0;
    // [DX-ERA9, A1] the units written after the deliveries are the parts, then (with the archive) the rows: the parts
    // written are the keys of this event that exist, in order; the units after them are rows, recomputed exactly
    const present = unitsWritten > 0
      ? await db.rows<string>(Array.from({ length: unitsWritten }, (_, i) => ledgerPartKey(first!.subject, event, i)), at)
      : new Map<string, Row<string>>();
    let partsWritten = 0;
    while (partsWritten < unitsWritten && present.has(ledgerPartKey(first!.subject, event, partsWritten))) partsWritten++;
    assert(archive || partsWritten === unitsWritten, "A ledger part the cursor counts is missing: " + (first?.subject ?? ""));
    if (first && partsWritten > 0) {
      const keys = Array.from({ length: partsWritten }, (_, i) => ledgerPartKey(first.subject, event, i));
      const values = keys.map((k) => {
        const r = present.get(k);
        assert(r && typeof r.value === "string", "A ledger part the cursor counts is missing: " + k);
        return r.value;
      });
      const units = values.map((v) => {
        const u = unpack<(string | Removed)[]>(v);
        assert(u.length === 1, "A ledger part holds one unit");
        return u[0]!;
      });
      const opened = await open(source.backend!.url, units, units.map(() => placeOf(source, first.subject)));
      let from = 0;
      for (const v of opened) {
        if (isRemoved(v)) {
          from = -1;
          break;
        }
        const c = ledgerChunkOf((v as { bytes: Buffer }).bytes);
        assert(c.start === from, "A kept ledger part does not continue the one before it");
        from += c.items.length;
      }
      kept.set(0, { values, units, from });
    }
    const chunkOf = (i: number, budget: number) => {
      const p = plans[i]!,
        k = kept.get(i);
      if (k && k.from < 0) return [];
      if (stops.has(p.subject)) return [];
      return ledgerChunks(p.live, budget, k?.from ?? 0).map((chunk): Queued => ({
        inputs: inputUnion(...chunk.items.map((it) => p.named(it.id))),
        bytes: ledgerChunkData(chunk),
        place: placeOf(source, p.subject),
        subject: p.subject,
      }));
    };
    // kept for the current page of subjects of this event only (at most 64 subjects' deliveries)
    const page = [current.epoch, event, Math.floor(current.start / width)].join("|");
    if (this.sealedDeliveries?.page !== page) this.sealedDeliveries = { page, map: new Map() };
    const cache = this.sealedDeliveries.map;
    const keyOf = (q: Queued) => hash([q.place, q.inputs, q.value]);
    const queue: Queued[] = [];
    for (const p of plans) {
      if (stops.has(p.subject)) continue;
      const place = placeOf(source, p.subject);
      for (const d of p.result.deliveries) queue.push({ inputs: p.named(d.id), value: canonical(d), place, subject: p.subject });
    }
    const fresh = queue.filter((q) => !cache.has(keyOf(q)));
    const budgets = plans.map(() => ledgerChunkBytes);
    const chunks = plans.map((_, i) => chunkOf(i, budgets[i]!));
    // [DX-ERA4, third review T2] a subject whose own items the gateway refuses gets a named stop; the rest are sealed
    let out: (string | Removed)[];
    if (subjectStopsOn()) {
      const all = [...fresh, ...chunks.flat()];
      const r = await sealBySubject(source, all);
      for (const sj of r.refused.keys()) stops.set(sj, "SealRefused");
      out = r.out as (string | Removed)[];
      if (r.refused.size) {
        // drop the refused subjects' items everywhere (their deliveries and chunks), keeping each answer with its item
        const keepFresh = fresh.map((q, j) => [q, out[j]!] as const).filter(([q]) => !r.refused.has(q.subject));
        let k = fresh.length;
        const chunkOut = chunks.map((c) => out.slice(k, (k += c.length)));
        fresh.length = 0;
        fresh.push(...keepFresh.map(([q]) => q));
        out = [...keepFresh.map(([, v]) => v), ...chunks.flatMap((c, i) => (r.refused.has(plans[i]!.subject) ? [] : chunkOut[i]!))];
        chunks.forEach((c, i) => { if (r.refused.has(plans[i]!.subject)) c.length = 0; });
        for (let i = queue.length - 1; i >= 0; i--) if (r.refused.has(queue[i]!.subject)) queue.splice(i, 1);
      }
    } else out = await seal(source, [...fresh, ...chunks.flat()]);
    fresh.forEach((q, j) => cache.set(keyOf(q), out[j]!));
    const sealed = queue.map((q) => cache.get(keyOf(q))!);
    const units: (string | Removed)[][] = [];
    let k = fresh.length;
    for (const c of chunks) units.push(out.slice(k, (k += c.length)));
    const partMax = mode === "parts" ? ledgerPartValueMax() : Infinity;
    const over = (u: readonly (string | Removed)[]) =>
      pack(u).length > ledgerPartChars ? Math.max(0, ...u.map((x) => pack([x]).length - partMax)) : 0;
    const allUnits = (i: number) => [...(kept.get(i)?.units ?? []), ...units[i]!];
    for (let round = 0; ; round++) {
      const redo = plans.flatMap((_, i) => (over(units[i]!) > 0 ? [i] : []));
      if (!redo.length) break;
      if (round >= 4) {
        if (!subjectStopsOn())
          throw new FrameTooLarge("Subject " + plans[redo[0]!]!.subject + ": a sealed ledger part does not fit the writer's bound");
        for (const i of redo) (stops.set(plans[i]!.subject, "FrameTooLarge"), (units[i] = []));
        break;
      }
      const again = redo.map((i) => {
        // one size class (512 bytes) or the overshoot in compressed bytes, whichever is more
        budgets[i] = budgets[i]! - Math.max(512, Math.ceil(over(units[i]!) * 0.8));
        assert(budgets[i]! >= 512, "A sealed ledger part's header leaves no room for its items");
        return chunkOf(i, budgets[i]!);
      });
      const resealed = await seal(source, again.flat());
      let j = 0;
      redo.forEach((i, r) => (units[i] = resealed.slice(j, (j += again[r]!.length))));
    }
    let d = 0;
    return plans.map((p, i) => {
      if (stops.has(p.subject)) return stoppedCandidate(db, p.subject, event, stopPrior(p.subject), stops.get(p.subject)!);
      const deliveries = p.result.deliveries.map(
        () => ({ subject: p.subject, generation: p.generation, sealed: sealed[d++] }) as unknown as W0.Delivery,
      );
      const old = previous.get(p.subject)!;
      let c: NoticeCandidate;
      try {
        // [DX-ERA9, second pass, V1] the kept set in parts and the stale rows' retractions as units before the head
        c = cleared(db, noticeCandidateUnits(db, p.subject, event, old, deliveries, allUnits(i), kept.get(i)?.values ?? [], p.rows,
          keptOf(items[i]! as never), keptIn.get(p.subject) ?? [], staleUnits(db, stale[i]!, staleRows)), stopPrior(p.subject));
      } catch (e) {
        const code = codeOf(e);
        if (!code || !subjectStopsOn()) throw e;
        return stoppedCandidate(db, p.subject, event, stopPrior(p.subject), code);
      }
      if (p.generation !== (p.before?.value ?? 0)) {
        // The new generation is written with the subject's ledger (its closing piece), or alone.
        c.ledger.push(...db.change(generationKey(p.subject), p.before, p.generation));
        c.closing = true;
      }
      // [DX-ERA4, third review T1] the subject's kept set, when it changes, with its ledger: [DX-ERA9, second pass, V1] in
      // parts its head names, written as units before it (`noticeCandidateUnits`), not in the closing piece
      return c;
    });
  }
  /** [DX-ERA4] The recorded packets with every sealed delivery opened (a removed one reads `{subject, removed}`). */
  async openedPackets(at: number) {
    const comp = this.archive.source.s.comp,
      url = comp.backend!.url;
    const out: Packet[] = [];
    for await (const p of this.orderedPackets(at)) {
      const values = await open(url, p.deliveries.map((d) => (d as unknown as SealedDelivery).sealed ?? d),
        p.deliveries.map((d) => placeOf(comp, (d as unknown as SealedDelivery).subject)));
      out.push({
        ...p,
        deliveries: p.deliveries.map((d, i) => {
          const v = values[i];
          const sd = d as unknown as SealedDelivery;
          if (sd.sealed === undefined) return d;
          if (isRemoved(v)) return { subject: sd.subject, generation: sd.generation, ...v } as unknown as W0.Delivery;
          return { ...parse<W0.Delivery>(typeof v === "string" ? v : canonical(v)), generation: sd.generation } as W0.Delivery;
        }),
      });
    }
    return out;
  }
  async record(through: number, afterFrame?: () => Promise<void>) {
    try {
      for (;;) {
        try {
          const r = await this.turn(through);
          if (r) return r;
          await afterFrame?.();
        } catch (e) {
          if (!(e instanceof Conflict)) throw e;
        }
      }
    } finally {
      this.activation = undefined;
    }
  }
  private async *orderedPackets(at: number) {
    const b = this.archive,
      a = b.source,
      db = b.db;
    const state = (await db.get<Cursor>(stateKey, at)).value;
    let previous = hash([a.db.prefix, state.epoch, "receiver-genesis"]),
      entries = 0;
    const head = await a.s.head();
    let bound: Event | undefined;
    for (let offset = 1; offset <= state.batch; offset += 32) {
      const keys = Array.from({ length: Math.min(32, state.batch - offset + 1) }, (_, i) =>
        packetKey(offset + i),
      );
      const rows = await db.rows<string>(keys, at);
      for (const [i, key] of keys.entries()) {
        const p = unpack<Packet>(rows.get(key)!.value);
        assert(
          p.batch === offset + i &&
            p.previous === previous &&
            p.account === a.db.prefix &&
            p.epoch === state.epoch,
        );
        if (bound?.value.sequence !== p.event) bound = await a.notices.event(p.event, head);
        const fp = p as FramePacket;
        assert(
          p.position === bound.at &&
            p.recipe === hash(bound.value) &&
            (p.through > p.start || (p.through === p.start && (fp.tail ?? 0) > (fp.part ?? 0))),
        );
        entries += p.deliveries.length;
        previous = hash(p);
        // [DX-ERA4] TX2_DERIVED_SEAL=1: a packet is sealed, so it is served whatever removals came after it
        await servedCurrent(a.s.comp, p.erasureSeq);
        yield p;
      }
    }
    assert(state.entries === entries && state.previous === previous);
  }
  /** [DX-ACT6] The recorded packets in order, checked as `packets` checks them, without holding them all. */
  streamPackets(at: number) {
    return this.orderedPackets(at);
  }
  async packets(at: number) {
    const recorded: Packet[] = [];
    for await (const packet of this.orderedPackets(at)) recorded.push(packet);
    return recorded;
  }
  async deliver(sink: Documents, at: number) {
    let effects = 0;
    const source = this.archive.source;
    for await (const packet of this.orderedPackets(at)) {
      const frontier =
        packet.erasureSeq === undefined ? undefined : () => readErasure(source.s.comp);
      if (frontier) verifySameErasureAuthority(source.s.comp, sink.store);
      if (
        await receiveOrdered(
          sink,
          source.db.prefix,
          packet,
          hash(packet),
          undefined,
          undefined,
          frontier,
          derivedSealOn() ? source.s.comp : undefined,
        )
      )
        effects += packet.deliveries.length;
    }
    return effects;
  }
}

