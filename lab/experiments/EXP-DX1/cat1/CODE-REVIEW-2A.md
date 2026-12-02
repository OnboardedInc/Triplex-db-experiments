# FIX-FIRST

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
caches. An interrupted mixed batch cleared via the real daemon. Both compared native row-history
bytes and saw exactly two policy changes without another declaration call.
`DX-CAT3RA/on-3/cases.log` exited 0 and printed `{:test 4, :pass 51, :fail 0, :error 0}`.

## 4. Removed scans

All call sites of `non-string-value` and `non-string-value-since` are in `protect!`. The switch
suppresses the initial and catch-up passes before the lock and the in-lock pass
(`removal_commit.clj:2114–2129,2162–2174`). The enabled tests instrumented both and
`holding-values` to throw if called. The database-wide declaration has no type-scan call site
(`main.clj:648–658`, `erase.clj:52–93`). The distinct staged history guard remains in source.
With the option off on ordinary scopes the branch and scan order match `6b7c423bd:1980–2030`.
Cold off runs on the base and head each exited 0 with `{:test 1, :pass 9, :fail 0, :error 0}`
in `DX-CAT3RA/off-base-2/cases.log` and `DX-CAT3RA/off-head-1/cases.log`.
On an enrolled scope the head refused the off peer with `409 CatalogueWriterRequired` and kept
the batch unchanged (`transition-2/cases.log`, exit 0). At `d9738d517` the same request partially
granted the original batch and stranded its descriptor (`step-transition-1/cases.log`, exit 1).

## 5. Finding

**Medium. Interrupted retirement strands pending fields.** Stop after the declaration's first
CAS, then interrupt `catalogue-retire` after the durable retirement record and before the native CAS
(`attribute_catalogue.clj:117–126`). `ready` now returns nil (`attribute_catalogue.clj:82–90`), so
startup and the worker skip the scope (`removal_commit.clj:1968–1980`). After two daemon passes,
the batch was still pending and a save returned `409 ProtectedAttributePending`. A retirement retry
cleared it. `DX-CAT3RA/retirement-2/cases.log` exited 1 with 11 passing and 2 failing assertions.
The smallest fix is to recognize a retirement record for the same database and generation under
the scope guard and resume the native retirement and pending-clear CAS.
