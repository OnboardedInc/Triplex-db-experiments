import assert from "node:assert/strict";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { CompositionHandle } from "../../../bench/lib/composition.ts";
import { readOutboxAt } from "../../../bench/lib/w0-outbox-state.ts";
import { W0, canonical, sha256 } from "../../../bench/lib/w0-world.ts";

export type Store = Pick<
  CompositionHandle,
  "currentPosition" | "sweepPage" | "transactionByCommand" | "transact" | "scopeName"
> &
  Partial<Pick<CompositionHandle, "feedPage" | "backend">>;
export type Op =
  | {
      op: "assert";
      entityId: string;
      attribute: string;
      value: any;
      validFrom: number;
      validTo?: number;
    }
  | { op: "retract"; id: string };
export type Check =
  | { _tag: "TripleLive"; id: string }
  | { _tag: "EntityState"; entityId: string; tripleIds: string[] };
export interface Row<T> {
  key: string;
  id: string;
  at: number;
  value: T;
}
export interface Ack {
  position: number;
  txId: string;
}
export const hash = (v: unknown) => sha256(canonical(v));
// [DX-STG1] Why: native valid-time bounds and offered offsets may be fractional milliseconds. W0's canonical value encoder handles exact business integers and sequences. Rejected: rounding transport time to make it a W0 integer.
function transportBytes(value: unknown): string {
  if (typeof value === "number" && !Number.isInteger(value)) {
    assert(Number.isFinite(value));
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(transportBytes).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(obj)
        .sort(W0.cmpCodePoints)
        .map((k) => canonical(k) + ":" + transportBytes(obj[k]))
        .join(",") +
      "}"
    );
  }
  return canonical(value);
}
export const transportHash = (value: unknown) => sha256(transportBytes(value));
export class Conflict extends Error {}
export function parse<T>(s: string): T {
  return JSON.parse(s, ((k: string, v: unknown, ctx: { source?: string }) =>
    (k === "seq" || k === "done") && typeof v === "number" ? BigInt(ctx.source!) : v) as Parameters<
    typeof JSON.parse
  >[1]);
}
// [DX-STG1] Why: Datomic stores one bounded batch as a value and W0 counters must retain their exact digits. Rejected: JSON.parse followed by BigInt on an already-rounded sequence.
export const pack = (v: unknown) => deflateRawSync(canonical(v)).toString("base64");
export const unpack = <T>(v: string): T =>
  parse<T>(inflateRawSync(Buffer.from(v, "base64")).toString());
// [DX-ERA9, second pass, item 3] Why: the writer's frame estimate (`frames.ts` `frameEstimate`) priced a retraction as
// its op, `{op: "retract", id}`, but the SDK reads the retracted row and sends it back whole, value included
// (`DatomicStorageAdapter.ts` `retract`), and the transaction's journal carries every change again as a change record
// with its value (`transactionMetadata.ts`: one `:_tx/change` row per assertion or retraction, its value the change as
// JSON, so the value once more, escaped twice), beside a `:_tx/changed-entity` row per entity. So each op sends its
// value twice and its entity four times, with fields around them; the estimate's 3 x the op's canonical JSON covers
// that for an assertion of a large value, not for a retraction (its op holds no value) nor for many small ops.
// `sentBytes` is that per op: the fields (`opSentFields`, measured at their largest by era9/price.ts, with room), the
// entity four times, the value as the row holds it (JSON) and as the change record holds it (JSON of JSON). A
// retraction a `Documents` builds notes its row's (`retraction`); the note is kept beside the op (a WeakMap), never in it,
// so the ops, their canonical form and everything keyed by them are unchanged. Read by the estimate under
// TX2_DERIVED_SEAL only; unset, nothing reads it. Rejected: a field on the op (it would change the ops every check and
// receipt compares), and a larger factor for every op (it over-prices the frames that retract nothing).
/** Per op, the bytes besides its entity and value: the row's other fields, its change record's row and the change's own
 * fields, its changed-entity row, and its IDs in the request's lists. Measured at their largest over 1,071 frames with
 * the option (era9/price.ts, 2026-12-01): a row's other fields 624 bytes with its entity, a change record's row 488
 * besides its change, a changed-entity row 495; 2,048 leaves room. */
export const opSentFields = 2048;
/** Per frame, the bytes besides its ops: the transaction's journal rows (position, instant, command, correlation, ...),
 * the claim and the request's own fields. Measured at their largest (era9/price.ts): the journal rows 3,042 bytes, the
 * rest 2,233; 6,144 leaves room. Over those frames the counted bytes exceed the bytes sent by 2,991 at least. */
export const frameSentFields = 6144;
const jsonBytes = (s: string) => Buffer.byteLength(JSON.stringify(s));
/** What the SDK sends for one op on `entity` whose value is stored as the string `stored`. */
export const sentBytes = (entity: string, stored: string) =>
  opSentFields + 4 * jsonBytes(entity) + jsonBytes(stored) + jsonBytes(JSON.stringify(stored));
const retractedSent = new WeakMap<object, number>();
/** The bytes the SDK sends for this retraction (undefined for one not built by `Documents.retraction`). */
export const sentOfRetraction = (op: object) => retractedSent.get(op);
export class Documents {
  readonly store: Store;
  readonly account: string;
  readonly prefix: string;
  constructor(store: Store, account: string) {
    assert(store.scopeName && /^[a-zA-Z0-9_.-]{1,100}$/.test(account));
    this.store = store;
    this.account = account;
    this.prefix = "notice:v1:" + hash([store.scopeName, account]) + ":";
  }
  head() {
    return this.store.currentPosition();
  }
  async rows<T>(keys: string[], at: number) {
    const roots = new Set(keys.map((k) => this.prefix + k));
    const { rows } = await readOutboxAt(this.store, [...roots], at);
    const result = new Map<string, Row<T>>();
    for (const r of rows) {
      const k = r.entityId.slice(this.prefix.length);
      assert(
        roots.has(r.entityId) &&
          !result.has(k) &&
          r.attribute === "notice/value" &&
          r.value.type === "string" &&
          r.position <= at,
      );
      result.set(k, { key: k, id: r.id, at: r.position, value: parse<T>(r.value.value) });
    }
    return result;
  }
  async row<T>(k: string, at: number) {
    return (await this.rows<T>([k], at)).get(k);
  }
  async get<T>(k: string, at: number) {
    const v = await this.row<T>(k, at);
    assert(v, "Missing durable " + k);
    return v;
  }
  put(k: string, value: unknown): Extract<Op, { op: "assert" }> {
    return {
      op: "assert",
      entityId: this.prefix + k,
      attribute: "notice/value",
      value: { type: "string", value: canonical(value) },
      validFrom: 0,
    };
  }
  change<T>(k: string, old: Row<T> | undefined, value: unknown): Op[] {
    return [...(old ? [this.retraction(old)] : []), this.put(k, value)];
  }
  /** [DX-ERA9, second pass, item 3] The retraction of `old`, with the bytes the SDK sends for it noted beside it
   * (`retractedSent`): the store reads the retracted row and sends it back whole, value included. */
  retraction(old: Pick<Row<unknown>, "id" | "key" | "value">): Extract<Op, { op: "retract" }> {
    const op = { op: "retract" as const, id: old.id };
    retractedSent.set(op, sentBytes(this.prefix + old.key, old.value === undefined ? "" : canonical(old.value)));
    return op;
  }
  guard(k: string, old: Row<unknown> | undefined): Check {
    return old
      ? { _tag: "TripleLive", id: old.id }
      : { _tag: "EntityState", entityId: this.prefix + k, tripleIds: [] };
  }
  command(id: string) {
    return this.prefix + "claim:" + hash(id);
  }
  async original(id: string, intent: unknown): Promise<Ack | undefined> {
    const commandId = this.command(id),
      found = await this.store.transactionByCommand(commandId);
    if (!found.ok) throw Error(found.tag);
    if (!found.value) return;
    const r = found.value;
    assert(
      r.txId && r.commandId === commandId && Number.isSafeInteger(r.position) && r.position > 0,
    );
    const markers = (r.changes ?? r.triples).filter(
      (x: any) => x.entityId === commandId && x.attribute === "notice/value" && x.op !== "retract",
    );
    assert(
      markers.length === 1 &&
        markers[0].value.value === canonical(transportHash([this.prefix, id, intent])),
      "Operation ID content mismatch",
    );
    return { position: r.position, txId: r.txId };
  }
  async commit(id: string, intent: unknown, ops: Op[], checks: Check[]): Promise<Ack> {
    const claim = this.put("claim:" + hash(id), transportHash([this.prefix, id, intent]));
    const result = await this.store.transact([...ops, claim], {
      commandId: this.command(id),
      actor: "notice-v1",
      preconditions: checks,
    });
    if (result.ok) {
      assert(
        result.value.triples.some(
          (t) => t.entityId === claim.entityId && t.value.value === claim.value.value,
        ),
      );
      return { position: result.value.position, txId: result.value.txId };
    }
    const prior = await this.original(id, intent);
    if (prior) return prior;
    if (result.tag === "TransactionConflictError")
      throw new Conflict("Serial precondition changed");
    throw Error(result.tag + " " + String(result.error?.message ?? ""), { cause: result.error });
  }
}
