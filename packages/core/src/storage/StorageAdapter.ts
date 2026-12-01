/**
 * StorageAdapter - Backend-agnostic storage interface
 *
 * Abstracts low-level storage operations allowing different backends
 * (SQLite, PostgreSQL, Cloudflare DO, FoundationDB, etc.) to use
 * their optimal primitives.
 */

import { reachBy } from "../store/reach.js";
import { Context, Effect } from "effect";
import type { TripleInput, TripleRow, QueryPattern } from "./types.js";
import type { ResolvedTemporalBasis } from "../Temporal.js";
import { WriteError, ReadError, MigrationError, InvalidTripleError } from "../errors/index.js";
import type { DependencyState } from "../store/Triples.js";
import type { ValueType } from "../Value.js";
import type { TransactOp } from "../Triple.js";
import type { Rule as ConstraintRule, ViolationAt } from "../Constraint.js";

/**
 * StorageAdapterService - Backend-agnostic storage primitives
 */
export interface StorageAdapterService {
  // [DX-B6-5] Why: one issued instant must name a final cut. Rejected: tied wall-clock instants.
  readonly transactionInstant?: (now: number) => Effect.Effect<number, WriteError>;
  /**
   * [DX-S2] Optional identities for one save, asked once per transaction attempt before any identity is used: the
   * journal ID and a source of assertion IDs. `undefined` (and an adapter without this member) keeps the runtime's
   * IDs. Why: a backend's fast per-subject writer recognises a save by one ordered block of IDs, which only the
   * backend knows how to shape. Rejected: rewriting IDs after staging (receipts, journal changes and returned triples
   * already name them).
   */
  readonly saveIdentity?: (
    operations: readonly TransactOp[],
    meta: { readonly commandId?: string; readonly enforce?: unknown } | undefined,
  ) => Effect.Effect<
    { readonly txId: string; readonly tripleId: () => string } | undefined,
    WriteError
  >;
  // [DX-B4-T1] Why: indexed journal pages avoid a whole-store poll. Rejected: requiring every backend to implement it.
  readonly getTransactionsAfter?: (
    after: number,
    limit: number,
    waitMs?: number,
  ) => Effect.Effect<
    ReadonlyArray<{ txId: string; triples: readonly import("../Triple.js").Triple[] }> | undefined,
    ReadError
  >;
  // [DX-B4-T2] Why: unique command claims provide an exact point lookup. Rejected: scanning all facts for retries.
  readonly getTransactionIdByCommand?: (
    commandId: string,
  ) => Effect.Effect<string | null | undefined, ReadError>;
  // [DX-W1] Why: a typed journal index has the same pinned paging contract across physical layouts.
  // Rejected: requiring every adapter to use the journal's storage representation.
  readonly getTransactionPositionsByEntity?: (
    entityId: string,
    limit: number,
    basis: ResolvedTemporalBasis,
    beforePosition?: number,
  ) => Effect.Effect<readonly { transactionId: string; position: number }[] | undefined, ReadError>;
  // [DX-W1] Why: hydrate a typed audit envelope at the same recorded cut as its index.
  // Rejected: filtering a durable journal by the reader's business clock.
  readonly getTransactionRowsAtPosition?: (
    txId: string,
    position: number,
  ) => Effect.Effect<readonly TripleRow[] | undefined, ReadError>;
  // [DX-B3-M2] Why: a transactor may allocate the final position after staging.
  // Rejected: returning the provisional position as a committed receipt.
  readonly committedPosition?: (txId: string) => number | undefined;
  // [DX-T1-5] Why: a serialized backend can assign record time only after staging, alongside its durable position.
  // Rejected: returning the submitted clock as the receipt, or changing valid-time fields when record time advances.
  // [DX-T1-12] Why: once a defined value is read the caller owns it; adapters may release that entry. Rejected: retaining every transaction forever.
  readonly committedInstant?: (txId: string) => number | undefined;

  // [EXP-QH1] Why: a columnar store can decode directly to Triples without a second row materialization.
  // Rejected: a new public pull API; undefined retains the normal read path, including transactions/history.
  readonly getEntityTriples?: (
    entityIds: readonly string[],
    basis: ResolvedTemporalBasis,
  ) => Effect.Effect<
    ReadonlyMap<string, readonly import("../Triple.js").Triple[]> | undefined,
    ReadError
  >;
  // [EXP-QH1-R3] Why: a store that can answer a whole subject pull in one operation skips the per-level kernel round trips.
  // Rejected: a required method (every other backend would need a fallback); undefined retains the per-level path, including
  // transactions and record-time cuts.
  readonly getReachTriples?: (
    root: string,
    basis: ResolvedTemporalBasis,
  ) => Effect.Effect<import("../store/Triples.js").ReachResult | undefined, ReadError>;
  // [DX-B2-N2] Why: sweep pages share one immutable snapshot and shared decoded entities.
  // Rejected: a required member (other adapters retain their existing pull path).
  readonly getReachTriplesMany?: (
    roots: readonly string[],
    basis: ResolvedTemporalBasis,
  ) => Effect.Effect<readonly import("../store/Triples.js").ReachResult[] | undefined, ReadError>;
  // [DX-B5-L4] Why: sweep kernels need each assertion's true recorded position.
  // Rejected: reconstructing positions from Triples or assigning the requested cut to every fact.
  readonly getReachRows?: (
    root: string,
    basis: ResolvedTemporalBasis,
  ) => Effect.Effect<readonly TripleRow[] | undefined, ReadError>;
  readonly getReachRowsMany?: (
    roots: readonly string[],
    basis: ResolvedTemporalBasis,
  ) => Effect.Effect<readonly (readonly TripleRow[])[] | undefined, ReadError>;
  // [DX-XQ3] Why: a store that lists the entities of a type in ID order pages Triples.entityPage without reading every
  // fact of the type. It returns the page's entities (each with its rows visible at the basis, exactly as getByEntities
  // returns them), in ascending ID order after `after`, and whether more follow. undefined (the member absent, or
  // returned for a type it does not list) keeps the existing scan unchanged. Rejected: a required member.
  readonly getEntityPage?: (request: {
    readonly entityType: string;
    readonly after?: string;
    readonly limit: number;
    readonly basis: ResolvedTemporalBasis;
  }) => Effect.Effect<
    | {
        readonly entities: ReadonlyArray<readonly [string, readonly TripleRow[]]>;
        readonly more: boolean;
      }
    | undefined,
    ReadError
  >;
  // [EXP-QH1-R4] Why: a whole-pull read (Triples.reach) that falls back level by level must read every level at one exact record
  // position, captured once at its start. Whether the adapter has such a position to offer depends on the caller's transaction:
  // inside one, reads already use the transaction's snapshot and must still see its staged writes, which an explicit committed position
  // would hide (QLever, A0 staged K+n). undefined from the method means "do not pin"; an absent method means the same.
  // Rejected: always using currentCommitPosition (hides staged rows on adapters whose position is the pre-transaction one).
  // [EXP-DX1] Why: an atomic whole-pull adapter pins its own db in the single request.
  // Rejected: a separate position HTTP request before every atomic pull.
  readonly atomicReach?: boolean;
  readonly pullPosition?: () => Effect.Effect<number | undefined, ReadError>;
  /** Optional exact-snapshot policy, propagated to public repository reads. */
  readonly snapshotReadPolicy?: import("./ReadSurface.js").SnapshotReadPolicy;
  // [CX-A01-0314-R2] Why: missing composition domains must fail compilation. Rejected: optional domains (silently admitted broker values against memory limits).
  readonly valueDomain: import("../ValueDomain.js").ValueDomain;
  /** Optional query capability hint; valueDomain owns write admission. */
  readonly supportedValueTypes?: readonly ValueType[];
  /** Optional server-side equivalent of Constraint.newlyViolated. Undefined requests the portable fallback. */
  readonly validateConstraints?: (input: {
    readonly operations: readonly TransactOp[];
    readonly constraints: readonly ConstraintRule[];
    readonly instant: number;
  }) => Effect.Effect<readonly ViolationAt[] | undefined, ReadError | WriteError>;
  readonly withTransaction: <A, E>(
    effect: Effect.Effect<A, E>,
    options?: {
      readonly replaySafe?: boolean;
      readonly hint?: { readonly commandId?: string; readonly tripleIds?: readonly string[] };
    },
  ) => Effect.Effect<A, E | WriteError>;
  /** Allocate the next ordered commit position inside the current transaction. */
  readonly nextCommitPosition: () => Effect.Effect<number, WriteError>;
  /** Read the latest committed position for an exact read snapshot boundary. */
  readonly currentCommitPosition: () => Effect.Effect<number, ReadError>;
  /** Indexed projection freshness and valid-time scheduling for fixed attributes. */
  readonly dependencyState: (
    attributes: readonly string[],
    basis: ResolvedTemporalBasis,
  ) => Effect.Effect<DependencyState, ReadError>;
  /**
   * Atomically reserve a command idempotency identity inside the current
   * transaction. Returns the original transaction id when it was already
   * reserved, or `null` when this transaction acquired it.
   */
  readonly claimCommand: (
    commandId: string,
    transactionId: string,
    timestamp: number,
  ) => Effect.Effect<string | null, WriteError>;
  readonly insert: (
    input: TripleInput,
    txId: string | null,
    timestamp: number,
    id: string,
    position: number,
  ) => Effect.Effect<TripleRow, WriteError | InvalidTripleError>;
  readonly batchInsert: (
    inputs: readonly TripleInput[],
    txId: string,
    timestamp: number,
    ids: readonly string[],
    position: number,
  ) => Effect.Effect<readonly TripleRow[], WriteError | InvalidTripleError>;
  readonly retract: (
    id: string,
    timestamp: number,
    txId: string,
    position: number,
  ) => Effect.Effect<boolean, WriteError>;
  readonly getById: (id: string) => Effect.Effect<TripleRow | null, ReadError>;
  readonly getByEntity: (
    entityId: string,
    basis?: ResolvedTemporalBasis,
  ) => Effect.Effect<readonly TripleRow[], ReadError>;
  readonly getByEntities: (
    entityIds: readonly string[],
    basis?: ResolvedTemporalBasis,
  ) => Effect.Effect<ReadonlyMap<string, readonly TripleRow[]>, ReadError>;
  readonly query: (
    pattern: QueryPattern,
    basis?: ResolvedTemporalBasis,
  ) => Effect.Effect<readonly TripleRow[], ReadError>;
  readonly history: (entityId: string) => Effect.Effect<readonly TripleRow[], ReadError>;
  readonly initialize: () => Effect.Effect<void, MigrationError>;
  readonly close: () => Effect.Effect<void, unknown>;
}

/** SQL-only refinement used by SQL snapshot persistence, never required by a runtime. */
export interface SqlStorageAdapterService extends StorageAdapterService {
  readonly rawQuery: <T extends object>(
    sql: string,
    params: readonly unknown[],
  ) => Effect.Effect<readonly T[], ReadError>;
}

export const isSqlStorageAdapter = (
  adapter: StorageAdapterService,
): adapter is SqlStorageAdapterService =>
  "rawQuery" in adapter && typeof adapter.rawQuery === "function";

/**
 * StorageAdapter service tag for dependency injection
 */
export class StorageAdapter extends Context.Service<StorageAdapter, StorageAdapterService>()(
  "StorageAdapter",
) {
  // [EXP-DX1] Why: adapters reorder prefetches with the identical portable BFS.
  // Rejected: a second traversal implementation with drifting result order.
  static readonly reachBy = reachBy;
}
