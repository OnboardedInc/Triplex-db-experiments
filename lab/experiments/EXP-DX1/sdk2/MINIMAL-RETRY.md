# Pending declarations and SDK saves

**Decision for 0.1. Return the pending refusal and let the caller resubmit.** The proposed outer loop cannot meet the cancellation and five-second cleanup guarantees on `bb8bebd80`. Select the fallback and obtain the release owner's exception to the automatic-retry condition before shipping with per-account removal enabled.

## 1. Where a loop would have to run

The candidate seam is `packages/core/src/store/TriplesLive.ts:250`, around the single `adapter.withTransaction(...)` after operations and metadata have been cloned. At the adapter seam (`packages/datomic/src/DatomicStorageAdapter.ts:853–862,1117–1121`), another public invocation creates another operation UUID, resets the first source and removal stamp, and may take the optimistic path again. Wrapping the existing inner `attempt` could preserve identity and force a snapshot, but does not solve either problem below.

- Line 1061 makes all of `persist` uninterruptible. Lines 654–684 mark submission and enter `sendCommit` before HTTP dispatch. A caller can interrupt the sleep between saves. Once the next save enters this queue the caller cannot withdraw it. A timer racing the fiber can return while that save can still commit.
- Lines 1105–1113 release only an unsent, nonoptimistic snapshot. Pending happens before the gateway writer consumes the commit's release flag. A submitted refusal therefore leaves a held handle. A stalled release has no remaining-budget argument. Outcome resolution alone defaults to 45 seconds (287,568).

**Selected loop and hook: none.** Zero edits to core, adapter, transaction context, commit order, or SDK send/receive code. Start the release candidate from the base. This document's branch inherits review code and is for reading only. Section 6 gives the separate error-response requirement.
