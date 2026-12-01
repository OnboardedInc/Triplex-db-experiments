# FIX-FIRST — DX-SDK5R second SDK recheck

Reviewed `1d3f5c86f`, changes after `dd306c399`, with legacy comparison at `bb8bebd80`.
North star P2. One atomic save must keep its clocks, ordering and typed outcome.

## 1. Frame-level import clock

- An ordinary parent and fixed child send one frame with clocks `[42, 200]`. A fixed parent surrounding an
  unclocked child sends `[42, 200, 42]`. Both advertise `replaySafe: false`.
- Sibling clocks 42 and 43 yield the same typed clock error as a direct mismatch and send nothing.
  Three levels send `[42, 200, 300]` once on pending. A rolled-back middle frame drops its merged clock 42,
  allowing a subsequent clock 43.
- **High — `DatomicStorageAdapter.ts:1049–1054,1204–1213`.** A merged clock leaves the raw
  `state.replaySafe` true. The pending path and wire flag honor the clock. The serialization path still
  uses the caller's option. “Records that a fixed frame still takes the separate serialization retry”
  returns success after a mocked CAS conflict runs the callback and sends the fixed frame twice.
  Minimum change: when removal mode is on, return the serialization conflict if the frame has a fixed
  clock, including a clock merged from a child.
- `case1-confirmed.log` in private evidence DX-SDK5R: exit 0, `Tests  6 passed (6)`.

## 2. Queue reservations

- Rolling back the middle child gives sends first, middle, last at sequences 1–3. The legacy order was
  middle, first, last for this known faulty case. A ready waiter sends once while its holder's parent
  remains suspended, for both typed rollback and a thrown exception. Interrupting a parent after a
  successful child merge clears the ticket before a subsequent save sends.
- Queue check after each case uses `resumeCommitOrder(client, lastSequence + 1)`. It explicitly rejects
  pending and in-flight entries for that client. The waiter and interruption cases first prove this probe
  rejects a held ticket. When only a merged child owned the early ticket, both heads send first, second.
- **High — `DatomicStorageAdapter.ts:1059–1071`.** When a child holds clock 100, another save queues at
  200 and the parent then allocates 300, a successful merge discards the child's ticket. Sends change
  from child, other on the base to other, child on the head, with removal off. Case “compares option-off
  order when the parent allocates a later ticket before its child merges.” Keep the first registered
  reservation across successful merges and explicitly retire the displaced ticket.
- **High — `DatomicStorageAdapter.ts:995,1028–1045`.** On a strict client-clock scope, an overlapping
  child's first clock 100 and a parent's clock-only call at 300 now conflict before sending, even though
  only the child staged rows. The base returned 100 for the parent and sent one frame. Case “compares
  option-off strict clock allocation while a child is still staging.” Preserve the shared strict
  physical instant across overlapping savepoints while tracking ticket ownership separately.
- `case2-confirmed.log`: exit 0, `Tests  13 passed (13)`. `base-queue.log`: exit 0,
  `Tests  5 passed | 8 skipped (13)` (filtered to the specified comparisons).

## 3. Held cut on final pending

- Fixed-clock and no-claim terminal saves each send once and explicitly release the same held cut once.
  Two eligible refusals release cut 1 and cut 2 once each before acquiring the next cut. The third,
  accepted send names cut 3 and carries the normal release flag. The operation ID is stable and
  each attempt ID is distinct.
- An HTTP 503 and an unanswered release both preserve the caller's typed pending 409. With two live
  cuts, only the refused cut is released and the other save commits with its own handle.
  An optimistic refusal with no held cut emits no release. Each tested client's queue drains.
- `case3.log`: exit 0, `Tests  20 passed (20)`.

## 4. Removal option off

- `DatomicStorageAdapter.ts:104–109,660,1628–1638` still compute or read the clock for staging and
  the wire flag. The merge assignment and comparison at 1049–1054 are gated. Both heads send a nested
  mixed frame `[42, 43, 200]` with replay true and a direct fixed frame `[44]` with replay false.
- The copied order, compatibility check, transfer and finalizer at 991–1071 run in both modes.
  Successful single-ticket transfer and interrupted-parent cleanup match the base. The two concurrent
  regressions in §2 affect the option-off path. Middle-child rollback intentionally differs.
- The new pending cleanup at 843–847 is gated, so the branch at 1204–1207 is unreachable when off.
  The ordinary fallback and finalizer at 1208–1213 and 1243–1250 still run. Both heads return one
  typed 409 with no explicit release for the dispatched refusal, and release the cut of unsent work once.
- `cases.log`: exit 0, `Tests  22 passed (22)`. `base-option-off.log`: exit 0,
  `Tests  7 passed | 15 skipped (22)` (filtered comparisons).

## 5. Verdict

**FIX-FIRST.** Preserve the first reservation and strict physical clock across overlapping
callbacks, and stop opt-in serialization retries once a frame contains a fixed clock.
The tested pending-cut cleanup is fit as written.

- Full stack-free package suite on `7a9febf9c`, same reviewed product source:
  `sdk-suite.log` and `sdk-suite-status.log`, exit 0, `Test Files  84 passed | 19 skipped (103)`,
  `Tests  579 passed | 60 skipped (639)`. The skips require the Datomic integration stack.
  Package TypeScript check exited 0 (`typecheck.log`).
- No live Datomic runs in plain or save-wire mode. The stack-free cases use a fresh loopback
  peer per test. They establish SDK request bytes, clock allocation, queue lifecycle and caller
  outcomes. Running the live pending case additionally requires the declaration control fixture.
- Evidence audit: assertions bind requests to each test's own peer, client, cuts and operation IDs.
  The queue probe checks the same client whose requests were observed. Legacy comparisons use a
  detached `bb8bebd80` checkout with identical core and testkit sources. No contract pins moved.
