# Review 2: the fixes for the ninth review's open findings on removal on request (DX-ERA7R, 2026-12-01)

**Under review:** `origin/exp/DX-ERA7-removal-option-fixes` pinned at `9aec768ca` (read from the remote at 01:29 EST),
from the one branch `53f131393`. The product change is `4f418205b`:
- `main.clj` (42 lines): V3, V8, and V5's fleet start;
- `removal_commit.clj` (30): V2, V10;
- `ha_observer.clj` (5): V5.

The lab changes are V4's inventory pattern and V9's page and tool. V7 is a design only. The page under review is
`era7/REMOVAL-OPTION-FIXES.md`. The findings are mine (`era3/REVIEW-9.md`).

**On the reviewer branch `exp/DX-ERA7R-transport-check-review`** (this page beside review 1). Tools added, in
`era7/review/`:
- `options2.clj`, `options2_cmp.py`: V2, V3 and V8 in process on both sources. `review.sh` now takes another test,
  another comparison and extra settings.
- `fleet2.sh`, `fleet2.ts`: two fleet gateways sharing one removal authority, PostgreSQL or file. Each has its own
  Datomic, so neither can open the other's database. The run reads the key store before, inside and after the grace.

No code under review was changed. The builder's gates are taken as claims; every result below is from my own runs.

**Conditions:**
- Mac only, toy sizes, one heavy slot.
- Each step first checked that no merge agent's heavy step was waiting and that its held gate was not waiting for room.
- Every container ran the review's own image `sha256:8e1dd874ef50...` with each run's source mounted over it.
- Every time on this page is a Mac diagnostic.
- Written 2026-12-01, 01:29 to 02:16 EST. Paused from 01:54 to 02:01 at the coordinator's word, while the merge agent's
  scorecard waited for pool room and ran.

## Verdict

**Fit to merge onto the one branch with every option and switch off: yes.** Every finding the branch takes on is
closed by my own cases, and with every option off the builder's list of three changes is complete.

- **Closed:** V5, V2, V3, V4, V8, V9, V10. Each fault reproduces on `53f131393` and is gone on the head (section 1).
  - **V5** holds on both authorities and with two fleet gateways.
  - **V2:** `frameSourceK` is no way past the rule. A late frame is still declined.
- **With every option off, exactly three things change:**
  1. a fleet gateway with a removal authority now deletes removed keys after the grace;
  2. an unprotected database's frontier reads one ident less;
  3. a bad number names its setting.
  Stored log, replies, key store, identities (72 and 81, nothing moved), request differential, suites, `r9one` in its
  two-command form, the R2-2 group and the load fix's two commands are all equal or passing (section 2).
- **Two fleet gateways at once:** the worker deletes only removed keys past their grace and never another key. It
  works from the authority alone, even on a gateway that cannot open the database. It takes no advisory lock and
  stalls no save (section 3).
- **V7's design closes V7.** My answers to its three questions are in section 4: keep the IDs with the pairs, convert
  v1 records once, prune on the operator's word.
- **Notes, none holding the merge:** N1, clock skew shortens the grace (predates). N2, with an option on, a fleet
  gateway's start check reports every database of another cell as `Unverified`.
- **The gate scripts' exit status** (the coordinator's request, section 5): `paired7.sh`, `idents7.sh` and
  `idents9.sh` now exit with their verdict, in separate lab-only commits.

## 1. Each finding, by my own cases

| Finding | Verdict | My case | One branch `53f131393` | Head `9aec768ca` |
| --- | --- | --- | --- | --- |
| **V5** fleet gateways ran no key-shred worker (Medium) | **closed** | `fleet2.sh`, two fleet gateways, PostgreSQL and file authority (section 3) | a removed value's key never deleted, on both authorities | deleted after the grace, never inside it, no other key, by either gateway, also by the one that cannot open the database |
| **V2** the stamp count and requirement caught this SDK's fresh clients (Medium, rule on) | **closed** | `options2.clj` V2 in process, both writers; `f4sdk.ts` through the SDK (`gwdrive.sh`, rule and requirement on) | `frameSourceK` only: 409 `RemovalStampRequired`, counted. SDK: 5 fresh clients counted 5; a fresh process's first save under the requirement refused | `frameSourceK` only: 200, stored, not counted. Neither: 409 `RemovalStampRequired`, counted once, nothing stored. `removalSeen`: 200, not counted. SDK: 5 fresh clients counted 0; the first save under the requirement stored |
| V2: is `frameSourceK` now a way past the rule? | **no** | a save stating a `frameSourceK` from before a removal of its subject, the requirement on | refused 409 `RemovalStampRequired` | refused **409 `ErasureReplayDeclined`**, not stored, not counted: the frame point still judges it |
| **V3** the decline was recorded before `guard!` (Low, rule on) | **closed** | `options2.clj` V3 on the per-subject writer (unlocked path) and the general writer (locked path): the order of calls, then `guard!` refusing (409 `GuardMarker`) on a save the decline check refuses | the decline check before the save's `guard!`; answer 409 `ErasureReplayDeclined`, **1 declined command recorded** | the save's `guard!` before the decline check on both paths; answer 409 `GuardMarker`, **0 recorded**. With the rule off, the order and the answers are the same as the one branch's |
| **V4** the stored-ID inventory missed `stored-command` (Low) | **closed** | the gate's own comparison recomputed host-side on both sources (`DX-ERA7R2/inventory_check.py`): every matching non-comment line against `s6/stored-id-sites.txt` | old pattern: 86 found, 0 added, 0 gone, but the 3 `stored-command` lines unseen | new pattern: 89 found (the 3 `stored-command` lines), all listed: 0 added, 0 gone |
| **V8** an unprotected database's frontier read the rule (Low) | **closed** | `options2.clj` V8, counting `replay-rule-stored?` calls | 1 rule read, the same answer | 0 rule reads, the same answer (rule off and rule on); a protected database's frontier the same on both |
| **V9** two corrections to the era6 page (Low) | **closed** | read | | the page names 4 in `removal-commit` and 2 in `removal-scope`; `lr1/review1/compare.py` prints every new name |
| **V10** a bad number named no setting (Low) | **closed** | `gwdrive.sh ENTRY=main`, each of the three settings `=abc` | stops, `NumberFormatException: For input string: "abc"` (REVIEW-9) | stops (exit 1): `<SETTING> must be a whole number of milliseconds; it is "abc"`, for each of the three |

**V5's two entry points the builder left out are right:**
- **The dedicated reader** (`engine.mjs`): every slot that has one also has its write gateway `gw-w`, started through
  `serve!`, which runs the worker. The worker deletes by the authority, for every database (section 3), so one worker
  per authority is enough. A second would be harmless (idempotent deletes, no lock).
- **`ha-shared`:** its `-main` creates its scope with the layout `"legacy"`. A legacy scope's declaration is refused
  409 `ProtectedScopeNeedsMigration`, so it never holds a protected value or a key.

That also settles review 1's note T3. `ha-shared`'s unprotected `/transact` cannot reach a protected database, because
its own database is never protected.

**The start check on a fleet gateway** (`removal-start-check!` over the authority's databases) does nothing with every
option off. With an option on it reports, per database, what `serve!`'s check reports (note N2, section 3).

## 2. With every option and switch off: is the builder's list complete?

**Yes, the list is complete.** It has three items. Every check I ran finds those three and nothing else.

**From the source, every changed line with every option and switch off:**

| Change | With every option off |
| --- | --- |
| V5: `ha-observer`'s fleet entry calls `start-fleet-removal-work!` | **changes:** a fleet gateway with a removal authority runs the key-shred worker. Its start check returns at once (no per-account option, no journal, no protection-sealed-only), and so does its completion pass (`worker-complete-ms` unset). Without an authority, `envelope/start!` starts nothing |
| V5: `serve!`'s start check moved into `removal-start-check!` | unchanged: the same condition and the same call, over `d/get-database-names` as before |
| V8: `(and cut …)` in the frontier | **changes:** an unprotected database's frontier reads no rule (one `d/entid` fewer); the answer is the same |
| V3: `(when @rule (guard! conn))` on both write paths | unchanged: `@rule` is false. The decline check forced the same delay before, so no new read. A protected save's calls are equal in the differential |
| V2: `stamp-check!` | unchanged: it runs only inside the decline check, under the rule |
| V10: `setting-ms` | **changes** only the message when a value is bad; an unset or good value is read as before |

**By my runs, against `53f131393`:**

| Check | Result |
| --- | --- |
| `sdkdiff.sh` (no option) | every requests, answers and step outcomes line EQUAL (26). Calls per request differ in one place only: the 4 frontier requests have one `d/entid` fewer in total, the unprotected database's rule read (V8) |
| `paired7.sh` | every datom and reply identical (`a-off`, `b-off`); without the decline datoms identical (subject, commit); the source-less case identical |
| The key gate's paired phase (served start), from a checkout of the pin | native log, replies and key store after a shred pass identical, with removals and with none |
| `idents7.sh` | 72 of 72 equal in all 11 settings, 0 new |
| `idents9.sh` (served start) | 81 of 81 equal in all 12 settings, 0 moved, 0 missing, 0 new; installed functions equal |
| `r9one`, two commands | (1) `r9one_cmp.py` with its one-branch side fixed at `f3d229a76` against the head: `ERA3_R9ONE_CMP OK` on the file authority and on PostgreSQL. (2) Case by case against `53f131393`: file 6 of 6 cases the same, PostgreSQL 4 of 4; 35 and 9 oracles, 0 violations on both sources |
| The removal gate's suites; the every-option-off arm, from a checkout of the pin | equal: base and every arm 76 tests, 71,174 assertions, 0 failures, 1 error (`http-route`); the arm 280 checks, 0 failed |
| The R2-2 group, server and general writers, rule off and on | `EXPECTED_FAILURES OK` in all four: 0, 1, 10 and 11 failing assertions, each the listed ones. V3 moves `guard!` under the rule and changes none of them |
| The load fix's race control (`060ad0fdd`) and other steps (`53f131393`), from a checkout of the pin | both exit 0: the control breaks (`lost-once` planted 500, `lost-always` reaches Jetty), the head every case the typed 409. Inventory **188 sites** (the 2 `guard!` calls of V3), 104 symbols, none new; plants caught; only `layout-replay/run!` unbound after the hook; served 0 unbound at first accept, 64 of 64 twice; entries 7 of 7, the fleet entry with `:worker-started true` and 0 unbound at the worker's start; throws none leaking; idents 81 of 81 |
| The SDK suite | not run again: `packages/` outside the gateway is identical on `53f131393`, `46eac5955` and the pin. My run on that source at 01:01 to 01:04 (review 1): 509 passed, 53 skipped, 0 failed, plain and save-wire |
| The V5 change itself | `fleet2.sh` on the one branch and the head (section 3): the only difference is that the removed keys are deleted after the grace |

## 3. V5's worker on two fleet gateways

**Safe, by reading and by run.**

**By reading, the worker's whole pass with every option off** (`envelope/maintain-keys!`):
- **What it reads:** every database the authority lists. It takes each one's published log with a pending removal
  allowed (`privacy/cut name nil true`): the authority only, no Datomic.
- **What it deletes:** the keys of the removals whose `erasedAt` is past the grace, in sequence order, stopping at the
  first still inside it (`take-while`). It then remembers the last sequence it handled, per process.
- **What it does not touch:** a key of a value never removed is in no removal's identities, so no pass can name it.
- **A second worker** deletes the same keys. Each delete is idempotent: one `DELETE … WHERE scope=? AND id=?` row, or
  one `deleteIfExists`.
- **Locks:** the pass takes no advisory lock. `sql/guard`'s `pg_advisory_lock` is used by publication and delivery,
  not by `shred!`, `scopes` or `read-frontier`. So it cannot stall a save.
- **The completion pass** (`complete-stale!`) returns at once with `worker-complete-ms` unset (every option off). With
  it set, it skips any database Datomic's catalog does not list (`worker-missing-database`), so a fleet gateway never
  completes a database it cannot open.
- **The key-pool refill** touches only this process's own pools.

**By run** (`fleet2.sh`, two fleet gateways A and B, one authority, each its own in-memory Datomic, grace 4 s;
removal of a1, then of c1 1.5 s later; b1 never removed):

| Run | a1's key, 0.7 s after its grace | c1's key, at the same point (inside its grace) | c1's key, 2.5 s after its grace | Other keys deleted | Saves on A during the passes |
| --- | --- | --- | --- | --- | --- |
| PostgreSQL, both gateways, head | deleted | kept | deleted | 0 | 135, 0 failed, slowest 16 ms |
| PostgreSQL, A stopped after the removals (B alone), head | deleted | kept | deleted | 0 | |
| PostgreSQL, both, the one branch `53f131393` | **kept** | kept | **kept** | 0 | 134, 0 failed, slowest 22 ms |
| File authority, both, head | deleted | kept | deleted | 0 | 126, 0 failed, slowest 94 ms |
| File authority, B alone, head | deleted | kept | deleted | 0 | |
| File authority, both, the one branch | **kept** | kept | **kept** | 0 | 128, 0 failed, slowest 33 ms |

- **B alone deletes A's keys:** B cannot open A's database, so the worker needs only the authority. A fleet gateway
  of another cell does the right thing for a database it does not serve.
- **Neither gateway logged a worker failure** (0 `triplex.removal-failure.v1` lines in 8 logs). b1 was answered at
  the end of every run with both gateways.
- **Save times** are diagnostic. No save failed or waited behind a pass.

**Two notes, neither holding the merge:**
- **N1, clock skew (Low, predates):** the grace is measured from the removing gateway's `erasedAt` against the
  deleting gateway's clock. On option B's separate hosts, a clock running ahead by s seconds shortens the grace by s.
  It is not new: two `serve!` gateways on two hosts already had it.
- **N2, the start check on a fleet of cells (Low, options on only):** it opens every database the authority lists. A
  database of another cell, which this gateway cannot open, prints `"agree": false, "code": "Unverified"` at every
  start, beside the real disagreements an operator reads that report for. It is safe, but noisy.

## 4. V7: the design for a ruling

**Read, not built.** The design journals the sorted distinct `[entity, attribute]` pairs of a removal's matched
identities (its log entry's `identities`) in place of the selectors as sent.

**It closes V7.** My finding was that the journal keeps text the client sent, including text that matched nothing,
outside every backup and forever. Under the design every name in a record is one the data held when the removal ran.
What stays is the subjects' entity IDs and attribute names, outside the backups and never pruned. That is question 3.

**My answers to the three questions:**
1. **Pairs and the assertion IDs, both.**
   - **Pairs alone can remove too much.** A resend by `{"entityId", "attribute"}` removes every value of that pair the
     restored data holds. A value saved for the same subject and attribute after the restore, before the operator
     resends, would be removed too, although the lost removal never touched it.
   - **The IDs make the resend exact.** A resend by `{"id"}` removes exactly what the lost removal removed, and the
     restored data holds those IDs again.
   - **Resolution in `lost`:** compare IDs when both records hold them, pairs otherwise.
   - **No new kind of text:** an assertion ID is an identity the data held, not text the client sent that matched
     nothing.
2. **Convert v1 records once, at the first start of the new build, rather than keep reading their selectors.**
   - **Where the data comes from:** the authority's log entry for the same database and sequence holds the identities,
     so each v1 record can be rewritten as v2 (pairs and IDs) and its selector text dropped.
   - **When the log entry is gone** (a retired log, or an authority restored to before it): keep the v1 record and
     report it as the design says.
   - That removes the selector text for every record that can be converted, which is the point of V7.
3. **Prune, but on the operator's word, not by age alone.**
   - **What to prune:** records older than the oldest backup still kept, since no restore can lose them, and the
     records of a database whose log the delete route retired.
   - **How:** a setting naming the oldest kept backup's time, and a logged pass.
   - **Not by age alone:** backup retention is the operator's knowledge, not the gateway's. A journal kept forever
     keeps every removed subject's names outside every backup.

## 5. Verdict, conditions, the standing gate

**Fit to merge onto the one branch with every option and switch off: yes,** on `53f131393` as pinned. There are no
conditions. N1 and N2 (section 3) are notes for later.

**The standing gate** (from a checkout of the review branch; `H` the merged head, `ONE` the one branch's head before
the merge, `CTRL` `f3d229a76` the last one-branch head without removal on request, `PRE` `060ad0fdd`; `IMG` an image
by ID holding the lab runtime; `OUT` a new absolute directory per command):

```
export DOCKER_HOST=unix://<the lab VM socket> DX_ERA3_IMAGE_ID=$IMG DX_B2_IMAGE_ID=$IMG ERA7R_IMAGE_ID=$IMG
x=lab/experiments/EXP-DX1; heavy="node lab/bin/heavy.mjs --label DX-ERA7R-<step> --"; SDK1=$PWD/packages/datomic/era3-sdk-one/src
# the findings: V2, V3, V8 rule off and on; V5 on two fleet gateways, both authorities; V10 at start; V2 through the SDK
ERA7R_CLJ=options2.clj ERA7R_COMPARE=options2_cmp.py SETTINGS="subject-file-off general-file-off" $heavy bash $x/era7/review/review.sh OUT $ONE $H
ERA7R_CLJ=options2.clj ERA7R_COMPARE=options2_cmp.py SETTINGS="subject-file-off general-file-off" ERA7R_EXTRA_ENV="TX2_REMOVAL_REPLAY_RULE=1 TX2_REMOVAL_STAMP_REQUIRED=1" $heavy bash $x/era7/review/review.sh OUT $ONE $H
for st in shared file; do for m in both b-only; do $heavy bash $x/era7/review/fleet2.sh OUT $H $st $m; done; done
for kv in TX2_REMOVAL_WAIT_MS TX2_REMOVAL_TEST_PAUSE_MS TX2_REMOVAL_WORKER_COMPLETE_MS; do $heavy bash $x/era3/gwdrive.sh OUT $H main "$kv=abc" $x/era3/fleet.ts 1000; done
$heavy bash $x/era3/gwdrive.sh OUT $H serve "TX2_REMOVAL_REPLAY_RULE=1 TX2_REMOVAL_STAMP_REQUIRED=1" $x/era3/f4sdk.ts
# every option off against the one branch
$heavy bash $x/era3/sdkdiff.sh OUT $ONE $H $SDK1
$heavy bash $x/era3/sdk-suite.sh ; TRIPLEX_DATOMIC_FAST_PATHS=save-wire $heavy bash $x/era3/sdk-suite.sh
$heavy bash $x/era3/paired7.sh OUT $ONE $H $H $H
B2_GATE_PHASES=paired $heavy bash $x/b2-keys/gate.sh OUT $ONE
$heavy bash $x/era3/idents7.sh OUT $ONE $H
$heavy bash $x/era3/idents9.sh OUT $ONE $H origin/exp/DX-LR1R-answer-path-review
# r9one in its two-command form: rows 1 to 4 against the control, every case against the one branch
for s in $CTRL $ONE $H; do
  ERA3_MAIN=r9one ERA3_SOURCE_REF=$s $heavy bash $x/era3/run.sh OUT-file-$s off "f3 fault src"
  ERA3_PG=1 ERA3_MAIN=r9one ERA3_SOURCE_REF=$s $heavy bash $x/era3/run.sh OUT-pg-$s off "fault src"
done
python3 -I $x/era3/r9one_cmp.py OUT-file-$CTRL OUT-file-$H file ; python3 -I $x/era3/r9one_cmp.py OUT-pg-$CTRL OUT-pg-$H pg
#   and every ERA3_R9 line of OUT-*-$ONE equal to OUT-*-$H after the source's label (the merge agent's era3/r9one_eq.py)
ERA2_GATE_PHASES=suites $heavy bash $x/era2/gate.sh OUT $ONE
ERA2_GATE_PHASES=plainonly ONE_COMMIT=$ONE $heavy bash $x/era2/gate.sh OUT $ONE
# the R2-2 group on each writer, rule off and on (run.sh's s5a3 rows, as in era3/REVIEW-9.md)
B2_GATE_PHASES=lr1 LR1_STEPS=race $heavy bash $x/b2-keys/gate.sh OUT $PRE
B2_GATE_PHASES=lr1 LR1_STEPS="static inventory served entries hook2 throws idents" $heavy bash $x/b2-keys/gate.sh OUT $ONE
```

**Pass mark:**
- Every command exits 0, except the three bad starts: each must stop with a message naming its setting.
- `options2_cmp.py` prints `ERA7R_OPT_CMP OK`.
- `fleet2.json`'s three rules are all true on the head.
- The fleet run on `ONE` (not a pass mark) shows the keys kept, as the fault.

**What a merge after the row-text fix and the journal-text branch must recheck:**
1. **Read `main.clj`'s two write paths again.** The `guard!` call must still come before `decline-check!` on both, and
   the frontier's `(and cut …)` must still be there. A conflict in the request's `let` (the transport check sits there
   too, if that merge is first) is where both could go wrong.
2. **The journal-text branch touches what the acknowledgement journal and the removal log write.**
   - V7's design should be built on top of it, not beside it.
   - `paired7.sh`, the key gate's paired phase and `fleet2.sh` must run on the merged head: the worker reads the log's
     `identities`.
3. **The whole standing gate above,** with `ONE` the newer one-branch head. The `r9one` control stays `f3d229a76`.

**Which of the removal gate's scripts carry their verdict in their exit status** (read 2026-12-01, after the merge
agent's finding):

| Script | Before | Now |
| --- | --- | --- |
| `era3/paired7.sh` | exited with `rm`'s status, whatever the comparison printed | **fixed** (`52cda7582`): `paired7_cmp.py`, 0 exactly when every expected `PAIRED7_` line is present and identical; a missing arm or line fails |
| `era3/idents7.sh` | exited with `grep`'s status. Also `compare-idents.py` passed a setting that printed nothing, as "0 before, 0 after" | **fixed** (`380d33c21`): `idents7_cmp.py`, from the runs' own records; a setting with no output fails; new keys fail only with `IDENTS_NO_NEW_KEYS=1` |
| `era3/idents9.sh` | counted `bad` and exited 0 | **fixed** (`380d33c21`): `idents9_cmp.py`; also fails on different replies or no installed functions; the same new-key option |
| `era7/review/fleet2.sh` (this review's) | the driver exited 0 | **fixed** (`e802be2e8`): 0 exactly when its three rules hold (the one branch's run exits 1: the fault) |
| `era3/gwdrive.sh` with `fleet.ts` or `f4sdk.ts`; `era3/cljrun.sh` | exit 0 whenever the run completes | unchanged: observation drivers with no pass mark of their own; their lines are read |
| `era3/run.sh`, `sdkdiff.sh`, `r9one_cmp.py`, `sdk-suite.sh`; `era2/gate.sh`, `b2-keys/gate.sh`; `era7/transport.sh`, `sdkdiff-wire.sh`, `review/review.sh`, `review/sdkdiff-fleet.sh` | carry the verdict | unchanged |

## Tests, evidence, cleanup

**A correction to my own runs.** Five gates take the checkout they run from as their "this" side: the key gate's
paired phase, the removal gate's suites and arm, and the load fix's two commands. My first runs of them in this
review (01:48 to 02:09) ran from the review branch's checkout, which holds the transport check's source, not the
pin's. The inventory's 186 sites showed it: the pin has 188. All five ran again at 02:09 to 02:15 from a checkout of
the pin (my other worktree, detached at `9aec768ca`), and section 2 reports those runs. The first runs stay in the
evidence, marked, and are not counted. Every other run names its sources by commit and was right.

**Commands:** section 5's standing gate, every line of it run on the pin against `53f131393`, plus the one-branch runs
of `fleet2.sh` and the base sides inside each tool. The chains that ran them are `chain.sh`, `chain2.sh` (behind the
scorecard wait) and `chain3.sh` (the checkout-based gates from the pin) in the evidence folder.

**Evidence:** `DX-ERA7R2.tar.gz` in the project's private evidence folder: every run, the chains, and the
exit-status tests (`paired7-exit-test`, `idents-exit-test`). The PostgreSQL secrets were generated per run and never
written.

**Cleanup (the lab VM listed at 02:16 EST):** `docker ps -a`, `docker volume ls` and `docker network ls`, filtered on
`tx2.holder=DX-ERA7R` and on names holding `dxera7r`, list nothing.
- **Kept:** the image `tx2-dxera7r-pin:46eac5955` (`sha256:8e1dd874ef50...`; each run mounts its own source over it).
- **My other worktree** (`dx-era3`) is detached at `9aec768ca` for the checkout-based gates; nothing in it changed.
- **Free disk on the Mac:** 36 GiB.
