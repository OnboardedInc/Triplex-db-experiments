import { equalPackedBytes } from "./equalPackedBytes.js";
import type { PackedEntity } from "./packed.js";
import { unpackEntity } from "./packed.js";
import type { ReplicaUpdate } from "./Replica.js";
import type { SweepRow } from "../sweepRows.js";

export interface ReadBasis {
  readonly recordedPosition?: number;
  readonly recordedAt?: number;
  readonly validAt: number;
}
type Version = { from: number; until: number; entity: PackedEntity };
export interface ReadDelta extends ReplicaUpdate {
  readonly recordTime?: number;
  readonly clockEnd?: number;
}
export interface ReadImage {
  readonly floor: number;
  readonly position: number;
  readonly valid: boolean;
  readonly entities: readonly (readonly [string, number, PackedEntity])[];
  readonly history: readonly (readonly [string, readonly Version[]])[];
  readonly times: readonly (readonly [number, number])[];
  readonly timeSafe: boolean;
  readonly clockEnds?: readonly (readonly [number, number])[];
  readonly strictRecordClocks?: boolean;
  readonly historyCoverage?: ReadHistoryCoverage;
}
export type ReadHistoryCoverage = "global" | "closure";

// [DX-RD1] Why: separate the clock/position proof from availability of each entity required by a closure.
// Rejected: assuming an admitted position by itself certifies a missing historical version.
export class RecentReads {
  private current = new Map<string, { from: number; entity: PackedEntity }>();
  private history = new Map<string, Version[]>();
  private retired: { id: string; version: Version }[] = [];
  private retiredStart = 0;
  private times = new Map<number, number>();
  private lastTime = -Infinity;
  private clockEnds = new Map<number, number>();
  private timeSafe = true;
  private strictClocks: boolean;
  private retainedBytes = 0;
  floor = 0;
  position = 0;
  valid = false;
  constructor(
    readonly positions = 20_000,
    readonly maxBytes = 64 * 1024 ** 2,
    strictRecordClocks = false,
    readonly historyCoverage: ReadHistoryCoverage = "global",
  ) {
    this.strictClocks = strictRecordClocks === true;
    if (
      !Number.isSafeInteger(positions) ||
      positions < 0 ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 0 ||
      (historyCoverage !== "global" && historyCoverage !== "closure")
    )
      throw new TypeError("Invalid recent-read budget");
  }
  get strictRecordClocks(): boolean {
    return this.strictClocks;
  }
  // [DX-RD1] Why: distinguish a proven evicted time range from an unresolved clock or missing entity.
  // Rejected: inferring the retained time range from a reader's caller-supplied position hint.
  retainedClockFloor(): number | undefined {
    if (!this.valid || !this.strictClocks || !this.timeSafe) return undefined;
    return this.times.keys().next().value;
  }
  // [DX-THIN1] Why: the first exact page proves membership starting at this cut only.
  // Rejected: synthesizing a journal or backdating an entity to the bootstrap floor.
  admit(position: number, entries: ReadonlyMap<string, PackedEntity>): void {
    if (!this.valid || this.position !== position) throw new Error("Admission cut mismatch");
    for (const id of entries.keys())
      if (this.current.has(id)) throw new Error("Duplicate admission");
    for (const [id, entity] of entries) this.current.set(id, { from: position, entity });
  }
  apply(delta: ReadDelta, prepare?: (id: string, entity: PackedEntity) => PackedEntity): void {
    if (delta.reset) {
      this.current.clear();
      this.history.clear();
      this.retired = [];
      this.retiredStart = 0;
      this.retainedBytes = 0;
      this.times.clear();
      this.clockEnds.clear();
      this.lastTime = -Infinity;
      // [DX-R3-P8] Why: an unclocked strict rebuild still proves the prefix for the next validated journal.
      // Rejected: inventing the rebuild clock, or permanently disabling all later strict cuts.
      this.timeSafe =
        (this.strictClocks && delta.recordTime === undefined) ||
        (delta.recordTime !== undefined && Number.isFinite(delta.recordTime));
      this.floor = delta.position;
    } else if (!this.valid || delta.position !== this.position + 1) {
      this.valid = false;
      throw new Error("Recent read delta gap");
    }
    this.valid = false;
    for (const [id, previous, entity] of delta.changes) {
      const old = this.current.get(id);
      if (
        !delta.reset &&
        old &&
        old.entity !== previous &&
        (old.entity.revision !== previous?.revision ||
          !previous ||
          !equalPackedBytes(old.entity, previous))
      )
        throw new Error("Recent read predecessor mismatch");
      // [DX-T1-15] Why: attach read accelerators directly to a verified packed slice during a large bootstrap.
      // Rejected: a second full delta allocation, or allowing preparation to substitute a different payload or revision.
      const prepared = prepare ? prepare(id, entity) : entity;
      if (
        prepared !== entity &&
        (prepared.buffer !== entity.buffer ||
          prepared.offset !== entity.offset ||
          prepared.byteLength !== entity.byteLength ||
          prepared.revision !== entity.revision)
      )
        throw new Error("Recent read preparation changed packed slice");
      if (old) {
        const version = { from: old.from, until: delta.position, entity: old.entity };
        const versions = this.history.get(id) ?? [];
        versions.push(version);
        this.history.set(id, versions);
        this.retired.push({ id, version });
        this.retainedBytes += footprint(old.entity);
      }
      this.current.set(id, { from: delta.position, entity: prepared });
    }
    this.position = delta.position;
    if (delta.recordTime !== undefined)
      this.noteTime(delta.recordTime, delta.position, delta.clockEnd);
    else if (!delta.reset || !this.strictClocks) this.timeSafe = false;
    this.floor = Math.max(this.floor, this.position - this.positions);
    while (this.retiredStart < this.retired.length) {
      const item = this.retired[this.retiredStart]!;
      if (item.version.until > this.floor && this.retainedBytes <= this.maxBytes) break;
      // [DX-RD1] Why: byte eviction only blocks a historical pull that needs the evicted version.
      // Rejected: moving every root's clock floor, or answering the missing entity from current state.
      if (this.historyCoverage === "global") this.floor = Math.max(this.floor, item.version.until);
      this.retainedBytes -= footprint(item.version.entity);
      const versions = this.history.get(item.id)!;
      versions.shift();
      if (!versions.length) this.history.delete(item.id);
      delete this.retired[this.retiredStart];
      this.retiredStart++;
    }
    if (this.retiredStart > 1024) {
      this.retired = this.retired.slice(this.retiredStart);
      this.retiredStart = 0;
    }
    for (const [time, p] of this.times) {
      if (p >= this.floor) {
        if (this.strictClocks && this.timeSafe) break;
      } else {
        this.times.delete(time);
        this.clockEnds.delete(time);
      }
    }
    this.valid = delta.valid;
  }
  private noteTime(time: number, p: number, end?: number): void {
    // [DX-R3] Why: non-monotone record clocks cannot be mapped by a position prefix.
    // Rejected: nearest timestamp (would silently answer an irregular time cut).
    if (!Number.isFinite(time)) {
      this.timeSafe = false;
      return;
    }
    if (!Number.isSafeInteger(p) || p < this.floor) return;
    const previous = this.times.get(time);
    if (
      time < this.lastTime ||
      (previous !== undefined &&
        previous !== p &&
        (end === undefined || this.clockEnds.get(time) !== end || previous >= end))
    )
      this.timeSafe = false;
    if (end !== undefined) {
      if (!Number.isSafeInteger(end) || end < p) this.timeSafe = false;
      else this.clockEnds.set(time, end);
    }
    this.lastTime = Math.max(this.lastTime, time);
    this.times.set(time, p);
  }
  isOpenClock(time: number): boolean {
    return this.timeSafe && time >= this.lastTime && !this.closed(time);
  }
  private closed(time: number): boolean {
    const end = this.clockEnds.get(time);
    return end !== undefined && end <= this.position && this.times.get(time) === end;
  }
  resolve(basis: ReadBasis): number | undefined {
    if (!this.valid || !Number.isFinite(basis.validAt)) return undefined;
    let p = basis.recordedPosition;
    if (basis.recordedAt !== undefined) {
      // [DX-R3] Why: a later clock closes a cut only under a source-enforced immutable strict policy.
      // Rejected: assuming ordinary SPI writers cannot regress after the observed watermark.
      if (p === undefined && !this.strictRecordClocks) return undefined;
      // [DX-R3-P8] Why: strict clocks close at the final journal of the physical commit.
      // Rejected: waiting for another commit (unnecessary latency), or admitting a partial grouped commit.
      let mapped =
        this.timeSafe &&
        (p !== undefined || basis.recordedAt < this.lastTime || this.closed(basis.recordedAt))
          ? this.times.get(basis.recordedAt)
          : undefined;
      // [DX-R3-P8] Why: a strict applied clock above t proves the exact prefix for intervening double values too.
      // Rejected: rounding t to a clock or extrapolating beyond the newest applied journal.
      if (
        mapped === undefined &&
        this.strictRecordClocks &&
        this.timeSafe &&
        basis.recordedAt < this.lastTime
      ) {
        const oldest = this.retainedClockFloor();
        if (oldest === undefined || basis.recordedAt < oldest) return undefined;
        for (const [time, at] of this.times) {
          if (time > basis.recordedAt) break;
          mapped = at;
        }
      }
      if (mapped === undefined || (p !== undefined && p !== mapped)) return undefined;
      p = mapped;
    }
    p ??= this.position;
    return Number.isSafeInteger(p) && p >= this.floor && p <= this.position ? p : undefined;
  }
  private entityAt(id: string, p: number): PackedEntity | undefined {
    const current = this.current.get(id);
    if (current && current.from <= p) return current.entity;
    const versions = this.history.get(id);
    if (versions) {
      let lo = 0,
        hi = versions.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (versions[mid]!.until <= p) lo = mid + 1;
        else hi = mid;
      }
      const version = versions[lo];
      if (version && version.from <= p) return version.entity;
    }
    return undefined;
  }
  visit(
    subject: string,
    basis: ReadBasis,
    visitor: (id: string, entity: PackedEntity, validAt: number) => readonly string[],
  ): { entities: number; depth: number } | undefined {
    const p = this.resolve(basis);
    if (p === undefined) return undefined;
    const seen = new Set([subject]);
    let todo = [subject],
      depth = -1;
    while (todo.length) {
      depth++;
      const next: string[] = [];
      for (const id of todo) {
        const entity = this.entityAt(id, p);
        if (!entity) return undefined;
        for (const ref of visitor(id, entity, basis.validAt))
          if (!seen.has(ref)) {
            seen.add(ref);
            next.push(ref);
          }
      }
      todo = next;
    }
    return { entities: seen.size, depth };
  }
  pull(
    subject: string,
    basis: ReadBasis,
  ): { rows: readonly SweepRow[]; entities: number; depth: number } | undefined {
    const p = this.resolve(basis);
    if (p === undefined) return undefined;
    const seen = new Set([subject]);
    let todo = [subject],
      depth = -1;
    const rows: SweepRow[] = [];
    while (todo.length) {
      depth++;
      const next: string[] = [];
      for (const id of todo) {
        const entity = this.entityAt(id, p);
        if (!entity) return undefined;
        for (const row of unpackEntity(id, entity, basis.validAt, true)) {
          rows.push(row);
          if (row.value.type === "ref" && !seen.has(row.value.value)) {
            seen.add(row.value.value);
            next.push(row.value.value);
          }
        }
      }
      todo = next;
    }
    return { rows, entities: seen.size, depth };
  }
  get historyBytes(): number {
    return this.retainedBytes;
  }
  image(): ReadImage {
    return {
      floor: this.floor,
      position: this.position,
      valid: this.valid,
      // [DX-T1-15] Why: a big image needs one set of entries for the wire.
      // Rejected: retaining a second million-entry array while preparing the reader image.
      entities: Array.from(this.current, ([id, x]) => [id, x.from, x.entity]),
      history: [...this.history],
      times: [...this.times],
      timeSafe: this.timeSafe,
      clockEnds: [...this.clockEnds],
      strictRecordClocks: this.strictRecordClocks,
      historyCoverage: this.historyCoverage,
    };
  }
  install(image: ReadImage): void {
    if (image.historyCoverage !== undefined && image.historyCoverage !== this.historyCoverage)
      throw Error("Recent read image history coverage differs from the reader policy");
    const current = new Map<string, { from: number; entity: PackedEntity }>();
    for (const [id, from, entity] of image.entities) current.set(id, { from, entity });
    this.current = current;
    this.history = new Map(image.history.map(([id, versions]) => [id, [...versions]]));
    this.retired = [...this.history]
      .flatMap(([id, versions]) => versions.map((version) => ({ id, version })))
      .sort((a, b) => a.version.until - b.version.until);
    this.retiredStart = 0;
    this.retainedBytes = this.retired.reduce((n, x) => n + footprint(x.version.entity), 0);
    this.times = new Map(image.times);
    this.timeSafe = image.timeSafe;
    this.lastTime = -Infinity;
    let lastPosition = -Infinity;
    for (const [time, position] of this.times) {
      if (!Number.isFinite(time) || time <= this.lastTime || position <= lastPosition)
        this.timeSafe = false;
      if (Number.isFinite(time)) this.lastTime = Math.max(this.lastTime, time);
      lastPosition = position;
    }
    this.clockEnds = new Map(image.clockEnds);
    this.strictClocks = image.strictRecordClocks === true;
    this.floor = image.floor;
    this.position = image.position;
    this.valid = image.valid;
  }
}

export async function pullAt<T>(
  index: RecentReads,
  subject: string,
  basis: ReadBasis,
  fallback: () => Promise<T>,
  caughtUpTo?: (p: number, timeoutMs: number) => Promise<void>,
  waitMs = 10,
): Promise<
  | { route: "replica"; waitedMs: number; value: NonNullable<ReturnType<RecentReads["pull"]>> }
  | { route: "fallback"; waitedMs: number; value: T }
> {
  const p = basis.recordedPosition;
  let waitedMs = 0;
  if (p !== undefined && p > index.position && caughtUpTo) {
    const start = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        caughtUpTo(p, waitMs),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, waitMs);
        }),
      ]);
    } catch {
      /* fallback retains the exact requested basis */
    } finally {
      clearTimeout(timer);
    }
    waitedMs = performance.now() - start;
  }
  const local = index.pull(subject, basis);
  return local
    ? { route: "replica", waitedMs, value: local }
    : { route: "fallback", waitedMs, value: await fallback() };
}

// [DX-R3] Why: reader sidecars consume retained memory too, not only the original entity payload.
// Rejected: a payload-only history budget while contribution/reference metadata remains unaccounted.
function footprint(entity: PackedEntity): number {
  const extra = (entity as PackedEntity & { additionalBytes?: number }).additionalBytes ?? 0;
  if (!Number.isSafeInteger(extra) || extra < 0)
    throw new TypeError("Invalid replica sidecar budget");
  return (entity.byteLength ?? entity.buffer.byteLength) + extra;
}
