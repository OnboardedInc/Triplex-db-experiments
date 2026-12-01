# DX-ERA10C declaration fixes on the current branch

Correctness recheck of local merge `03609d7bcd7b7dd09d834885b2570141661ee79c`. Parent 1 is the reviewed
`670fb0bad`. Parent 2 is the one branch at `756bea034`. This is a partial recheck. The Docker standing
gate and the live SDK comparison remain open. Evidence paths below are relative to the private lab agent
evidence folder `agents/DX-ERA10C/`. The checkout's only new file is this page.

## Merge and load order

`bash merge-hooks.sh` exited 0 (`merge-hooks.log`). The merge has the same `row_text.clj` and
`storage.clj` blobs as `756bea034`. The reviewed parent predates the row-text fix. The answer-path hook
has the same nine namespaces in the same order on all three commits.

| Order | Merged `03609d7bc` | One branch `756bea034` | Reviewed `670fb0bad` |
| --- | --- | --- | --- |
| 1 | `reply` | `reply` | `reply` |
| 2 | `outcome` | `outcome` | `outcome` |
| 3 | `failures` | `failures` | `failures` |
| 4 | `account-claims` | `account-claims` | `account-claims` |
| 5 | `key-pool` | `key-pool` | `key-pool` |
| 6 | `import-bound` | `import-bound` | `import-bound` |
| 7 | `removal-ack` | `removal-ack` | `removal-ack` |
| 8 | `removal-repair` | `removal-repair` | `removal-repair` |
| 9 | `removal-commit` | `removal-commit` | `removal-commit` |

`main` requires `storage` eagerly. `storage` requires `row-text` last, after the stored-function
namespaces, and runs `rows-mode!` and `frame!` inside `input-rows`. On the general transaction
path, wire expansion and ordering precede `input-rows`, which precedes `check-row-accounts!`. This
matches [the row-text page](../rt1/ROW-TEXT.md). On the merged protected save paths the per-account cut
and `check-writes!` precede the transport refusal. Verification and the decline check follow, with
`guard!` before the decline check when the replay rule is enabled. The unlocked transport check is
present as specified in [the transport page](../era7/TRANSPORT-CHECK.md). The branch's fleet removal
startup and lazy `staged-check!` also survived the merge.

`node lab/bin/heavy.mjs --label DX-ERA10C-native-load -- bash native-main.sh "$PWD" load-probe.clj`
exited 0 on the Mac JRE. Proof before and after the hook in `native-load.log` was `ROW_TEXT_EAGER true`
and `LOAD_HOOK_READY 9 staged-check! bound`. This probe did not start an engine container.

## Checks run

The build command was
`node lab/bin/heavy.mjs --label DX-ERA10C-build -- node lab/bin/engine.mjs build --lane datomic --holder DX-THIN1 --variant-receipt <evidence>/image-head.json`.
It exited 0. `build-head.log` contains `Successfully built 1400b9f9cfa9`. Receipt
`image-head.json` binds the source inputs and image
`sha256:1400b9f9cfa91860c60eeec4c9bfbf69947b9fb8de2f5f365dcb39e599c4cfda`.

For the table, `X` is `lab/experiments/EXP-DX1`. Each heavy step took one ordinary token.

| Gate and command | Exit and observed pass mark | Evidence |
| --- | --- | --- |
| `B2_GATE_PHASES=lr1 LR1_STEPS=static bash $X/b2-keys/gate.sh OUT 756bea034` | 0. `LR2C_INVENTORY lazy lookups: 189 sites, 105 symbols; review's list 105; new []; no longer resolved []; indirect 1; other dynamic lookups 9 at 9 file-form pairs`, `LR2C_INVENTORY OK` and `LR2C_PLANT OK`. Nine planted regressions caught. | `lr1-static.log` |
| Package SDK plain, `DATOMIC_INTEGRATION=0 ../../node_modules/.bin/vitest run test` | 0. `Test Files  79 passed \| 17 skipped (96)`, `Tests  509 passed \| 55 skipped (564)`. | `sdk-package-plain.log` |
| Root SDK plain, `DATOMIC_INTEGRATION=0 node_modules/.bin/vitest run packages/datomic/test` | 0. `Test Files  79 passed \| 17 skipped (96)`, `Tests  509 passed \| 55 skipped (564)`. | `sdk-root-plain.log` |
| Package SDK with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, same package command | 0. `Test Files  79 passed \| 17 skipped (96)`, `Tests  509 passed \| 55 skipped (564)`. | `sdk-package-save-wire.log` |
| Root SDK with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, same root command | 0. `Test Files  79 passed \| 17 skipped (96)`, `Tests  509 passed \| 55 skipped (564)`. | `sdk-root-save-wire.log` |
| SDK TypeScript, `node_modules/.bin/tsc --noEmit -p packages/datomic/tsconfig.json` | 0, no diagnostics. | `sdk-types.log` |
| Database-wide ERA2 arm, native JVM with the original `era2-gate/main` and `gate-off` settings including `TX2_REMOVAL_REPLAY_RULE=1` | 0. `ERA2_GATE database-wide {:checks 864, :failed 0}`. All three authority fault replies were `[503 "OutcomeUnknown"]`. | `native-era2/database-wide.log` |
| Review question 2, `bash native-q2.sh` with the comparison from `86ecdb6e4` | 0. `Q2_ALLOFF_SAME True`, `Q2_OK`. Old gate on `53f131393` and `03609d7bc` each exit 1 at the same three expected refusals, 3 of 864. Corrected gate on each exits 0, 0 of 864 failed. The two all-off controls with the old expectation exit 1, 3 of 30 failed, with identical `503 OutcomeUnknown` replies and observations. | `native-q2.log`, `native-q2/` |
| ERA2 `plainonly` cases with the original `era2-gate/main` on the native JVM | 0. `ERA2_GATE database-wide {:checks 280, :failed 0}`. | `native-extra/plainonly/run.log` |
| File-authority `r9one` against `756bea034`, native Clojure runs and unchanged `python3 -I era3/r9one_eq.py BASE HEAD file` | Both JVMs and the comparator exit 0. Each JVM emitted `ERA3_SUMMARY r9one-head {:oracles 35, :violations 0, :builder-checks-failed 0}`. The comparison emitted `INT11_R9ONE_EQ OK file 6 cases`. | `native-extra.log`, `native-extra/r9one-one/run.log`, `native-extra/r9one-head/run.log` |
| File-authority `r9one` against historical control `f3d229a76`, native Clojure run and unchanged `python3 -I era3/r9one_cmp.py CONTROL HEAD file` | JVM and comparator exit 0. `ERA3_R9ONE_CMP OK file`. The control published the stale copy (sequence 3 to 2) and the head refused it (3 to 3) in both cases. The other four cases were equal. | `native-r9one-control.log`, `native-r9one-control/run.log` |
| Paired native log, `bash native-paired.sh`, original `era2-paired/main` and `era3/paired7_cmp.py` | All 11 JVMs and comparator exit 0. `PAIRED7_ONE_STABLE True`, `PAIRED7_EVERY_DATOM a-off vs one: identical \| replies identical`, `PAIRED7_VERDICT OK`. The no-source controls also matched. | `native-paired.log`, `native-paired/` |
| Adapted sixth-review cases via `bash native-cases-rest.sh`, native `era3-attack6/main` with the reviewer's files from `86ecdb6e4` | Both JVMs exit 0. `ERA3_SUMMARY per-account {:oracles 148, :violations 0, :builder-checks 201, :builder-checks-failed 0}`. `ERA3_SUMMARY subject-check {:oracles 148, :violations 0, :builder-checks 201, :builder-checks-failed 0}`. Counts match the review. | `native-cases-rest/a6-on/run.log`, `native-cases-rest/a6-subject/run.log` |
| Invalid settings, native `load-probe.clj` with each setting `=abc` | Exit 1 for each. `TX2_PROTECTION_CHECK_ROWS must be a positive whole number of row records; it is "abc"` and `TX2_PROTECTION_CHECK_STAGED_ROWS must be a positive whole number of row records; it is "abc"`. | `native-cases-rest/bad-TX2_PROTECTION_CHECK_ROWS.log`, `native-cases-rest/bad-TX2_PROTECTION_CHECK_STAGED_ROWS.log` |

The SDK runs disabled integration because they had no live stack. The 509 passing tests match the
review-era suite. There are 55 skipped after the one branch's test repairs, up from 53. The named
`read-busy` deadline failure did not occur in these four runs.

The native JVM launch used the verified Datomic distribution and Temurin 21.0.13+9. It reused the
original Clojure entry points and the review's unchanged Q2 comparator. The Docker-invocation rows below
remain open even where the corresponding in-memory checks were replayed on the Mac. The Q2 failure
controls retain the old expectation to show why the correction is needed. Neither older expectation was retried.

### Stored-function inventory

The native `th1/full-idents.clj` inventory ran in fresh JVMs for both sources in 14 settings
(`off`, `base`, `server`, `server-wide`, `server-wide-hints`, `serial-retire`, `owner-head`,
`questions`, `prefetch`, `several`, `create`, `index`, `accounts`, `import`). Removal switches were off
throughout. Each row had 80 keys on both sides, no added or removed keys, and one changed key,
`triplex.gateway.layout-replay/c-code`. The unmasked `int5/compare-idents.py` exited 1 with
`DX-XQ10_IDENTS_COMPARE 14 differences` (`native-idents-resume.log`). The checked names-only comparison
`python3 -I check-named-difference.py <evidence>/native-idents-2` exited 0 with
`added=[] removed=[]` and `masked-byte-equal=True` in all 14 settings (`native-idents-2/named-difference.log`).
This compares the full loaded inventory. The standing `idents9` test of installed functions after a served start is separate.

The raw digests in 13 settings were
`code:d51476b34b2521588e5497cfccda5f545e1df3c4f733f94dec2777c5d8d4413a` on the one branch and
`code:992e278284194b16a88f3836ee710a324760794040a3560e3a64fede668379ef` on the merged head.
In `owner-head` they were `code:bd7dd9700acc71e041043be149171d45e387481724d48cc815368b78cff15e72`
and `code:550d60b04f5b9472021c541be9cfbe7cba41e1975317d57df4dad411e9fbcd91`.
`commit.clj` and `layout_replay.clj` are byte-identical across the two sources.

The raw form changed `p1__13065#` to `p1__13073#` at its definition and use. Masking reader-generated names
gives `(fn* [p1__N#] (assign-change p1__N# clock new-ids prior-rows))` in both. The complete masked forms
`native-idents-2/one.masked.clj` and `native-idents-2/head.masked.clj` have SHA-256
`b6589717937e035c98595d90b7a08ddbb9d79c32f2ff1bbace290250bd5b656a`.
`cmp` exited 0. The comparison exited 0 and printed
`CCODE_DIFF with only reader-generated names masked: equal` (`native-idents-2/ccode-diff.log`).
Changing the watermark lookup key in a private negative fixture exited 1 and printed
`CCODE_DIFF with only reader-generated names masked: DIFFER` (`native-idents-2/ccode-negative.log`).

### R2-2 replay rule

The native server-writer run with the rule off exited 0 with 23 assertions passed. With the rule on,
the JVM exited 1 and printed `DX-S5R3_RESULT {"test":12,"pass":22,"fail":1,"error":0,...}`. The one
case is `r2-2-an-optimistic-replay-against-an-old-removal` at `s5/attack3_gate.clj:359`. Its new value
had `frameSourceK: null` on replay and no removal stamp. It returned `[409 "ErasureReplayDeclined"]`
where the test expects `[200 nil]`. The first-attempt control returned `[200 nil]`.

The review's original `r22-server-on/run.log` records the same failure. With the replay rule on,
`frame-tests` conservatively counts a replay with a null first-frame source and no stamp as predating
every removal. The fresh `756bea034` control reproduced the same sole failure, with JVM exit 1 and
`"test":12,"pass":22,"fail":1,"error":0` (`r22-control-fresh.log`, `r22-control-fresh/expected.txt`).
The unchanged standing comparator
`python3 -I era3/expected.py LOG s5a3 off x 0 1 server` exits 0 with
`EXPECTED_FAILURES OK s5a3/server/rule-on: 1 failing assertions, the listed ['s5a3-r22-null-frame-rule-on']; Ran 12 tests containing 23 assertions.`
The off comparator also exits 0. See `native-cases/r22-server-on/{run.log,expected.txt}` and
`native-extra/r22-server-off/{run.log,expected.txt}`.

| Writer and rule | JVM exit and assertion counts | Unchanged `era3/expected.py` mark |
| --- | --- | --- |
| Server, off | 0. 23 passed, 0 failed | Exit 0. `EXPECTED_FAILURES OK s5a3/server/rule-off: 0 failing assertions` |
| Server, on | 1. 22 passed, 1 failed | Exit 0. `EXPECTED_FAILURES OK s5a3/server/rule-on: 1 failing assertions` |
| General, off | 1. 13 passed, 10 failed | Exit 0. `EXPECTED_FAILURES OK s5a3/general/rule-off: 10 failing assertions`. Listed rule `s5a3-r22-race-general-writer`. |
| General, on | 1. 12 passed, 11 failed | Exit 0. `EXPECTED_FAILURES OK s5a3/general/rule-on: 11 failing assertions`. Both listed rules. |

The general-writer run logs and comparison outputs are in `native-cases-rest/r22-general-{off,on}/`.
All four expectations and assertion counts match the review's retained output.

## Docker gate and live-file status

The task requires engine-managed lifecycle and a `tx2-dxera10c` container prefix with holder `DX-ERA10C`.
`lab/bin/lib.mjs` derives the Datomic container name as `tx2-datomic-<slot>` and the lock from that same
canonical slot. `engine.mjs up` has no prefix override. The reviewer's `live.sh` delegates to that command.
Other named gate runners call `docker run` directly. The builder's runners set `tx2-dxera10-add-*` and
`tx2-dxera10-decl-*` with holder `DX-ERA10`. The unmodified review case runners set `tx2-dxera10r-*` and
holder `DX-ERA10R`. Starting those runners as written would violate this task's lifecycle and ownership
constraints. No container or canonical slot was started or acquired in this recheck.

The reviewer case files and adapted `era3/attack.clj` and `era3/attack6.clj` were copied byte for byte
with `git show` from `86ecdb6e40b96a05d5ac578ba4ac5d89210fe579`. The copied files and blob checks are under
`review-files/` and `stage-review.log`. The old untracked SDK directory was left alone. The fresh base SDK
was archived from `756bea034` in `base-sdk.tar.gz` in private evidence.

| Remaining Docker gate | Prescribed command or pass mark |
| --- | --- |
| Builder's four-setting two-source controls | `era10/addition.sh OUT 756bea034 03609d7bc` and `era10/declaration.sh OUT 756bea034 03609d7bc`. Both exit 0, with `ERA10_ADD_CMP OK` and `ERA10_DECL_CMP OK`. |
| Reviewer's own cases and corrected gate arm | `era10/review/review10.sh OUT 756bea034 03609d7bc` exits 0 with `REVIEW10_EXIT 0`. `q2.sh OUT 03609d7bc` exits 0 with `Q2_OK`, or the corrected database-wide arm emits `ERA2_GATE database-wide {:checks 864, :failed 0}`. |
| SDK request and reply differential | `era3/sdkdiff.sh OUT 756bea034 03609d7bc BASE_SDK/src` exits 0, 26 `EQUAL` lines and four `datomic.api calls that differ in total (one branch, head): {}` lines. Record `da01` against the two fresh stacks and compare statuses and bodies. If the order flips, exchange writers under the names-only mask plus the number in `timeoutMs`. |
| Paired runs | `era3/paired7.sh OUT 756bea034 03609d7bc 03609d7bc 03609d7bc` exits 0 with `PAIRED7_VERDICT OK`. `B2_GATE_PHASES=paired bash b2-keys/gate.sh OUT 756bea034` exits 0 with both `B2_PAIRED_COMPARE` lines identical. |
| Stored-function standing comparisons | `IDENTS_NO_NEW_KEYS=1 era3/idents7.sh OUT 756bea034 03609d7bc` and `IDENTS_NO_NEW_KEYS=1 era3/idents9.sh OUT 756bea034 03609d7bc origin/exp/DX-LR1R-answer-path-review` exit 0 with `IDENTS7_VERDICT OK`, `IDENTS9_VERDICT OK`. Include installed functions after served start. |
| Load race and remainder | `B2_GATE_PHASES=lr1 LR1_STEPS=race bash b2-keys/gate.sh OUT 060ad0fdd`. Then `B2_GATE_PHASES=lr1 LR1_STEPS="static inventory served entries hook2 throws idents" bash b2-keys/gate.sh OUT 756bea034`. Both exit 0. Static portion completed above. |
| `r9one`, original control and equality | Collect file and PostgreSQL observations with `ERA3_MAIN=r9one era3/run.sh`. Compare against control `f3d229a76` using `r9one_cmp.py`, then compare against `756bea034` with `r9one_eq.py`. Both commands exit 0 in both authorities. |
| Gateway and removal suites | `ERA2_GATE_PHASES="suites gate lines" ONE_COMMIT=756bea034 bash era2/gate.sh OUT 756bea034`. Run `suites` and `plainonly` as the standing gate specifies. Exit 0, gateway suite counts match fresh base, every removal and lines summary has zero failures. Compare against the one branch's test-repaired gateway suites too. |
| Adapted sixth-review cases | `ERA2_GATE_PHASES=a6only ERA3F_PHASES="a1 a1h a2 a2b a3 b1 b2 c d g1 g2 f h" bash era2/gate.sh OUT 756bea034` with the reviewer's files. Exit 0 with `ERA3_SUMMARY` and `:violations 0` in both arms. |
| Save-line R2-2 | `ERA3_MAIN=s5a3` with `S5_ONLY=r22`, `era3/run.sh OUT off x`, server and general writers with the replay rule off and on. Each must exit 0. |
| Invalid settings at startup | `era3/gwdrive.sh OUT 03609d7bc main "TX2_PROTECTION_CHECK_ROWS=abc" era3/fleet.ts 1000`, then the equivalent staged setting. Exit 1 and the gateway log names the input setting. |
| Live SDK files | `era10/review/live.sh OUT IMAGE_RECEIPT plain` and `save-wire` for both commits, 18 files per mode, on fresh stacks with raised class-memory caps and checks after each file. Compare every test outcome to the base. Set inherited `DATOMIC_READ_URLS` to a reader on the same stack when available. Without it, report the one `record-time-peer` skip. |

The review got 16 of 18 files in each mode on `670fb0bad` against `9aec768ca`, including the
`record-time-peer` skip. Its `history-grouping` and `layout-differential` failures had the same outcomes on that
older base. The test and SDK sources in `03609d7bc` are byte-identical to `756bea034`. No new live outcome
is inferred from source equality or the stack-free suite. The live-file inventory is identical in both refs
and contains 18 files (`live-files-head-paths.txt`, `live-files-one-paths.txt`). This run executed zero on
the required image and established no fresh skip count.

## For the merge

Supply an engine-managed private launch that meets the prefix and holder requirements, or explicitly assign a
canonical exclusive slot with its normal container name and ownership. The Docker standing gate runners also
need an authorized lifecycle entry point. Rerun the table against the one branch's actual previous head using
fresh receipts. Use the 3.5 GiB profile with 512 MiB transactor direct memory for the 13 small live files
and the 5 GiB profile with 512/768 MiB class-memory caps for the other five. Check both JVMs and their logs
after each file. Keep the corrected database-wide arm and the reviewer's adapted cases in that rerun.
Recheck the pending refusal with transport required and the addition races with the replay and stamp-required
switches enabled. The server session's staged protection step still needs `TX2_PROTECTION_CHECK_STAGED_ROWS`
above its copy's row count and a caller timeout covering its history scan.

## Cleanup and evidence

`engine.mjs image-remove --lane datomic --holder DX-THIN1 --variant-receipt <evidence>/image-head.json`
exited 0 and printed `"removed":true` for the image ID above (`image-remove.log`). Cleanup read-back
found no owned image, containers, heavy token or Datomic slot lock (`cleanup.log`). Temporary unpacked
source copies and the Mac JRE were removed after verification. The native source archives are covered
by `source-SHA256SUMS`. The full Q2 evidence archive was verified against its 2,450 payload files and is
in `evidence/DX-ERA10C/native-q2.tar.gz` with its `SHA256SUMS`.

Only `lab/experiments/EXP-DX1/era10/ON-CURRENT-BRANCH.md` is new in the worktree. The acceptance
contract and its pinned inputs received no edits from this recheck.

Proposed commit message for the orchestrator

```text
DX-ERA10C: record declaration merge-in recheck

Co-Authored-By: Codex gpt-6.2-sol <noreply@openai.com>
```
