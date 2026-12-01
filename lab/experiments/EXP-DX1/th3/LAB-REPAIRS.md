# DX-TH3 lab repairs

North star — P1 and P2 correctness. The pinned-read and save proofs must check the results they claim to check. [Scope](../../../SCOPE.md), [North star](../../../NORTH-STAR.md), [Targets](../../../TARGETS.md).

Worktree base `b022fcd96b32daee104d25e4118206f349eb9be9`, with `53f131393` as its one-branch baseline. Fresh after checks used offline fixtures. The managed sandbox denied the required `ps -Ao pid,etime,command` preflight, so the heavy-token owner files alone could not establish that no merge step was waiting. No heavy token, engine reservation, container, or image build was started. Live after counts for the four Clojure suites, the clean group-commit PostgreSQL stack, and the Datomic plant and fleet runs remain open.

Publication status is uncommitted. `git add` could not create the worktree's Git `index.lock` under the managed sandbox. The changes are in the assigned worktree, and `origin` shows no `exp/DX-TH3-lab-repairs` head.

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

## 3. Read-option audit and fleet

Imported the R3 proof, audit runner and Clojure dependencies under `rd6/` and `rd7/`, plus the fleet driver and sweep under `rd8/`, from `2a1441fa1b8740809166b525eb3bf351d7604dfa`. The R8-4 reproduction and fleet finding are in the review addendum at `b95aa7303ea767b390b86871abe9cb27dfd3da3f`. The separate fleet launcher remains on the source branch. The R3 proof supplies its own `PRODUCTION_OUT` log to the audit gate. The base checkout lacks the production audit hook needed to launch the full standalone writers' gate without `PRODUCTION_OUT`.

Each R3 fixture result now carries its database and its own audit's positive transaction count. The proof requires exactly one matching `DX-RD7_AUDIT_DB` record as read by the audit gate, with the same count and rule list. It checks the runner and gate exits and requires a result for every requested run. It emits `DX-RD7_R3_DIAGNOSTIC` for any explicit `R3_DIR`, `R3_TARGETS`, `R3_PLANTS`, or `R3_SRC`, records their values, and names missing clean controls. An attempt to reclassify a plant as `pass` fails even in diagnostic mode.

| R3 case | Before, scripts at `2a1441fa1` | After, same fixture inputs |
| --- | --- | --- |
| Valid matrix | 15/15, exit 0 | 15/15, exit 0. Eleven targeted plants caught and four legitimate cases matched |
| `clean` reported 14 transactions for its own database, gate audited a different database with one transaction | Exit 0 | Exit 1, missing audit of the named database |
| Gate audited the named database at the wrong count or rule list | Exit 0 | Exit 1 for each |
| Missing or duplicate per-database audit, duplicate own result, or aborted runner | Exit 0 | Exit 1 for each |
| Malformed `clean` result with valid `root-clean` | Exit 0 with one row missing | Exit 1 naming the missing run |
| Selected only `d-old-value`, or used an alternate fixture directory | Standing pass, exit 0 | Diagnostic pass, exit 0, with inputs recorded. The one-case summary names both missing controls |
| Overrode a missed `d-old-value` plant to `pass` | Standing pass, exit 0 | Diagnostic fail, exit 1 |
| Explicitly empty selection | Fell back to the default matrix | Diagnostic fail, exit 1 with 0 runs |

The live historical R8-4 case also exited 0 after the clean fixture deleted its database and left the gate with a one-transaction database. The after matrix used synthetic JVM output through the real Bash proof and Python audit gate.

The fleet driver requires one result, `pass: true`, zero differences, and `compared` strictly greater than the sum of `unavailable`. The producer counts a refusal once per comparison even when both sides return the same refusal. The old counters omitted that case.

| Fleet verdict input | Before | After |
| --- | --- | --- |
| Three comparisons, two refused, zero differences | Exit 0 | Exit 0 |
| Two comparisons, both refused, zero differences | Exit 0 | Exit 1 |
| One difference despite `pass: true` | Exit 0 | Exit 1 |
| Missing refusal counts | Exit 0 | Exit 1 |
| Missing result | Exit 1 | Exit 1 |
| Duplicate result | Exit 0 | Exit 1 |

## Gate exit status

Paths are relative to `lab/experiments/EXP-DX1/`. The wrapper rows describe the verdict after the requested arms have run. A startup failure can still exit nonzero before those arms run.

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
| `rd6/r3/clj-run.sh`, `rd6/r3/jvm.sh`, `rd6/r3/r3.clj` | Yes | Raw exit 1 represents the audit finding for a plant. The separate R3 proof decides whether it was the intended finding. |
| `rd7/audit-gate.sh`, `rd7/audit.clj` (`uri-main`) | Yes | |
| `rd7/clj-run.sh`, `rd7/harness.clj`, `rd6/attacks.clj` (fuzz, fold and attack correctness modes) | Yes | |
| `rd7/r3-plants.sh` | Yes | See the `DX-RD7_R3_PLANTS` or `DX-RD7_R3_DIAGNOSTIC` tag for the kind of verdict. |
| `rd6/fleet.clj` (`main`, `groups-main`) | No | `DX-RD6_FLEET` with `pass`, `differences`, `compared` and `unavailable`. The raw exit alone can succeed without checked answers. |
| `rd8/mixed-run.sh` (read from source), `rd8/mixed-driver.sh`, `rd8/fleet-verdict.mjs`, `rd8/sweep.clj` | Yes | |

## Verdict audit and evidence

- Suite receipt assertions use exact maps, with the independently supplied logical ID. The fixtures use fresh test scopes and compare the operation or claim fetched in that scope against the frame and ACK sent in the same test.
- `DX-S6_VERIFY` and the driver's exit compare the current SDK reply bytes against a log and receipt fetched on the same stack and database after the saves. The claim is tied to the physical `t` and the logical coordinates of its commit. The wrapper records the image ID, image source label, checkout head and dirty state. `results.json` captures the two sides of the comparison.
- `DX-RD7_R3_RUN` checks the named case evidence, expected rule, own audit database and count, and matching gate per-database record. Both logs are under fresh output directories. The runner records its checkout, harness, image, optional mounted gateway source and dirty state. The final line requires complete coverage of the requested matrix and records all case overrides. The audit gate's production-log input remains the caller's responsibility; the R3 proof supplies only its fresh case log.
- The fleet driver truncates its JVM log for the phase and reads the exact `DX-RD6_FLEET` result back from that file. It requires a clean payload and positive coverage of answered comparisons, in addition to the current JVM exit. The mixed runner supplies the writer and reader settings and records the image and source inputs.

No contract pins moved. No new product defect was demonstrated. The protected `int5/compare-idents.py` and `era3/` paths were left untouched. Bash syntax, Node syntax and the offline checks ran. No live suite result is claimed.

Evidence is in the lab's private `evidence/DX-TH3/`. The [checksum manifest](SHA256SUMS) covers the final fixture logs, scripts and copied stack results. Historical suite logs are in `evidence/DX-RT1c/`. The reviewer run which audited the wrong database is recorded in `evidence/DX-RD6-7/lane.log`.

Cleanup listing for `tx2-dxth3`: 0 matching containers, running or stopped. No image or volume was created.
