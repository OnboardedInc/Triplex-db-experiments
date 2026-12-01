# DX-TH3 lab repairs

North star — P1 and P2 correctness. The pinned-read and save proofs must check the results they claim to check. [Scope](../../../SCOPE.md), [North star](../../../NORTH-STAR.md), [Targets](../../../TARGETS.md).

Branch `exp/DX-TH3-lab-repairs`, base `b022fcd96` (the row-text head: the one branch `53f131393` plus the row-text
fix). The first commit (`cb6806a8a`, by a Codex builder) was checked offline only; the independent review is
`th3/REVIEW-1.md` on `exp/DX-TH3R-lab-repairs-review` (`93cf92ec7`). The builder is gone; the later commits on this
branch (from 2026-12-01 03:30 EST) finish it as that review asks. The first commit carries the Mac's own Git identity
rather than the lab's (TH3R-7); fast-forward pushes only, so it stays as it is.

## 1. Four stale suites

`959634af4f1c084f2bf23c22b26efc397e2a3661` (S6 account-scoped command and operation IDs) added `txId` to committed operation receipts. The correct value is the logical transaction ID submitted in the command claim. For a grouped save it identifies that member's journal. The logical ID is distinct from the native `t`, which can be shared by multiple members.

The archived DX-RT1c logs contain 13 tests per profile on each tree. All 428 printed failures across the four logs had equal maps apart from the added field. Every added field equaled the fixture's submitted ID (`_tx/` plus its operation name). There were no other factors in these 428 comparisons and no test errors. The scorecard arm in these logs set `TX2_SUBJECT_SAVE=1`, `TX2_SUBJECT_ORDERED_IDS=1`, `TX2_SUBJECT_NUMERIC_OWNER=1`, `TX2_SUBJECT_PREFETCH=0`, `TX2_LEAN_NATIVE_QUERY=1`, and `TX2_LEAN_NATIVE_LOG=1`.

| Failing assertion at the base | Options off | Scorecard options |
| --- | ---: | ---: |
| Disjoint people, committed operation receipt equals the ACK (`prep1/subject_gate.clj:207`) | 96 | 96 |
| Exact resend, original operation receipt equals the ACK (`wfix1/regression.clj:130`) | 3 | 3 |
| Exact receipt map (`wfix1/regression.clj:75`), exact resend | 3 | 3 |
| Same exact map, one-field replacement | 2 | 2 |
| Same exact map, replacement resends | 2 | 2 |
| Same exact map, append retirement | 0 | 2 |
| **Failures / assertions on each tree** | **106 / 754** | **108 / 866** |

The exact receipt map now requires the supplied logical ID. Both ACK comparisons add the submitted claim's ID on the expected side and continue comparing the entire operation receipt except for the same `status` field excluded before. `subject-conflicts` and `wfix1-policy` had no failing assertions of their own. No assertions were removed or broadened. Rechecking the archived maps against the corrected expectation leaves 0 receipt mismatches in all four logs. Fresh suite totals remain unverified. The separate historical `erase1/parallel.clj` probe needed the removal setup supplied by its own server and was outside these four suites. [Row-text review evidence](../rt1/ROW-TEXT.md)

**Both members of a grouped commit (TH3R-1).** The repaired suites checked the added `txId` for a group's first member
only. The review's test (`th3r/group_receipts.clj`) is carried into `wfix1/regression.clj` as
`grouped-members-name-their-own-transaction`: two saves commit as one grouped physical commit, and each member's
operation receipt, command claim and claim receipt must name its own transaction ID and position (10 assertions).
Run on this branch (2026-12-01 03:53 EST, one container from the lab runtime image with this head's gateway sources,
3 GiB): the four suites pass with every option off and with `TX2_GROUP_COMMIT=1`, **14 tests, 764 assertions, 0
failures, 0 errors** in each (754 before, plus the new test's 10). Pass mark: the run's exit status (each arm's JVM
exits 1 on any failure or error) and the printed `TH3_SUITES` line per arm.

## 2. Save stack verifier

The historical group-commit runs reported 725 and 876 `receiptDiffers` in `rt2/REVIEW-2.md` at `origin/exp/DX-RT1R-row-text-review`. The old loop assigns the first position and transaction ID to every command. The log's three lists have independent orderings. The repaired driver uses a single unambiguous coordinate when the commit has exactly one command, one position and one ID. Otherwise it reads the durable receipt by command ID and checks the command, logical position, transaction ID and native `t` against the physical log entry. It rejects duplicate stored commands. The result file now preserves both the SDK replies and the stored receipt index.

| Check | Before | After |
| --- | --- | --- |
| Clean two-member fixture with command order different from position order | 1 `receiptDiffers` | 0 `receiptDiffers` |
| Copied result with the second member's position changed to the first member's | — | 1 `receiptDiffers` |
| Copied result with the second member's transaction ID changed to the first member's | — | 1 `receiptDiffers` |
| Command claim from a different physical `t` | — | Refused |

**How the group check runs now** (`s6/stack.sh`; TH3R-8, TH3R-2):

| Run | Command | What the wrapper enforces |
| --- | --- | --- |
| The standing gate (faulted, group commit off) | `bash s6/stack.sh OUT` (`server`) | faults and proxy drops on; a run that injects no fault fails (`DX-S6_STACK faults were on and none was injected`) |
| Group commit under faults | `TX2_GROUP_COMMIT=1 bash s6/stack.sh OUT general` | group commit only on the `general` setting, where every save goes through the group writer (`server` refused with exit 2: its per-subject saves commit outside the group writer, 1 grouped commit in 3,000 saves in the review's run) |
| The clean group check | `S6_CLEAN_GROUP_CHECK=1 TX2_GROUP_COMMIT=1 bash s6/stack.sh OUT general` | the one way to run without faults: the switch sets `S6_FAULTS=0 S6_DROP=0` itself and needs group commit on. `S6_FAULTS=0` or `S6_DROP=0` without it is refused (exit 2) |

- **Coverage floor.** With group commit on, at least **10%** of the stored commands must have committed in a grouped
  physical commit (`groupedShare >= 0.1`), or `groupCoverageOk` is false and the run fails. Set from the runs below:
  15% in the clean group check and 51% under faults; the review's `server`-setting run grouped 2 of 3,000 (0.07%).
  The floor is two thirds of the lowest real run and 140 times that server run.
- **What each run had** (TH3R-2): `DX-S6_VERIFY`, `DX-S6_DONE` and `DX-S6_STACK_DONE` carry the setting,
  `TX2_GROUP_COMMIT`, `S6_FAULTS`, `S6_DROP`, the clean switch and (the last) the number of faults injected. The
  false `DX-S6_FAULTS 1` line a run without faults printed is gone.
- **Distinct claims in a commit** (TH3R-3): `indexStoredCommit` refuses a grouped commit whose members claim the same
  position or the same transaction ID, naming the commit (`th3/stack-checks.mts`: distinct accepted, a shared position
  refused, a shared ID refused).

**Runs** (2026-12-01, 03:53 to 04:19 EST; image `sha256:31bae28fc208…` from `s6/image.sh` on `b098286a9`; the merge
of the one branch's `0a14aa4ca` afterwards changed none of the runs' inputs: no file under `packages/`, `s6/` stack
files, `s2/` or the suites; 3.5 GiB per stack container):

| Run | Setting, group commit, faults | Saves stored | Grouped commits (commands, share) | `receiptDiffers` | Other violations; read-back | Exit |
| --- | --- | --- | --- | --- | --- | --- |
| Standing gate | `server`, off, **15 faults** (363 requests / 389 replies dropped) | 12,000 of 12,000 at contiguous positions | 0 | **0** | 0 in each of the four counts; 1,887 subjects, 0 differences | 0 (`faultOk`, `constraintsOk`, `replayOk` true) |
| Clean group check | `general`, on, 0 faults (switch) | 3,000 of 3,000 | **165 (450, 15%)** | **0** | 0; 540 subjects, 0 differences | 0 |
| Group under faults | `general`, on, **5 faults** | 3,000 of 3,000 | **628 (1,544, 51%)** | **0** | 0; 541 subjects, 0 differences | 0 |
| Refusals (no container started) | `server` with group commit; `S6_FAULTS=0`; `S6_DROP=0`; the clean switch without group commit | — | — | — | — | 2 each, with the reason |

With group commit off nothing changed in what the verifier reports: the review's standing run had 12,000 saves, 12
faults and 0 in every violation count; this one 12,000 saves, 15 faults (the schedule is timed) and 0 in every count.

**Plants** (`th3/stack-plants.mts`, the review's `th3r/plants.mts`, on each run's `results.json`): for 20 commands
answered `ok`, the reply's position replaced by the next stored command's, then its `txId`, then the same two changes
on the stored side. **Every plant reported, exactly that command: 80 of 80 in each of the three runs**; the recomputed
`receiptDiffers` equals the verdict's; no stored position or ID names two commands.

Pass marks: `s6/stack.sh` carries its verdict in its exit status (the driver exits 1 unless `faultOk`,
`constraintsOk` and `replayOk`; the runner fails a faulted run with no fault); `th3/stack-plants.mts` and
`th3/stack-checks.mts` exit 1 on any failure and print one `TH3R_PLANTS` / `TH3_STACK_CHECKS` line.

## 3. Read-option audit and fleet: moved to the read-options branches

The first commit copied 13 files of the read-options line (`rd6/`, `rd7/`, `rd8/`) onto this branch and changed six
of them (R8-4: each plant run bound to the gate's audit of its own database; the fleet phase needing answered
comparisons). None of the 13 exists on the one branch, so merging them from here would give five add/add conflicts
when the read-options branch merges (TH3R-4). All 13 are removed from this branch. The six changed files landed whole
as one commit on `exp/DX-RD8-pinned-read-default-off`, and the four of them that exist there on
`exp/DX-RD7-pinned-read-hardening`; their pages (`rd8/DEFAULT-OFF.md`, `rd7/HARDENING.md`) have the runs.

## Gate exit status

Paths are relative to `lab/experiments/EXP-DX1/`. The read-options scripts (`rd6/`, `rd7/`, `rd8/`) are no longer on this branch; their rows are on `rd8/DEFAULT-OFF.md`. The wrapper rows describe the verdict after the requested arms have run. A startup failure can still exit nonzero before those arms run.

| Gate or driver | Exit status carries the verdict | Printed verdict when the exit does not carry it |
| --- | --- | --- |
| `s1/suites.sh`, `s1/suites-run.sh` | No | `DX-S1_SUITE_EXIT`, `DX-S1_SELFTEST_EXIT`; `DX-S1_SUITE` and `DX-S1_WIDE_GATE` report failure and error totals. Require a line for every requested arm. |
| `prep1/subject_gate.clj` (`-main`) | Yes | |
| `prep1/subject_conflicts.clj`, `wfix1/regression.clj`, `wfix1/policy_test.clj` (loaded test namespaces) | No | The invoking `clojure.test/run-tests` summary (`Ran … tests`, `… failures, … errors`) or the harness's per-arm summary. Loading the namespace runs no tests. |
| `w1/serial/gate.sh`, `w1/serial/gate.clj` | Yes | |
| `w3/gate.sh`, `w3/container.sh` | No | `W3_COMPARE_EXIT`, `W3_COMPARE`, `W3_SUITE_EXIT`, `W3_SUITE`, `W3_TESTS` for the configured arms. |
| `w3/gate.clj` (`compare!`) | Yes | |
| `w4/gate.sh`, `w4/container.sh` | No | `W4_COMPARE_EXIT`, `W4_COMPARE`, `W4_SUITE_EXIT`, `W4_SUITE`, `W4_TESTS` for the configured arms. |
| `w4/gate.clj` (`compare!`) | Yes | |
| `s6/stack.sh`, `s6/stack-run.sh`, `s6/sdk-stack.ts` | Yes | The verdict lines (`DX-S6_VERIFY`, `DX-S6_DONE`, `DX-S6_STACK_DONE`) also state the setting, group commit, faults and drops the run had |
| `th3/stack-plants.mts`, `th3/stack-checks.mts` | Yes | |
| `s6/image.sh` (image build only) | Yes | |
| `rt1/stack.sh`, `rt1/stack-run.sh` | Yes | |

## Verdict audit and evidence

- Suite receipt assertions use exact maps, with the independently supplied logical ID. The fixtures use fresh test scopes and compare the operation or claim fetched in that scope against the frame and ACK sent in the same test.
- `DX-S6_VERIFY` and the driver's exit compare the current SDK reply bytes against a log and receipt fetched on the same stack and database after the saves. The claim is tied to the physical `t` and the logical coordinates of its commit. The wrapper records the image ID, image source label, checkout head and dirty state. `results.json` captures the two sides of the comparison.

No product file changed on this branch (nothing under `packages/` or `demo/`). The first commit's offline checks are
as it recorded them; the live runs above are from 2026-12-01 03:53 to 04:19 EST.

Evidence: the lab's private `evidence/DX-TH3/` (the first commit's fixtures; the [checksum manifest](SHA256SUMS) covers
them) and `evidence/DX-TH3/finish/` (the suites, the stacks, the refusals, the plants, the lane log). Historical
suite logs are in `evidence/DX-RT1c/`.

Cleanup: the image built for these runs (`s6/image.sh`, `sha256:31bae28fc208…`) is removed by ID after the runs; no
container or volume of these runs is left.
