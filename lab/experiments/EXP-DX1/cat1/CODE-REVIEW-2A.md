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
Independent schedule checks are in progress.

## 2. Whole batch

In catalogue mode, one exact membership hit selects an empty add list for the whole batch
(`removal_commit.clj:1937–1947`). The second CAS removes both pending entries and the batch
descriptor before the request raises `409 ProtectedAttributeHoldsValues`
(`removal_commit.clj:1887–1899,1957–1960`). An identical enabled request takes a fresh batch
ID and returns the same refusal. The status and durable policy history are under test.
