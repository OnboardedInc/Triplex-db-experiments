# DX-SDK2R independent SDK review

North star P2. A save stays atomic and keeps a single durable command outcome when a protection declaration overlaps it. Scope and priorities follow `lab/SCOPE.md`, `lab/NORTH-STAR.md` and `lab/TARGETS.md`.

Reviewed `fd4264368` against `bb8bebd80`. Independent SDK cases are in `packages/datomic/test/review-pending-save.test.ts`. References to source lines are at the reviewed head.

## 1. At most once

**High — a nested fixed-clock import is retried.** `packages/datomic/src/DatomicStorageAdapter.ts:931`, `:986`, `:1121`, `:1559`. The child saves its `importInstant` on the savepoint. The merge copies rows, positions and claims back to the parent, omitting the import clock. The physical frame sends `replaySafe: true`, and a pending declaration reruns the outer callback with the fixed clock. The review case compares the standalone and nested forms at instant 42. The standalone form sends once with `replaySafe: false` and returns the 409. The nested form sends `replaySafe: true` twice and succeeds in the fixture. The missing clock propagation predates this patch. The pending retry adds a new way to act on that incorrect eligibility. Propagate and validate fixed-clock state when merging savepoints, including mixed and differing clocks, and use it for the physical frame and the retry decision.

| Ordering | Result |
| --- | --- |
| First save stored, reply lost | The review peer records one stored frame. The adapter looks up that operation and returns the bound transaction without another submit. The gateway checks pending before entering the writer, so its initial typed refusal gives no authority to infer storage. |
| Retry stored, reply lost | The builder case records one accepted retry and one lookup under the original operation ID. If the retry loses its reply before storage, the review case checks that the SDK fences that operation before issuing a new ID. `DatomicStorageAdapter.ts:816–859` checks the bound transaction before settling. |
| Declaration finishes | The builder's live case verifies `409` then `200`, one value and the original operation ID. `removal_commit.clj:1853–1876` clears pending when it adds the field. The next HTTP send is planned with the gateway's current policy. |
| Declaration is refused | `removal_commit.clj:1867–1875` clears pending before returning the declaration's refusal. The two-subject fixture models an ordinary numeric field after that decision and observes one stored frame. This fixture establishes SDK behavior only. |
| Outer transaction with two nested saves | The outer replay choice governs. The review fixture observes the two claims in one physical request, or in the two attempts of one physical request under the original operation ID. The default outer transaction returns the pending 409 after one attempt. |
| Two subjects | The same-account fixture checks that both subjects and one command claim reach the retry in one physical frame. The SDK predicate imposes no subject-count restriction. Writer admission and account checks remain gateway responsibilities. |
| Caller aborts or times out during the delay | Both cases observe interruption or timeout with one submit after allowing the full delay to elapse. The behavior after the retry queues is covered in question 3. |

The SDK intentionally returns the existing `CommandAlreadyCommittedError` if a fresh claim sees the same command committed by another invocation. That error identifies the original transaction (`packages/core/src/store/TriplesLive.ts:283–296`). A missing reply within one invocation takes the bound operation lookup path above.
