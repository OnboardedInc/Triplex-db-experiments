# Pinned reads: the cut lookup's hardening and the writers' audit gate (DX-RD7)

Builder's page, branch `exp/DX-RD7-pinned-read-hardening`, first from `origin/exp/DX-INT1` at `2ce636613`, then merged
with `65a851d1b` (the save line's fourth pass, landed while this ran) before any gate. Conditions 1 and 2 of the
pinned-read review (`rd6/REVIEW-1.md`). Neither option's default changes here. Every time is a Mac diagnostic.

## 1. The hardened cut lookup (condition 2)

`packages/datomic/gateway/src/triplex/gateway/group_cut_guard.clj`, required last by `main.clj` (after `batch`, so after
`commit.clj` and every stored function). With `TX2_PINNED_CUT_LOOKUP=1` at load it replaces `group-cut/member-at`;
with the option off it replaces nothing, so the gateway is the base byte for byte (identities and log below).

The guard reads the position's history once (`d/datoms (d/history current) :avet position cut`, at most two datoms):

| History of the position | Answer |
| --- | --- |
| no datom | nil: no view can hold a number that was never asserted (this keeps solo-save pins off the walk) |
| exactly one datom, its assertion | the current database's answer, accepted when its transaction is at or before the view's t (the builder's rule) |
| anything else (a retraction, a second assertion) | the lookup ref on the past view, the reference (and a fallback count) |

This differs from the review's harness form in one way: the review sought the history, then sought the current index
again (two seeks); the guard takes the entity and transaction from the one history datom (one seek). It also differs
from a literal reading of "only when the history holds exactly its one assertion": a position with no history at all
answers nil instead of walking, because the walk is what the option exists to avoid and an empty history proves the
answer.

**Shown (in memory, the head's image `ce17d18e`, `rd7/clj-run.sh`):**

| Check | Without the guard | With the guard |
| --- | --- | --- |
| The review's `attack grouped` case, an interior member's position retracted (`grouped-saves-and-the-cut-lookup`; option sets `on` and `cut`) | 2 of 6 reads differ, each set | **0 of 6** |
| The same number then asserted on another entity | 2 of 6, each set | **0 of 6** |
| Every other case of the review's targeted tests, 9 writer settings (server, grouped, owner head, serial, general, index, import, hints, accounts) | as the review: equal everywhere except the short-cut's own planted break (R6-1: 2 of 2 and 1 of 12 under `on` and `short`) | the same counts, case by case; tests 8 per setting, 0 failed, 0 errors in both runs |
| `rd7/harness.clj` `guard-main`: positions 0 to 999 at 43 pins against the lookup ref on the past view; 300 transactions, 30 interior positions retracted and 30 asserted again on new entities, 400 numbers never written | 22 of 43,000 lookups differ | **0 of 43,000** (1,290 fell back to the view) |
| The review's fuzz hook (`rd6-attacks/fuzz-main`, unchanged), `TX2_PINNED_CUT_LOOKUP=1` at load so `on`, `cut` and `hard` run the guard; seed 11, 600 serial steps, 2 rounds, unsealed protection, removals, faults; server, serial, grouped, import | — | 61,865 read shapes x 4 option sets = 247,460 comparisons, **0 differences**; 514,281 short-cut answers; S5's own comparison 0 differing; the review's audit 0 violations on both scopes of every point |

The runs without the guard are the same image with `TX2_PINNED_CUT_LOOKUP` unset at load (the guard is then not
installed; the harness switches the option per read, which reaches the builder's lookup).

**Cost on the Mac toy, diagnostic only** (`cost!`, grouped setting, 40 subjects edited 40 times before the pin, 300
groups of four after it, 900 grouped positions; microseconds per lookup, 400 rounds over 50 positions):

| Lookup | Builder's | Review's hardened form | This guard | Walk on the view (option off) |
| --- | --- | --- | --- | --- |
| Interior position of a group | 0.63 | 1.24 (+0.61) | 0.71 (**+0.09**) | 0.60 |
| Solo save before the pin | 0.48 | 1.55 (+1.07) | 0.45 (**-0.02**) | 15.61 |
| Number never written | 0.59 | 0.93 (+0.34) | 0.32 (**-0.27**) | 0.34 |

Whole pinned reads through `/v1/.../read` on the same toy (ms per read): interior 0.354 off, 0.322 builder, 0.326
guard; solo 0.371, 0.243, 0.229; at the pin 0.387, 0.221, 0.275. The spread between repeats is larger than any
difference here (an earlier small toy gave the opposite order), so the toy shows no cost of the guard on a whole
read; the review measured +0.87 us per lookup for its form on its toy. Answers equal under all three in every timed
read. Not measured on storage: at 1 billion the history seek may load one history segment that the current seek does
not; the server session's A1 step is the place for it (condition 3).

## 2. The writers' audit gate (condition 1)

**The rule** (`rd7/audit.clj`) is the review's `audit` (`rd6/attacks.clj`) unchanged, with a verdict. Over every
transaction of a database's log, the gate fails on:

- **(a)** a transaction that retracts a datom of a subject (an entity that has ever had `:triplex.entity/id`) without
  asserting anything on that subject other than an index entry;
- **(b)** a retraction of a grouped-save position, or a number asserted on a second entity;
- **(c)** (added, stricter) a removal-on-request transaction that retracts any datom of a subject.

The two allowed exceptions are named in the script, in the review's sentences: "the index backfill's reconciliation of
an index entry, which no row answer contains" (counted as `indexOnlyRetractions`, never a failure), and "removal on
request retracts nothing of the subject" (needs no exception from (a); (c) checks that it stays so). A report-only
count (d) is printed beside them: see section 3.

**Where it runs (one command, one exit code, one summary line):**

```
DOCKER_HOST=<lab VM socket> DX_RD7_IMAGE=<the head's image ID> bash lab/experiments/EXP-DX1/rd7/audit-gate.sh OUT [PRODUCTION_OUT]
# prints: DX-RD7_AUDIT_GATE pass|fail {...}   exit 0 or 1
```

- **In memory:** the save line's fuzzer (`s5/fuzz.clj`, unchanged) in five writer settings (server, serial, import,
  group, accounts-serial; seeds 31 and 32, 600 serial steps, 2 concurrent rounds, unsealed protection, removals,
  faults, value types; the accounts setting with the second account and the setting's transition), on the head's own
  image. `rd7/harness.clj` wraps wfix1's `in-scope`, so every scope any gate opens (control and candidate) is audited
  over its whole log just before it is deleted. The verdict is the audit's; the fuzzer's own comparison is printed
  (`s5Differing`) and stays the save line's gate's.
- **On PostgreSQL:** the production gate (`prep1/manage.py ... production`) now runs the audit itself after its
  driver, as a peer of its own database while the transactor still runs (`prep1/stack.sh`), prints `DX-RD7_AUDIT`, and
  fails the gate on a break. So every merge's production step is audited with no new step. `audit-gate.sh` reads that
  line from `PRODUCTION_OUT` (the merge's own production directory), or runs the production gate itself.

**For the merge agent** (one new kind in its case file, beside `production`):
`rd7-audit) env DX_RD7_IMAGE=$IMG "$@" bash $X/rd7/audit-gate.sh $E/$name $E/<that merge's production step>-t1 ;;`
(not under `$H`: the script takes one ordinary heavy token per setting itself). Without the second argument it runs
its own production gate (holder `DX_CHK1_HOLDER`, default DX-THIN1). About 7 minutes of slot time for the memory part
and 4 for a production gate on the Mac toy, waits for a slot not counted.

**Runs** (every count is the audit's; databases = in-memory scopes or PostgreSQL databases; the in-memory runs of
other heads mount that head's gateway sources and S5 harness on the lab runtime image `da58aea16b31`, read-only):

| Head | Input | Databases | Transactions | (a) | (b) retractions / repeats | (c) | Removal transactions | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| this branch `adbca8c5f` (= `65a851d1b` + the guard), the command itself | memory, 5 settings, 10,104 saves | 20 | 18,481 | 0 | 0 / 0 (2 positions asserted, group setting) | 0 | 342 | pass |
| the same run | production gate's PostgreSQL database (R 840 of 840, S 88 of 88, wide 2 of 2, 0 expired) | 2 | 942 | 0 | 0 / 0 | 0 | 0 | pass |
| `65a851d1b` (the one branch, branched from; the save line's fourth pass merged) | memory, the same 5 settings (seeds 41, 42), 10,063 saves | 20 | 18,397 | 0 | 0 / 0 (3 asserted) | 0 | 282 | pass |
| `9f210018f` (the save line's fourth pass as it stood) | memory, the same 5 settings (seeds 41, 42), 10,063 saves | 20 | 18,402 | 0 | 0 / 0 (2 asserted) | 0 | 282 | pass |
| `f771157ae` (removal-per-account line), its removal options off | memory, server, serial, group, 5,838 saves | 12 | 10,614 | 0 | 0 / 0 | 0 | 156 | pass |
| `f771157ae`, `TX2_REMOVAL_PER_ACCOUNT=1 TX2_REMOVAL_SUBJECT_CHECK=1 TX2_REMOVAL_REPLAY_RULE=1 TX2_REMOVAL_COMMIT_BOUNDARY=1` | memory, server, serial, group, 5,838 saves | 12 | 10,784 | 0 | 0 / 0 | 0 | 156 | pass |
| each of the four heads | the review's targeted tests (`attack`), every scope audited, 6 to 9 settings | — | — | only in the tests that plant the review's breaks | only in the grouped test's planted break | 0 | — | as designed: product-writer scopes all pass |

The in-memory runs use the gate's sizes (2 seeds x 600 serial steps and 2 concurrent rounds per setting, unsealed
protection, removals, faults, value types).

**The gate bites** (`RD7_PLANT`, the review's two raw-transaction breaks planted into every audited database after the
gate's own writes):

| Plant | Memory part | Production gate | Command |
| --- | --- | --- | --- |
| `row` (R6-1: one row of the subject with most rows retracted, nothing asserted) | 4 of 4 scopes fail rule (a) | the gate's database fails rule (a) (1 violation in 943 transactions; the stack's empty health database has nothing to plant into and is audited unplanted) and the production step exits 1 | `DX-RD7_AUDIT_GATE fail`, exit 1 |
| `position` (R6-3: a position retracted, then the number asserted on another entity) | 4 of 4 scopes fail (b): 4 retractions, 4 repeats | 2 of 2 databases fail (b) and the step exits 1 | `DX-RD7_AUDIT_GATE fail`, exit 1 |
| none (the run above) | 20 of 20 pass | 2 of 2 pass | `DX-RD7_AUDIT_GATE pass`, exit 0 |

The review's own attack tests also fail the audit exactly where they plant: `a-retraction-without-an-assertion` (1
violation), `a-retraction-then-reassertion-and-a-moved-datom` (2), `grouped-saves-and-the-cut-lookup` (1 retraction,
1 repeat), in every setting and head; `index-entries-after-the-pin` shows the first named exception (1 index-only
retraction, a pass).

**Answers to the review's questions on the two lines:** neither the save line's fourth pass nor the removal-per-account
line adds a retraction of a subject datom without an assertion (0 under rule (a) in every run above), nor any write of
a grouped position other than the group writer's assertions, nor a removal transaction that retracts a subject datom
(rule (c), 0 of 156 or 282 removal transactions). The removal line's masking, re-checked under all five option sets
(off, both on, cut lookup alone, short-cut alone, the review's hardening), with its removal options off and on, in the
server, grouped, serial and general settings: 117 reads per case, unsealed and sealed, 0 differences, 0 removed values
visible at any position.

**Observation (not a fault of this branch): the S5 fuzzer's own comparison in the `group` setting** (per-subject
writers with the group writer on) reports stored-datom differences on every head (1 run of 2 on `65a851d1b` and on
this branch, 2 on `9f210018f`): the group writer adds `:triplex.entity/retired` markers that the general-writer control
does not, and `s5/fuzz.clj` skips the datom comparison only for append retirement. The differing datoms are those
markers (checked in the first difference). The save line's standing fuzz does not use this setting.

## 3. R6-2 and R6-4

**R6-4 (documentation), corrected.** `rd1/PINNED-1B.md` said, in three places, that a fold "without moves" retracts on a
subject and asserts nothing. A root always holds at least one text (`owner_root.clj` `decode` refuses a root with
none), so every fold moves at least one text onto the subject and the short-cut refuses a subject folded after the
pin. The three places now say so and cite the review. The audit confirms it on data: 5 folds in the owner-head
setting of every attack run (each `+row -row -root` on the subject), 0 violations.

**R6-2 (Info): the reach route's parsed-entity cache.** With every option off, `entity_cache.clj` (on by default, 256
MiB) keys each parsed entity by entity and revision on every `/v2/.../reach` and `reach-many` read, pinned or not
(`reach.clj` `read-entity-recent` and `read-entity-legacy`). It is exact only while no writer changes an existing
entity's rows, retirement markers or owner root in a transaction that does not move its revision. That rule is
stronger than the short-cut's: a transaction that retracts a row and asserts something else on the subject without
the revision (a row moved in, a marker) passes the short-cut's rule, which sees the assertion after the pin, but would
leave the cache's parse stale. **The audit gate covers only the part the two share:** its rule (a) fails a retraction
with no other assertion on the subject, which breaks both; a change that also asserts without moving the revision
passes (a). To make the rest visible the audit prints a report-only count (d): every transaction that touches an
existing subject's rows, markers or root without asserting its revision, folds counted apart (they change no logical
row) and entities born in that transaction left out. On every database audited here (section 2's runs) it found only
the review's planted hypothetical writers (3 row retractions and 2 row assertions per attack run) and the owner-head
folds; no product writer. Second pass: the review ruled (d) a failing rule with those two exceptions,
and added (e); both now fail the gate (section 7.4). First pass, for the record: it was printed but not enforced, because it goes beyond the review's rule and no review has vetted it against every
writer (for example the save ledger's implicit revisions in the grouped settings).

## 4. Gates

Head of the gates: `65a851d1b` merged (`7d7de18c8`), the guard and gate code as committed. The head image
`ce17d18e0b59…` (`tx2-dxthin-jre21:c6cfb1193a536c2c`, engine build from `0959f2507`; the later commits change lab files
only, no gateway source) for every in-memory run; the stack gates on the production gate's native image built from
`adbca8c5f` (`c99f800ef887…`, removed after), started by ID. Evidence in the private evidence folder `DX-RD7/`.

| Gate | Result |
| --- | --- |
| Stored-function identities (`int5/idents.sh` with `INT5_IDENTS_PREFIX=tx2-dxrd7-idents`, `compare-idents.py`) against `65a851d1b` | **70 of 70 equal in each of 13 settings**: the 8 the one branch checks, `TX2_SUBJECT_SAVE=1` alone, and each of `TX2_SUBJECT_NUMERIC_OWNER`, `TX2_SUBJECT_ORDERED_IDS`, `TX2_PINNED_CUT_LOOKUP`, `TX2_PINNED_SHORTCUT` alone; 0 new keys |
| Option-off stored log against `65a851d1b` (`b2-keys/gate.sh`, phase paired) | native log, replies and key store after a shred pass **identical**, with removals and without, unsealed and sealed (4 runs) |
| `rd1/shortcut-gate` (readers off, both on, cut lookup alone, tuned; owner head on) | 92,880 comparisons, **0 differences**; both-on readers 1,522,752 short-cut answers |
| RD5 gate (`rd5/gate.sh`; the tuned readers with both options on) | 30,548 comparisons, **0 differences**; probes finished |
| `srv2/read-cost.sh` (from `957a4f836`; 42,277 grouped saves after the pin, pins 61 to 42,638) | 1,020 comparisons, **0 differences**. Diagnostic times on a busy Mac: old pin, one seat, p50 4.06 ms off, 1.65 cut lookup alone, 1.03 both on, 1.32 tuned; 16 seats 1,156 / 4,038 / 4,016 / 3,659 reads/s (SRV2's run without the guard: 4.86 / 1.30 / 1.56 ms, 1,408 / 4,669 / 4,463 reads/s) |
| The review's targeted tests (`rd6/attacks.clj`), 9 settings, options off and the guard on | 8 tests per setting, 0 failures, 0 errors, both runs; counts in section 1 |
| The review's fuzz hook, guard on, 4 settings | 247,460 comparisons, 0 differences (section 1) |
| Guard against the past view (`guard-main`) | 0 of 43,000 (builder 22) |
| The writers' audit gate, the one command, on this head | **pass** (section 2) |
| Production gate (inside the audit command) | R 840 of 840, S 88 of 88, wide 2 of 2, 0 expired |

## 7. Second pass (2026-11-26): the default flip, rules (d) and (e), the guard's counter, four standing gates

After the second review (`rd6/REVIEW-2.md` at `11303df2a`, the reference flip `exp/DX-RD6-ref-default-flip` at
`2cf72e92c`). New commits on top of `681bd528a`; nothing merged into the one branch.

### 7.1 The server measurement of the guard at 1 billion (the coordinator's figures, 2026-11-26)

A build of `681bd528a` on the session's scripts, one reader core, both options on with the guard; 0 wrong values and 0
errors; 22.1 minutes. Reads a second at 1, 16 and 256 seats, against the unguarded figures from the same machine
earlier the same night:

| Pin | 1 seat | 16 seats | 256 seats |
| --- | --- | --- | --- |
| Old pin, guard | 450.38 (−1.5%) | **435.27 (−3.3%)** | 455.70 (−4.6%) |
| Near the head, guard | 650.28 (−2.3%) | **522.30 (−0.9%)** | 470.45 (−2.0%) |

The review's bar (within 5% of 450 and 527 at 16 seats) is met at −3.3% and −0.9%. **Every difference is inside the
6 to 11% spread measured tonight between two runs of one configuration, so with one sample each the guard's cost
cannot be told from noise.** The guard was confirmed on that run from the staged source (this file's digest) and the
option's readback, not from a runtime counter; section 7.3 adds the counter the next server run needs. The session
build with this hardening merged (`8032cae20`) then ran the full scorecard with both options on and 12 read permits:
0 wrong values in 2,016,505 judged reads.

### 7.2 The default flip

Both options are on unless set to `0`; `1` is on; any other value refuses to start (`IllegalArgumentException:
TX2_PINNED_SHORTCUT must be unset (on), 1 (on) or 0 (off), not "false"`). The values are set in `group_cut_guard.clj`
(the last namespace `main.clj` loads), so `pinned.clj` and `group_cut.clj` keep their definitions and no stored
function's identity moves; every reader of the two vars reads them at call time (`lean.clj`, `reach.clj`,
`reach_late.clj`, `main.clj`'s readbacks; checked by grep). `pinned_test.clj`'s one assertion that assumed the old
default binds the option off itself (the review's change).

**Against the reference flip** (`git diff 2cf72e92c HEAD`): the gateway differs in `group_cut_guard.clj` only, and the
flip's semantics are the reference's (the same `setting` function, the same two `alter-var-root` calls). Differences:
(1) the settings are read before the guard's definitions, not after them (same effect: both run at load, before
`main.clj`'s body); (2) the guard counts what it does and reports it (7.3), which the reference does not. The three
launcher fixes, `pinned_test.clj`, `b2-keys/gate.sh`'s `B2_THIS_ENV`, `int5/idents.sh`'s `@` join and the review's
harness are taken from the reference unchanged.

**Launchers, gates and harnesses that relied on the old default** (`git grep` for the two settings, their `DX_`
names, and every readback of `pinnedShortcut` / `pinnedCutLookup`, read one by one):

| File | What it did | Now |
| --- | --- | --- |
| `ha1/stack.ts` `pinnedReaderEnv` | passed nothing when both were off | always passes both (review's fix) |
| `erase1/local.mjs` | passed them only when one was on | always passes both (review's fix) |
| `thin1/slot.ts` | passed `1` for the tuned card reader, nothing otherwise | `0` for every other reader (review's fix) |
| `xq4/container.sh` | passed `TX2_PINNED_SHORTCUT=${XQ4_PINNED:-0}` and no cut lookup | the cut lookup follows `XQ4_PINNED` too |
| `imp2/gate-run.sh` (the option-off digest, `env -i`) | nothing set; base and branch both off by default | both set `0` on both trees: the write-options record would otherwise differ from the base by the two flags |
| `demo/server-up.sh` G7 | read `=1` from the container's environment as on, anything else as off | unset or `1` is on, `0` off (the gateway's rule) |
| `rd7/clj-run.sh` | the "without the guard" runs left the setting out | they set `TX2_PINNED_CUT_LOOKUP=0` (documented in the script) |
| `stack/up.sh` | always passes `${DX_PINNED_SHORTCUT:-0}` and `${DX_PINNED_CUT_LOOKUP:-0}` | unchanged: explicit; its stacks (the scorecard's included) stay off unless asked. Its own default is a separate decision |
| Checked and unaffected | `rd1/shortcut-gate/container.sh`, `rd5/container.sh`, `rd5/second-reader.sh`, `api1/container.sh`, `rd1/saves-gate/gate.sh` (explicit values); `chk1/read.ts`, `erase1/regression.ts`, `rd1/pinned-ladder.ts`, `v01/adopted-server.ts`, `api1/*.ts`, `rd5/gate.ts` (assert the readback against what their launcher passed); `int3/reach-gate.ts` (its readers come from `stack/up.sh`, explicit); `scale2/mini.sh`, `actv-lazy/act7/miniature.sh`, `v01/study-server.ts`, `xq1/server.ts` (explicit through `stack/up.sh`); in-memory harnesses that switch the vars per read (`rd6/attacks.clj`, `rd7/harness.clj`) | — |

### 7.3 The guard reports itself

`/v2/admin/scan-stats`, map `pinnedShortcut` (that is `pinned/stats`), gains `cutLookupGuard` when the cut lookup is on:
`installed` (the guard is the installed `member-at`), `accepted` (answers from the position's one assertion),
`neverWritten` (answers nil from an empty history) and `fallbacks` (lookups sent to the past view). With the option
off nothing is added, so that readback stays the one branch's byte for byte. Installed by wrapping `pinned/stats` from
`group_cut_guard.clj`, so `main.clj`'s body is unchanged.

**Shown** on the shortcut gate (`rd1/shortcut-gate`, the head's native image, four readers on one PostgreSQL
database; 92,880 comparisons, 0 differences): the reader with both options off reports no `cutLookupGuard` (its
readback is the one branch's); the readers with the cut lookup on (both on, the cut lookup alone, tuned) each report
`installed: true, accepted: 207, neverWritten: 25,806, fallbacks: 0`. That is the counter the server driver lacked on
2026-11-26: a run reads it from `/v2/admin/scan-stats` before and after a window.

### 7.4 Rules (d) and (e), the plants, and the fold test

`rd7/audit.clj` now fails on:

- **(d)** a transaction that changes an existing subject's rows, retirement markers or owner root (asserted or
  retracted) without asserting its revision. Exactly two exceptions, named in the script: an entity born in the
  transaction (its `:triplex.entity/id` is asserted in it), and a fold (the transaction carries
  `:triplex.owner/folded`; counted as `folds`, never a failure). [Third pass: both narrowed, see 8.1.]
- **(e)** a transaction that asserts a subject's revision at or below the value it replaces (the cardinality-one
  retraction in the same transaction names the old one).

**The fold test the review said was owed** (`rd7/harness.clj` `fold-main`, the owner-head setting, run inside G1): six
subjects, three with covering roots; each subject's world read at the head through `/v2/.../reach-many` and every
position through `/v1/.../read`, filling the parsed-entity cache at the subject's revision; then the product's own
`owner-layout/fold!` folds each rooted subject (roots gone, revisions unchanged, checked); then the same reads warm (the
cache as it stands) and cold (`reach/forget!` first). **0 of 12 head reads and 0 of 126 pinned reads differ, warm
against cold and warm against before the fold.** The audit counts the 3 folds under the exception and passes. So the
exception holds for the product's fold.

**Each rule bites with a planted break, and passes clean, in memory and in the production gate:**

| Plant (`RD7_PLANT`) | What it writes | Memory part (server setting) | Production gate | Gate |
| --- | --- | --- | --- | --- |
| `revisionless` (R6-7) | a new row on the subject with most rows, its revision unchanged | 4 of 4 scopes fail (d), 4 counted | the gate's database fails (d) (the empty health database has nothing to plant into); the step exits 1 | fail, exit 1 |
| `revision-back` (R6-6) | one row retracted and the revision asserted one lower (14 to 13 in the production database) | 4 of 4 scopes fail (e), 4 counted | the gate's database fails (e); the step exits 1 | fail, exit 1 |
| none (G1 on this head) | — | 20 of 20 scopes pass; (d) 0, (e) 0 | 2 of 2 databases pass; (d) 0, (e) 0 | pass, exit 0 |

**Product writers on (d) and (e): 0 on both** in every run of this pass: G1 (22 databases, 19,482 transactions), the
attacks of G4 in 9 settings (every product-writer scope), the review's fuzz hook (server and grouped, both scopes of
every point). The only (d) counts anywhere are the review's planted writers, whose scopes already fail (a).

### 7.5 The four standing gates

Each is one command with one exit code and one summary line, on the head's image by ID. Lines for the merge agent's
case file (`$X` = `lab/experiments/EXP-DX1`, `$IMG` the head's image, `$E/$name` a new directory; `$H` = one heavy
token):

```
rd7-g1) env DX_RD7_IMAGE=$IMG "$@" bash $X/rd7/audit-gate.sh $E/$name $E/<this merge's production step>-t1 ;;   # not under $H
rd7-g2) env "$@" $H bash $X/rd7/g2-idents.sh $E/$name <merge base> $IMG ;;
rd7-g3) env DX_B2_IMAGE_ID=$IMG "$@" $H bash $X/rd7/g3-paired.sh $E/$name <merge base> ;;
rd7-g4) env DX_RD7_IMAGE=$IMG "$@" $H bash $X/rd7/g4-attacks.sh $E/$name ;;
```

| Gate | When (the review's rule) | Result on this head (`38e99e6d6`, image `b6fcb53928c1…`) |
| --- | --- | --- |
| **G1** `rd7/audit-gate.sh`: memory (5 writer settings and the fold test) and the production gate's PostgreSQL database, rules (a) to (e) | every merge that changes a writer, a stored function or a write route | **pass**: 22 databases, 19,482 transactions; (a) 0, (b) 0 / 0, (c) 0 of 342 removal transactions, (d) 0 (folds counted apart), (e) 0; fold test: 3 folds, 0 of 12 head reads and 0 of 126 pinned reads differ warm against cold or against before the fold; production gate R 840 of 840, S 88 of 88, wide 2 of 2, 0 expired |
| **G2** `rd7/g2-idents.sh BASE`: identities in the 8 settings plus the options unset, `1`, `0`, and the base setting with `0` | every merge that touches a namespace loaded before `commit.clj`, or the two options | **pass**: 70 of 70 equal to `65a851d1b` in all 12 settings, 0 new keys |
| **G3** `rd7/g3-paired.sh BASE`: both options `0` on this tree; native log, replies, key store | every merge | **pass**: identical to `65a851d1b`, with removals and without (unsealed and sealed in each) |
| **G4** `rd7/g4-attacks.sh`: the review's attacks under the default, 9 settings, every scope audited | any change to `pinned.clj`, `group_cut.clj`, `group_cut_guard.clj`, the short-cut's rule in `cross_index.clj`, the pinned paths of `lean.clj` and `reach.clj` | **pass**: 8 tests per setting, 0 failures, 0 errors; the planted breaks fail the audit (2 per setting, 3 in grouped); every product-writer scope passes (d) and (e) included; the guard's two hypothetical cases 0 of 6 (2 of 6 with `TX2_PINNED_CUT_LOOKUP=0`) |

Also run on this head: the review's fuzz hook under the default, server and grouped (seed 71, 600 steps, unsealed
protection, removals, faults): 31,147 read shapes x 4 option sets, 0 differences, 224,217 short-cut answers, audit and
rule (e) 0; the guard against the past view 0 of 43,000 (builder 22); cost on the toy (diagnostic) -0.03 to +0.02 us per
lookup against the builder.

### 7.6 Side finding (a): no group commit in a scope that declares a protected attribute (not fixed here)

**Cause.** `main.clj` `route-handler-routed`: a save in a database with a protected attribute declared runs inside
`with-privacy-guards`, which takes that database's protected-write guard (`privacy/guard`: a file lock, or the
PostgreSQL authority's lock, so across gateways) and holds it through preparation and commit. Only the "independent"
path skips it: the per-subject writer on (`TX2_SUBJECT_SAVE=1`), no source database, no `erasureSeq` or replay, and
the values unsealed or the sealed envelope shared. While the group writer holds a leader's turn, every other save of
that database waits at the guard, so no group can form.

**Reproduce** (in memory, one heavy token): `DX_RD7_IMAGE=<head image> S5_PROTECTED=sealed bash
lab/experiments/EXP-DX1/rd7/clj-run.sh OUT protection "grouped group"` (`rd7/harness.clj` `protection-main`: five
barrier groups of four saves that write no protected value, then one plain save timed while another thread holds the
guard 800 ms):

| Writer setting | Scope | Groups committed | Plain save while the guard is held |
| --- | --- | --- | --- |
| per-subject writer off, group commit on | none / unsealed / sealed | 5 of 5 / 0 of 5 / 0 of 5 | 9 / **706** / **707** ms |
| per-subject writer on, group commit on | none / unsealed / sealed | the per-subject writer took the saves (no group writer) / the same / 0 of 5 | 11 / 9 / **709** ms |

**What it costs.** Not "group commit off for every protected database": it is off, and every save is serialised
behind one lock across all gateways, whenever saves take the guarded path (per-subject writer off; sealed values
without the shared envelope; a delivery with a source, an `erasureSeq` or a replay). In one database for all accounts,
one account's declaration puts every such save of every account in one queue.

**Smallest fix I would propose.** Let a save that writes no protected value take the independent path whatever the
writer: drop the `subject/enabled` condition from `independent` for such saves. Every save already carries the native
fence `[:db/cas scope :triplex.scope/erasure-seq seq seq]` (`storage.clj` 310), which refuses a save prepared under an
older removal sequence, so the lock adds nothing for them. Saves that write protected values keep the guard. This
touches exactness under removals: it needs its own review and the removal gates (b2-keys, ERA6) before it lands.

### 7.7 Side finding (b): after a restore, a pin from the lost range reads other data with no error (not fixed here)

**What a caller sees** (`rd7/restore_probe.clj`, PostgreSQL, `restore-db` as the project's restore stacks do it: 16
positions backed up, 20 more written and lost, then 30 new saves after the restore; every lost position read for 6
subjects by position, by record clock and as a world):

| Route and pin | Before any new save | After the new saves took the positions again |
| --- | --- | --- |
| `/v1/.../read`, batch, sweep with `recordedPosition` in the lost range | refused, 503 (the position is beyond the snapshot): 20 of 20 | **the new saves' data, no error: 20 of 20** |
| `/v2/.../reach` and `reach-many` with that position | refused: 20 of 20 | **the new saves' data, no error: 20 of 20** |
| `/v1/.../read` with `recordedAt` in the lost range | **the backup head's state, no error: 20 of 20** | **the new saves' data: 20 of 20** (this toy's saves after the restore took the same record clocks, 1016.0 onward; with record times that only move forward the same pins would keep naming the backup head's state) |
| The journal page (`/v2/.../transactions`, `after` = a cursor in the lost range), by reading `journal.clj` `page` | waits or returns nothing until the head passes the cursor | returns only positions above the cursor: the new saves at or below it (11 of the 30 in the probe) are never delivered to that consumer |

Pins at or below the backup head keep their meaning (the review: 304 of 304). The review's 169 of 208 changed answers
are the same effect on its grouped toy. Every option set answers alike, so no read path can notice; this is an
exactness question for the owner, not about the pinned-read options.

**Reproduce:** `node lab/bin/heavy.mjs --label RD7-restore -- bash lab/experiments/EXP-DX1/rd7/restore-probe.sh OUT`
(one lab container on the runtime image `21a67288…` with this checkout's gateway sources; prints `DX-RD7_RESTORE`).

**Smallest fix I would propose: a restore epoch in every pin.** The restore procedure (`era2/stack-restore.sh`, then
`erase/replay-after-restore!`) writes a new epoch and the backup head position B on the scope in one transaction.
Every position the store hands out (save receipts, `write-options`, journal pages and cursors) carries the epoch. A
pinned read or a journal cursor that names an older epoch with a position above B is refused with a typed error
(for example 409 `PinFromBeforeRestore`, naming B); pins at or below B stay valid. Record-clock pins need the lost
clock interval (B's clock to the restore's) stored beside it and the same refusal. Without the epoch a position cannot
be told apart once it is taken again, so no smaller guard is exact.



## 8. Third pass (2026-11-30): rule (d)'s two exceptions narrowed, the third review's plants as proofs

Lab files only (`rd6/REVIEW-3.md`, R6-11 to R6-15). No file under `packages/` changes, so G2, G3 and G4 are not rerun
(diff stat below); G1 is rerun in full because the audit changed.

### 8.1 The narrowed exceptions (`rd7/audit.clj`, rule d)

| Exception | Second pass (what let the plants through) | Third pass |
| --- | --- | --- |
| **Born** (R6-13) | the transaction asserts the entity's `:triplex.entity/id`, so a rename of an existing subject counted as born | the entity has **no datom at all, asserted or retracted, before the transaction** (`d/datoms` of `(d/as-of history (dec t))` on `:eavt e` is empty) |
| **Fold** (R6-11, R6-12) | the transaction carries any `:triplex.owner/folded` datom, so one fold tag exempted every entity in it | only **the owner the `:triplex.owner/folded` datom names**, and only when that owner's live rows (`owner_root.clj` `live`: plain rows less retired and masked IDs, plus the covering root's inline texts) are the **same list before and after** the transaction. Every other entity in a fold transaction is held to the rule. [Fourth pass: the comparison is now the reach parse itself, see 9.] |

The product's fold (`owner_layout.clj` `fold-code`) moves each text verbatim from a version entity to the owner and
retracts the root and the masked rows, so the live list is equal by construction; the fold test (G1, below) checks
that the product's folds still land under the exception.

### 8.2 The third review's plants, unchanged, as proofs

`rd6/r3/` is the reviewer's harness from `d26b3b3f1`, unchanged. `rd7/r3-plants.sh OUT IMAGE [HEAD_CHECKOUT]` runs each
plant through the reviewer's runner (`rd6/r3/clj-run.sh … plant server <plant>`), then gives its log to the gate as
the review did (`RD7_PLANT=r3-<plant> RD7_SETTINGS=" " audit-gate.sh OUT <log>`). It passes only when the clean run
makes the gate exit 0 and every plant makes it exit 1. Both columns ran on the same image (built from this head); the
"before" column mounts a checkout of `ca0bed01e`, whose `rd7/audit.clj` is the second pass's.

| Plant (`R3_PLANT`, `rd6/r3/r3.clj`) | What it writes | Stale reach reads | Gate exit before (`ca0bed01e`'s audit) | Gate exit after (this head) | What the audit says after |
| --- | --- | --- | --- | --- | --- |
| `clean` | nothing | 0 | 0 | **0** | pass |
| `d-old-value` (the review's own) | a subject's old value again, no revision | 2 | — (not rerun; the review: 1) | **1** | (d), 1 count |
| `e-reset` (the review's own) | the revision set back to 1 | 3 | — (not rerun; the review: 1) | **1** | (e), 1 count |
| `born-rename` (R6-13) | a new `:triplex.entity/id` and an old value on an existing subject, no revision | 2 | **0** | **1** | (d), 1 count: `+id +row -id` |
| `fold-other` (R6-11) | a fold tag naming another subject, and an old value on this one, no revision | 2 | **0** (counted as a fold) | **1** | (d), 1 count: `+row` |
| `fold-self` (R6-12) | a fold tag naming this subject, and an old value on it, no revision (its live rows change) | 2 | **0** (counted as a fold) | **1** | (d), 1 count: `+row` |

`DX-RD7_R3_PLANTS pass head 8a9224bf6 gate-exits clean:0 d-old-value:1 e-reset:1 born-rename:1 fold-other:1 fold-self:1`
(13:05 to 13:34 EST). Before (13:34 to 14:08 EST): `clean:0 born-rename:0 fold-other:0 fold-self:0`, the review's codes.
All six plants ran unchanged.

### 8.3 G1 on this head

**Pass, exit 0** (`DX_RD7_IMAGE=<image> bash rd7/audit-gate.sh OUT`, image `129cf83e19a1…`, tag
`tx2-dxthin-jre21:f6ee85f1dd224f92`: the same build inputs as the second pass's image; 13:05 to 13:56 EST). Every
rule is 0 for every product writer, so the narrowing turned no product writer red.

| Part | Databases | Transactions | (a) | (b) retracted / repeated | (c) | (d) | (e) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| memory, server | 4 | 3,558 | 0 | 0 / 0 | 0 of 68 | 0 | 0 | pass |
| memory, serial | 4 | 3,580 | 0 | 0 / 0 | 0 of 68 | 0 | 0 | pass |
| memory, import | 4 | 3,558 | 0 | 0 / 0 | 0 of 68 | 0 | 0 | pass |
| memory, group | 4 | 3,557 | 0 | 0 / 0 (2 positions asserted) | 0 of 68 | 0 | 0 | pass |
| memory, accounts-serial | 4 | 4,162 | 0 | 0 / 0 | 0 of 70 | 0 | 0 | pass |
| production gate's PostgreSQL database (R 840 of 840, S 88 of 88, wide 2 of 2, 0 expired) | 2 | 942 | 0 | 0 / 0 | 0 of 0 | 0 | 0 | pass |
| **total** | **22** | **19,357** | **0** | **0 / 0** | **0 of 342** | **0** | **0** | **pass** |

The fold test (owner-head setting): 3 subjects folded by the product's `owner-layout/fold!`, revisions unchanged, 0 of
12 head reads and 0 of 126 pinned reads differ warm against cold or against before the fold. Its audit puts all 6
of its fold counts under the narrowed exception (the same 6 as the second pass) and 0 under (d): every subject change
the product's fold makes is on the owner it names, with that owner's live rows unchanged. (The transaction count
differs from the second pass's 19,482 because the fuzzer's concurrent interleavings differ from run to run; the seeds
and step counts are the same.)

The gate's own two plants still make it exit 1 on this head (`RD7_PLANT=<plant> RD7_SETTINGS=server audit-gate.sh`,
memory and the production gate each; 14:08 to 14:34 EST):

| Plant | Memory (server) | Production gate | Gate |
| --- | --- | --- | --- |
| `revisionless` | 4 of 4 scopes fail (d), 4 counted | 1 of 2 databases fails (d), 1 counted (the empty health database has nothing to plant into); R 840 of 840, S 88 of 88, wide 2 of 2 | fail, exit 1 |
| `revision-back` | 4 of 4 scopes fail (e), 4 counted | 1 of 2 databases fails (e): revision 14 to 13 | fail, exit 1 |

### 8.4 R6-14: what `accepted` counts (page only, no gateway change)

`cutLookupGuard.accepted` counts every lookup that found exactly one assertion of the position, still standing, with
the asked value. It is incremented **before** the check of that assertion's transaction against the view's t, so it
also counts lookups whose one assertion is newer than the pin: those answer nil, not the assertion's entity. Read it as
"lookups decided by the position's one assertion (answered with its entity, or nil when it is newer than the pin)",
not as "answers from the position's one assertion" (7.3's wording). `neverWritten` (no assertion: nil) and `fallbacks`
(sent to the past view) are as 7.3 says. Splitting the count would change `group_cut_guard.clj` and need G2 and G3
again; left for the merge to decide.

### 8.5 R6-15: where the default applies (page only)

The default (unset or `1` on, `0` off, anything else refuses to start) is applied by `group_cut_guard.clj`, and only
`main.clj` loads it. Every product gateway starts through `main.clj`. A JVM that loads the read code without it keeps
the old rule from `pinned.clj` and `group_cut.clj`: on only with `"1"`, any other value or unset off, no refusal, and
with `TX2_PINNED_CUT_LOOKUP=1` the unguarded lookup (one current-index datom, no history check, no counters). The
setting stays where it is: moving it into `pinned.clj` or `group_cut.clj` would move stored-function identities.

| Peer tool | What it loads | What it does today |
| --- | --- | --- |
| `rd1/pinned-probe.clj` (run by `rd1/pinned-probe-gate.ts`, `rd1/pinned-probe-server.sh`) | `triplex.gateway.storage` and the read path under it | times pinned reads through `storage/read-rows` in a peer JVM; neither launcher passes `TX2_PINNED_*`, so both options are off there |
| AGE1 `bulk.clj`, `gate.clj`, `successor.clj`, `erased_successor.clj` (run by `age1/local.mjs`) | `storage`, `group`, `lean`, `journal`, `erase`, `privacy` | build and check the aged databases (bulk load, pinned and current rows against the tape, successor and erased-successor checks); `local.mjs` passes no `TX2_PINNED_*`, so both options are off there |

Neither reaches a product reader, and both read with the options off, which is the path every gate has checked since
the first pass. Anyone setting `TX2_PINNED_CUT_LOOKUP=1` in such a JVM gets the unguarded lookup.

### 8.6 Diff against the second pass

`git diff --stat ca0bed01e` on this head: 14 files, all under `lab/experiments/EXP-DX1/`: `rd6/r3/` (10 files, 503
lines, the reviewer's, unchanged from `d26b3b3f1`), `rd7/audit.clj` (29 insertions, 16 deletions), `rd7/r3-plants.sh`
(new, 37 lines), one comment line in `rd7/audit-gate.sh`, and this page. **0 lines under `packages/`**: no gateway,
stored function or launcher changed, so G2 (identities), G3 (option-off log) and G4 (attacks) would run on the same
image inputs as the second pass (the image's build-input tag is again `f6ee85f1dd224f92`) and are not rerun; their second-pass results stand.

## 9. Fourth pass (2026-11-30): the fold comparison is the cached parse

Lab files only (`rd6/REVIEW-3.md`, its fourth review at `b611c1fca`). The review found "born" exactly right and "fold"
right in which owner it names but wrong in what it compares: `owner_root.clj` `live` filters retirement markers and the
root's mask out of the plain rows only, and adds the root's inline texts unfiltered, while the parse the cache keeps
(`reach.clj` `parse-entity`) filters every text by them. A fold-tagged marker on an inline text left `live` unchanged
and passed the gate with the reach cache stale at 2 pins (its plant `fold-mark-inline`).

**The fix (`rd7/audit.clj`, `parsed`).** The exception now holds only when the named owner's parse is the same before
and after the transaction, and the parse is **the gateway's own `reach/parse-entity`, called, not copied**: the audit
resolves it on first use (`requiring-resolve`; the gateway's sources are on every gate's classpath) and compares its
`:texts` (the logical texts) and `:json` (what the cache serves) at the view before the transaction and at the
transaction. If the parse declines (row overflow or the row budget), nothing is exempt. Its configuration is the two
attribute IDs it reads (`:row`, `:overflow`); revision 1 and the reach route's row budget (100,000) are passed only to
keep it from declining for a missing revision, and neither is compared.

**The reviewer's new plants, unchanged** (`rd6/r3/` updated from `b611c1fca`: `r3.clj` and `clj-run.sh`, byte for byte).
`rd7/r3-plants.sh` now names each run's mode and setting and its expected gate exit, and adds two legitimate runs:
`root-clean` (the inline-root setup with nothing planted) and `fold-gate` (four 40-field owners folded through the
product's own paths).

Image `f01007b473f7…` built from this head (`28fcbc9f2`; build-input tag again `f6ee85f1dd224f92`).
`rd7/r3-plants.sh` (14:52 to 16:11 EST, most of it queued for a heavy slot):

| Run (`rd6/r3/r3.clj`) | Setting | What it writes | Stale reach reads | Gate exit, fourth review on `e14ba5f20` | Gate exit, this head |
| --- | --- | --- | --- | --- | --- |
| `clean` | server | nothing | 0 | 0 | **0** |
| `d-old-value` | server | an old value again, no revision | 2 | 1 | **1** |
| `e-reset` | server | the revision set back to 1 | 3 | 1 | **1** |
| `born-rename` | server | a new ID and an old value on an existing subject | 2 | 1 | **1** |
| `fold-other` | server | a fold tag naming another subject, an old value on this one | 2 | 1 | **1** |
| `fold-self` | server | a fold tag naming this subject, an old value on it | 2 | 1 | **1** |
| `born-pre-datom` (new) | server | a `:db/doc` entity later given an ID and an old row text | 0 | 1 | **1** |
| `fold-retire` (new) | server | a fold tag on S and a marker retiring its plain row | 2 | 1 | **1** |
| **`fold-mark-inline`** (new) | owner-head | a fold tag on S and a marker retiring one of its 2 inline root texts (`live` list unchanged) | 2 | **0** | **1**: (d), `+retired` |
| `root-clean` (legitimate) | owner-head | the same inline-root setup, nothing planted | 0 | — | **0** |
| `fold-gate` (legitimate) | owner-head | four 40-field owners, roots formed by saves, folded by the owner-head writer, the general writer and `owner-layout/fold!` | — | 0 | **0**: 4 of 4 roots gone, 39 to 40 rows each, 4 folds under the exception, (d) 0 |

`DX-RD7_R3_PLANTS pass head 28fcbc9f2 gate-exits clean:0 d-old-value:1 e-reset:1 born-rename:1 fold-other:1 fold-self:1
born-pre-datom:1 fold-retire:1 fold-mark-inline:1 root-clean:0 fold-gate:0`.

**G1 in full on this head: pass, exit 0** (14:52 to 15:43 EST). 22 databases, 19,340 transactions; (a) 0, (b) 0 / 0,
(c) 0 of 342 removal transactions, (d) 0, (e) 0 in every part (server 3,546, serial 3,568, import 3,560, group 3,578,
accounts-serial 4,146 transactions, 4 databases each; the production gate's PostgreSQL database 2 databases, 942
transactions, R 840 of 840, S 88 of 88, wide 2 of 2, 0 expired). Fold test: 3 folds, 0 of 12 head reads and 0 of 126
pinned reads differ warm against cold or against before the fold, all 6 fold counts under the exception, (d) 0. So the
parse comparison holds every product fold seen here (with `fold-gate`'s 4).

**G4 on this head: pass, exit 0** (`DX_RD7_IMAGE=<image> rd7/g4-attacks.sh OUT` under one heavy token, finished 16:15
EST). 9 settings (server, grouped, owner-head, serial, general, index, import, hints, accounts), 8 tests each, 0
failures, 0 errors; the planted breaks fail the audit (2 per setting, 3 in grouped); every product scope passes the audit
(30 scopes: 3 or 4 per setting).

**Diff.** `git diff ca0bed01e -- packages` on this head is empty (0 lines), so G2 and G3 stand from the second pass
(neither reads `audit.clj`). G4 is rerun because its verdict includes the audit.

## 10. R8-1 (2026-12-01): the plant proof reads each plant's own line

The confirming review of the default-off branch (`rd8/REVIEW-1.md`, R8-1) found that `rd7/r3-plants.sh` judged a
plant by the gate's exit code alone. The gate also exits 1 when the plant's log holds no audit line, so a plant that
stopped before its audit ran counted as caught (the review saw two plants stop at their `case` form and still exit 1).
The same commit is on both branches (`exp/DX-RD7-pinned-read-hardening` and `exp/DX-RD8-pinned-read-default-off`).

**The proof now** (`rd7/r3-plants.sh`, the table of runs and their target rules is in the script):

| A run counts as | Only when |
| --- | --- |
| **caught** (a plant) | its own `DX-RD6R3_PLANT` line (its name) is in its log with `planted: true`; the audit's failures are exactly the rule it targets (`d` for ten plants, `e` for `e-reset`); the gate read at least one database and one transaction, and exits 1 with a failing database |
| **passed** (clean, root-clean, `birth-raw` a real birth, `fold-gate` real folds) | its own result line is there (`birth-raw` with `planted: true`; `fold-gate` with folds counted under the exception); the gate read at least one database and one transaction, no rule is broken, and the gate exits 0 |

Anything else fails the proof and names the run, with the reason (no line of its own, the break not written, the
audit did not run, caught by another rule, the gate's exit). It prints one `DX-RD7_R3_RUN` line per run and a final
`DX-RD7_R3_PLANTS pass|fail` line, and exits with that verdict. `rd6/r3/r3.clj` is the reviewer's from `d89479cb1`,
unchanged: it adds the fifth review's `fold-swap-markers` and `fold-root-mask`. 15 runs: 11 plants (`d-old-value`,
`e-reset`, `born-rename`, `fold-other`, `fold-self`, `born-pre-datom`, `fold-retire`, `fold-mark-inline`,
`mark-inline`, `fold-swap-markers`, `fold-root-mask`) and 4 legitimate shapes.

**Shown** (2026-12-01, 02:12 to 02:16 EST, the lab runtime image with each head's gateway sources mounted):

| Run | Result |
| --- | --- |
| Every run on the default-off head (`b92b070a3`) | **exit 0**: 11 of 11 plants caught for their own rule (all `planted: true`; `e-reset` by (e), the rest by (d); stale reach reads 0 to 3), 4 of 4 legitimate runs passed (12 to 28 audited transactions, 0 failures) |
| Every run on the hardening head (`0e4541000`) | **exit 0**: the same 11 caught, the same 4 passed |
| `fold-retire` from a copy of `rd6/r3` with its case renamed (`R3_DIR`), with `clean` | **exit 1, `failed: ["fold-retire"]`**: no `DX-RD6R3_PLANT` line of its own, the audit did not run (0 databases). The gate itself exited 1 here, which the old proof counted as caught |
| `e-reset` pointed at rule (d) (`R3_TARGETS="e-reset=d"`), with `clean` | **exit 1, `failed: ["e-reset"]`**: "caught by rules ['e'], not its target (d)" |

**The same weakness elsewhere** (a verdict that a step which did not run could also produce):

| Script | Verdict |
| --- | --- |
| `rd7/audit-gate.sh` (G1) | **carries its verdict**: each memory setting needs exactly one audit line and the fuzzer's own `pass: true`; the fold test needs its `DX-RD7_FOLD` line with `pass: true`; the production part needs exactly one audit line; and every step's exit status is folded in. A step that did not run fails it |
| `rd7/g4-attacks.sh` (G4) | **fixed**: it checked only the tests whose audit line was present, so a planted test that never opened its scope was not noticed. It now requires each planted test present and caught in every setting (the two raw-retraction tests, and the grouped one in `grouped`) and at least one product-writer scope audited. Checked on the earlier G4 logs: they pass; with one planted test's lines removed, it fails naming the test in each setting |
| `rd7/g2-idents.sh` (G2), `rd7/g3-paired.sh` (G3) | **carry their verdicts**: G2 needs 12 settings compared and 12 equal; G3 needs at least 2 comparisons, all identical |
| `rd7/clj-run.sh` | **carries**: its exit is each JVM's (the harness exits by its own verdict); the line it prints is display only |

## 11. R8-4 (2026-12-01): each plant run bound to the gate's audit of its own database

The DX-RD6 confirmation of R8-1 found R8-4: a legitimate run passed the proof on a database it never wrote (its
`clean` run deleted its own database and created another holding one transaction; the gate audited that one, found
nothing, and the run counted as passed). The lab repairs builder closed it on `exp/DX-TH3-lab-repairs` (`cb6806a8a`);
the TH3 review (`th3/REVIEW-1.md`, `93cf92ec7`) ruled the change fit and said it must land here, not there (TH3R-4).
The changed files are taken whole from `cb6806a8a`, one commit on each read-options branch (four files here, which
equal the default-off branch's; the default-off branch also takes the two `rd8/` files):

- `rd6/r3/r3.clj`: each run's own line (`DX-RD6R3_PLANT`, `DX-RD6R3_FOLD_GATE`) carries its database name and the
  transaction count of the audit it ran in-process.
- `rd7/audit-gate.sh`: for an `r3-` plant, the gate keeps its per-database audit lines (`databaseAudits`); no other
  caller sees a change.
- `rd7/r3-plants.sh`: a run counts only with exactly one gate audit of its own database, at its own transaction count
  and with its own rule list; runner and gate exit codes are required; every requested run must be reported; a plant
  can never be reclassified as a legitimate run. Any of `R3_DIR`, `R3_TARGETS`, `R3_PLANTS` or `R3_SRC` makes the
  final line `DX-RD7_R3_DIAGNOSTIC` (not the standing `DX-RD7_R3_PLANTS`), and the line states each of them that is
  set. The standing proof needs an image built from the head (`R3_SRC` mounts sources over another image).
- `rd6/fleet.clj`: identical refusals are now counted in `unavailable` too (TH3R-6: `unavailable` figures before
  2026-12-01 counted only differing refusals and are not comparable with new ones).

**Runs** (each head's own image, built by `engine.mjs` and started by ID; 03:30 to 04:51 EST; the hardening head's standing proof ran with each heavy step held while a merge step waited for a slot (a `node` shim on the run's `PATH`)):

| Run | `exp/DX-RD8-pinned-read-default-off` (`338fc3183`) | `exp/DX-RD7-pinned-read-hardening` (`1393f5e1a`) |
| --- | --- | --- |
| The standing proof, all 15 runs | **`DX-RD7_R3_PLANTS pass`**, exit 0: 11 plants caught for their own rule, 4 legitimate runs passed, each bound to its own database (12 to 28 transactions) | **`DX-RD7_R3_PLANTS pass`**, exit 0: the same 11 caught and 4 passed |
| The fooling copy's `clean` (the review's `rd8/r1/fool-r3.py`: after its own line, it deletes its database and creates another holding one transaction) | **`DX-RD7_R3_DIAGNOSTIC fail`, exit 1, `failed: ["clean"]`**: "expected one gate audit of <its database> with 14 transactions, got []". The gate itself passed (exit 0: 1 database, 1 transaction, `rd8-fool-other`) | the same: fail, exit 1, `clean` named |
| The fooling copy's `d-old-value` (a harmless transaction instead of the break) | fail, exit 1: "caught by rules none, not its target (d)" | the same |
| The fooling copy's `fold-other` (stops before the audit) | fail, exit 1: "the audit did not run (… 0 audit lines …)" | the same |
| The fooling copy's `fold-self` (breaks (d) and (e)) | fail, exit 1: "caught by rules ['d', 'e'], not its target (d)" | the same |
| A subset run (`R3_PLANTS=e-reset`) | **only `DX-RD7_R3_DIAGNOSTIC pass`**, exit 0, with `"R3_PLANTS":"e-reset"` and `missingControls: ["clean","root-clean"]`; no `DX-RD7_R3_PLANTS` line | the same |

The fooling runs went one plant per call, so each line also states `R3_DIR` and `R3_PLANTS`. Pass mark of the proof:
its exit status, with the final line's tag saying which kind of verdict it is.

## 5. Reproduce

One ordinary heavy token per in-memory command (the audit command takes its own); `DOCKER_HOST` names the lab VM;
`IMG` is an image built from the head (`DX_JAVA=21 node lab/bin/engine.mjs build --lane datomic --holder DX-THIN1
--variant-receipt <new path>`).

```
node lab/bin/heavy.mjs --label DX-RD7-guard -- env DX_RD7_IMAGE=$IMG RD7_ENV=TX2_PINNED_CUT_LOOKUP=1 bash lab/experiments/EXP-DX1/rd7/clj-run.sh OUT guard grouped
node lab/bin/heavy.mjs --label DX-RD7-attack -- env DX_RD7_IMAGE=$IMG RD7_ENV=TX2_PINNED_CUT_LOOKUP=1 bash lab/experiments/EXP-DX1/rd7/clj-run.sh OUT attack "grouped server ownerhead serial general index import hints accounts"
node lab/bin/heavy.mjs --label DX-RD7-attack-off -- env DX_RD7_IMAGE=$IMG bash lab/experiments/EXP-DX1/rd7/clj-run.sh OUT attack grouped
DX_RD7_IMAGE=$IMG bash lab/experiments/EXP-DX1/rd7/audit-gate.sh OUT                       # the gate
DX_RD7_IMAGE=$IMG RD7_PLANT=row RD7_SETTINGS=server bash lab/experiments/EXP-DX1/rd7/audit-gate.sh OUT       # must fail
DX_RD7_IMAGE=$IMG RD7_PLANT=position RD7_SETTINGS=grouped bash lab/experiments/EXP-DX1/rd7/audit-gate.sh OUT # must fail
```

Third pass: the review's plants as proofs, on an image built from the head (one heavy token per plant):

```
DOCKER_HOST=<lab VM socket> bash lab/experiments/EXP-DX1/rd7/r3-plants.sh <new dir> $IMG            # fourth pass: 8 plants 1, clean, root-clean and fold-gate 0
DOCKER_HOST=<lab VM socket> R3_PLANTS="clean born-rename fold-other fold-self" \
  bash lab/experiments/EXP-DX1/rd7/r3-plants.sh <new dir> $IMG <checkout of ca0bed01e>               # before: all 0
```

## 6. Not tested

- Anything at scale or on storage timings: every run is a Mac toy, in memory except the production gate and the three
  stack gates. The guard's cost at 1 billion (one history seek that may load a history segment) is not measured; the
  server session's A1 step should measure the cut lookup alone with the guard (condition 3).
- The PostgreSQL side of the audit on the save line's fourth pass as it stood (`9f210018f`) and on the removal line:
  their audits ran in memory with their own sources; a production gate needs their own checkout and image, and running
  it would have changed them (the audit lives on this branch). `65a851d1b` contains the fourth pass, and its production
  gate is the one this branch ran (the audit's code does not touch the gateway).
- The review's index test on `9f210018f`: that head has no `cross_index.clj`, so the test errors there (1 error per
  setting), not an audit result.
- The guard under the review's mixed fleet (several gateways on one PostgreSQL database while writers run) and under
  real older builds: not run; the shortcut and RD5 gates run three or four readers with the options on beside readers
  with them off on one PostgreSQL database, with the guard installed in every reader that has the cut lookup on.
- Excision: the audit cannot see datoms an excision removed from the log (no product writer excises; it would remove
  them from every view alike).
- Rule (d) as a failing rule: printed only (section 3).
- Second pass, not tested: the mixed fleet and real older builds beside the flipped build (the review ran its
  fleet on the reference flip); stored-function identities on the removal line merged with this branch (G2 must run
  when the two meet); sealed values with the shared envelope in the protection probe; the journal page after a
  restore was read from the code, not measured (the probe's page parser returned nothing).
