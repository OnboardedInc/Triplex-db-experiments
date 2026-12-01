# Review of the SDK reads over a removal (DX-ACT12R, 2026-12-01)

**Verdict: fit to merge onto the one branch as it is.** The brand change is right and no wider than needed. On a trial merge onto `756bea034` (clean), each of my driver's 64 reads over two removals answers as its contract says: the Triples service, the client's routes, the three replica sources and a following replica, under both removal rules, both writers and both client modes. Question 2 lists the read routes not covered. No read returns a removed value. The 13 live files and the new test pass plain and with save-wire ("Tests 58 passed (58)", none skipped). The five findings (section 2) concern the builder's checks, the page's gate and a neighbouring line; none is in the product change, and none blocks the merge.

Reviewer DX-ACT12R, branch `exp/DX-ACT12R-sdk-removal-review` (from `690cdda1b`). Under review:
`origin/exp/DX-ACT12-sdk-removal-tx-id` at `690cdda1b` (read from the remote at 09:22 EST), page `act12/REMOVAL-TX-ID.md`.
The one branch: `origin/exp/DX-INT1` at `756bea034` (read at 09:22 EST). Mac only, every option off unless a row says
otherwise; times from `date`; Mac times are diagnostic. Finished 2026-12-01 10:10 EST.

## 1. The numbers

| # | Check | Base: the one branch `756bea034` | Trial merge `ad317628e` (`690cdda1b` onto `756bea034`) |
| --- | --- | --- | --- |
| 0 | The trial merge | | **clean**: my merge commit's tree `1f6d7aaf5ee6` is the tree `git merge-tree --write-tree 756bea034 690cdda1b` prints, with no conflict. Against `400d7c905` (the builder's tested head) the trial merge's SDK and gateway sources (`packages/*/src`, `packages/datomic/gateway/src`) differ in one file, `feed_test.clj`, a gateway test namespace from the test repairs |
| 1 | Core suite (`vitest --run` in `packages/core`) | exit 0, "Tests 863 passed (863)" | exit 0, "Tests 865 passed (865)": the two new `Branded` cases |
| 1 | Datomic suite (`vitest run` in `packages/datomic`, no stack) | exit 0, "Test Files 79 passed \| 17 skipped (96)", "Tests 509 passed \| 55 skipped (564)" | exit 0, "Test Files 80 passed \| 17 skipped (97)", "Tests 514 passed \| 55 skipped (569)": the new file's 5 tests. The same 17 files and 55 tests skip on both heads: the live files, without `DATOMIC_INTEGRATION=1` and a stack (row 4 runs them) |
| 1 | The two new unit test files | `Branded.test.ts` "Tests 4 passed (4)"; `removal-transaction.test.ts` absent | "Tests 6 passed (6)"; "Tests 5 passed (5)" |
| 1 | Type check, each config on its own | core 6 errors; core's runtime test config 3; core's entity test config 3; datomic, cli, host 0 | **the same error lines in each config** (compared line by line); datomic, cli, host 0 |
| 2 | My own driver, `act12/review1-routes.ts`: 64 reads over two removals, each checked against its route's contract | 44 answered (3 against their contract: the save that reuses R1's command ID ends in "Schema validation failed", and my two field-by-field checks have no SDK answer to compare), 17 failed with "Schema validation failed" (or "Corrupt entity transaction journal index" over it), every one a read of a removal's transaction; 2 Datalog refusals as before any removal; `queryPage` failed on my driver's own query shape (fixed before the merge runs) | **64 of 64 as they should be in all 8 runs** (2 removal rules x 2 writers x plain and save-wire): 61 answered and correct, 3 Datalog refusals equal to the answer before any removal, 0 removed values in clear, 0 contract problems; `ACT12R_VERDICT PASS`, exit 0, each run |
| 2 | The same 64 reads compared across the 8 runs (`review1-compare.py`) | | "REVIEW1_COMPARE EQUAL (64 routes, 8 runs, 0 differ)": no read differs between the rules, the writers or the client modes. The writer switch was on where it should be: the gateway's write options read `subjectSave true` and the installed per-subject function `:triplex.subject/v-715967699761a787af4c0148` in the `subject` runs, and no `subjectSave` in the `general` run (a rerun of three configurations at 09:55, each again `ACT12R_VERDICT PASS`). The eight runs at 09:47 to 09:52 used the driver as committed except that one line, which then asked the `/v2` write-options route and printed null for the switch |
| 2 | Base against trial merge, the same driver | | 21 of 64 differ: the 17 above, the save that reuses a removal's command ID (a schema error before, `CommandAlreadyCommittedError` naming the removal now), my two field-by-field checks (no SDK record to compare before), and `queryPage` (my driver's own query shape was wrong in the base run; both heads refuse it before any removal). The other 43 are equal |
| 3 | The request differential (with no removal read, nothing changes) | | **read, not rerun**: the builder's kept output `sdkdiff2/compare.txt` (`96ff4eaf9` against `400d7c905`, written 06:17:04): the ten lines "EQUAL", "datomic.api calls that differ in total (base, head): {}" in both modes. It stands for the trial merge: the SDK and gateway sources are those of `400d7c905` (row 0) |
| 4 | The 13 live files and `removal-transaction.test.ts`, plain, a fresh stack of the trial merge's image on my private slot (question 4) | | **exit 0: "Test Files 14 passed (14)", "Tests 58 passed (58)"**, none skipped, none failed (10:04 to 10:05, Vitest's duration 193.5 s). Per file: adapter 11, cache-budget 1, clock-order 1, commit-fast 3, head-version 1, journal-fast 9, layout-unsupported 1, position-regularity 2, predecessor 13, read-pins 4, removal-transaction 5, route-equivalence 1, strict-order 4, w0-page 2. The container's `memory.peak` was 2,078,056,448 bytes (1.94 GiB of 3.5) | |
| 4 | The same, `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` | | **exit 0: "Test Files 14 passed (14)", "Tests 58 passed (58)"**, none skipped, none failed (10:05 to 10:08, 196.4 s), the same count in each file. `memory.peak` 2,099,994,624 bytes (1.96 GiB); `max`, `oom` and `oom_kill` 0 | |

## 2. Findings

None of these is in the product change, and none blocks the merge.

| # | Severity | Finding | File and line | Reproduction | Smallest change I would accept |
| --- | --- | --- | --- | --- | --- |
| A1 | Low (the builder's check reads less than its page says) | **The routes run's three "before the removal" reads read the head.** The run pins them with `recordedPosition`, which the public basis drops: core's `resolveTemporalBasis` keeps `recordedAt` and `validAt` only. So `entity(S1, before removal)` and `reach(S1, before removal)` answer as at the head, including the name saved after the removal (the builder's `runs5`: `entity(S1)` and `entity(S1, before removal)` are both 4 rows). The third, `queryAll(note, before removal)`, is refused before any basis matters | `act12/routes.ts` line 78 (used at 119, 122, 142); `packages/core/src/Temporal.ts` lines 11-14 and 51-54 | My driver's first run on the base pinned the same way: `entity(S1, before R1)` returned the second name and the note saved after the removal. Pinned with `recordedAt` (save 2's instant), it returns the document ref, the first name and the removed note as its marker, and nothing saved later, on both heads | Pin with `recordedAt` (a save's `instant`) in `routes.ts`, or drop "at a basis before the removal" from the page's claim. My driver covers it either way (section 3, question 4) |
| A2 | Low (the page's gate) | **Core's two test configs were not type-checked.** The page's gate row says "core (and its runtime and entity test configs)". Core's `typecheck` script is `tsc --noEmit && tsc --noEmit -p test/runtime/tsconfig.json && tsc --noEmit -p test/entity/tsconfig.json`; the first exits 2, so the other two never run. Run on their own, they have 3 errors each, the same lines on both heads | `packages/core/package.json` line 98; the builder's `suites-base2/status` and `suites-head2/status` ("core typecheck exit 2 6 TS errors") | `tsc --noEmit -p test/runtime/tsconfig.json` and `-p test/entity/tsconfig.json` in `packages/core`, each head: exit 2, 3 errors, the same lines (my `tsc-core-runtime-*.out`, `tsc-core-entity-*.out`) | Report each config's own count in the gate, as row 1 does. Nothing new comes from this branch |
| A3 | Low (for the derived copies line and the test repairs; not this fix) | **The removed value's marker meets one more refusal on a read path, in core's entity codec.** `decodeStoredValue` refuses any stored value whose type is not the attribute's storage, so a removed value (type `erased`) ends a typed entity read with `EntityShapeError`. That is the same kind of fault as this branch's: a read over a removed row fails instead of answering. No SDK route in the repository calls it today (`encodeEntity` has no caller, and the entity repository's reads are stubs), and the builder's type error 3 (line 208) is the compiler saying the same | `packages/core/src/entity/EntityCodec.ts` line 161 (`decodeStoredValue`), line 208 | Read in the code, not run | When the entity layer gets a read route, say what a removed attribute reads as (absent, or the marker) and test it over a removal |
| A4 | Information (the task file) | **`removal-transaction.test.ts` is not a live file.** It reads no `DATOMIC_INTEGRATION`; it serves its own small HTTP gateway and passes with no stack (row 1) | `packages/datomic/test/removal-transaction.test.ts` line 93 | Row 1, and row 4 runs it beside the live files | None |
| A5 | Information (question 1's rule: new accepted input that reaches the gateway) | **Two inputs now accept a removal's ID and send it to the gateway, as a read.** The host protocol's `Transaction { transactionId }` and the CLI's `journal transaction <transaction-id>` check the brand, so they now accept `_tx/erase-<UUID>`. Both call `Triples.transaction`, which asks the gateway for the rows of that journal entity. The answer is the removal's record (actor `privacy-erasure`, `erase` changes, no value), or null for an ID no removal wrote | `packages/host/src/Protocol.ts` lines 58 and 153; `packages/cli/src/program.ts` line 425 | Through the Triples route they call: `transaction(R1)` and `transaction(a forged removal ID)` (null), in all 8 runs. The host and the CLI themselves were not run | None: a read by ID of what the journal holds is what these inputs are for |

## 3. The questions

### Question 1: is the brand change right, and no wider than needed?

- **What `TransactionId` accepts now that it refused before:** exactly `_tx/erase-` followed by a lowercase
  8-4-4-4-12 hex UUID. Any hex digits are accepted, not only valid UUID versions. Nothing else changed: upper-case hex,
  a row ID under the removal (`.../row/0`), `_tx/erase-<ULID>` and a lowercase ULID stay refused (the new unit test,
  and the pattern at `Branded.ts` lines 55-60).
- **Can a client now pass such a string into the store where it was refused before?** Only as a read by ID (A5).
  - **A save:** no. No save input carries a `TransactionId`: `TransactRequest`, `TransactOp`, the save's `meta` and
    both preconditions (`TripleLive`, `EntityState`) hold triple IDs, entity IDs and strings (`Triple.ts` lines
    111-160).
  - **A query argument:** no change. Datalog arguments are not branded.
  - **A cursor:** no change. The transaction feed's and the entity journal's cursors are positions; the entity page
    cursor is an encoded string the brand never checked.
  - **An `asOf`:** no change. A basis is an instant or a position, never a transaction ID.
  - **A transaction lookup:** `Triples.transaction(txId)` never checked its argument at run time (the brand is a type
    there), before or after. The host and the CLI do check it, and now accept a removal's ID (A5).
- **Another brand or schema on the read path with the same fault?** None that a removal reaches today.
  - **Row IDs:** core casts a row's `id` (`TriplesLive.ts` line 88), so the removal's row IDs (`<txId>/row/<n>`) need
    no brand.
  - **An `erase` change's `tripleId`:** branded (`transactionMetadata.ts` line 97), but it is the removed assertion's
    own ULID ID.
  - **Entity IDs:** non-empty strings only.
  - **Positions and instants of a removed row:** unchanged by the gateway (`privacy.clj` `masked`); my driver checks
    each removed row's own transaction at `get`.
  - **Erased markers:** read by `decodeReadValueColumns` without a brand.
  - **The one refusal left:** core's entity codec (A3), outside every route today.
- **Wider than needed?** No.
  - The one widening is the removal form, which every read field that carries a transaction must accept.
  - `isRemovalTransactionId` tells the two forms apart where it matters.
  - The SDK still makes only the ULID form (`utils/id.ts` line 20, `TriplesLive.ts` line 275, the ordered save
    identities).

### Question 2: the 35 routes

**Is it every read route the SDK has?** No. These are missing from `routes.ts`:

| What is missing | Covered by my driver? | Expected over a removal |
| --- | --- | --- |
| `Triples.queryPage`, `explain`, `explainPage` | `queryPage` (refused on the lean layout as before any removal) and `explain` (answers, no gateway call) yes; `explainPage` no | Not exposed: `explainPage` makes no gateway call |
| `timedReplicaSource` | yes, feed and page | Its feed decodes journal rows through the same decoder (`TimedSource.ts` line 48) |
| The `Replica` class itself (bootstrap and follow) | yes, a replica bootstrapped before the removals and followed across both | |
| `RecentReads` and `pullAt` | no | Fed by a `Replica` |
| `DatomicClient.historyPage` and `basis` | yes | |
| `reachEntities`, `readDemandWorld`, `readHistoricalWorlds`, `readBatch` (call reads) | no | They decode entity rows through `reach.ts` `decodeEntity`, which the fix covers; they meet a removal's journal entity only if asked for it by ID |
| The question routes: `listIds`/`listIdsPage`, `sweep*`, `ask*`, `find` | no | Each needs an option or an index (`TX2_ID_LISTS`, `TX2_SWEEP`, a declared cross index), off in every run here; whether a sweep's `project` of a removed attribute returns the value is a question for those lines |

**Does each answering route return what it should?** My driver checks the contents, not only that a route answered.
In all 8 runs:

- **Removed rows.** Every removed row any answer holds reads as its removal's marker, naming that removal's
  transaction. This includes reads pinned before the removal, the replica pages, the client's raw rows and history
  page, and a replica that held the values in clear before the removals and followed the feed across them.
- **What each read holds.** Each read holds the rows it should:
  - at the head, the note saved after the removal reads in clear;
  - pinned before the removal, nothing saved later appears.
- **The removals' records.**
  - `transaction` and `transactionByCommand` of each removal give its record: position, actor `privacy-erasure`,
    command ID, one `erase` change per removed row (the right row and subject IDs, `erasureSeq` equal to the
    receipt's `seq`), no `value`.
  - The feed, the feed walked one transaction at a time, and each subject's journal (also paged one at a time) hold
    the removals in position order.
  - The entity page of `_Transaction` (two at a time) holds all six transactions.
  - The frontier lists the three removed rows at `seq` 2.
- **Unchanged reads.** `currentPosition` and the other unchanged reads answer as on the base (43 routes equal).
- **No removed value in clear.** No answer held a removed value in clear.

**The 3 typed refusals.** `queryAll(note)`, `query(note)` and the third Datalog read are refused on the lean layout:

- **Is refusing right?** Yes, and it is not this fix's business: the same answer comes before any removal, on both
  heads (my driver's `datalog-before-any-removal` line).
- **Can a client act on the type?** Yes: `ReadError` with `code` `LayoutUnsupported`, built by
  `readErrors.ts` lines 31-32 as `DatomicLayoutUnsupported`, which the package exports.
- **One caveat (A1):** the builder's third refusal, "at a basis before the removal", never had a working basis.

**The ten routes that moved**, by the builder's names:

1. `history` of the removal's journal entity;
2. `transaction(removal)`;
3. `transactionByCommand(removal)`;
4. `transactions` after 0;
5. `transactions` across the removal;
6. `transactionsForEntity(S1)`;
7. `transactionsForEntity(D1)`;
8. `entityPage(_Transaction)`;
9. the replica source's feed;
10. the inline replica source's feed.

My driver finds the same set moving, plus four the builder did not run: the timed source's feed, a following
`Replica`, the save that reuses a removal's command ID, and my two checks below.

**Two of them checked against the gateway's own answer, field by field, in all 8 runs:**

- **`transaction(R1)` against the gateway's 8 journal rows of R1** (`client.rows` of the entity `R1.txId`): position,
  instant, actor and command ID are equal, and each change (op, subject, attribute, row ID, `erasureSeq`) is equal.
  The changed entities are S1 and D1.
- **`transactions(after 0)` against the gateway's journal page** (`journalPage` after 0): the same 6
  `txId@position` in the same order.

### Question 3: no removal, nothing changes

- **The request differential:** read from its kept output, not rerun (row 3).
- **Suites and type checks:** as the page states them, except A2. Core has the same 6 errors on the base and the
  trial merge, at the same lines: `Derivation.ts` (220,46), `Overlay.ts` (93,3), `EntityCodec.ts` (208,66),
  `Pagination.ts` (183,3), `canonical.ts` (112,43), `writeEventUtils.ts` (141,13).
- **My base-against-merge comparison:** every read that does not meet a removal's transaction answers the same on
  both heads (43 routes).

### Question 4: the live files, and my own cases

**The live files** (rows 4) ran on a stack of the trial merge:
- **The image:** `sha256:b4886d80e1fd…` (receipt tag `tx2-dxthin-jre21:3ba9854c622cfaaf`), built from `ad317628e`
  under the build label `DX-THIN1` (the coordinator's instruction of 09:56; `engine.mjs` line 151 admits no other
  label of mine), and started by its receipt.
- **The slot:** my own private slot `dxact12r` (`slots-own.json`: the one branch's slot file plus that slot), with
  3.5 GiB, the dev slot's raised class-memory caps (transactor 512 MiB, gateway 768 MiB) and CPUs 3 and 4.
- **Each mode** ran on a fresh stack, with the files one at a time.

Both modes: exit 0, "Test Files 14 passed (14)", "Tests 58 passed (58)", none skipped, the same count in each file (row 4). That is the builder's 53 in the 13 files ("Tests 53 passed (53)", the page's row) plus the new file's 5. The stack's two JVMs ran with `-XX:MaxMetaspaceSize=512m` and `768m` (read inside the container), image `b4886d80e1fd`, 3,758,096,384 bytes, CPUs 3 and 4. The step waited outside the heavy token until the pool had room (10:01:46: 6.19 GiB free), as the coordinator asked at 09:58.

**My own cases** (`act12/review1-routes.ts`, run by `act12/review1-run.sh`):
- **The gateway:** the checkout's gateway on an in-memory Datomic, from the pinned runtime image `21a67288007d` with
  the merge's gateway source mounted, in a 2 GiB container; every `TX2_` variable empty on the client.
- **The database:** one lean database, `:person/note` protected (plain).
- **The cases the builder did not write:**
  1. **Both writers:** the general writer (no switch), and the per-subject writer (`TX2_SUBJECT_SAVE=1` and
     `TX2_SUBJECT_WIDE=1` on the gateway; its function installed, row 2).
  2. **A second removal of another subject:** R1 removes S1's and D1's notes; R2 removes S2's note.
  3. **Saves to the same subject after the removal:** S1's name again, and a new protected note on S1 after R1.
     That note must read in clear: it was never removed.
  4. **Pinned bases:** one before R1 (`recordedAt` save 2's instant), one between R1 and the saves after it
     (`recordedAt` R1's `erasedAt`); the replica pages at a position before R1.
  5. **The change feed:**
     - the store's feed in one page and walked one transaction at a time;
     - each subject's journal, in one page and paged one at a time;
     - all three replica sources' feeds;
     - a `Replica` bootstrapped before R1, which held S1's note in clear then (as it should), followed across both
       removals. After following, every removed row reads as its marker and the later note reads in clear.
  6. **A save that reuses R1's command ID:** `CommandAlreadyCommittedError` naming R1's transaction
     (`isRemovalTransactionId` true), and the store did not move.
  7. **A forged removal ID:** `transaction` answers null.
- **The two removal rules and both client modes** (plain and save-wire).
- **The result:** 8 runs, all `ACT12R_VERDICT PASS`, exit 0; equal to each other route by route (row 2).
- **Nothing threw, nothing returned a removed value, nothing differed between the two rules.**

### Question 5: the verdict and the standing gate

**Fit to merge onto the one branch as it is.** Nothing in the product change needs to change. Before the page is used as the standing gate, I would like two corrections:
- A1: pin the routes run's "before" reads with `recordedAt`, or drop the claim;
- A2: report core's two test configs on their own.

**The standing gate**, on the merged head, every option off, each with its pass mark:

| # | Command (from the repository root unless a directory is named) | Pass mark |
| --- | --- | --- |
| 1 | `packages/core`: `../../node_modules/.bin/vitest --run` | exit 0, "Tests 865 passed (865)" |
| 2 | `packages/datomic`: `../../node_modules/.bin/vitest run` | exit 0, "Tests 514 passed \| 55 skipped (569)"; the 55 skipped are the live files' tests, which gate 4 runs |
| 3 | `packages/core`: `tsc --noEmit`, then `tsc --noEmit -p test/runtime/tsconfig.json`, then `tsc --noEmit -p test/entity/tsconfig.json`, each on its own; `tsc --noEmit` in `packages/datomic`, `packages/cli`, `packages/host` | core exit 2 with exactly the 6 errors of section 3 (question 3), the runtime config exit 2 with 3 errors and the entity config exit 2 with 3 errors, the same lines as on `756bea034`; the other three exit 0 |
| 4 | The 13 live files and `removal-transaction.test.ts` (the list in `live.sh`), in `packages/datomic`: `vitest run --no-file-parallelism <files>` with `DATOMIC_INTEGRATION=1`, `DATOMIC_GATEWAY_URL` and `DATOMIC_URL` set to a fresh stack of the merged head's image with the raised class-memory caps; again with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` on another fresh stack | exit 0 in each mode, "Test Files 14 passed (14)" and "Tests 58 passed (58)", no skipped test |
| 5 | `bash lab/experiments/EXP-DX1/act12/review1-run.sh <new absolute dir> <rule> <writer>` for `wide` and `account` x `general` and `subject`, under one heavy token each (`DOCKER_HOST` set to the lab VM's socket) | exit 0; each run prints `ACT12R_VERDICT PASS` twice (plain and save-wire) and "routes=64 answered=61 unsupported=3 failed=[] clear=0 problems=[]" |
| 6 | `python3 -I lab/experiments/EXP-DX1/act12/review1-compare.py <label>=<dir>/<mode>/review1-norm.json ...` over gate 5's eight runs | exit 0, "REVIEW1_COMPARE EQUAL (64 routes, 8 runs, 0 differ)" |
| 7 | The builder's `act12/run.sh <dir> wide` and `account` | exit 0, `ACT12_VERDICT PASS` (32/35, 3 unsupported), as its kept `runs5` shows. I did not rerun it: gate 5 covers its routes, and its three "before" reads read the head (A1) |

**What the merge must rerun:** gates 1 to 6 on the merged head (gate 4 in both modes). The builder's request
differential needs a rerun only if the SDK or gateway source on the one branch has moved since `400d7c905` (today only
`feed_test.clj`, a test namespace, differs).

## 4. What I did not check

- **The request differential.** I read its kept output and did not rerun it (row 3).
- **The builder's `routes.ts` run.** Not rerun; I read its kept `runs5`.
- **The host protocol and the CLI.** Not run; their `Transaction` lookups were read in the code (A5).
- **Read routes my driver does not cover** (question 2): `explainPage`, `RecentReads`/`pullAt`, `reachEntities`,
  `readDemandWorld`, `readHistoricalWorlds`, `readBatch`, and the option-gated question routes (ID lists, sweeps,
  `ask`, `find`).
- **Removals with protection sealed.** Every run here declared the note plain (unsealed).
- **Reads under options.** Every option was off apart from the writer switch in the `subject` runs.
- **Which writer took each save.** The `subject` runs had the switch on and the per-subject function installed;
  that each save took that path rather than falling back to the general writer is not shown.
- **The other five files that read `DATOMIC_INTEGRATION`** (`concurrent-commits`, `history-grouping`,
  `layout-differential`, `reach`, `record-time-peer`). Not run; they take about an hour per mode on the Mac, and the
  task names the 13.
- **Timings.** Every time here is diagnostic.
- **Linux.** No Linux server was used.

## 5. Cleanup

From `docker ps -a`, `docker volume ls` and `docker images` on the lab VM at 10:09 EST, and `lab/locks/`:

- **Containers:** no container, volume or lock directory with `dxact12r` in its name is left.
  - Each in-memory gateway container (`tx2-dxact12r-<pid>-<rule>-<writer>`) was removed by its run script's exit trap, with the throwaway removal keys deleted and only their listing kept.
  - The private stack went down through `engine.mjs down --remove-volume` ("down exit 0").
- **Image:** my image `b4886d80e1fd` (`tx2-dxthin-jre21:3ba9854c622cfaaf`) was removed by ID, after `--filter ancestor=` showed no user. `dea9c2c5561e` (`tx2-dxact8-jre21:...`) is another agent's and was left.
- **Worktrees:** my run worktree (`dx-act12r-run`) and its unpushed trial-merge branch `local/dx-act12r-merge` (`ad317628e`) are deleted. My two worktrees of the last review were deleted at 09:23.
- **Kept:** this branch's worktree and my evidence folder (outside the repository).
- **Untouched:** every other agent's containers, volumes, images and locks.
