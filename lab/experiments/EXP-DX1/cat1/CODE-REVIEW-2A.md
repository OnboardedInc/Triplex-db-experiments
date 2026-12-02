# Verdict pending independent checks

Reviewed source `2eddda71b`, with step boundaries `6b7c423bd..d9738d517`.
Correctness floor for P2, shared by `lab/SCOPE.md`, `lab/NORTH-STAR.md`, and `lab/TARGETS.md`.

## 1. Read point

The declaration passes the `:db-after` of the pending CAS directly into `finish-catalogue-batch!`
(`removal_commit.clj:1878–1880,1957–1958`). `catalogue-holding!` checks the generation and seeks
the exact name in `:triplex.catalog/seen` on that value (`removal_commit.clj:1929–1935`).
An admitted save that commits first contributes its membership to that cut in its save transaction.
A save planned from the pending cut hits `check-writes!` (`removal_commit.clj:374–381`). A plan made
before pending carries the old `_triplex/policy` sequence (`removal_commit.clj:274–276`,
`storage.clj:336–345`) into the serial `fence-code` comparison (`removal_scope.clj:98–107,117–128`).
`pending-add!` advances that counter in the same transaction as the pending policy.
The independent save schedules verified the native transaction order, lookup basis, and row
history. The old plan returned `409 CasConflict`, a new save while pending returned
`409 ProtectedAttributePending` with `Retry-After: 1`, and the next successful save stored a sealed token.

## 2. Whole batch

In catalogue mode, one exact membership hit selects an empty add list for the whole batch
(`removal_commit.clj:1937–1947`). The second CAS removes both pending entries and the batch
descriptor before the request raises `409 ProtectedAttributeHoldsValues`
(`removal_commit.clj:1887–1899,1957–1960`). An identical enabled request takes a fresh batch
ID and returns the same refusal. The test observed two refusals, four policy transactions,
distinct batch IDs, and unchanged row history.

## 3. Recovery

The first CAS stores `pending` and `pendingBatch` (ID, generation, ordered fields) together on
`:triplex.scope/protection-policy` (`removal_commit.clj:1874–1880,1954–1958`). Startup calls
`removal-start-check!` (`main.clj:977–987,989–1014`). The daemon calls `maintain-keys!`
with authority scopes and waits 500 ms between passes (`envelope.clj:203–255`).
`recover-catalogue-policies!` rotates eight scopes per pass. `recover-catalogue-policy!` takes
the same scope guard as declarations and syncs before rechecking (`removal_commit.clj:1973–2014`).
Recovery reads a later synchronized value. While the batch remains pending, the write fence and
pending check freeze membership for its fields. The exact batch and full pending list must still
match. The final CAS compares the whole stored policy; a second enabled peer finds no pending work.

An interrupted clean batch finished via two concurrent startup calls with fresh connection
caches. An interrupted mixed batch cleared via the real daemon. Neither test made another
client declaration. Both compared native row-history bytes and saw exactly two policy changes.
The in-process enabled run exited 0 and printed
`DX-CAT3RA on {:test 4, :pass 50, :fail 0, :error 0}` in evidence `DX-CAT3RA/on-2/cases.log`.
