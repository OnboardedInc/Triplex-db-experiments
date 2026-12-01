# TH3 review 1: lab repairs, round three

Reviewer's branch `exp/DX-TH3R-lab-repairs-review`, from the pin. Under review: `origin/exp/DX-TH3-lab-repairs` at
`cb6806a8a` (pinned; read from the remote at 02:41 EST on 2026-12-01), one commit on the row-text head `b022fcd96`
(the one branch `53f131393` plus the row-text fix), page [`th3/LAB-REPAIRS.md`](LAB-REPAIRS.md). Lab and test files
only: nothing under `packages` or `demo`. Started 02:45 EST, written 03:25 EST and closed 03:46 EST on 2026-12-01. Every figure is
toy-size and diagnostic; Mac correctness only; one heavy slot of this review at a time, each container started only
with no merge step (`DX-INT`) waiting for a slot and no merge scorecard step running (`th3r/guard.sh`). The builder ran
nothing live; every number below is from my own runs.

## Verdict

| Item | Verdict |
| --- | --- |
| 1. Four stale suites | **Fit.** |
| 2. The stack verifier under group commit | **Fit with named changes** (TH3R-8, TH3R-2, TH3R-3). The verifier is right; the page's way to run it under group commit hardly groups anything. |
| 3. The plant proof's last gap (R8-4) | **Fit as a change; not to be merged from here.** Re-base the six changed files as one commit on `exp/DX-RD8-pinned-read-default-off` and drop all thirteen copies from this branch (TH3R-4). |
| The page's gate table | **Right** in every row I checked (14 of its 17 rows, both kinds). |

- **Item 1.** Every one of the 106 and 108 failures is the added `txId` and nothing else, on the base and on the one
  branch. With the repair: 0 failures of 754 assertions every option off and 0 of 866 with the scorecard's options
  (and 0 of 754 with `TX2_GROUP_COMMIT=1`); the assertion counts are unchanged, nothing loosened; the expected `txId`
  is taken from the frame each test sent, not from the reply. The field came with `959634af4` (S6, 2026-11-24).
  Under group commit the suites check only the first member of a group; a test of mine checks both members
  (TH3R-1, Low).
- **Item 2.** On real stacks the repaired verifier reports 0 `receiptDiffers` with group commit switched on, clean and
  under faults, and with it off (12,000 saves: the same zeros as yesterday's runs); a planted wrong position and a planted
  wrong `txId`, on the reply side and on the stored side, are each reported (80 of 80 plants per run). But the page's
  recipe (`TX2_GROUP_COMMIT=1` on the default `server` setting) made 1 grouped commit in 3,000 saves clean and 0 under
  faults, where the new coverage check then fails the run (TH3R-8). The defaults equal the old behaviour; the new
  switches act through the caller's environment and nothing records them (TH3R-2). With the `general` setting, where
  every save goes through the group writer, the verifier did meet real grouping: 152 grouped commits clean and 473
  under faults, 0 `receiptDiffers` in both. The third run was stopped at the coordinator's change of plan (03:38 EST):
  the rework of TH3R-8 overtakes it.
- **Item 3.** The proof now binds each run to the database it wrote: exactly one gate audit of that database, with
  the same transaction count and rule list. The builder's offline cases rerun the same here. A live run of the repaired proof on a scratch re-base was written but not run: overtaken by the
  rework (the six files land on the read-options branches). Copying these
  files here gives five add/add conflicts with `2a1441fa1`; the coordinator's expectation is right (TH3R-4).

## Findings

| ID | Severity | Item | Finding | Named change |
| --- | --- | --- | --- | --- |
| TH3R-1 | Low | 1 | Under group commit the suites check the added `txId` for the group's first member only (the edit in `replacement-resends` and in the grouped mode of `exact-resend-queued-before-commit`); the peer's receipt is never compared, and `TX2_GROUP_COMMIT=1` changes nothing in these suites (every test sets `group/enabled` itself). | Optional: carry `th3r/group_receipts.clj`'s test (both members, 10 assertions, passes on the pin and the base) into `wfix1/regression.clj`. |
| TH3R-8 | Medium | 2 | The page's way to run the verifier under group commit (`TX2_GROUP_COMMIT=1` on `s6/stack.sh`, whose default setting is `server`) hardly groups anything: per-subject saves commit outside the group writer (`storage.clj`, `d/transact-async` of the subject plan), so only the saves the per-subject writer does not take go through it. With it: 1 grouped commit in 3,000 saves clean (the clean run checks the claim route once), 0 under faults (3 faults, 95 requests and 84 replies dropped), where `groupCoverageOk` then fails the run. With the `general` setting the same verifier met 152 grouped commits clean and 473 under 5 faults, 0 `receiptDiffers` in both. | Run the group check with the `general` setting (`TX2_GROUP_COMMIT=1 bash s6/stack.sh OUT general`), as the RT2 review's group runs did (every option off, group commit on), and raise `groupCoverageOk`'s floor from one grouped commit to a share of the stored commits. |
| TH3R-2 | Low | 2 | `s6/stack.sh` now reads `TX2_GROUP_COMMIT` and `S6_FAULTS` from the caller's environment; neither reaches the verdict line. A run started with `S6_FAULTS=0` left in its environment passes the faulted gate with 0 faults; one started with `TX2_GROUP_COMMIT=1` runs group commit without saying so. Defaults equal the old behaviour. | Print the effective `TX2_GROUP_COMMIT`, `S6_FAULTS` and `S6_DROP` in `DX-S6_STACK_DONE` (or `DX-S6_VERIFY`), and fail a run whose faults were not switched off explicitly when it records 0 faults. |
| TH3R-3 | Low | 2 | Within one grouped commit the verifier accepts each member's claim when its position and `txId` are among the commit's, so it does not check that the members' claimed positions (and IDs) are distinct; and a member mapping that is wrong the same way in the claim store and in the reply is not visible to it. In my runs no stored position or ID names two commands (`th3r/plants.mts`), so this is a gap in the check, not a fault seen. | Assert in `indexStoredCommit` that a commit's members claim distinct positions and distinct IDs. Optional: tie each reply's position to the log's `changes` at that position (their `entity` against the result's `owners`), which does not go through the claim store. |
| TH3R-4 | Medium (merge procedure) | 3 | The thirteen `rd6/`, `rd7/`, `rd8/` files do not exist on the one branch; they are copies of `2a1441fa1`'s (seven identical, five changed, one new). Merged from here they give five add/add conflicts when `exp/DX-RD8-pinned-read-default-off` merges, and the rd8 driver cannot run here (its launcher `rd8/mixed-run.sh` is not copied). | Drop all thirteen from this branch; land the six changed or new files as one commit on `2a1441fa1`. The same six files apply unchanged to `214a417bb` (RD7), whose copies of the four shared files equal RD8's. |
| TH3R-5 | Low | 3 | `rd8/fleet-verdict.mjs` passes a fleet with a single answered comparison (`compared > refused`). | Require a floor, for example answered comparisons at least half of `compared`, or at least one per reader and route. |
| TH3R-6 | Note | 3 | `rd6/fleet.clj` now counts identical refusals in `unavailable` too; `unavailable` figures on earlier pages counted only differing refusals and are not comparable with new ones. | Say so where the fleet's figures are compared. |
| TH3R-7 | Note | all | The pinned commit's author and committer are the Mac's own Git identity (a personal name and a host name), not the lab identity the public repository uses. | Recommit with the lab identity before it merges, if the coordinator holds to that rule for merged commits. |

## 1. Four stale suites

Runner: `th3r/suites-run.sh`, the four suites (`subject-conflicts`, `subject-gate`, `wfix1-regression`,
`wfix1-policy`) in one JVM per arm, in one container from the lab runtime image by its ID, the tree's gateway sources
and lab files mounted read-only (as `DX-RT1c` ran them). A `clojure.test/report` hook prints one `TH3R_FAIL` line per
failed `is`, with its place and `clojure.data/diff` of the two compared values; `th3r/group-fails.py` groups them.

| Tree | Every option off | Scorecard options | `TX2_GROUP_COMMIT=1` |
| --- | --- | --- | --- |
| Base `b022fcd96` | 106 of 754 fail | 108 of 866 fail | 106 of 754 fail |
| One branch `53f131393` | 106 of 754 fail | 108 of 866 fail | — |
| Pin `cb6806a8a` | **0 of 754** | **0 of 866** | **0 of 754** |

13 tests per arm on every tree; 0 errors anywhere.

**Every failure is the added field and nothing else.** In each of the 106 and 108 (base, one branch, and the base
with group commit) the expected side has nothing the observed side lacks, and the observed side has exactly one key
more, `"txId"`:

| Test | Place (base; one branch) | Off | Scorecard | Observed `txId` |
| --- | --- | ---: | ---: | --- |
| `subject-gate/disjoint-people` | `subject_gate.clj:207`; `:206` | 96 | 96 | `_tx/replace-0` to `_tx/replace-95`, one each |
| `wfix1-regression/exact-resend-queued-before-commit`, exact receipt map | `regression.clj:75`; `:60` | 3 | 3 | `_tx/edit` (singleton, grouped, fallback) |
| the same test, original receipt equals the ACK | `regression.clj:130`; `:115` | 3 | 3 | `_tx/edit` |
| `subject-gate/one-field-replacement` | `regression.clj:75`; `:60` | 2 | 2 | `_tx/edit-a` |
| `wfix1-regression/replacement-resends` | `regression.clj:75`; `:60` | 2 | 2 | `_tx/edit` |
| `subject-gate/append-retirement-retains-logical-bytes` | `regression.clj:75`; `:60` | 0 | 2 | `_tx/edit-a` |

The builder's table matches mine row for row. The builder's own check (`check-baselines.py`, which parses the printed
maps, pops `txId`, requires it to be `_tx/` plus the map's `operationId` and the rest equal) passes on my five failing
logs as well: 534 failures, no exception.

**Nothing loosened.** The repaired assertions compare the same maps as before plus `"txId"`: `expect-receipt`'s exact
map adds `"txId" tx`, the ID its caller passes literally (`"_tx/edit"`); the two ACK comparisons add the `txId` of the
claim in the frame the test itself sent (`(get-in offer ["claims" 0 "txId"])`, `(get-in edit ["claims" 0 "txId"])`),
never a value read back. The total assertions per arm are the same on the base and the pin (754, 866), so none was
removed. The `"t"` value in `expect-receipt` was already taken from the stored receipt before this change.

**The expected `txId` is the save's own.** In `disjoint-people` the offers, the replies and the expected receipts are
paired by the same index and the receipt's `operationId` must also match, so a `txId` from another save fails.
`operation` reads `ledger/tx-id` of the operation's own journal entity (`storage.clj:905`). Under group commit, which
these suites use only in `replacement-resends` and the grouped and fallback modes of `exact-resend-queued-before-commit`,
the checked member is the group's first (the edit). My test `th3r/group_receipts.clj` commits two saves as one grouped
physical commit (`ready-batch`: a leader, then two queued members) and checks both:

| Member | Native `t` | Position | Operation receipt `txId` | Claim `txId`, claim receipt | Feed |
| --- | --- | --- | --- | --- | --- |
| edit | 1012 | 2 | `_tx/edit` | `_tx/edit`, equal to the operation receipt | `["_tx/edit" 2]` |
| peer | 1012 (the same commit) | 3 | `_tx/peer` | `_tx/peer`, equal to the operation receipt | `["_tx/peer" 3]` |

10 of 10 assertions pass on the pin and on the base (the product is the same). The replies (ACKs) carry no `txId`.

**Which commit added the field:** `959634af4` (2026-11-24, "S6: command and operation IDs scoped by the caller's
account ..., receipts name their transaction"), on the one branch; `storage/operation` gained
`:txId (ledger/tx-id db (d/entid db [:triplex.tx/operation-id id]))`. Two of these suites also run inside
`s1/suites.sh`, whose exit status does not carry their verdict (the page's table says so), so a run of it does not stop
on them.

## 2. The stack verifier under group commit

Image `tx2-dxth3r:cb6806a8a1f0` (`sha256:90b74cbe8a2f…`), built by `th3r/image.sh` from the pin (the pin's gateway
sources and codec spec by `git archive` over the lab runtime image, labelled with the pin); the driver bundled by the
pin's own `s6/stack.sh` from this checkout's `s6/` (equal to the pin's); two gateways, PostgreSQL, a real transactor.
Nothing in my environment set a `TX2_` or `S6_` variable beyond each lane's own (`TH3R_AMBIENT`).

| Run | Setting | Group commit | Faults (dropped requests / replies) | Saves stored | Grouped physical commits | `receiptDiffers` | Other violations; read-back | `faultOk`, `constraintsOk`, `replayOk`; exit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| group-clean (the page's recipe) | `server` | on | 0 (0 / 0) | 3,000 of 3,000 | **1** | 0 | 0; 537 subjects, 0 differences | true, true, true; 0 |
| group-faults (the page's recipe) | `server` | on | 3 (95 / 84) | 3,000 of 3,000 | **0** | 0 | 0; 540 subjects, 0 differences | **false** (`groupCoverageOk` false), true, true; 1 |
| off-faults (the standing run) | `server` | off | 12 (321 / 324) | 12,000 of 12,000 | 0 | 0 | 0; 1,890 subjects, 0 differences | true, true, true; 0 |
| general-group-clean | `general` | on | 0 (0 / 0) | 3,000 of 3,000 | **152** | 0 | 0; 540 subjects, 0 differences | true, true, true; 0 |
| general-group-faults | `general` | on | 5 (94 / 108) | 3,000 of 3,000 | **473** | 0 | 0; 538 subjects, 0 differences | true, true, true; 0 |
| general-off-faults | `general` | off | — | not run: stopped 8 s into its faulted phase at the coordinator's change of plan (overtaken by the rework) | | | | |

**The verifier's new path works where it runs.** Every stored command was indexed without an assertion failing (each claim's command, status,
`t`, position and ID against the log entry; no duplicate command), and every reply equalled its stored receipt. The
coverage check did what it is for: under faults no save was grouped and the run failed on `groupCoverageOk` alone
(`faultOk` false with every violation count 0) instead of passing on a check that never ran. With the `general` setting the claim route carried the grouped saves for real: 152 grouped
physical commits clean and 473 under 5 faults, every member's claim matching the log entry, every reply equal to its
stored receipt (the RT2 review's runs of this shape counted 725 and 876 false differences with the old loop).

**Plants on the real results.** `th3r/plants.mts` takes each run's `results.json` (the SDK replies and the stored
receipt index the verifier built) and, for 20 commands answered `ok` spread over the run, replaces the reply's position
with the next stored command's, then its `txId`, then makes the same two changes on the stored side instead. Each of
the four plants is reported as exactly that one command, in every run (80 of 80 in each of the five runs). The recomputed `receiptDiffers`
equals the verdict's, and no stored position or ID names two commands. The builder's fixture also reruns the same here
(`check-stack.mts`): a claim from another physical `t` refused, a duplicate stored command refused.

**With group commit off nothing changed in what it reports.** The standing run (`server` setting, 12,000 saves,
12 faults, 321 requests and 324 replies dropped): 12,000 stored at contiguous positions, 0 in each of the four
violation counts, 1,890 subjects read back with 0 differences, `faultOk`, `constraintsOk` and `replayOk` true, 0
grouped commits. RT1 review 2's plain stacks of yesterday (row-text images, the same size): 12,000 stored, 0 in each
violation count, 1,891 and 1,889 subjects with 0 differences, the same three verdicts.

**Can the new switches make the standing gate pass what it failed before?** Not with the defaults: unset,
`TX2_GROUP_COMMIT` leaves `stack.sh`'s setting line as it was (`TX2_GROUP_COMMIT=0`), `-e S6_FAULTS` passes nothing
into the container, the fault loop's `${S6_FAULTS:-1} != 0` holds, and `groupCoverageOk` is true, so `faultOk` is
the old expression. The verifier itself only adds checks (the claim's command, status, `t`, position and ID against
the log; no duplicate command), except that a commit with several commands is now compared with each one's claim
instead of the commit's first coordinate: that removes the false differences the RT2 review counted (725, 876), and
loses only the case where the claim and the reply are wrong in the same way (TH3R-3). The switches act through the
caller's environment, which nothing records (TH3R-2); with 0 faults the stack also prints a false
`DX-S6_FAULTS 1` line (an empty array through `printf | uniq -c`).

## 3. The plant proof's last gap (R8-4)

**By reading: right.** Each R3 run's own line (`DX-RD6R3_PLANT`, `DX-RD6R3_FOLD_GATE`) now carries `:database name`
and `:transactions` from the audit it ran in-process; the gate's per-database line (`DX-RD7_AUDIT_DB`, printed by
`audit/uri-main` in the same JVM after it) carries `:database n` from `d/get-database-names`, the same bare name, and
the same `audit` and `failures` functions. `audit-gate.sh` keeps those lines (`databaseAudits`) only when
`RD7_PLANT` starts with `r3-`, so no other caller of the gate sees a change. `r3-plants.sh` then requires exactly one
gate audit of the run's database, with the run's transaction count (a positive integer) and its rule list. That closes
R8-4 as the DX-RD6 confirmation found it at 02:24 (its `fool clean` deleted its database and made another; the gate
audited that one and the run passed). The rest of the change: `${R3_PLANTS-...}` (an explicitly empty selection is
no longer the full matrix), runner and gate exit codes required, every requested run reported, a plant can never be
reclassified `pass`, and any of `R3_DIR`, `R3_TARGETS`, `R3_PLANTS`, `R3_SRC` makes the final line
`DX-RD7_R3_DIAGNOSTIC`. `R3_SRC` is the runtime-image path (sources mounted over an image not built from the head),
so the standing proof needs an image built from the head; that is the right reading of "standing".

**The fleet change: right, with a low floor** (TH3R-5, TH3R-6). `compared` counts every reader comparison; now every
comparison where either side refused is counted in `unavailable`, so `compared - Σunavailable` is the number of
comparisons where both answered. `fleet-verdict.mjs` requires refusal counts present, `pass` true, 0 differences and
`compared > Σunavailable`; `sed` keeps every `DX-RD6_FLEET` result line, so a missing or duplicate result fails the
`JSON.parse`.

**Offline cases: rerun, same results.** The builder's `check-gates.py` and `check-stack.mts`, copied unchanged into my
evidence folder and run on this checkout: 13 R3 cases before and after, 6 fleet cases and the duplicate result, all as
the page's tables state (for example `wrong-database`: before exit 0, after exit 1 naming the missing audit;
`empty-selection`: before the full matrix, after a diagnostic fail with 0 runs).

**Live: not run, overtaken by the rework.** A lane that ran the repaired proof on the scratch re-base `10a86984d`
(the fifteen standard runs, then the four runs of the R8-4 fooling copy, `rd8/r1/fool-r3.py` from `b95aa7303` applied
to the repaired `r3.clj`) was written and queued behind the merge steps; the coordinator stopped it at 03:38 EST, since
the six files are now landing on the read-options branches. Its prediction, written before running, for whoever runs
it there: 15 of 15 pass with database and count bound; the fooling copy's
`d-old-value`, `fold-other` and `fold-self` fail as at 02:24, and its `clean` now fails too (no gate audit of the
run's own database).

**How it should land (TH3R-4).** None of the thirteen files exists on the one branch. Seven are byte-identical to
`2a1441fa1`'s (`rd6/attacks.clj`, `rd6/r3/clj-run.sh`, `rd6/r3/jvm.sh`, `rd7/audit.clj`, `rd7/clj-run.sh`,
`rd7/harness.clj`, `rd8/sweep.clj`); five differ (`rd6/fleet.clj`, `rd6/r3/r3.clj`, `rd7/audit-gate.sh`,
`rd7/r3-plants.sh`, `rd8/mixed-driver.sh`); one is new (`rd8/fleet-verdict.mjs`). Each of the five differs from
`2a1441fa1` only by this repair: every line it removes from `2a1441fa1`'s version is replaced by a check at least as
strict, and nothing else of `2a1441fa1` is lost. A trial merge of `cb6806a8a` with `2a1441fa1` (merge
base `53f131393`) stops on add/add conflicts in exactly those five. The six changed or new files taken whole onto
`2a1441fa1` make a clean commit (my scratch `10a86984d`, not pushed: 6 files, +108 −48); `git merge-tree` of that
commit with `cb6806a8a` has no conflict, because both sides then add the same bytes. So the conflicts come only from
the order: this branch carrying the files before the read-options branch does. The coordinator's expectation
is right: re-base this part as one commit on the read-options branch, and merge this branch without any `rd6/`,
`rd7/` or `rd8/` file. If RD7 (`214a417bb`) is kept as a line of its own, the same commit applies there (its four
shared files equal RD8's).

## 4. The page's table of gate scripts

Read for each row whether the script's exit status carries its verdict:

| Row | Page says | Read | Right? |
| --- | --- | --- | --- |
| `s1/suites.sh`, `s1/suites-run.sh` | No | `suites-run.sh` records each suite's code in `DX-S1_SUITE_EXIT` and ends with `DX-S1_SUITES_DONE` (exit 0); `suites.sh` exits with the container's status | Yes |
| `prep1/subject_gate.clj` (`-main`) | Yes | `(System/exit (if (zero? (+ fail error)) 0 1))` | Yes |
| loaded test namespaces | No | loading runs nothing; the caller's `run-tests` summary decides | Yes |
| `w1/serial/gate.sh` | Yes | `set -euo pipefail` | Yes |
| `w3/gate.sh`, `w3/container.sh` | No | the compare and suite codes go to `W3_COMPARE_EXIT`, `W3_SUITE_EXIT`; the container ends at `phase done` | Yes |
| `w3/gate.clj` (`compare!`), `w4/gate.clj` (`compare!`) | Yes | each ends in `System/exit` on its comparison | Yes |
| `s6/stack.sh`, `s6/stack-run.sh`, `s6/sdk-stack.ts` | Yes | `process.exit(faultOk && constraintsOk && replayOk ? 0 : 1)`; the scripts pass the status on | Yes |
| `rt1/stack.sh`, `rt1/stack-run.sh` | Yes | `exit "$status"` after `DX-RT1_STACK_EXIT` | Yes |
| `rd7/audit.clj` (`uri-main`) | Yes | `(System/exit (if (zero? failing) 0 1))`, and 1 with no database to audit | Yes |
| `rd7/clj-run.sh` | Yes | `exit "$status"` after `DX-RD7_CLJ_EXIT` | Yes |
| `rd7/r3-plants.sh` | Yes | `exit "${PIPESTATUS[0]}"` of the summary's `sys.exit` | Yes |
| `rd6/fleet.clj` | No | `(System/exit (if (zero? differences) 0 1))`: 0 with nothing compared | Yes |
| `rd8/mixed-driver.sh`, `rd8/fleet-verdict.mjs` | Yes | `status=1` on the verdict's failure | Yes |

Not read for their exit status: `w4/gate.sh` and `w4/container.sh`, `s6/image.sh`, `rd6/r3/clj-run.sh` and `jvm.sh`,
`rd7/audit-gate.sh` (beyond its `databaseAudits` change), `rd8/mixed-run.sh` (not on this branch), `rd8/sweep.clj`.

## 5. What I did not run

- The suites on PostgreSQL storage with a real transactor (`s1/suites.sh`); my runs use in-memory databases, as
  `DX-RT1c` did.
- The repaired `rd8/mixed-driver.sh` and `rd6/fleet.clj` on a live fleet: the launcher `rd8/mixed-run.sh` exists only
  on `2a1441fa1`, and the fleet phase needs the mixed stack. The fleet change is ruled on by reading and the builder's
  offline cases.
- The repaired R3 proof as a standing proof (`DX-RD7_R3_PLANTS`): that needs an image built from the read-options head;
  my live runs used the lab runtime image with the sources mounted, so their final lines are diagnostic.
- The `general`-setting stack with group commit off, and the live R3 proof on the re-based files: not run, overtaken by
  the rework (stopped at the coordinator's change of plan, 03:38 EST).
- Stacks larger than 12,000 saves, any server, and the scorecard. Nothing was measured; every time is diagnostic.

## Evidence and cleanup

- **This branch** adds only `th3r/` (the runners and checks named above) and this page; no file under review is
  changed. `th3r/guard.sh` holds the two waits; every lane checks them before each container and gives its slot back
  (exit 75) when one holds. From 03:11 EST the merge steps (`DX-INT12`) ran; the general-setting lane gave its slot
  back or withdrew from the queue each time one of them waited, and `retry-heavy.sh` started it again when none waited;
  it was stopped at 03:44 EST at the coordinator's change of plan.
- **Evidence** in the lab's private `evidence/DX-TH3R/` and `evidence/DX-TH3R-2026-12-01.tar.gz` (with
  `SHA256SUMS`): the suite logs per tree and arm, the grouped-members logs, the stack folders (logs and
  `results.json`), the plant outputs, the offline reruns, the R3 runs and the lane logs. The exported trees are left out
  (git archives of `b022fcd96`, `53f131393`, `cb6806a8a`).
- **Cleanup.** No container of this review is left (none labelled `dx-th3r` or `dx-s6=stack`; the stopped stack's
  container went with its run). The image `tx2-dxth3r:cb6806a8a1f0` (`sha256:90b74cbe8a2f…`) is removed by its ID; 0
  images under the prefix remain. The scratch worktree of the re-base is removed (its local commit was never pushed).
