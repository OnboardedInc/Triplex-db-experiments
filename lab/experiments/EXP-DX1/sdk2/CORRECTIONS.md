# Pending save corrections (DX-SDK3)

The correctness requirement is one durable result per command and a bounded wait while a declaration is pending. The baseline is `4f58d6101`. Evidence filenames refer to the private `DX-SDK3` evidence directory.

## 1. Fixed import clocks in savepoints

With per-account removal enabled, a successful clocked child merges its instant into the physical frame.
An ordinary child preserves that instant. Conflicting instants fail with the standalone clock error.
The existing replay eligibility check makes the frame send once with `replaySafe: false` and return the typed 409.

- `sends the physical save once with the fixed clock` (`fixed`, `fixed then ordinary`, `ordinary then fixed`) and `refuses different fixed clocks in sibling savepoints before submission`. Baseline exit 1, `Tests  4 failed (4)` in `correction-1-base.log`. Head exit 0, `Tests  18 passed | 1 skipped (19)` in `correction-1-head.log`, including the reviewer files.
- Superseded `records fixed import replay eligibility at the physical save (nested=true)`. Original lines 322–326 expected two `true` frames, two claims at 42, and success. The corrected case expects one `false` frame, one claim at 42, and the typed refusal. The standalone reviewer case still runs.

## 2. Save-owned source tickets

The adapter captures the complete source ticket when an opt-in save starts.
Each send receives the captured ticket or an explicit indication that the caller held none.
The client encodes that value in both wire forms without consulting the queue predecessor's context.

- `keeps the caller's complete source ticket on a queued retry` (`ticket=true`, `ticket=false`). Baseline exit 1, `Tests  2 failed | 4 skipped (6)` in `correction-2-base.log`. Head exit 0, `Tests  2 passed | 4 skipped (6)` in `correction-2-head.log`. The predecessor's ticket had sequence 9, which the baseline sent on both retries.
- Superseded `records the source ticket on each send when an unrelated reply releases the retry`. Original lines 397–398 expected undefined sequence and accounts. The corrected case checks sequence 7, replay, source database, and accounts on both sends. A second case asserts all four fields are absent when the caller held no ticket.

## 3. Interruption before queued retry dispatch

A client-clock retry waits interruptibly for the next local send turn.
Withdrawal frees the queue ticket and releases the acquired cut. The retry performs no submission or operation lookup.
A retry that has started dispatch keeps its send and outcome resolution protected from interruption.

- `withdraws a queued retry on caller abort and releases its cut` and `withdraws a queued retry on caller timeout and releases its cut`. Baseline exit 1, `Tests  2 failed | 6 skipped (8)` in `correction-3-base.log`. Both baseline cases recorded a third send after cancellation. Head exit 0, `Tests  9 passed (9)` in `correction-3-head.log`, including `resolves a dispatched retry even when the caller aborts before its reply`.
- Superseded `records whether abort can cancel a retry held before HTTP submission`. Original lines 441–442 expected a late write and a stored command. The corrected cases expect two sends total, one cut release, and no operation lookup.

## 4. Bound cut cleanup by the pending deadline

The retry counts best-effort cut release inside the time remaining on its first refusal's five-second deadline.
At the cutoff, release may finish independently under the client's existing release timeout.
A dispatched save still resolves its outcome before the caller is answered.

- `returns the pending refusal at the cutoff while the cut release finishes`. Baseline exit 1, `Tests  1 failed | 9 skipped (10)` in `correction-4-base.log`. Head exit 0, `Tests  1 passed | 9 skipped (10)` in `correction-4-head.log`. The corrected case requires the original 409 before the delayed release reply and verifies the released handle.
- Superseded `records the pending budget boundary when a timed-out restage must release its cut`. Original line 489 expected elapsed time above 5,130 ms. The corrected case expects less than 5,130 ms, allowing for timer scheduling.

The four superseded bodies remain in `review-pending-save.superseded.test.ts`. The original file retains the 11 active reviewer cases. The original 15-case file is also preserved in the evidence directory.

## After the recheck

The recheck baseline is `dd306c399`. Evidence filenames below are relative to the private `DX-SDK3/resume1` directory.

### 1. Separate staging and frame clocks

A successful fixed-clock child merges its clock into the frame, leaving the parent's staging clock alone.
The parent can continue at its ordinary instant, and the frame still refuses mismatched fixed instants.
A pending response to the combined frame returns the typed 409 after one send with replay disabled.

- Reviewer case `an ordinary parent can continue staging after a clocked child returns` and builder case `sends one mixed frame when an ordinary parent follows a fixed-clock child and gets a 409`. Both failed with zero sends in `recheck-base.log` (exit 1). Both passed with clocks `[42, 200]` in `frame-clock-head.log` (exit 0, `Tests  10 passed | 18 skipped (28)`).

### 2. Make queue reservations follow savepoint lifetime

A child inherits an existing queue ticket and can reserve its own ticket while it stages.
A successful merge transfers the child's reservation to a parent that has none.
Rollback withdraws a child-owned reservation before the parent resumes, so later saves use their own sequence.

- Reviewer case `a rolled-back clock must not move its parent ahead of an earlier save` and builder case `preserves the sequence of three option-off saves when a clocked grandchild is rolled back`. Both showed the later save first in `rollback-order-base.log` (exit 1, `Tests  2 failed | 27 skipped (29)`). Both passed in `rollback-order-head.log` (exit 0, `Tests  5 passed | 30 skipped (35)`). With the option off, the three requests carried sequence numbers 1, 2 and 3 and clocks 100, 200 and 300.

### 3. Release cuts on final pending refusals

The opt-in client releases a held cut when the dispatched save receives the typed pending refusal.
Release uses the original deadline and can finish asynchronously at the cutoff.
The SDK returns the typed 409 when the frame cannot be retried, including saves without a command identity.

- Reviewer case `a refused save without a command releases its snapshot` and builder case `releases a fixed-clock command cut before returning the final pending refusal`. Before the fix neither released its cut (`refused-cut-base.log`, exit 1, `Tests  2 failed | 28 skipped (30)`). Both passed with one send and one release for the same cut (`refused-cut-head.log`, exit 0, `Tests  48 passed (48)`). The existing terminal-refusal fixture also checks that a non-replayable save releases its held cut.
