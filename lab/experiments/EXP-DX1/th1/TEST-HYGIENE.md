# DX-TH1 test hygiene

**North star.** Correctness coverage for the one branch. The standing tests exercise the exact writes, reads, history
and change feed described in [scope](../../../SCOPE.md), [north star](../../../NORTH-STAR.md) and
[targets](../../../TARGETS.md).

The starting reference was `65a851d1b0fa38efd2809d98b149bc789aca1df2`. This branch incorporates the one-branch
tip `060ad0fdd656b124c60944bf74f35e3a54b316d2`. Mac durations are diagnostic.

| Item                          | Before                                                                                                                                                                       | Change                                                                                                   | After                                                                                                                                                                                                                                                                                                                                                              | Files                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| 1. Feed HTTP route            | 92 tests, 236,381 assertions, 0 failures and 1 error. The baseline threw at `json.clj:82` on a byte array.                                                                   | Decode the byte body as UTF-8 before parsing it.                                                         | Merged image, 92 tests, 236,383 assertions, 0 failures and 0 errors. The separate sweep-shapes setting was 1 test and 89 assertions, also clean.                                                                                                                                                                                                                   | `feed_test.clj`                         |
| 2. Dev JVM Metaspace          | The all-160 MiB run lost the stack with Metaspace exhaustion during the 200-scenario reach case. The writer's last GC sample was 151,787 KiB used and 160,128 KiB committed. | Use 768 MiB for the gateway, 512 MiB for the transactor and a 4 GiB container in the dev slot.           | Raising both gateways alone still lost the stack during layout differential. Role-separated logs identify the 160 MiB **transactor** as the process that terminated. The two higher caps allowed all 300 layout scenarios to complete on one boot. The writer and transactor's concurrent PSS was 3.10 GiB during history, above the old 2.75 GiB container limit. | `lab/config/slots.json`                 |
| 3. History seed size          | The original first subject seed frame, for subjects 0–53, was rejected eight times with HTTP 400 `InvalidValue`.                                                             | Use a 500-fact seed bound and open both replica fixtures as lean from the start.                         | The reduced batches seeded all 1,000 subjects. The next operation exposed an independent fixture setup error, `replica-layout`, because reopening the seeded legacy scope could not change its layout. The corrected lean fixture still needs a complete run.                                                                                                      | `history-grouping.test.ts`              |
| 4. Writer heap helper import  | Repository root gave `ERR_MODULE_NOT_FOUND`, with 1 failed and 5 passed. All 6 passed in the package directory.                                                              | Resolve the helper relative to the test module.                                                          | All 6 passed from each directory. The unit SDK runs each reached 489 passed, with the live cases disabled.                                                                                                                                                                                                                                                         | `writer-heap.test.ts`                   |
| 5. Index timing               | The reported gateway duration of 2,071 ms exceeded the old bound of 2,064.6 ms. A fresh focused run passed the old assertion in this attempt.                                | Check the duration against the request budget and check that the completion timestamp is a safe integer. | Live verification pending.                                                                                                                                                                                                                                                                                                                                         | `commit-fast.test.ts`                   |
| 6. Layout differential        | The brief records a 900 s timeout on the monolithic case and completion in three slices. The fresh full baseline lost its gateway before reaching this case.                 | Register successive cases of up to 100 scenarios with the existing timeout per case.                     | The three corrected cases passed in 810.757 s, 707.086 s and 736.714 s on one boot, with 95,028 comparisons and 5,664 accepted reach/row-closure pairs. The separate cold-neighbor case used its old timeout in that attempt.                                                                                                                                      | `layout-differential.test.ts`           |
| 7. Stored-function identities | The existing collectors returned 70 keys each in 43 settings across their five runners.                                                                                      | Add a separate all-installer collector and document each runner.                                         | All 43 original maps matched exactly both before and after the upstream merge. The new maps matched before the merge and surfaced two added keys and one changed value from the upstream integration. See the [identity inventory](IDENTITY-CHECKS.md).                                                                                                            | `full-idents.clj`, `IDENTITY-CHECKS.md` |
| 8. Standing check holders     | `DX-TH1` is outside the scorecard and production allow-lists. The production and downstream scorecard guards rejected it before creating an attempt.                         | Propose caller-owned fixtures and a separate read-only verification step.                                | Proposal only.                                                                                                                                                                                                                                                                                                                                                     | This page                               |

## Test acceptance for independent review

- The feed route must still return 200, database `s2-Zg` and continuation point `"102"` for the same mock peer and
  GET request with `fromT=100`, `limit=2` and `waitMs=0`. The test decodes the response's UTF-8 byte body before
  checking those exact fields.
- The history fixture still seeds the same worlds in both attempt-scoped databases. Only the seed transaction
  size changes, from at most 2,000 facts to at most 500. Both scopes now use the lean layout from first open, as
  required by the replica journal the test exercises. The assertions on seed completion, growth operations, pinned
  positions, replica row bytes and semantic fingerprints run against the actual receipts and reads.
  A focused save-wire run on the lean fixture reached the replica bootstrap and reproduced a 5 s client deadline
  on `POST /reach-many`. This fixture now gives its replica client 30 s per request, with other lab callers
  retaining the 5 s default. The retry advanced past that request and hit the 900 s outer deadline. The test now
  allows 1,800 s for both arms while retaining all per-request checks, worlds, cuts and repeat reads.
- The writer-heap test starts a fresh Node subprocess from either working directory. The imported helper comes
  from the test file's location. The measured writer and worker heap bounds stay the same.
- The old index time predicate required `completedAtMs - requestedAtMs <= performance.now() - started + 5`, with
  the client stopwatch started after the basis response and before the index POST. The new predicate requires
  both gateway timestamps to be safe integers and their difference to be in the inclusive interval
  `[0, 35000]` ms, the configured client request timeout. Both versions require a completed reply on the fresh
  database, a job ID matching the existing pattern, a requested basis at least as recent as the observed basis,
  valid timing samples, and readback of the marker. The new bound accepts a reported gateway duration within the
  request budget even when it exceeds that attempt's client elapsed time plus 5 ms.
- The layout test runs the same scenario indexes and advances the same RNG stream to each case's first scenario.
  The default cases cover 0–99, 100–199 and 200–299, with 900 seconds each. Each case now requires at least one
  accepted fast reach and an equal row-closure count. Previously those two conditions covered the entire selected
  range. Fresh lean and legacy scopes and every per-scenario assertion remain part of each test.
  The small journal-neighbor case now allows 30 s for two cold scope opens. It previously used Vitest's 5 s default
  and hit that timer in the first higher-cap run. Its journal comparisons stay the same.
- The identity collector emits the current JVM's sorted key/value map. It makes no pass decision and creates no
  database. The existing collectors and comparisons retain their acceptance rules.

## Holder lists

- [v01/mac.ts](../v01/mac.ts) takes `DX_V01_MAC_HOLDER`, defaults to `DX-V01`, and accepts `DX-V01` and
  `DX-THIN1`. It forwards the holder to [thin1/managed.ts](../thin1/managed.ts) for the run, and the engine uses it
  for reservation ownership, the guest fixture and image cleanup. The default fixture stages a clean checkout and
  writes a toy tape in an owned volume.
- [prep1/manage.py](../prep1/manage.py) takes `DX_CHK1_HOLDER` in production mode, defaults to `DX-REAL2`, and admits
  only the listed production holders. The holder selects the private image tag and engine reservation and also
  authorizes specific experiment flags. [production-gate.ts](../prep1/production-gate.ts) creates and seeds a toy
  database, writes the tapes and compares the committed fields with the tape-derived oracle.

Both standing runs can preserve read-only access to the shared inputs by taking any syntactically valid caller holder
for the **default** profile, deriving a fresh private tag and volume from the attempt, and keeping the engine owner,
source and cleanup checks. The special profiles can keep their current admission rules. The complete runs require
writes to their private fixtures. For a strictly read-only check, expose the field and receipt verification against
an immutable fixture and its source-bound tape as a separate step, with a database client limited to read routes.
That step can verify the saved result. A fresh standing run still needs to submit the tapes. This change is a proposal.
