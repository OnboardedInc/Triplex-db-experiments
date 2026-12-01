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
