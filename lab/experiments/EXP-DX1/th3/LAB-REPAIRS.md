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

## 2. Save stack verifier

The historical group-commit runs reported 725 and 876 `receiptDiffers` in `rt2/REVIEW-2.md` at `origin/exp/DX-RT1R-row-text-review`. The old loop assigns the first position and transaction ID to every command. The log's three lists have independent orderings. The repaired driver uses a single unambiguous coordinate when the commit has exactly one command, one position and one ID. Otherwise it reads the durable receipt by command ID and checks the command, logical position, transaction ID and native `t` against the physical log entry. It rejects duplicate stored commands. The result file now preserves both the SDK replies and the stored receipt index.

| Check | Before | After |
| --- | --- | --- |
| Clean two-member fixture with command order different from position order | 1 `receiptDiffers` | 0 `receiptDiffers` |
| Copied result with the second member's position changed to the first member's | — | 1 `receiptDiffers` |
| Copied result with the second member's transaction ID changed to the first member's | — | 1 `receiptDiffers` |
| Command claim from a different physical `t` | — | Refused |

The normal stack wrapper accepts `TX2_GROUP_COMMIT=1` and `S6_FAULTS=0 S6_DROP=0` for a clean group run. With grouping requested, the driver requires a logged physical commit with multiple commands and positions and reports `groupedPhysicalCommits` with `receiptDiffers`. The fixture exercised the live driver's comparison functions. A clean PostgreSQL run on the repaired tree remains unverified.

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
| `s6/stack.sh`, `s6/stack-run.sh`, `s6/sdk-stack.ts` | Yes | |
| `s6/image.sh` (image build only) | Yes | |
| `rt1/stack.sh`, `rt1/stack-run.sh` | Yes | |

## Verdict audit and evidence

- Suite receipt assertions use exact maps, with the independently supplied logical ID. The fixtures use fresh test scopes and compare the operation or claim fetched in that scope against the frame and ACK sent in the same test.
- `DX-S6_VERIFY` and the driver's exit compare the current SDK reply bytes against a log and receipt fetched on the same stack and database after the saves. The claim is tied to the physical `t` and the logical coordinates of its commit. The wrapper records the image ID, image source label, checkout head and dirty state. `results.json` captures the two sides of the comparison.

No contract pins moved. No new product defect was demonstrated. The protected `int5/compare-idents.py` and `era3/` paths were left untouched. Bash syntax, Node syntax and the offline checks ran. No live suite result is claimed.

Evidence is in the lab's private `evidence/DX-TH3/`. The [checksum manifest](SHA256SUMS) covers the final fixture logs, scripts and copied stack results. Historical suite logs are in `evidence/DX-RT1c/`. 

Cleanup listing for `tx2-dxth3`: 0 matching containers, running or stopped. No image or volume was created.
