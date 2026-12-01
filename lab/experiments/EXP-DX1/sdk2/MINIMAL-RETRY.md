# Pending declarations and SDK saves

**Decision for 0.1. Return the pending refusal and let the caller resubmit.** The proposed outer loop cannot meet the cancellation and five-second cleanup guarantees on `bb8bebd80`. Select the fallback and obtain the release owner's exception to the automatic-retry condition before shipping with per-account removal enabled.

## 1. Where a loop would have to run

The candidate seam is `packages/core/src/store/TriplesLive.ts:250`, around the single `adapter.withTransaction(...)` after operations and metadata have been cloned. At the adapter seam (`packages/datomic/src/DatomicStorageAdapter.ts:853–862,1117–1121`), another public invocation creates another operation UUID, resets the first source and removal stamp, and may take the optimistic path again. Wrapping the existing inner `attempt` could preserve identity and force a snapshot, but does not solve either problem below.

- Line 1061 makes all of `persist` uninterruptible. Lines 654–684 mark submission and enter `sendCommit` before HTTP dispatch. A caller can interrupt the sleep between saves. Once the next save enters this queue the caller cannot withdraw it. A timer racing the fiber can return while that save can still commit.
- Lines 1105–1113 release only an unsent, nonoptimistic snapshot. Pending happens before the gateway writer consumes the commit's release flag. A submitted refusal therefore leaves a held handle. A stalled release has no remaining-budget argument. Outcome resolution alone defaults to 45 seconds (287,568).

**Selected loop and hook: none.** Zero edits to core, adapter, transaction context, commit order, or SDK send/receive code. Start the release candidate from the base. This document's branch inherits review code and is for reading only. Section 6 gives the separate error-response requirement.

## 2. Who can send again

Under the selected design no caller qualifies for an SDK-initiated second send. A definite pending refusal reaches the adapter caller as `WriteError.cause`, a `DatomicHttpError` with status 409 and code `ProtectedAttributePending` (adapter 742–783). Direct client calls receive the HTTP error. An inner savepoint can finish staging successfully before the outer physical commit receives the refusal.

| Caller on the base | What a future automatic retry would need to know |
| --- | --- |
| Standalone `Triples.transact(ops, {commandId})` | Only candidate: cloned inputs, one real journal and matching claim, top-level, replay-safe, no savepoint or import clock used anywhere, including a rolled-back child. |
| Playground imports using `withDatomicImportClock` | The clock can be provided inside the callback and read at `transactionInstant` (adapter 1488). Looking only at entry misses it. |
| Several `Triples.transact` calls inside `StorageAdapter.withTransaction` | Each inner call takes the parent branch at 884. A failed child's history is absent from the final rows. Replaying the outer callback can repeat unrelated effects. |
| Derived writes | `Materialization.ts:542` calls `transactSystem` without a command ID. Source-ticketed writes via `withDatomicErasureSequence` additionally depend on the original read and its account scope. Return the refusal to the owner of that read. |
| Publish and settlement | `JoinedAccount.publish` and settlement use guarded or source-positioned writes. `actv-lazy/store.ts:246–268` nests a transact inside a storage callback with optional hooks. `join/bulk.ts` associates writer class and source ticket with the claim. The store checks for a durable receipt, then calls `rejectUnrecordedWrite` on absence. Its writer owns rescheduling and revalidation. |
| Raw SPI and direct HTTP | `adapter.withTransaction(effect, {replaySafe, hint})` accepts arbitrary callbacks. A hint does not prove a stored claim, journal, or replayable side effects. `DatomicClient.transact` has a wire frame and no staging callback. Both return after one definite pending response. |

Eligibility cannot be inferred from an outer hint. A future design needs positive evidence from a controlled entry plus sticky observations of nesting and clock use through the whole frame. The fallback collects none.

## 3. One command and an uncertain reply

- A definite pending response comes from `removal_commit.clj:371–381` before the writer. That request stores zero rows and zero claims. The SDK finishes there.
- A caller resubmitting a standalone save keeps the same logical operations, command ID and original source constraints. Each public call acquires its ordinary source (possibly optimistic) and rebuilds the transaction identity, row identities, staged rows and submit arguments. A new public call has a new operation ID and each persist call has a new attempt ID. A prior source ticket must still describe the original read.
- `TriplesLive.ts:283–296` calls `claimCommand` and returns `CommandAlreadyCommittedError` with the original transaction ID on a previously stored claim. The claim and rows go in the same atomic transaction. Competing claims can cause `CommandConflict` and ordinary serialization replay. A command ID alone does not make an arbitrary callback replayable.
- Lost first reply or lost reply after manual resubmission: let that submission's `persist` resolve its own operation (adapter 787–844). It looks up the operation, fences an unresolved absence, checks ownership against the journal and validates the committed receipt before settling. Mere absence never authorizes a resend. A fence proving nonapplication permits the existing replay-safe path to allocate a new operation ID (1084). Unresolved outcomes return `TransactionOutcomeUnknown` with lookup identifiers. Never treat that as pending.
- An automatic retry would have to retain the original command, unfenced operation ID, first frame source/removal stamp and caller ticket across definite refusals, then rebuild from a fresh cut with a new attempt ID. Re-entering the public call preserves only the caller's inputs.

## 4. Disposition of the ten findings

| Finding | Consequence of selecting the base |
| --- | --- |
| 1. Nested import | Pending ends the physical save. No import callback runs a second time for pending. |
| 2. Source ticket | No second send can borrow another caller's ticket. A caller-context wrapper alone cannot prove the context at the queued send callback. |
| 3. Abort before dispatch | No automatic retry enters the queue. The first send retains base interruption semantics. |
| 4. Cleanup budget | No retry budget is advertised. Returning at five seconds with a live send or detached cleanup would violate the proposed contract. |
| 5. Parent after clocked child | Parent staging and clock allocation use the base implementations. |
| 6. Rolled-back child's reservation | Known base fault for 0.2. Preserve its observed order in the compatibility comparison. |
| 7. Refused commandless save holds a cut | Known base fault for 0.2. A held-cut command can also encounter the submitted-finalizer gap. Avoid automatic amplification. |
| 8. Fixed frame on CAS conflict | Existing serialization replay tests the outer replay flag (1067–1073). Nested clock use does not veto it. Track separately for 0.2. |
| 9. Option-off overlapping reservations | Preserve the shared parent/child order object at 894 and the base queue. |
| 10. Option-off strict clock | Preserve the base clock allocator and savepoint merge. The base comparison expects success and the original clock. |
