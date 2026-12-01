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

## 5. What to verify

Use the test bodies from `8ad80ad39`. These are predicted dispositions. Some tests assert a defect or inspect fields introduced after the base. A passing count alone cannot decide compatibility.

| Tests under `packages/datomic/test` (line anchors) | Expected use |
| --- | --- |
| `review-pending-save.test.ts` | Keep 173 (lost first reply), 259/false and 305 (single refusal). 196, 232, 259/true, 330 and 353 require an automatic resend or wait. Retire those expectations for 0.1. |
| `review-pending-save.superseded.test.ts` | All four characterize prior retry defects. Keep as historical observations. The nested case must now have one physical send. |
| `protection-pending.test.ts` and `protection-pending-live.test.ts` | At 197 keep the optimistic single-send row. The held-cut row also expects an explicit release and exposes finding 7. Keep the off comparison at 210. Positive retry, delay-budget, lost-second-reply and live automatic-success assertions apply to a future retry. Replace the live expectation with explicit resubmission. |
| `pending-save-corrections.test.ts` | Retry ticket, queued abort, post-dispatch recovery and budget cases require a retry. Clock merge, different sibling clocks, rollback order and explicit refused-cut release assert corrections beyond base behavior. Keep their traces as diagnostics. |
| `recheck-pending-save.test.ts` | Keep one-send exclusions at 500 and off queue/abort at 562. Clock/rollback and cut-release cases are diagnostics for 5–8. Queue-withdrawal, ticket and deadline cases require a second send or the new queue API. |
| `recheck2-pending-save.test.ts` | Use `DX_SDK5R_BASE=1` for differential expectations, especially 537 (child, other) and 591 (success, clock 100). Keep 776, 793 and 816 for optimistic/off transcripts. Clock-state assertions, queue repairs, release-after-submission and retry cut ownership measure changes this design omits. |

Run public-entry comparisons as well as SPI fixtures. Check out the candidate and base independently. Require an empty diff of **all SDK runtime files** against the base, including client and exports. Compare complete ordered request paths, bodies, source tickets, command claims, clocks, handles, release flags, operation lookups, outcomes and stored journals. Fix fixture UUIDs/clocks or bijectively rename generated identities while retaining every equality and ordering relation.

Run option off (absent and false) and on, each with ordinary and `save-wire` encoding. Off must match base bytes and outcomes on success, refusal, queue contention, overlapping allocation and rollback. On must match base sends and terminal results except the documented delay on the refusal. Record source heads, settings and captured requests. Run the SDK live files in both encodings before release.

Add three public-entry cases: (a) refuse between declaration steps, assert the typed delay and one send, release the declaration and manually resubmit the same command, verify one durable claim and matching journal; (b) lose the successful resubmission reply, verify operation lookup and one stored result; (c) refuse a ticketed derived save, a nested import and a guarded Publish write, check the original ticket/clock on the sole send and zero stored mutations.

## 6. Release condition and caller guidance

Choose manual resubmission whenever an enabled retry cannot prove all four together: frame eligibility, original source and operation binding, cancellation up to dispatch, and a five-second total from the first refusal through cleanup. The base's uninterruptible queue and submitted-cut finalizer already meet that fallback condition. Restricting to server-assigned clocks could avoid the client queue but leaves the deadline, source and cleanup problems.

The base sends HTTP `Retry-After: 1`. The SDK decoder only reads numeric JSON `retryAfterMs` (`DatomicClient.ts:849–856`). **Gate the fallback on delivering the delay through the SDK.** A gateway-only response change can carry the same duration in both places. In the guarded-route error response (`gateway/main.clj:844–847`), add `retryAfterMs: 1000` to the body for this exact 409, derived from the existing header. Preserve the header, code and message. A generic conditional there also executes on unrelated errors: if literal option-off line identity covers the gateway, use an isolated per-account pending response at the refusal site, or withhold release until the isolated change is demonstrated. The SDK requires zero hooks in either case.

Caller guidance: “If the cause is HTTP 409 with code `ProtectedAttributePending`, wait the indicated delay. Resubmit the same logical save with its original command ID and source constraints if it is still intended. For a derived or grouped write, return to the owning writer so it can validate the source before submitting. For an unknown outcome, resolve the reported operation first.”

This is a design recommendation. Shipping requires the release owner's decision on the review condition, a live check of the SDK-visible delay, and the comparisons above.
