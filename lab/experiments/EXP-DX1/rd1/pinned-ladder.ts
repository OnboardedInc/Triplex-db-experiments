import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatomicClient } from "../../../../packages/datomic/dist/index.js";
import { fieldValue } from "../../../bench/lib/deep-world.ts";
import { Histogram } from "../../../bench/lib/hist.ts";
import { SEED_VALID_FROM } from "../../../bench/lib/world.ts";
import { now } from "../scale1/decision/observer.ts";
import { accounts, field, task } from "../scale1/decision/plan.ts";
import type { AdoptedSeed } from "../v01/adopt.ts";
import { exchangeTags, pinnedFields, profiledExchange } from "../v01/pinned-fields.ts";
import { isProduction } from "../v01/production-card.ts";
import type { Write } from "../scale1/decision/plan.ts";
import type { Sender } from "../scale1/decision/writes.ts";

// [DX-RD2] The short pinned ladder for TX2_PINNED_SHORTCUT on the aged 1 billion database: the scorecard's own read
// (one person's field 0 by client.rows at a pinned position, one exchange per read), at the old seed cut and near the
// head, 1, 16 and 256 seats for 60 s each; "on" means both pinned options. The old cut is checked against the seed's value on every read.
// Rejected: a new read path (the measured read must be the card's), and a second oracle for the near-head pin
// (AGE1 may have changed the field; that pin is checked for one row at or below the pin).
export const pinnedSeats = [1, 16, 256] as const;
export const pinnedStepSeconds = 60;
export const recentDistance = 1000;

// [DX-RD2] The tuned arm: three reader cores, client batches of eight (v01/pinned-fields.ts, the read study's cohort
// batching: calls already queued in one turn share an exchange at the same basis), at 64, 256 and 1,024 seats.
export const tunedSeats = [64, 256, 1024] as const;
export const tunedBatch = 8;

// [DX-SRV2] The A1 check of srv1/SESSION-PLAN.md (the flat 18 reads/s on the merged head): three "off" ladders of the
// pinned pair, each its own campaign on its own copy, at the old pin only: the control (both options off, the reader's
// default one permit per core), both options off with 4 read permits on the one core, and the cut lookup alone.
// Rejected: a three-armed prepared ladder (rd1/prepared.ts admits a first and a second arm; each variant is a first).
export const pairVariants = {
  control: { stack: {}, expect: [false, false] },
  "off-permits4": { stack: { DX_READ_PERMITS: "4" }, expect: [false, false] },
  "cut-only": { stack: { DX_PINNED_CUT_LOOKUP: "1" }, expect: [false, true] },
} as const;
export type PairVariant = keyof typeof pairVariants;
/** [DX-SRV4] The hardened cut lookup's guard counts (scan-stats pinnedShortcut.cutLookupGuard: installed, accepted,
 * neverWritten, fallbacks; present only on a build with the guard and the cut lookup on) over one step; null without it.
 * SRV3 confirmed the guard only from the staged source's digest, never from this counter. */
export function guardChange(before: any, after: any) {
  const a = before?.cutLookupGuard, b = after?.cutLookupGuard;
  if (!a || !b) return null;
  const n = (k: string) => Number(b[k] ?? 0) - Number(a[k] ?? 0);
  return { installed: b.installed === true, accepted: n("accepted"), neverWritten: n("neverWritten"), fallbacks: n("fallbacks") };
}
export function pairVariant(env: NodeJS.ProcessEnv, pinnedPair: boolean, ladder: string | undefined) {
  const v = env.DX_RD2_PAIR_VARIANT, pins = env.DX_RD2_PAIR_PINS, seats = env.DX_RD2_PAIR_SEATS;
  if (v === undefined && pins === undefined && seats === undefined) return undefined;
  assert(pinnedPair && ladder === "off", "DX_RD2_PAIR_VARIANT, _PINS and _SEATS apply to the pinned pair's off ladder only");
  assert(v !== undefined && Object.hasOwn(pairVariants, v), "DX_RD2_PAIR_VARIANT is control, off-permits4 or cut-only");
  assert(pins === undefined || pins === "old" || pins === "both", "DX_RD2_PAIR_PINS is old or both");
  assert(seats === undefined || /^[1-9][0-9]{0,3}(,[1-9][0-9]{0,3})*$/.test(seats), "DX_RD2_PAIR_SEATS is a comma list of seat counts");
  const variant = v as PairVariant;
  return { variant, stack: pairVariants[variant].stack as Record<string, string>, expect: pairVariants[variant].expect,
    pins: (pins ?? "old") as "old" | "both", seats: seats ? seats.split(",").map(Number) : [1, 16, 256] };
}

export async function pinnedLadder(out: string, read: string, seed: AdoptedSeed, head: number, shortcut: boolean, toy = false,
  shape: { seats?: readonly number[]; batch?: number; name?: string;
    /** [DX-SRV2] The A1 arm variants: the options the reader must report ([short-cut, cut lookup]; default both equal
     * to `shortcut`) and the pins to read ("old" = the seed cut only). */
    expect?: readonly [boolean, boolean]; pins?: "both" | "old" } = {}) {
  const seconds = toy ? 3 : pinnedStepSeconds, seats = shape.seats ?? (toy ? [1, 4] : [...pinnedSeats]);
  const batch = shape.batch ?? 1;
  const client = new DatomicClient(read, 35_000);
  const options = await client.request<any>("GET", "/v1/db/" + seed.scope.db + "/write-options");
  // [DX-RD2] "on" runs both pinned options: the cut lookup (TX2_PINNED_CUT_LOOKUP) and the short-cut (TX2_PINNED_SHORTCUT).
  assert.deepEqual([options.options.pinnedShortcut, options.options.pinnedCutLookup], shape.expect ? [...shape.expect] : [shortcut, shortcut],
    "the read gateway does not run the requested options");
  const stats = async () => (await client.request<any>("GET", "/v2/admin/scan-stats")).pinnedShortcut;
  const pins = [{ name: "seed-cut", position: seed.scope.cut }, { name: "near-head", position: Math.max(seed.scope.cut, head - (toy ? 5 : recentDistance)) }]
    .slice(0, shape.pins === "old" ? 1 : 2);
  const steps = [];
  try {
    for (const pin of pins) {
      const basis = { recordedPosition: pin.position, validAt: SEED_VALID_FROM };
      for (const n of seats) {
        let exchanges = 0, batched = 0;
        const fetch = pinnedFields(client, seed.scope.db, field(0), basis, batch, (send, size) => { exchanges++; batched += size; return send(); });
        const end = now() + seconds * 1000, delay = new Histogram(), before = await stats();
        const failures: Record<string, number> = {};
        let errors = 0, wrong = 0;
        await Promise.all(Array.from({ length: n }, async (_, seat) => {
          let k = seat;
          while (now() < end) {
            const subject = (7919 * ++k) % seed.image.people, a = seat % accounts.length, entity = task(a, subject);
            const issued = now();
            try {
              const rows = await fetch(entity);
              assert.equal(rows.length, 1);
              assert.deepEqual([rows[0]!.entity_id, rows[0]!.attribute], [entity, field(0)]);
              assert(rows[0]!.recorded_position <= pin.position);
              if (pin.position === seed.scope.cut && rows[0]!.value_string !== fieldValue(subject, 0, 0, 0).value) wrong++;
              if (now() <= end) delay.recordMs(now() - issued);
            } catch (error) {
              errors++;
              const key = error instanceof Error ? (error as any).code ?? error.name : "unknown";
              failures[key] = (failures[key] ?? 0) + 1;
            }
          }
        }));
        const after = await stats();
        const step = { pin: pin.name, position: pin.position, seats: n, seconds, goodput: delay.count / seconds,
          errors, failures, wrong, read: delay.summary(),
          shortcut: { current: after.currentAnswers - before.currentAnswers, asOf: after.asOfAnswers - before.asOfAnswers },
          readGuard: guardChange(before, after), batch, exchanges, meanBatch: exchanges ? batched / exchanges : 0 };
        console.log("[DX-RD2] " + JSON.stringify(step));
        steps.push(step);
        assert.equal(wrong, 0, "a pinned read returned a value other than the seed's");
      }
    }
  } finally {
    client.close();
  }
  const result = { shortcut, head, pins, steps, batch, seats, ...(shape.expect ? { expected: shape.expect } : {}) };
  fs.writeFileSync(path.join(out, shape.name ?? "pinned-ladder.json"), JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return result;
}

// [DX-RD3] Why: P1's bar holds with the fixed save load running, so the tuned reader's 256-seat step runs inside a
// card cell's save window on the same stack (v01/adopted.ts `Alongside`). Three pin kinds: the old seed cut (each value
// checked against the seed's), near the head (head - 1,000 at the window's first cut, checked as the tuned arm checks
// it), and "tape": each seat reads a subject the window's own tape has just saved, pinned at the position of that
// subject's last acknowledged save, and every field the sender recorded for it must come back with the same row ID,
// value and position (production subjects must return no other field). This is how the product pins a read after a save.
// Rejected: batching the tape pins (each seat has its own pin, so an exchange carries one subject, as in the product),
// and checking the tape pins against a later read (the sender's record at acknowledgement is the oracle).
export const savesSeats = 256;
// [DX-RD3] The random kinds: each read takes an account and a subject uniformly at random from the whole population
// the seed holds (ten accounts × seed.image.people subjects), so reads do not repeat the ladder's re-read pattern.
export type PinKind = "seed-cut" | "near-head" | "tape" | "random-near-head" | "random-seed-cut";
type ReadProfileSample = { id: string } & Record<string, unknown>;
type Candidate = { owner: string; at: number; rows: () => readonly Row[] | undefined; production: boolean };
type Row = Awaited<ReturnType<DatomicClient["rows"]>>[number];
const fieldAttribute = (attribute: string) => /^:task\/field-\d+$/.test(attribute);
const rowKey = (r: Pick<Row, "attribute" | "id" | "value_string" | "recorded_position">) =>
  [r.attribute, r.id, r.value_string, r.recorded_position].join("\u0000");

export async function pinnedWindow(read: string, seed: AdoptedSeed, kind: PinKind, window: { start: number; seconds: number;
  startHead: number; candidates: Candidate[] }, opts: { seats?: number; batch?: number; distance?: number; plant?: (rows: Row[]) => Row[];
  /** Every n-th exchange carries a read-profile header, so the reader traces its io-stats and handler CPU. */
  profileEvery?: number;
  /** [DX-RD5] A second read gateway (its own machine): odd seats send their batched reads there. Tape pins stay on
   * the first. Not a load balancer: the seat decides, and each reader keeps its own batches. */
  secondRead?: string;
  /** [DX-SRV2] Each read answered by a profiled exchange, as [profile id, latency ms], for the card's classification. */
  sampledReads?: [string, number][] } = {}) {
  const seats = opts.seats ?? savesSeats, batch = kind === "tape" ? 1 : (opts.batch ?? tunedBatch);
  const client = new DatomicClient(read, 35_000);
  const second = opts.secondRead && kind !== "tape" ? new DatomicClient(opts.secondRead, 35_000) : undefined;
  // The second reader opens the scope itself (a new peer); it must name the same database as the first.
  if (second) {
    const opened = await second.create(JSON.stringify(["triplex-scope-v1", "test", "test", seed.scope.name, 0]), "lean", true, 35_000);
    assert(!opened.created && opened.db === seed.scope.db, "the second reader does not serve this database");
  }
  for (const c of second ? [client, second] : [client]) {
    const options = await c.request<any>("GET", "/v1/db/" + seed.scope.db + "/write-options");
    assert.deepEqual([options.options.pinnedShortcut, options.options.pinnedCutLookup], [true, true],
      "the read gateway does not run both pinned options");
  }
  const statsOf = async (c: DatomicClient) => (await c.request<any>("GET", "/v2/admin/scan-stats")).pinnedShortcut;
  const stats = async () => {
    const [a, b] = await Promise.all([statsOf(client), second ? statsOf(second) : Promise.resolve({ currentAnswers: 0, asOfAnswers: 0 })]);
    return { currentAnswers: a.currentAnswers + b.currentAnswers, asOfAnswers: a.asOfAnswers + b.asOfAnswers, cutLookupGuard: a.cutLookupGuard };
  };
  const random = kind === "random-near-head" || kind === "random-seed-cut";
  const seedPin = kind === "seed-cut" || kind === "random-seed-cut";
  const position = seedPin ? seed.scope.cut : kind === "near-head" || kind === "random-near-head" ? Math.max(seed.scope.cut, window.startHead - (opts.distance ?? recentDistance)) : undefined;
  const basis = position === undefined ? undefined : { recordedPosition: position, validAt: SEED_VALID_FROM };
  let exchanges = 0, batched = 0;
  const profiles: ReadProfileSample[] = [];
  const fetch = basis && pinnedFields(client, seed.scope.db, field(0), basis, batch, (send, size) => {
    exchanges++; batched += size;
    if (opts.profileEvery && exchanges % opts.profileEvery === 0 && opts.sampledReads)
      return profiledExchange(client, send, (sample) => profiles.push(sample as unknown as ReadProfileSample));
    return opts.profileEvery && exchanges % opts.profileEvery === 0
      ? client.withReadProfile((sample) => profiles.push(sample as unknown as ReadProfileSample), send) : send();
  });
  // [DX-RD5] The second reader's exchanges are counted apart; its read profile stays on its own machine (not sampled).
  let secondExchanges = 0, secondBatched = 0;
  const fetchSecond = basis && second && pinnedFields(second, seed.scope.db, field(0), basis, batch, (send, size) => {
    secondExchanges++; secondBatched += size; return send();
  });
  const delay = new Histogram(), failures: Record<string, number> = {};
  let errors = 0, wrong = 0, notYetSaved = 0, idle = 0, checkedRows = 0;
  const lag = new Histogram(), tapeSubjects = new Set<string>();
  const sorted = [...window.candidates].sort((a, b) => a.at - b.at);
  let cursor = 0;
  // Subjects offered between 20 s and 0.2 s ago; a seat takes them round robin and skips any not yet acknowledged.
  const below = (limit: number) => {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid]!.at <= limit) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const recent = () => { const t = now(); return { from: below(t - 20_000), to: below(t - 200), t }; };
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, window.start - now())));
  const end = window.start + window.seconds * 1000, before = await stats();
  await Promise.all(Array.from({ length: seats }, async (_, seat) => {
    let k = seat;
    while (now() < end) {
      if (kind !== "tape") {
        const subject = random ? Math.floor(Math.random() * seed.image.people) : (7919 * ++k) % seed.image.people;
        const a = random ? Math.floor(Math.random() * accounts.length) : seat % accounts.length, entity = task(a, subject);
        const issued = now();
        try {
          const rows = await (fetchSecond && seat % 2 === 1 ? fetchSecond : fetch)!(entity);
          assert.equal(rows.length, 1);
          assert.deepEqual([rows[0]!.entity_id, rows[0]!.attribute], [entity, field(0)]);
          assert(rows[0]!.recorded_position <= position!);
          const value = opts.plant ? opts.plant([...rows])[0]!.value_string : rows[0]!.value_string;
          if (seedPin && value !== fieldValue(subject, 0, 0, 0).value) wrong++;
          const answered = now();
          if (answered <= end) {
            delay.recordMs(answered - issued);
            const id = opts.sampledReads && exchangeTags.get(rows);
            if (id) opts.sampledReads!.push([id, answered - issued]);
          }
        } catch (error) {
          errors++;
          const key = error instanceof Error ? (error as any).code ?? error.name : "unknown";
          failures[key] = (failures[key] ?? 0) + 1;
        }
        continue;
      }
      const { from, to } = recent();
      let chosen: { c: Candidate; snapshot: Row[]; pin: number } | undefined;
      for (let tries = 0; tries < 64 && to > from && !chosen; tries++) {
        const c = sorted[from + (cursor++ % (to - from))]!;
        const rows = c.rows();
        const pin = rows?.length ? Math.max(...rows.map((r) => r.recorded_position)) : 0;
        if (!rows || pin <= window.startHead) { notYetSaved++; continue; }
        chosen = { c, snapshot: rows.map((r) => ({ ...r })), pin };
      }
      if (!chosen) { idle++; await new Promise((resolve) => setTimeout(resolve, 20)); continue; }
      const issued = now();
      try {
        exchanges++; batched++;
        const got = await client.rows(seed.scope.db, { entityIds: [chosen.c.owner], basis: { recordedPosition: chosen.pin, validAt: SEED_VALID_FROM } });
        const rows = opts.plant ? opts.plant(got.map((r) => ({ ...r }))) : got;
        const want = chosen.snapshot.map(rowKey).sort();
        const attributes = new Set(chosen.snapshot.map((r) => r.attribute));
        const mine = rows.filter((r) => r.entity_id === chosen!.c.owner && (attributes.has(r.attribute) ||
          (chosen!.c.production && fieldAttribute(r.attribute))));
        assert(rows.every((r) => r.recorded_position <= chosen!.pin));
        if (JSON.stringify(mine.map(rowKey).sort()) !== JSON.stringify(want)) wrong++;
        checkedRows += want.length;
        tapeSubjects.add(chosen.c.owner);
        if (now() <= end) { delay.recordMs(now() - issued); lag.recordMs(Math.max(0, issued - chosen.c.at)); }
      } catch (error) {
        errors++;
        const key = error instanceof Error ? (error as any).code ?? error.name : "unknown";
        failures[key] = (failures[key] ?? 0) + 1;
      }
    }
  }));
  const after = await stats();
  client.close(); second?.close();
  const step = { pin: kind, position: position ?? null, seats, seconds: window.seconds, goodput: delay.count / window.seconds,
    errors, failures, wrong, read: delay.summary(),
    shortcut: { current: after.currentAnswers - before.currentAnswers, asOf: after.asOfAnswers - before.asOfAnswers },
    readGuard: guardChange(before, after), batch, exchanges: exchanges + secondExchanges, meanBatch: exchanges + secondExchanges ? (batched + secondBatched) / (exchanges + secondExchanges) : 0,
    ...(second ? { readers: { first: { exchanges, subjects: batched }, second: { exchanges: secondExchanges, subjects: secondBatched } } } : {}),
    ...(random ? { population: { accounts: accounts.length, subjectsPerAccount: seed.image.people } } : {}),
    ...(opts.profileEvery ? { profiled: { every: opts.profileEvery, ids: profiles.map((p) => p.id) } } : {}),
    ...(kind === "tape" ? { tape: { subjects: tapeSubjects.size, checkedRows, notYetSaved, idle, sinceOffer: lag.summary() } } : {}) };
  console.log("[DX-RD3] " + JSON.stringify(step));
  return step;
}

/** The tape pins' candidates: every offer of the window's tape, with its offer time and the sender's live record. */
export function tapeCandidates(tape: readonly Write[], start: number, senders: readonly Sender[]): Candidate[] {
  return tape.map((e) => {
    const owner = (e as Write & { owner?: string }).owner ?? task(e.account, e.subject);
    return { owner, at: start + e.ms, production: isProduction(e), rows: () => senders[e.account]?.rows.get(owner) };
  });
}

// [DX-RD3] The reader's own records for one window: request records of the window's sampled exchanges (Datomic
// io-stats and handler CPU per exchange) and the once-a-minute Datomic metrics records overlapping the window.
export function readerRecords(file: string, offset: number, start: number, end: number, ids: readonly string[]) {
  const wanted = new Set(ids), size = fs.statSync(file).size;
  const fd = fs.openSync(file, "r");
  const text = Buffer.alloc(size - offset);
  try { fs.readSync(fd, text, 0, text.length, offset); } finally { fs.closeSync(fd); }
  const sums: Record<string, number> = {}, cpu: number[] = [];
  const minutes: { at: number; overlapSeconds: number; storageGets: number | null; deserializeMs: number | null;
    cacheRequests: number | null; cacheHits: number | null }[] = [];
  let found = 0, previousAt: number | undefined;
  const add = (prefix: string, value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value)) sums[prefix] = (sums[prefix] ?? 0) + value;
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) add(prefix ? prefix + "." + k : k, v);
  };
  for (const line of text.toString("utf8").split("\n")) {
    if (!line.startsWith("{")) continue;
    let row: any;
    try { row = JSON.parse(line); } catch { continue; }
    if (row.type === "request" && wanted.has(row.readProfileId)) {
      found++;
      add("", row.attributes?.peerIoStats);
      if (typeof row.attributes?.handlerCpuNs === "number") cpu.push(row.attributes.handlerCpuNs / 1e6);
    } else if (row.type === "metrics" && row.process === "gw-r") {
      const at = Number(row.at), from = previousAt ?? at - 60_000;
      previousAt = at;
      const overlap = Math.max(0, Math.min(at, end) - Math.max(from, start)) / 1000;
      if (overlap > 0) minutes.push({ at, overlapSeconds: Number(overlap.toFixed(1)),
        storageGets: row.metrics?.StorageGetMsec?.count ?? null, deserializeMs: row.metrics?.DeserializeMsec?.sum ?? null,
        cacheRequests: row.metrics?.ObjectCache?.count ?? null, cacheHits: row.metrics?.ObjectCache?.sum ?? null });
    }
  }
  cpu.sort((a, b) => a - b);
  return { sampled: ids.length, found, ioStatsSums: sums,
    handlerCpuMs: cpu.length ? { mean: cpu.reduce((a, b) => a + b, 0) / cpu.length, p50: cpu[cpu.length >> 1], p99: cpu[Math.floor(cpu.length * 0.99)] } : null,
    metricsMinutes: minutes };
}
