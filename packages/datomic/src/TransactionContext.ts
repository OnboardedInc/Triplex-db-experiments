// [EXP-DA01] Why: fiber-local savepoints isolate staged callbacks. Rejected: global mutable transaction state (cross-fiber leaks).
import { ReadError, WriteError } from "@triplex-build/triplex/runtime";
import { Context, Effect } from "effect";
import type { TripleRow } from "@triplex-build/triplex/runtime";
import type { DatomicClient } from "./DatomicClient.js";

export interface DatomicClaim {
  readonly commandId: string;
  readonly txId: string;
  readonly timestamp: number;
}
export interface TransactionState {
  importInstant?: number;
  frameImportInstant?: number;
  readonly diagnostic?: import("./DatomicClient.js").DatomicCommitAttempt | undefined;
  readonly order?:
    | { ticket?: import("./CommitOrder.js").OrderedCommit; instant?: number }
    | undefined;
  readonly replaySafe?: boolean | undefined;
  readonly serverRecordTime?: boolean | undefined;
  readonly client: DatomicClient;
  readonly scopeKey: string;
  readonly sourceK: number;
  readonly handle: string;
  readonly prefetch?: {
    readonly commandId?: string;
    readonly claim: string | null;
    readonly rows: ReadonlyMap<string, TripleRow | null>;
  };
  readonly optimistic?: boolean;
  /** [DX-ERA2 fifth pass, Z7] The removal stamp this client had seen for the database when the frame began; sent as
   * `removalSeen`, so a save without a frame source is still dated against later removals of its subjects. */
  readonly removalSeen?: number;
  readonly restart: { needed: boolean };
  entities: Set<string>;
  live: Set<string>;
  scopeWide: boolean;
  submitted?: boolean;
  pendingRefusalDeadline?: number;
  position: number;
  rows: Map<string, TripleRow>;
  claims: Map<string, DatomicClaim>;
  newIds: Set<string>;
  /** [DX-S2] The token of the ordered block this save's identities come from (`orderedSaves`). */
  orderedSave?: string;
  /** [DX-S6b] On a replay: its first attempt's frame (an optimistic attempt's: the newest position seen). S5 R2-2. */
  readonly frameSourceK?: number | null;
}
export const CurrentTransactions = Context.Reference<ReadonlyMap<symbol, TransactionState>>(
  "triplex/datomic/transactions",
  { defaultValue: () => new Map() },
);

// [DX-ACT1] Why: compare the computation's original cut on the transactor, including changes to absent and indirectly reached facts. Rejected: reopening a fresh source snapshot for an old decision (the race would validate a different calculation).
export const requireDatomicSourcePosition = (scope: string, position: number) =>
  Effect.gen(function* () {
    const active = [...(yield* CurrentTransactions).values()].filter((s) => s.scopeKey === scope);
    const state = active[0];
    if (active.length !== 1 || !state || state.optimistic || !Number.isSafeInteger(position) || position < 0 || state.sourceK !== position)
      return yield* Effect.fail(new WriteError({ message: "Original Datomic source position is no longer current" }));
    state.scopeWide = true;
  });

// [DX-B3-M3] Why: unsupported reads restart before submission under the replay-safe callback contract.
// Rejected: answering an entity or pattern read from an incomplete by-id cache.
export class DatomicOptimisticRestart extends ReadError {}

// [DX-ACT1] Why: a source clock belongs to one explicitly provisioned history-import database and one Effect. Rejected: a mutable process clock that could backdate a concurrent live save.
export const ImportClock = Context.Reference<{ scope: string; instant: number } | undefined>(
  "triplex/datomic/history-import-clock",
  { defaultValue: () => undefined },
);
export const withDatomicImportClock = <A, E, R>(
  scope: string,
  instant: number,
  write: Effect.Effect<A, E, R>,
) => {
  const identity = JSON.parse(scope);
  if (
    !Array.isArray(identity) ||
    identity[0] !== "triplex-scope-v1" ||
    !/^import-history-.+/.test(identity[3]) ||
    !Number.isFinite(instant) ||
    instant < 0
  )
    throw new TypeError("A named history-import database and finite source instant are required");
  return Effect.provideService(write, ImportClock, { scope, instant });
};
