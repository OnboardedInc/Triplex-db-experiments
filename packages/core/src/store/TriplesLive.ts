/**
 * TriplesLive — the canonical `Triples` implementation over `StorageAdapter`
 * plus `QueryExecutor`.
 *
 * Writes and triple-level reads go through the `StorageAdapter` abstraction so
 * every SQL backend (SQLite, PostgreSQL, Cloudflare DO, …) can use its optimal
 * primitives. Datalog reads go through the `QueryExecutor` SPI (compiles
 * Datalog → SQL for SQL backends).
 *
 * The same service owns storage mutations and query execution.
 */

import { decodeReadValueColumns, storedValueDomain, type ValueDomain } from "../ValueDomain.js";
import { withValidAssertValues } from "./validateValues.js";
import { Effect, Layer, Option } from "effect";
import {
  Triples,
  type TriplesService,
  type TransactionResult,
  type TransactionMeta,
  type QueryOptions,
  type PagedQueryOptions,
} from "./Triples.js";
import { createReadConstructor, exactReadService } from "../storage/ReadSurface.js";
import { StorageAdapter } from "../storage/StorageAdapter.js";
import { reachBy } from "./reach.js";
import { QueryExecutor, type WrappedQueryResult } from "../storage/QueryExecutor.js";
import type {
  Triple,
  TripleInput,
  TripleId,
  EntityId,
  Attribute,
  TripleRow,
  TransactOp,
} from "../Triple.js";
import { queryToPattern } from "../Triple.js";
import type { Pattern } from "../types/Pattern.js";
import type { DatalogQuery, WrappedQuery } from "../datalog/types.js";
import { validateDatalogQuery, validateWrappedQuery } from "../datalog/validation.js";
import {
  InvalidTripleError,
  WriteError,
  ReadError,
  DatalogError,
  DatalogValidationError,
  UnboundVariableError,
  CommandAlreadyCommittedError,
  TransactionConflictError,
  ConstraintViolationError,
  PaginationCursorError,
} from "../errors/index.js";
import { unsafe, type TransactionId } from "../Branded.js";
import * as Constraint from "../Constraint.js";
import { TripleStoreRuntime } from "./TripleStoreRuntime.js";
import {
  entityStatePreconditions,
  invalidCommandId,
  livePreconditionIds,
  metadataInputs,
  transactionRecordFromTriples,
  transactionRecordsFromTriples,
  transactionChangeFromTriple,
  validatePreconditions,
} from "./transactionMetadata.js";
import {
  isJournalSuppressed,
  isSystemWriteAuthorized,
  reservedAssertError,
  reservedWriteError,
} from "./systemNamespace.js";
import { resolveTemporalBasis, type ResolvedTemporalBasis } from "../Temporal.js";
import { TxAttributes } from "../utils/id.js";
import { finishPagination, preparePagination, wrapDatalogQuery } from "../Pagination.js";
import { transactionsForEntity } from "./entityTransactionHistory.js";
import { encodeEntityPageCursor, prepareEntityPage } from "../EntityPage.js";

// =============================================================================
// Row to Triple Conversion
// =============================================================================

const rowDecoder =
  (domain: ValueDomain) =>
  (row: TripleRow): Triple => {
    const value = decodeReadValueColumns(row, storedValueDomain(domain, row.attribute));

    return {
      id: row.id as TripleId,
      entityId: row.entity_id as EntityId,
      attribute: row.attribute as Attribute,
      value,
      recordedAt: Number(row.recorded_at),
      validFrom: Number(row.valid_from),
      validTo: row.valid_to !== null ? Option.some(Number(row.valid_to)) : Option.none(),
      createdBy: row.created_by ? Option.some(row.created_by) : Option.none(),
      retractedAt:
        row.retracted_at !== null ? Option.some(Number(row.retracted_at)) : Option.none(),
      entityType: row.entity_type ? Option.some(row.entity_type) : Option.none(),
      schemaVersion: row.schema_version ? Option.some(row.schema_version) : Option.none(),
      txId: row.tx_id ? Option.some(unsafe.transactionId(row.tx_id)) : Option.none(),
      retractTxId: row.retract_tx_id
        ? Option.some(unsafe.transactionId(row.retract_tx_id))
        : Option.none(),
    };
  };

// =============================================================================
// Triples Layer using StorageAdapter + QueryExecutor
// =============================================================================

const readConstructor = createReadConstructor();
export const isTriplesRead = readConstructor.isRead;

const makeTriplesServices = Effect.gen(function* () {
  const adapter = yield* StorageAdapter;
  // [CX-A01-0314-R2] Why: the required adapter domain is the write/read authority. Rejected: guessing a domain from supported kinds (range and envelope limits differ).
  const valueDomain = adapter.valueDomain;
  const rowToTriple = rowDecoder(valueDomain);
  const executor = yield* QueryExecutor;
  const runtime = yield* TripleStoreRuntime;
  const now = runtime.now;
  const nextTripleId = runtime.nextTripleId;
  const nextTxId = runtime.nextTxId;

  // Initialize storage (creates tables, indexes, etc.)
  yield* adapter.initialize();

  // =========================================================================
  // Write Operations
  // =========================================================================

  const assert_ = (input: TripleInput): Effect.Effect<Triple, WriteError | InvalidTripleError> =>
    transact([
      {
        op: "assert",
        entityId: input.entityId,
        attribute: input.attribute,
        value: input.value,
        entityType: input.entityType,
        createdBy: input.createdBy,
        validFrom: input.validFrom,
        validTo: input.validTo,
      },
    ]).pipe(
      Effect.map((result) => result.triples[0]!),
      Effect.mapError((cause) =>
        cause instanceof WriteError || cause instanceof InvalidTripleError
          ? cause
          : new WriteError({ message: "Failed to assert triple", cause }),
      ),
    );

  const assertBatch = (
    inputs: readonly TripleInput[],
  ): Effect.Effect<readonly Triple[], WriteError | InvalidTripleError> => {
    if (inputs.length === 0) return Effect.succeed([]);

    return transact(
      inputs.map((input) => ({
        op: "assert" as const,
        entityId: input.entityId,
        attribute: input.attribute,
        value: input.value,
        entityType: input.entityType,
        createdBy: input.createdBy,
        validFrom: input.validFrom,
        validTo: input.validTo,
      })),
    ).pipe(
      Effect.map((result) => result.triples),
      Effect.mapError((cause) =>
        cause instanceof WriteError || cause instanceof InvalidTripleError
          ? cause
          : new WriteError({ message: "Failed to assert triple batch", cause }),
      ),
    );
  };

  /**
   * Flush a batch of consecutive assert ops using adapter.batchInsert().
   * Falls back to a single adapter.insert() for batches of 1.
   */
  const flushAssertBatch = (
    assertOps: readonly TransactOp[],
    txId: string,
    timestamp: number,
    position: number,
    actor?: string,
    mintTripleId: Effect.Effect<TripleId> = nextTripleId,
  ): Effect.Effect<Triple[], WriteError | InvalidTripleError> =>
    Effect.gen(function* () {
      if (assertOps.length === 0) return [];

      const inputs: TripleInput[] = assertOps.map((op) => {
        if (op.op !== "assert") throw new Error("unreachable");
        return {
          entityId: op.entityId,
          attribute: op.attribute,
          value: op.value,
          entityType: op.entityType,
          createdBy: op.createdBy ?? actor,
          validFrom: op.validFrom,
          validTo: op.validTo,
        };
      });

      if (inputs.length === 1) {
        const row = yield* adapter.insert(
          inputs[0]!,
          txId,
          timestamp,
          yield* mintTripleId,
          position,
        );
        return [rowToTriple(row)];
      }

      const rows = yield* adapter.batchInsert(
        inputs,
        txId,
        timestamp,
        yield* Effect.all(inputs.map(() => mintTripleId)),
        position,
      );
      return rows.map(rowToTriple);
    });

  const transact = (
    operations: readonly TransactOp[],
    meta?: TransactionMeta,
  ): Effect.Effect<
    TransactionResult,
    | WriteError
    | ReadError
    | TransactionConflictError
    | CommandAlreadyCommittedError
    | ConstraintViolationError
    | InvalidTripleError
  > =>
    Effect.flatMap(
      Effect.try({
        try: () => ({
          operations: structuredClone(operations),
          // Internal authorization symbols are capabilities, not serialized data.
          meta: meta === undefined ? undefined : { ...meta, ...structuredClone(meta) },
        }),
        catch: (cause) => new WriteError({ message: "Cannot snapshot transaction command", cause }),
      }),
      ({ operations, meta }) =>
        adapter.withTransaction(
          Effect.gen(function* () {
            if (!isSystemWriteAuthorized(meta)) {
              const reserved = reservedAssertError(operations);
              if (reserved) return yield* Effect.fail(reserved);
            }
            const invalidCondition = validatePreconditions(operations, meta);
            if (invalidCondition) {
              return yield* Effect.fail(
                new WriteError({
                  message: `Transaction precondition ${invalidCondition} must have a matching retract operation`,
                }),
              );
            }
            if (invalidCommandId(meta) !== undefined) {
              return yield* Effect.fail(
                new WriteError({
                  message: "Command ID must contain between 1 and 1024 characters",
                }),
              );
            }
            // [DX-S2] Why: an adapter may give one save one ordered block of identities, asked afresh on every attempt
            // (a replay after a refusal never reuses a block). Rejected: asking once per command (a refused attempt's
            // block is unwritten, but a lost reply's is not, and only the attempt knows which it is).
            const block = adapter.saveIdentity
              ? yield* adapter.saveIdentity(operations, meta)
              : undefined;
            const txId = block ? unsafe.transactionId(block.txId) : yield* nextTxId;
            const mintTripleId = block
              ? Effect.sync(() => unsafe.tripleId(block.tripleId()))
              : nextTripleId;
            const wallTime = yield* now;
            const timestamp = adapter.transactionInstant
              ? yield* adapter.transactionInstant(wallTime)
              : wallTime;
            if (meta?.commandId !== undefined) {
              const originalTransactionId = yield* adapter.claimCommand(
                meta.commandId,
                txId,
                timestamp,
              );
              if (originalTransactionId !== null) {
                return yield* Effect.fail(
                  new CommandAlreadyCommittedError({
                    commandId: meta.commandId,
                    transactionId: unsafe.transactionId(originalTransactionId),
                    message: `Command ${meta.commandId} already committed as ${originalTransactionId}`,
                  }),
                );
              }
            }
            const position = yield* adapter.nextCommitPosition();
            const actor = meta?.actor;
            const preconditionIds = livePreconditionIds(meta);

            for (const condition of entityStatePreconditions(meta)) {
              const actual = (yield* adapter.getByEntity(condition.entityId))
                .map((row) => row.id)
                .sort();
              const expected = [...condition.tripleIds].sort();
              if (
                actual.length !== expected.length ||
                actual.some((id, index) => id !== expected[index])
              ) {
                return yield* Effect.fail(
                  new TransactionConflictError({
                    entityId: condition.entityId,
                    message: `Expected entity ${condition.entityId} to have the observed fact set, but another transaction changed it`,
                  }),
                );
              }
            }

            if (meta?.enforce !== undefined) {
              const constraints = meta.enforce.constraints;
              const pushed =
                adapter.validateConstraints === undefined
                  ? undefined
                  : yield* adapter.validateConstraints({
                      operations,
                      constraints,
                      instant: timestamp,
                    });
              const violations =
                pushed ??
                (yield* Effect.gen(function* () {
                  const current = yield* Constraint.loadRelevantFacts(constraints, operations, {
                    byEntityType: (entityType) =>
                      adapter
                        .query({ entityType })
                        .pipe(Effect.map((rows) => rows.map(rowToTriple))),
                    byEntities: (entityIds) =>
                      adapter
                        .getByEntities(entityIds)
                        .pipe(
                          Effect.map((rows) =>
                            entityIds.flatMap((entityId) =>
                              (rows.get(entityId) ?? []).map(rowToTriple),
                            ),
                          ),
                        ),
                  });
                  return yield* Constraint.newlyViolated(
                    current,
                    operations,
                    constraints,
                    timestamp,
                  ).pipe(
                    Effect.mapError(
                      (cause) =>
                        new WriteError({
                          message: `Constraint evaluation failed: ${cause.message}`,
                          cause,
                        }),
                    ),
                  );
                }));
              if (violations.length > 0) {
                return yield* Effect.fail(
                  new ConstraintViolationError({
                    violations,
                    message: `Transaction would introduce or worsen ${violations.length} graph constraint violation${violations.length === 1 ? "" : "s"}`,
                  }),
                );
              }
            }

            const triples: Triple[] = [];
            const changes: import("./Triples.js").TransactionChange[] = [];
            let retractedCount = 0;

            let pendingAsserts: TransactOp[] = [];

            for (const op of operations) {
              if (op.op === "assert") {
                pendingAsserts.push(op);
                continue;
              }

              if (pendingAsserts.length > 0) {
                const batch = yield* flushAssertBatch(
                  pendingAsserts,
                  txId,
                  timestamp,
                  position,
                  actor,
                  mintTripleId,
                );
                triples.push(...batch);
                changes.push(
                  ...batch.map((triple) =>
                    transactionChangeFromTriple("assert", triple, txId, timestamp),
                  ),
                );
                pendingAsserts = [];
              }

              switch (op.op) {
                case "retract": {
                  const current = yield* adapter.getById(op.id as string);
                  if (current && !isSystemWriteAuthorized(meta)) {
                    const reserved = reservedWriteError({
                      entityId: current.entity_id,
                      attribute: current.attribute,
                      entityType: current.entity_type ?? undefined,
                    });
                    if (reserved) return yield* Effect.fail(reserved);
                  }
                  const didRetract = yield* adapter.retract(
                    op.id as string,
                    timestamp,
                    txId,
                    position,
                  );
                  if (!didRetract && preconditionIds.has(op.id as string)) {
                    return yield* Effect.fail(
                      new TransactionConflictError({
                        tripleId: op.id,
                        message: `Expected live triple ${op.id}, but another transaction changed it`,
                      }),
                    );
                  }
                  if (didRetract) {
                    retractedCount++;
                    if (current) {
                      changes.push(
                        transactionChangeFromTriple(
                          "retract",
                          rowToTriple(current),
                          txId,
                          timestamp,
                        ),
                      );
                    }
                  }
                  break;
                }
                case "retract-pattern": {
                  const pattern = queryToPattern(op.pattern);
                  const matched = yield* adapter.query(pattern);
                  if (!isSystemWriteAuthorized(meta)) {
                    for (const row of matched) {
                      const reserved = reservedWriteError({
                        entityId: row.entity_id,
                        attribute: row.attribute,
                        entityType: row.entity_type ?? undefined,
                      });
                      if (reserved) return yield* Effect.fail(reserved);
                    }
                  }
                  for (const row of matched) {
                    if (yield* adapter.retract(row.id, timestamp, txId, position)) {
                      retractedCount++;
                      changes.push(
                        transactionChangeFromTriple("retract", rowToTriple(row), txId, timestamp),
                      );
                    }
                  }
                  break;
                }
              }
            }

            if (pendingAsserts.length > 0) {
              const batch = yield* flushAssertBatch(
                pendingAsserts,
                txId,
                timestamp,
                position,
                actor,
                mintTripleId,
              );
              triples.push(...batch);
              changes.push(
                ...batch.map((triple) =>
                  transactionChangeFromTriple("assert", triple, txId, timestamp),
                ),
              );
            }

            if (!isJournalSuppressed(meta)) {
              for (const input of metadataInputs(txId, position, timestamp, meta, changes)) {
                yield* adapter.insert(input, txId, timestamp, yield* mintTripleId, position);
              }
            }

            return { txId, position, instant: timestamp, triples, retracted: retractedCount };
          }),
          {
            replaySafe: true,
            // [EXP-DX1] Why: one snapshot prefetch answers claim and all known retraction/precondition reads.
            // Rejected: repeated claim/by-id round trips for an already described command.
            hint: {
              ...(meta?.commandId === undefined ? {} : { commandId: meta.commandId }),
              tripleIds: [
                ...new Set([
                  ...operations.flatMap((op) => (op.op === "retract" ? [op.id] : [])),
                  ...(meta?.preconditions ?? []).flatMap((condition) =>
                    condition._tag === "TripleLive" ? [condition.id] : [...condition.tripleIds],
                  ),
                ]),
              ],
            },
          },
        ),
    ).pipe(
      Effect.map((result) => {
        if (!adapter.committedPosition && !adapter.committedInstant) return result;
        let position = adapter.committedPosition?.(result.txId) ?? result.position;
        // [DX-T1-12] Why: a backend may consume its assigned clock once; all escaped receipt/triple getters share that final value.
        // Rejected: delete the adapter's entry while each triple independently re-reads it, or cache undefined before an outer commit.
        let assigned: number | undefined;
        const assignedInstant = () =>
          assigned ?? (assigned = adapter.committedInstant?.(result.txId));
        let instant = assignedInstant() ?? result.instant;
        // [DX-T1-5] Why: nested receipts/assertions escape staging before the outer physical commit assigns its clock.
        // Rejected: copying provisional record times permanently, or shifting explicit/default valid-time values.
        const triples = adapter.committedInstant
          ? result.triples.map((triple) => ({
              ...triple,
              get recordedAt() {
                return assignedInstant() ?? triple.recordedAt;
              },
            }))
          : result.triples;
        return {
          ...result,
          triples,
          get position() {
            position = adapter.committedPosition?.(result.txId) ?? position;
            return position;
          },
          get instant() {
            instant = assignedInstant() ?? instant;
            return instant;
          },
        };
      }),
      (effect) => withValidAssertValues(operations, effect, valueDomain),
    );

  const retract = (id: TripleId): Effect.Effect<void, WriteError> =>
    transact([{ op: "retract", id }]).pipe(
      Effect.flatMap((result) =>
        result.retracted === 1
          ? Effect.void
          : Effect.fail(
              new WriteError({ message: `Triple not found or already retracted: ${id}` }),
            ),
      ),
      Effect.mapError((cause) =>
        cause instanceof WriteError
          ? cause
          : new WriteError({ message: `Failed to retract triple: ${id}`, cause }),
      ),
    );

  const retractByPattern = (pattern: Pattern): Effect.Effect<number, WriteError | ReadError> =>
    transact([
      {
        op: "retract-pattern",
        pattern: {
          ...(typeof pattern.entityId === "string" ? { entityId: pattern.entityId } : {}),
          ...(typeof pattern.attribute === "string" ? { attribute: pattern.attribute } : {}),
          ...(pattern.value && !("_tag" in pattern.value) ? { value: pattern.value } : {}),
          ...(pattern.entityType ? { entityType: pattern.entityType } : {}),
        },
      },
    ]).pipe(
      Effect.map((result) => result.retracted),
      Effect.mapError((cause) =>
        cause instanceof WriteError || cause instanceof ReadError
          ? cause
          : new WriteError({ message: "Failed to retract by pattern", cause }),
      ),
    );

  // =========================================================================
  // Triple-level Reads
  // =========================================================================

  const get = (id: TripleId): Effect.Effect<Triple | null, ReadError> =>
    Effect.gen(function* () {
      const row = yield* adapter.getById(id);
      return row ? rowToTriple(row) : null;
    });

  const entity: TriplesService["entity"] = (entityId, basis) =>
    Effect.gen(function* () {
      const resolved = resolveTemporalBasis(basis, yield* now);
      const decoded = yield* (
        adapter.getEntityTriples?.([entityId], resolved) ?? Effect.succeed(undefined)
      );
      if (decoded) return decoded.get(entityId) ?? [];
      const rows = yield* adapter.getByEntity(entityId, resolved);
      return rows.map(rowToTriple);
    });

  const entitiesAt = (entityIds: readonly EntityId[], resolved: ResolvedTemporalBasis) =>
    Effect.gen(function* () {
      const decoded = yield* (
        adapter.getEntityTriples?.(entityIds, resolved) ?? Effect.succeed(undefined)
      );
      if (decoded) return entityIds.map((id) => decoded.get(id) ?? []);
      const rows = yield* adapter.getByEntities(entityIds, resolved);
      return entityIds.map((id) => (rows.get(id) ?? []).map(rowToTriple));
    });

  const entities: TriplesService["entities"] = (entityIds, basis) =>
    Effect.gen(function* () {
      const resolved = resolveTemporalBasis(basis, yield* now);
      return yield* entitiesAt(entityIds, resolved);
    });

  // [EXP-QH1-R3] Why: one resolved basis and one Effect run for the whole closure; the adapter may answer it in one operation.
  // Rejected: resolving the clock per level (a long pull could straddle two valid-time instants).
  // [EXP-QH1-R4] Why: the exact record position is captured once, before the direct attempt, and rides in the resolved basis through
  // the direct attempt and every fallback level, so a commit between levels yields the whole old or the whole new graph (a
  // commit-cut pull). The adapter decides whether it has a position to offer (none inside a transaction, whose reads already use
  // the transaction's snapshot and must see its staged writes); without one the read is unpinned, as before.
  // Rejected: a per-pull lock (blocks writers, P1); pinning only in the fallback (the direct attempt can decline after reading, and
  // the fallback would then start from a later head than the one the caller's call began at); pinning by recordedAt (two commits
  // can share one timestamp, so a timestamp does not name one cut); pinning by currentCommitPosition (hides staged rows).
  const reach: TriplesService["reach"] = (root, basis) =>
    Effect.gen(function* () {
      const resolvedNow = resolveTemporalBasis(basis, yield* now);
      // [EXP-DX1] Why: atomic adapters choose their immutable cut in the pull request.
      // Rejected: unconditional preflight (turns a one-call pull into two).
      if (adapter.atomicReach && adapter.getReachTriples) {
        const direct = yield* adapter.getReachTriples(root, resolvedNow);
        if (direct) return direct;
      }
      const pinned = yield* adapter.pullPosition?.() ?? Effect.succeed(undefined);
      const resolved: ResolvedTemporalBasis =
        pinned === undefined || resolvedNow.recordedPosition !== undefined
          ? resolvedNow
          : { ...resolvedNow, recordedPosition: pinned };
      const direct = yield* !adapter.atomicReach
        ? (adapter.getReachTriples?.(root, resolved) ?? Effect.succeed(undefined))
        : Effect.succeed(undefined);
      if (direct) return direct;
      return yield* reachBy((ids) => entitiesAt(ids as readonly EntityId[], resolved), root);
    });

  const entityPage: TriplesService["entityPage"] = (request) =>
    Effect.gen(function* () {
      const currentTime = yield* now;
      const recordedPosition = yield* adapter.currentCommitPosition();
      const prepared = yield* Effect.try({
        try: () =>
          prepareEntityPage({
            request,
            now: currentTime,
            recordedPosition,
            scope: runtime.scope,
          }),
        catch: (cause) =>
          cause instanceof PaginationCursorError
            ? cause
            : new PaginationCursorError({
                reason: "malformed",
                message: `Failed to prepare entity page: ${String(cause)}`,
                cause,
              }),
      });
      // [DX-XQ3] A store that lists entities by type answers the page without the scan below (same page, same cursor).
      const served =
        adapter.getEntityPage === undefined
          ? undefined
          : yield* adapter.getEntityPage({
              entityType: request.entityType,
              ...(prepared.after === undefined ? {} : { after: prepared.after }),
              limit: prepared.limit,
              basis: prepared.basis,
            });
      if (served !== undefined)
        return {
          entities: served.entities.map(([, rows]) => rows.map(rowToTriple)),
          snapshot: prepared.basis,
          ...(served.more && served.entities.length > 0
            ? { nextCursor: encodeEntityPageCursor(prepared, served.entities.at(-1)![0]) }
            : {}),
        };
      const facts = yield* adapter.query({ entityType: request.entityType }, prepared.basis);
      const ids = [...new Set(facts.map((row) => row.entity_id))]
        .sort()
        .filter((id) => prepared.after === undefined || id > prepared.after);
      const selected = ids.slice(0, prepared.limit);
      const rows = yield* adapter.getByEntities(selected, prepared.basis);
      return {
        entities: selected.map((id) => (rows.get(id) ?? []).map(rowToTriple)),
        snapshot: prepared.basis,
        ...(ids.length > prepared.limit
          ? { nextCursor: encodeEntityPageCursor(prepared, selected.at(-1)!) }
          : {}),
      };
    });

  const match: TriplesService["match"] = (pattern, basis) =>
    Effect.gen(function* () {
      const resolved = resolveTemporalBasis(basis, yield* now);
      const rows = yield* adapter.query(pattern, resolved);
      return rows.map(rowToTriple);
    });

  const history = (entityId: EntityId): Effect.Effect<readonly Triple[], ReadError> =>
    Effect.gen(function* () {
      const rows = yield* adapter.history(entityId);
      return rows.map(rowToTriple);
    });

  // [EXP-P2Q] Why: both the journal index and envelope must use the named snapshot cut.
  // Rejected: loading indexed envelopes at latest (a later metadata retirement changes an old page).
  const transactionAtBasis = (txId: TransactionId, basis?: ResolvedTemporalBasis) =>
    adapter
      .query({ entityId: unsafe.entityId(txId), entityType: "_Transaction" }, basis)
      .pipe(Effect.map((rows) => transactionRecordFromTriples(txId, rows.map(rowToTriple))));

  const transaction: TriplesService["transaction"] = (txId) => transactionAtBasis(txId);

  // [DX-B4-T2] Why: undefined declines; null is an exact absence. Rejected: treating absence as a scan request.
  const transactionByCommand: TriplesService["transactionByCommand"] = (commandId) =>
    Effect.gen(function* () {
      const direct = yield* (
        adapter.getTransactionIdByCommand?.(commandId) ?? Effect.succeed(undefined)
      );
      if (direct !== undefined)
        return direct === null ? null : yield* transaction(unsafe.transactionId(direct));
      return yield* adapter
        .query({ attribute: TxAttributes.COMMAND_ID, value: { type: "string", value: commandId } })
        .pipe(
          Effect.flatMap((rows) =>
            rows[0] === undefined
              ? Effect.succeed(null)
              : transaction(unsafe.transactionId(rows[0].entity_id)),
          ),
        );
    });

  const transactions: TriplesService["transactions"] = (request = {}) => {
    const after = request.after ?? 0;
    const limit = request.limit ?? 100;
    if (!Number.isSafeInteger(after) || after < 0) {
      return Effect.fail(
        new ReadError({ message: "Transaction cursor must be a non-negative integer" }),
      );
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1_000) {
      return Effect.fail(
        new ReadError({ message: "Transaction page limit must be between 1 and 1000" }),
      );
    }
    const waitMs = request.waitMs ?? 0;
    if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > 30_000)
      return Effect.fail(
        new ReadError({ message: "Transaction wait must be between 0 and 30000 ms" }),
      );
    // [DX-B4-T1] Why: reuse journal decoding and cursor bounds for either source. Rejected: trusting a fast page's cursor.
    return Effect.gen(function* () {
      const direct = yield* (
        adapter.getTransactionsAfter?.(after, limit, waitMs) ?? Effect.succeed(undefined)
      );
      const records =
        direct === undefined
          ? transactionRecordsFromTriples(
              (yield* adapter.query({ entityType: "_Transaction" })).map(rowToTriple),
            )
          : direct.flatMap(({ txId, triples }) => {
              const record = transactionRecordFromTriples(unsafe.transactionId(txId), triples);
              return record ? [record] : [];
            });
      const page = records.filter((record) => record.position > after).slice(0, limit);
      const last = page.at(-1);
      return { transactions: page, ...(last ? { next: last.position } : {}) };
    });
  };

  const entityTransactions: TriplesService["transactionsForEntity"] = (entityId, request) =>
    transactionsForEntity(
      {
        currentPosition: adapter.currentCommitPosition,
        query: queryAll,
        ...(adapter.getTransactionPositionsByEntity
          ? {
              positions: (
                entity: EntityId,
                limit: number,
                recordedPosition: number,
                before?: number,
              ) =>
                Effect.flatMap(
                  now,
                  (validAt) =>
                    adapter.getTransactionPositionsByEntity?.(
                      entity,
                      limit,
                      { validAt, recordedPosition },
                      before,
                    ) ?? Effect.succeed(undefined),
                ),
            }
          : {}),
        queryAtPosition: (query, recordedPosition) =>
          Effect.gen(function* () {
            const validAt = yield* now;
            return yield* executor.execute(query, false, { validAt, recordedPosition });
          }),
        transaction,
        transactionAtPosition: (txId, recordedPosition) =>
          Effect.gen(function* () {
            const rows = yield* (
              adapter.getTransactionRowsAtPosition?.(txId, recordedPosition) ??
                Effect.succeed(undefined)
            );
            if (rows !== undefined)
              return transactionRecordFromTriples(txId, rows.map(rowToTriple));
            const validAt = yield* now;
            return yield* transactionAtBasis(txId, { validAt, recordedPosition });
          }),
      },
      entityId,
      request,
    );

  // =========================================================================
  // Datalog Reads (via QueryExecutor)
  // =========================================================================

  const queryAll = (q: DatalogQuery, options?: QueryOptions) =>
    Effect.gen(function* () {
      const includeBasis = options?.includeBasis === true;
      const basis = {
        ...resolveTemporalBasis(options?.basis, yield* now),
        ...(includeBasis ? { recordedPosition: yield* adapter.currentCommitPosition() } : {}),
      };
      const result = yield* executor.execute(q, options?.debug ?? false, basis);
      return includeBasis
        ? {
            ...result,
            basis: { ...basis, scope: runtime.scope, recordedPosition: basis.recordedPosition! },
          }
        : result;
    }).pipe(Effect.withSpan("triples.query"));

  const queryPage = (q: WrappedQuery, options?: QueryOptions) =>
    Effect.gen(function* () {
      const query = yield* validateWrappedQuery(q);
      const currentTime = yield* now;
      const prepare = (recordedPosition: number) =>
        Effect.try({
          try: () =>
            preparePagination({
              query,
              ...(options?.basis === undefined ? {} : { basis: options.basis }),
              now: currentTime,
              recordedPosition,
              scope: runtime.scope,
            }),
          catch: (cause) =>
            cause instanceof PaginationCursorError
              ? cause
              : new PaginationCursorError({
                  reason: "malformed",
                  message: `Failed to prepare pagination: ${String(cause)}`,
                  cause,
                }),
        });
      const finish = (
        prepared: ReturnType<typeof preparePagination>,
        result: WrappedQueryResult,
      ) => {
        const answer = finishPagination(prepared, result);
        return options?.includeBasis
          ? { ...answer, basis: { ...prepared.basis, scope: runtime.scope } }
          : answer;
      };
      const debug = options?.debug ?? false;
      if (query.cursor === undefined && executor.executePageAtHead) {
        // [DX-W1] Why: normalize the page shape, then seal the cursor at the cut actually used by the backend.
        // Rejected: racing an independent head request or publishing a planning placeholder as the cursor basis.
        const shape = yield* prepare(0);
        const { recordedPosition: _planningPosition, ...requested } = shape.basis;
        const selected = yield* executor.executePageAtHead(shape.query, debug, requested);
        if (selected !== undefined)
          return finish(yield* prepare(selected.position), selected.result);
      }
      const prepared = yield* prepare(
        query.cursor === undefined ? yield* adapter.currentCommitPosition() : 0,
      );
      return finish(
        prepared,
        yield* executor.executePage(prepared.query, debug, prepared.basis, prepared.cursorValues),
      );
    }).pipe(Effect.withSpan("triples.queryPage"));

  const query = (q: DatalogQuery, options?: PagedQueryOptions) =>
    validateDatalogQuery(q).pipe(
      Effect.flatMap((validated) => queryPage(wrapDatalogQuery(validated, options), options)),
    );

  const explain = (q: DatalogQuery) =>
    executor.explain(q).pipe(
      Effect.mapError((error) =>
        error instanceof DatalogValidationError || error instanceof UnboundVariableError
          ? error
          : new DatalogError({ message: error.message, cause: error.cause }),
      ),
      Effect.withSpan("triples.explain"),
    );

  const explainPage = (q: WrappedQuery) =>
    executor.explainPage(q).pipe(
      Effect.mapError((error) =>
        error instanceof DatalogValidationError || error instanceof UnboundVariableError
          ? error
          : new DatalogError({ message: error.message, cause: error.cause }),
      ),
      Effect.withSpan("triples.explainPage"),
    );

  const implicit = () => undefined;
  const reads = readConstructor.snapshot(
    {
      get: { run: get, basis: implicit, rawHistory: false },
      entity: { run: entity, basis: implicit, rawHistory: false },
      entities: { run: entities, basis: implicit, rawHistory: false },
      reach: { run: reach, basis: implicit, rawHistory: false },
      entityPage: { run: entityPage, basis: implicit, rawHistory: false },
      match: { run: match, basis: implicit, rawHistory: false },
      history: { run: history, basis: implicit, rawHistory: true },
      transaction: { run: transaction, basis: implicit, rawHistory: false },
      transactionByCommand: { run: transactionByCommand, basis: implicit, rawHistory: false },
      transactions: { run: transactions, basis: implicit, rawHistory: false },
      query: { run: query, basis: implicit, rawHistory: false },
      queryPage: { run: queryPage, basis: implicit, rawHistory: false },
      queryAll: { run: queryAll, basis: implicit, rawHistory: false },
      transactionsForEntity: {
        run: entityTransactions,
        basis: (_entityId: unknown, request?: { snapshotPosition?: number }) =>
          request?.snapshotPosition === undefined
            ? undefined
            : { validAt: 0, recordedPosition: request.snapshotPosition },
        rawHistory: false,
      },
      dependencyState: {
        run: (
          attributes: Parameters<TriplesService["dependencyState"]>[0],
          basis?: Parameters<TriplesService["dependencyState"]>[1],
        ) =>
          Effect.gen(function* () {
            const resolved = resolveTemporalBasis(basis, yield* now);
            return yield* adapter.dependencyState(attributes, resolved);
          }),
        basis: implicit,
        rawHistory: false,
      },
    },
    adapter.snapshotReadPolicy ?? { wrap: (effect) => effect },
  );
  reads satisfies Omit<
    TriplesService,
    | "assert"
    | "assertBatch"
    | "retract"
    | "retractByPattern"
    | "transact"
    | "currentPosition"
    | "explain"
    | "explainPage"
  >;
  const service = exactReadService<TriplesService>()({
    ...reads,
    assert: assert_,
    assertBatch,
    retract,
    retractByPattern,
    transact,
    currentPosition: adapter.currentCommitPosition,
    explain,
    explainPage,
  });
  return { reads, service };
});

export type TriplesConstructedReads = Effect.Success<typeof makeTriplesServices>["reads"];
export const TriplesLive = Layer.effect(
  Triples,
  Effect.map(makeTriplesServices, ({ service }) => service),
);
