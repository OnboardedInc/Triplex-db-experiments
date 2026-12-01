# Confirming review of the pinned-read options off by default (DX-RD8, `cf2575c55`)

Reviewer's page, branch `exp/DX-RD6-pinned-read-review`. Pin: `origin/exp/DX-RD8-pinned-read-default-off` at
`cf2575c55` (read from the remote at 01:21 EST on 2026-12-01, the same head the coordinator read at 00:56). It is
`4efbf5e02` (ruled fit with both options on, `rd6/REVIEW-3.md`, fifth review) merged with the one branch at `53f131393`.
Written 2026-12-01 from 01:20 to 02:10 EST. Mac, toy sizes; every time below is a diagnostic. The builder's page is
`rd8/DEFAULT-OFF.md`; its gates were taken as claims and rerun here.

## Verdict

**Fit to merge onto the one branch as the default-off form.** With both options unset, the gateway takes the one
branch's code path: this is shown by reading, not only by equal samples. With both set to `1`, it holds exactly the
state of the branch I ruled fit. Every question below was confirmed by my own runs, with no product finding.

**One lab finding to fix before the plant proof counts as a standing gate (R8-1, low).** `rd7/r3-plants.sh` judges
each plant by the gate's exit code alone. A plant whose set-up stops before the audit runs also makes the gate exit 1
("0 audit lines"), so a broken plant counts as caught. This happened in this review: two of my fifth review's plant
names, run with the `r3.clj` the pin carries, stopped at the plant's own `case` form, and the gate exited 1 for both.

**Conditions:**
1. R8-1 is fixed (the proof requires each plant's own `DX-RD6R3_PLANT` line with `planted: true`, and the rule the
   plant targets among the audit's failures), or the merge agent reads those lines by hand for each plant.
2. The rechecks in section 7 run on the merge onto the newer one branch.

**Standing gate for this line:** the eight commands in section 7, run against the one branch's head before the merge.

## How I checked

- **Image:** my own image from the pin, `sha256:5e891e083841…` (engine build, tag `tx2-dxthin-jre21:fc7af1b94eb198ec`,
  the same build-input tag as the builder's), started by ID. Its `/opt/gateway/src` and `codec-spec.json` are
  byte-identical to the pin's tree (`diff -r`, `cmp`).
- **Slots:** one heavy slot, one step at a time, at the default poll interval. Before each step a script checked that
  no `heavy.mjs --label DX-INT` process was waiting without a slot. Before each container it checked that the newest
  `DX-INT*` folder's `gates/queue.log` did not end in `REFUSED-ROOM`. From 01:54 it also checked that no merge
  scorecard step (`heavy.mjs --label DX-INT…-card-`) existed, on the coordinator's order. One step was held: G1's
  in-memory part, from 01:53:55 to 02:00:54, while the merge's scorecard was refused room and then ran (it exited 0
  at 02:00:50).
- **Memory:** at most 5 GiB of the pool at once. The largest was the fleet: storage at 2.5 GiB and three gateways at
  800 MiB each.
  - **The fleet's 4.9 GiB was held when the merge's scorecard was refused room**, at 01:50 and 01:53 (15.66 GiB
    reserved of 19).
  - My fleet had started at 01:46, while nothing was refused. Its containers came up in phases, and the check ran only
    before the step, not before each phase.
  - The fleet ended on its own at 01:53:55, and the coordinator was told at 01:54.
- **Names:** containers `tx2-dxrd6r-*`, label `dx-rd6=rd8r1`. My scripts are in `rd8/r1/` on this branch. Evidence is
  in the private evidence folder `DX-RD6-6/`.

## 1. The diff against `4efbf5e02`, less what `53f131393` brought: confirmed

**Method:** `git merge-tree --write-tree 53f131393 4efbf5e02` gives the merge with no hand edits. It is tree
`039474eb1`, with one conflict, in `main.clj`'s namespace list. I diffed that tree against the pin: 12 files, exactly
the builder's list.

| File | What the pin changes against the plain merge |
| --- | --- |
| `group_cut_guard.clj` | `setting` only: `"1"` on, `nil` or `"0"` off, anything else refuses; the refusal's text; the comment. The code lines are the three in `case` and nothing else |
| `main.clj` | the conflict resolved: `removal-scope`, then `group-cut-guard` last; the guard's comment reworded |
| `demo/server-up.sh` | G7: only `=1` counts as on |
| `rd7/clj-run.sh`, `rd7/g4-attacks.sh`, `rd7/harness.clj` | a comment; G4 sets both options to `1` and requires the guard installed; the harness prints which lookup ran |
| `rd8/` (5 files, new), `v01/READINESS.md` (4 lines) | lab |

**Also checked:**
- `git diff 53f131393 cf2575c55 -- packages` is 3 files: the guard (new, 66 lines), `main.clj` (+5/-1: one require
  and its comment) and `pinned_test.clj` (+2/-1, a `with-redefs` of the option to false).
- `rd7/audit.clj` is unchanged from `4efbf5e02` (0 bytes of diff).
- `rd6/r3/` is unchanged from `b611c1fca` (0 bytes of diff).

No finding.

## 2. Both unset equals the one branch: confirmed, by reading and by runs

**By reading: unset runs the one branch's code, not just equal on a sample.**
- **One extra namespace, loaded last.** The pin's gateway is `53f131393`'s plus one namespace, loaded last by
  `main.clj`.
- **Loading it changes no state outside itself.** With both options unset, `setting` returns false twice.
  `alter-var-root` writes false into `pinned/enabled` and `group-cut/current-lookup`. Those are the values the two
  vars already hold from `pinned.clj` and `group_cut.clj` (`(= "1" nil)` is false). The `when` that installs the guard
  and wraps `pinned/stats` does not run.
- **What it leaves behind is unreachable.** The load leaves six vars in the guard's own namespace: `setting`,
  `unguarded`, three counters and `member-at`. The guard's `member-at` is referred to only inside that `when` body.
  Nothing else in product code names the namespace except `main.clj`'s require.
- **Every reader takes the one branch's branch.** The two options are read at call time:
  - `lean.clj` 137, `reach.clj` 277, `reach_late.clj` 50 and `group_cut.clj` 15 read them;
  - `main.clj` 192 only reports them;
  - with false, each of these takes the one branch's branch.
- **Loading order changes nothing.** The guard loads no namespace that was not already loaded: it requires
  `datomic.api`, `group-cut` and `pinned`, and `lean` and `reach` have loaded them before.
- **The only difference from the one branch is at start, and only for nine values.** For the values that refuse to
  start, the one branch starts with the option off and this branch refuses (section 4). Unset, `0` and `1` start on
  both.

**By runs** (all with both options unset, against `53f131393`):

| Check | Result |
| --- | --- |
| What a gateway JVM holds after loading `main.clj` (`rd8/r1/state.clj`, in `rd8/r1/flip-run.sh`) | `shortcut false`, `cutLookup false`; `group-cut/member-at` is `triplex.gateway.group_cut$member_at` and is the original the guard saved; `pinned/stats` has 3 keys (`asOfAnswers`, `currentAnswers`, `enabled`), no `cutLookupGuard`. The same with both `0`, and with either one `0` alone |
| Stored log, replies, key store (the key gate's paired phase, options unset, my image) | **identical**: native log, replies and key store after a shred pass, with removals and without (2 of 2) |
| The gateway's Clojure suites (key gate, base's list on both sides) | **equal**: 93 tests, 236,387 assertions, 0 failures, 1 error (`http-route`) on each; `sweep-shapes-test` 1 / 89 on each |
| The reader byte for byte (fresh readers: `53f131393`'s sources nothing set, against the pin nothing set; the fleet's database, section 6) | **0 of 9,047 responses differ in a byte**, all 200. That includes write-options (both `pinnedShortcut false`, `pinnedCutLookup false`) and the scan-stats readback (1,315 bytes each, no `cutLookupGuard`) |

## 3. Both `1` equals the branch I ruled fit: confirmed

**By reading:** `setting("1")` is true on the pin. `setting(nil)` is true on `4efbf5e02`. The rest of
`group_cut_guard.clj` is the same code on both. So with both options at `1`, the guard installs itself and wraps the
readback exactly as `4efbf5e02` does with nothing set.

**By runs:**

| Check | Result |
| --- | --- |
| What the JVM holds, both `1` | both on; `group-cut/member-at` is the guard's (`group_cut_guard$member_at`); `pinned/stats` has `cutLookupGuard`; scan-stats `{installed: true}` |
| `TX2_PINNED_CUT_LOOKUP=1` alone | the guard installed, the short-cut off |
| `TX2_PINNED_SHORTCUT=1` alone | the short-cut on, no guard, `member-at` the original |
| The reader byte for byte (fresh readers: the pin with `4efbf5e02`'s `group_cut_guard.clj`, nothing set, against the pin with both `1`) | **0 of 9,047 responses differ in a byte**, all 200. The scan-stats readback is 1,404 bytes each and the same `pinnedShortcut` map: 171,566 current and 124,380 as-of answers, and `cutLookupGuard {installed: true, accepted: 0, neverWritten: 0, fallbacks: 0}` on both |
| G4 (`rd7/g4-attacks.sh`, which sets both to `1`) | **pass**: 9 settings, 8 tests each, 0 failures, 0 errors. **In every setting the JVM reports `installed: true` and `attacksBaseIsGuard: true`**, with `cutLookup` and `shortcut` true. Planted breaks fail the audit (2 per setting, 3 in grouped); 30 product scopes pass |

**G4 tests the guarded lookup, and fails if it does not:**
- `rd6/attacks.clj` captures `group-cut/member-at` at load as its base lookup (`:on` and `:cut` modes).
- The harness compares that captured function with the guard's `member-at`.
- G4 fails unless both checks hold in every setting.
- A caller's `RD7_ENV` is appended after `G4_ENV`, so `TX2_PINNED_CUT_LOOKUP=0` there would win. G4 would then fail on
  its own check, not pass quietly.

The builder's comparison commit for the "on" pair (`5b62ac81f`) is not on the remote. My fleet script builds the same
tree on the fly: the pin's sources with `git show 4efbf5e02:…/group_cut_guard.clj` written over the guard.

## 4. The start-up table and peer tools

**The gateway** (`rd8/r1/flip-run.sh`: each case starts `clojure.main -m triplex.gateway.main` on my image):

| Value at start | Result |
| --- | --- |
| both unset; both `0`; `TX2_PINNED_CUT_LOOKUP=0` alone; `TX2_PINNED_SHORTCUT=0` alone | starts, both off, no guard, no `cutLookupGuard` |
| `TX2_PINNED_SHORTCUT=1` alone | starts, the short-cut on, no guard |
| `TX2_PINNED_CUT_LOOKUP=1` alone | starts, the guard installed, the short-cut off |
| both `1` | starts, both on, the guard installed |
| `TX2_PINNED_SHORTCUT` = `false`, empty, `on`, `true`, `01`, ` 1`; `TX2_PINNED_CUT_LOOKUP` = `false`, empty, `off` | **refuses to start**, exit 1, `IllegalArgumentException` from `group-cut-guard/setting` (9 of 9) |

**A peer JVM** (`state.clj` mode peer: loads `storage`, `reach`, `reach-late` and `lean`, not `main.clj`):

| Value | Result |
| --- | --- |
| unset, `0`, `false`, empty | both off; the guard not loaded; `member-at` is `group_cut$member_at` |
| `1` | **both on, with the unguarded lookup** (`group_cut$member_at`; the guard is not loaded) |

**Where the two rules now disagree in effect: one setting only.**
- **The one case.** `TX2_PINNED_CUT_LOOKUP=1` in a JVM that loads the read code without `main.clj` gets the builder's
  original lookup. That lookup is one current-index seek with no history check and no counters. A gateway given the
  same value gets the guard.
- **Unset no longer disagrees.** On `4efbf5e02`, unset itself disagreed: a gateway ran on, a peer ran off. That is
  gone.
- **The other nine values are not a quiet disagreement.** A gateway refuses to start; a peer runs off. No running
  reader answers differently because of them.
- **No tool on the merged tree hits the one case.** The JVMs that load the read code without `main.clj` are
  `rd1/pinned-probe.clj` and AGE1's tools, and neither passes `TX2_PINNED_*`. The S5 harness, the XQ4 gate, the fleet
  driver and the audit (through the harness) all load `main.clj`, so they get the gateway's rule.
- **Every launcher passes only `0` or `1`:**
  - `erase1/local.mjs` and `ha1/stack.ts` check the value;
  - `stack/up.sh` defaults to `0`;
  - the removal line's 13 stack scripts pass `0` explicitly.
- **Page only, not a merge condition.** The builder's page and `rd7/HARDENING.md` 8.5 already state this.

## 5. The merge with the removal line: confirmed

**Load order.**
- `main.clj`'s namespace list now ends `… batch, removal-scope, group-cut-guard`.
- `removal-scope`'s own rule is to load "after every installed function's code has been read". That still holds: the
  guard defines no stored function and loads no namespace that was not already loaded.
- The load fix's hook (`answer-path-namespaces`) loads its namespaces at `serve!`, after all of `main.clj`'s requires,
  and none of them reads the two options or `member-at` at load.

| Check | Result |
| --- | --- |
| G2 identities (`rd7/g2-idents.sh OUT 53f131393 <my image>`: the 8 writer settings, the options unset, both `1`, both `0`, and the base setting with `0`) | **72 of 72 equal in all 12 settings**, 0 differ, 0 missing, 0 new keys |
| Identities after a served start (the key gate's `lr1` `idents` step: `serve!` first, a fresh gateway's first requests, then every variable; 12 settings) | **81 of 81 variables equal in all 12**, 0 differ, 0 missing, 0 new. Installed stored functions equal per scope (lean 3 to 6, legacy 1 to 4). `LR1R_COMPARE OK`. `account-claims` loaded first against loaded by the hook: equal (5 keys) |
| The load fix, first command (`B2_GATE_PHASES="paired suites lr1"`, `LR1_STEPS` every step but `race`, against `53f131393`) | **exit 0**. Static inventory: 186 sites, 104 symbols, the list 104, nothing new or gone; plants 9 of 9 caught. After the hook only `layout-replay/run!` (the named exception) is unbound. Served 2 of 2: 64 answers, 0 wrong, 0 unbound at the first accept. Entries 7 of 7: 104 tracked, 0 unbound at `run-jetty`. `hook2`: `double 0`, `claims-double 0`, `c-lost 0`. Throws: 4 JSON answers and none with exception text; observer 8 JSON, none leaking; `ha-shared` 500 JSON |
| The load fix, second command (`B2_GATE_PHASES=lr1 LR1_STEPS=race`, control `060ad0fdd`) | **exit 0**. **The control is broken as it must be:** `lost-always` escapes the handler and Jetty answers its HTML page with the exception's text; `lost-once` is planted and answered 500 `GatewayError`; `hooked` loads `failures`, `outcome` and `reply` during requests. **This head:** every case answers the typed 409, and the two-thread loop is 0 of 1,600 wrong. The control's own loop had 0 wrong this run, which the step does not require, as `v01/READINESS.md` notes |

## 6. The audit gate and its plants; the mixed fleet

**The audit is unchanged.** `rd7/audit.clj` is byte-identical to `4efbf5e02`'s. The one branch's `era3/rd7-audit.clj`
(committed with the removal review's tools, `1bf5ce657`) is byte-identical to it too.

**Every plant through the gate's own command** (`rd6/r3/clj-run.sh` on my image, then `rd7/audit-gate.sh OUT <log>`
with `RD7_SETTINGS=" "`, as `rd7/r3-plants.sh` does):

| Plant | Gate exit | The plant's own line |
| --- | --- | --- |
| clean | **0** | `planted: false`, 0 violations |
| `d-old-value`, `fold-other`, `fold-self` | **1** each | `planted: true`; rule (d), revisionless `+row`; 2 stale pins each |
| `e-reset` | **1** | rule (e), 1 regression; 3 stale pins |
| `born-rename` | **1** | rule (d), `+id +row -id`; 2 stale pins |
| `born-pre-datom` | **1** | rule (d), `+id +row`; 0 stale pins |
| `fold-retire` | **1** | rule (d), `+retired`; 2 stale pins |
| `birth-raw` (legitimate) | **0** | `planted: true`, 0 violations |
| root clean | **0** | 2 inline texts, 0 violations |
| `fold-mark-inline` | **1** | rule (d), `+retired`; 2 stale pins |
| `fold-swap-markers`, `fold-root-mask` (my fifth review's), run with the pin's `r3.clj` | **1 each, for the wrong reason** | **no plant line:** the pin's `r3.clj` (`b611c1fca`) predates these two names, and the run stopped at the plant's `case` form (`IllegalArgumentException`, `r3.clj:253`). The gate exited 1 on "0 audit lines". This is R8-1 |
| the same two, with the `r3.clj` that defines them (this branch), and root clean again | **1, 1, 0** | `planted: true`, rule (d). `fold-swap-markers`: `+retired -retired`, 0 stale pins, as in the fifth review. `fold-root-mask`: `+root -root`, 2 stale pins. Root clean: 0 violations |
| a real fold of four 40-row owners (`fold-gate`, legitimate) | **0** | 4 rooted, 4 roots gone, 39 to 40 live rows, 4 folds under the exception, (d) 0 |

**The fold tests pass.**
- My fold test (`r3` `fold-main`): 0 of 105, 0 of 105 and 0 of 110 reads differ warm against cold; 8 folds under the
  exception; 0 pins before the fold changed.
- G1's fold test (`rd7/clj-run.sh fold ownerhead`, options unset): **pass**. 3 folds; 0 of 12 head reads and 0 of 126
  pinned reads differ, warm against cold and warm against before the fold; 6 fold transactions counted under the
  exception; (d) 0.

**G1's in-memory part** (`rd7/clj-run.sh fuzz` in the gate's five settings with its S5 settings: seeds 31 and 32, 600
steps, 2 rounds, 4 threads of 60, unsealed protection, removals, faults, value types; options unset). The audit
passes in every setting, and so does the fuzzer's own flag:

| Setting | Databases | Transactions | Removal transactions | Violations ((a) to (e)) | Saves (serial + concurrent) |
| --- | --- | --- | --- | --- | --- |
| server | 4 | 3,570 | 68 | 0 | 1,954 |
| serial | 4 | 3,594 | 68 | 0 | 1,954 |
| import | 4 | 3,576 | 68 | 0 | 1,954 |
| group | 4 | 3,595 | 68 | 0 (5 grouped positions asserted, none retracted or repeated) | 1,954 |
| accounts-serial | 4 | 4,246 | 76 | 0 | 2,296 |
| **total** | **20** | **18,581** | **348, 0 retracting a subject's datom** | **0** | **10,112** |

The group setting's S5 comparison printed 2 differing (the builder's run: 1). By `rd7/harness.clj`'s own comment, that
count is the retirement markers the group writer adds and the general-writer control does not, and it stays the save
line's gate's to judge, not this one's.
I did not rerun G1's PostgreSQL production step: it needs a package build, and the fleet below audits a PostgreSQL
database with removals.

**The mixed fleet** (`rd8/r1/mixed-run.sh`):
- **Writer:** one PostgreSQL database and transactor; the writer is `53f131393`'s sources on my image, the builder's
  per-subject settings.
- **Fleet A:** reference reader "off" (`53f131393`, nothing set) and reader "on" (the pin, both `1`).
- **Fleet B:** the same writer and reference, with reader "unset" (the pin, nothing set).
- Each fleet runs `rd6/fleet.clj` for 60 seconds, comparing every pinned read with the reference.
- **Then two sweeps** on fresh readers over fleet B's database.

| Run | Compared | Differences | What else it showed |
| --- | --- | --- | --- |
| Fleet A: off against on (both `1`) | 58,414 (16,850 in the final sweep) | **0** | 6,183 saves, 6,082 committed, 77 removals. The on reader gave 346,666 current and 341,505 as-of answers, with the guard installed (accepted 0, never written 0, fallbacks 0: this writer saves no grouped positions). The audit of the database **passes**: 6,169 transactions, (a) to (e) 0, 77 removal transactions, 0 retracting a subject's datom |
| Fleet B: off against unset | 55,170 (16,763) | **0** | 6,149 saves, 6,047 committed, 77 removals. The unset reader reports `enabled: false` and no guard, as the off reader does. The audit **passes**: 6,134 transactions, (a) to (e) 0, 77 removal transactions, 0 retracting a subject's datom |
| Sweep unset (section 2) | 9,047 requests | **0 bytes** | — |
| Sweep one (section 3) | 9,047 requests | **0 bytes** | — |

**Counted apart:**
- Reads that one side answered 503 `ErasureFrontierUnavailable` around a removal: 76 in A, 68 in B, on both sides.
  The review's harness counts these apart on every reader.
- The one branch's writer refused 101 and 102 saves with that 503. The harness counted 360 and 378 write exceptions.
  The builder's run counted 321, the same shape. These come from the writer and the harness, which are the same for
  every reader, not from the readers under review.

## 7. Verdict, conditions, the standing gate, and what a merge onto the newer one branch must recheck

**Verdict: fit to merge onto the one branch as the default-off form**, under the two conditions at the top (R8-1, and
the rechecks below on the newer head).

**The standing gate for this line** (run against the one branch's head before the merge, `BASE`, on an image built
from the merged head, every option unset unless a command sets its own):
1. `rd8/paired-unset.sh OUT BASE`: stored log, replies and key store identical, with removals and without.
2. `rd7/g2-idents.sh OUT BASE IMAGE`: equal in all 12 settings, 0 new.
3. The key gate's `lr1` steps other than `race` against `BASE` (with its `idents` step: equal after a served start,
   0 new), and the `race` step alone with its control at `060ad0fdd`.
4. The reader byte for byte: unset against `BASE`'s sources; both `1` against the merged tree with `4efbf5e02`'s
   `group_cut_guard.clj` (`rd8/r1/mixed-run.sh` or `rd8/mixed-run.sh`; mine stays within 5 GiB).
5. `rd7/audit-gate.sh OUT` (G1) on the merged tree.
6. The plants, with R8-1 fixed: `rd7/r3-plants.sh`. Every plant must print its own line with `planted: true` and fail
   on the rule it targets, and the clean and legitimate runs must exit 0. Add my fifth review's two plants with the
   `r3.clj` that defines them.
7. `rd7/g4-attacks.sh OUT`: both options at `1`, the guard installed in every setting.
8. The start-up table (`rd8/r1/flip-run.sh`): 7 values start as above, 9 refuse.

**What a merge onto the newer one branch must recheck.** The queue ahead of this line, read from the remote at 01:30:
the row-text fix (`exp/DX-RT1-row-text-equals-row` `b022fcd96`), the journal-text branch (`exp/DX-RT2-journal-text-protected`
`d2c37a899`), the test repairs (`exp/DX-TH1-test-hygiene` `2d2260a0c`), the derived copies (`exp/DX-ERA8-derived-copies-on-one-branch`
`ed7df9601`), and the removal fixes (`9aec768ca`, `46eac5955`).

**Trial merges with the pin** (`git merge-tree --write-tree cf2575c55 <branch>`):
- With `b022fcd96`, `2d2260a0c`, `ed7df9601`, `9aec768ca` and `46eac5955`: **clean**.
- `d2c37a899` conflicts in `storage.clj`. It forked from `f3d229a76`, and the conflict is with the removal line's
  `storage.clj`, not with this line, which does not touch that file.
- None of the five touches `main.clj`'s namespace list, so `group-cut-guard` stays last after each merge.

**What to recheck after each one lands:**
1. **All eight commands above, with `BASE` the new head.** Every queued line changes gateway files (`main.clj`,
   `storage.clj`, new namespaces), and any of them can move an identity or a response.
2. **The row-text fix and the audit's fold rule.** The builder flags it; my reading of `b022fcd96` is narrower:
   - **What it changes:** it adds `row_text.clj`, loaded last by `storage.clj`. That file refuses (400, nothing stored)
     a new row whose text is not its row. It also refuses a JSON body that is not an object.
   - **What it does not change:** what a writer stores for an accepted save, and `reach.clj`, `owner_root.clj`,
     `owner_layout.clj` or any commit function.
   - **So the fold rule still holds by its argument:** a fold moves texts between an owner and its version entities
     without changing a logical row, and the cached parse is compared before and after.
   - **What does change is the lab harness.** `wfix1/regression.clj`'s `for-owner` now rewrites the owner and recomputes
     the texts, and G1, G4, the fold tests and the plants all write through it. Rerun them all.
   - **Read each plant's own line (R8-1).** A plant whose set-up save is now refused would otherwise read as caught.
   - **Check that product folds still land under the exception:** G1's fold test and `fold-gate` count folds, 4 and 8
     here.
3. **New writers must be inside the audit's workload.**
   - The derived copies' `derived_seal.clj` transacts only on the scope head, with `cas` on its boundary and setting
     attributes, so rules (a) to (e) do not reach it.
   - The journal-text branch (`journal_rule.clj`) and the removal fixes (`removal_commit.clj`) change the save and
     removal paths, which G1's fuzzer (with removals) and the fleet exercise.
   - Any line that writes a subject's rows, retirement markers, owner root or revision behind its own option must have
     the audit run with that option on. G1 passing with the option off says nothing about it.
4. **The second copy of the audit.** `era3/rd7-audit.clj` is a copy of `rd7/audit.clj`. Any change to the audit must
   be copied there, or the removal review's ninth-review check keeps running the old one.
5. **Launchers.** Any launcher added since `65a851d1b` that passes the options must pass `0` or `1`; the nine other
   values now refuse to start. None does today.

## Findings

| ID | Severity | Finding | Fix |
| --- | --- | --- | --- |
| R8-1 | low (lab, the standing proof) | `rd7/r3-plants.sh` compares the gate's exit code only. The gate exits 1 both when the audit catches the plant and when the plant's log has no audit line, so a plant that never ran counts as caught. Shown here: `fold-swap-markers` and `fold-root-mask` with the pin's `r3.clj` exited 1 with no plant line | require `DX-RD6R3_PLANT` (or `_FOLD_GATE`) with `planted: true`, and for a plant, the targeted rule among `rules`; record the line in `codes.txt` |
| R8-2 | information | `pinned_test.clj`'s comment says "on by default once main.clj is loaded", which is not true on this branch (the builder notes it; the test sets the value itself) | one line, at any later commit |
| R8-3 | information | the builder's "on" comparison commit `5b62ac81f` is unpushed, so that claim cannot be rebuilt from the remote as written | push it, or build the tree on the fly as `rd8/r1/mixed-run.sh` does |

## Cleanup

- **Image:** my image (`5e891e083841…`) was removed by ID at 02:07.
- **Containers:** every container ran with `--rm` or was removed by its script; none named `tx2-dxrd6r-*` is left.
- **Checkouts:** the pin's checkout and this page's checkout are removed after the push.
- **Evidence:** the private evidence folder `DX-RD6-6/` and its archive `DX-RD6-evidence-6.tar.gz`.


## Addendum: R8-1 on `214a417bb` (hardening) and `2a1441fa1` (default off)

Written 2026-12-01 from 02:17 to 02:30 EST. Both heads were read from the remote at 02:17.

**Verdict: R8-1 is closed on both heads.**
- A plant now counts as caught only when it ran, wrote its break, the audit ran, and the audit failed on exactly the
  plant's own rule.
- Every way I tried to make a plant count as caught without that failed the proof and named the run.
- All 15 runs pass on both heads.

**One smaller gap remains, low, not a merge condition (R8-4).** A legitimate run passes when the gate audited *some*
database with at least one transaction, even one the run never wrote. My fooling `clean` showed it.

### What I ran

- **The builder's fixed `rd7/r3-plants.sh`, unchanged, on each head's checkout.**
  - It ran on the lab runtime image `da58aea16b31…` with the head's gateway sources mounted (`R3_SRC`). No product file
    changed on either head.
  - It ran once per run (`R3_PLANTS=<one>`), so the waits were checked before every container: no merge step waiting
    for a slot, no scorecard step, no `REFUSED-ROOM`. Nothing was held.
- **One container at a time, 3 GiB each.** None is left.
- **Evidence:** the private evidence folder `DX-RD6-7/`.

### 1. The target-rule table: right for every plant

**Each target is the rule the plant was written to break.**
- `e-reset` targets (e): the revision set back to 1.
- The other ten target (d): `d-old-value`, `born-rename`, `fold-other`, `fold-self`, `born-pre-datom`, `fold-retire`,
  `fold-mark-inline`, `mark-inline`, `fold-swap-markers` and `fold-root-mask`.
  - `mark-inline` is the fourth review's control: the same marker without the fold tag.
  - The others are the third to fifth reviews' plants against (d) and its two exceptions.

**The four legitimate shapes are the right ones:** `clean`, `root-clean`, `birth-raw` (which must show `planted: true`)
and `fold-gate` (which must show folds counted under the exception).

**`id-move` is rightly left out.** It is a probe, not a break of (d) by the rule's words.

**The rule comes from the plant's own line, and the gate's line confirms the audit ran.** The rule is read from the
plant's own line, which is the same audit over the same database in the same JVM. The gate's line then confirms the
audit ran and failed.

### 2. Trying to fool it

| Run | What it did | Result |
| --- | --- | --- |
| all 15, `2a1441fa1` | as committed | **15 of 15 pass**: 11 caught by their own rule (all `planted: true`; `e-reset` by (e), the rest by (d); stale reach reads 0 to 3), 4 legitimate passed (12 to 28 audited transactions, 0 failures) |
| all 15, `214a417bb` | as committed | **15 of 15 pass**, the same rules and counts |
| fool `d-old-value` | writes a harmless transaction instead of the break (`planted: true`, nothing broken) | **fails**: "caught by rules none, not its target (d)", gate exit 0 |
| fool `fold-other` | writes its break and its own line, then stops before the audit's exit path | **fails**: "the audit did not run (gate read 0 databases, 0 transactions: 0 audit lines)". The old proof counted this as caught |
| fool `fold-self` | breaks (d) and then (e) | **fails**: "caught by rules ['d', 'e'], not its target (d)" |
| fool `clean` | after its own line, deletes its database and creates another holding one schema transaction | **passes**: 1 database, 1 transaction audited, 0 failures. **R8-4** |

The fooling copy is made by `rd8/r1/fool-r3.py` from the head's `rd6/r3` and run with `R3_DIR`. It confirms the
builder's own two tests: a case renamed, and `e-reset` pointed at (d).

**R8-4 (low; lab).**
- **The gap:** the legitimate check requires "at least one database and one transaction". It does not require that
  the audited database is the run's own.
- **What it would take:** a fault in `r3.clj` that prints a clean line and then audits something else. On its own that
  would only make a control pass when it should not. With a product writer that breaks a rule, it could also let a
  plant count as caught by that writer's break: a second fault.
- **Fix:**
  - `r3.clj` prints its own audit's database and transaction count in its result line. `x` already holds both.
  - The proof requires the gate's `DX-RD7_AUDIT_DB` line for that database, with the same count.
  - Separately, the summary line should state `R3_DIR`, `R3_TARGETS` and `R3_PLANTS` when they are set. A subset
    without `clean` and `root-clean` has no control, and `R3_TARGETS=<plant>=pass` would turn a plant the audit
    misses into a "legitimate pass". Both are proof self-tests only, and neither should be able to pass the standing
    verdict quietly.

### 3. G4 and the fleet phase: right

**G4 (`rd7/g4-attacks.sh`, the same change on both heads):**
- **What it now requires:** each planted test present and failing in every setting (the two raw-retraction tests, and
  the grouped one in `grouped`), and at least one product-writer scope audited per setting.
- **The planted break must also have happened.** Each planted test asserts its own break's effect (for example
  `differences :on > 0` and a stale cache), so if the break did not happen, the test fails and G4 fails.

**The fleet phase (`rd8/mixed-driver.sh`, default-off head only):**
- **What it now requires:** its own `DX-RD6_FLEET` line, `pass: true` and `compared > 0`.
- **One weakness left:** `compared` also counts reads that one side refused (unavailable around a removal). A fleet
  in which every read was refused would still pass.
- **My own `rd8/r1/mixed-driver.sh`** now applies the same check, stricter: `pass: true`, `differences: 0`, and more
  comparisons than reads counted as unavailable. It passed on my 01:46 fleet A line and fails with no line.

### 4. Nothing else changed

| Head | Files changed against the reviewed head | Under `packages/` and `demo/` |
| --- | --- | --- |
| `214a417bb` against `4efbf5e02` | 4, all lab: `rd7/r3-plants.sh`, `rd7/g4-attacks.sh`, `rd6/r3/r3.clj`, `rd7/HARDENING.md` | **0 bytes** |
| `2a1441fa1` against `cf2575c55` | 6, all lab: the same four, `rd8/mixed-driver.sh`, `rd8/DEFAULT-OFF.md` | **0 bytes** |

- `rd6/r3/` on both heads is byte-identical to this branch's `d89479cb1`.
- `rd7/r3-plants.sh` is identical on the two heads.
- `rd7/g4-attacks.sh` differs between them only by the default-off branch's earlier change (both options set to `1`,
  the guard check).


## Second addendum: R8-4 on `ecdb32ef7` (hardening) and `9892d9205` (default off)

Written 2026-12-01 from 04:52 to 05:30 EST. Both heads were read from the remote at 04:52.

**Verdict: R8-4 is closed on both heads.**
- My R8-4 run (a `clean` that deletes its database and audits another) now fails and names the run.
- The standing proof passes 15 of 15 on each head's own image.
- **The fleet floor is right.**
- **Nothing else changed in product files.** The lab changes are the listed files plus `rd6/fleet.clj`. Your list
  left that file out; it carries 10 lines from the lab-repairs review (TH3R-6), and I accept the change (section 3).
- **One residual, information only (R8-5).** The binding is by database name and transaction count, not by content.
  A fixture written to fool it on purpose can still pass a legitimate run (section 2). Not a merge condition.

### 1. What changed in my `rd6/r3/r3.clj`, and whether I accept it: accepted

Three result lines each gain two fields: `:database name` and `:transactions (:transactions x)`. The lines are
`plant-main`'s `DX-RD6R3_PLANT`, `fold-gate-main`'s `DX-RD6R3_FOLD_GATE` and `root-plant-main`'s `DX-RD6R3_PLANT`.
- The fields are the run's own database name and the transaction count of the audit the run already makes in its own
  JVM (`x`).
- One comment line is added.
- No plant, set-up, read or audit call changed.
- Every plant's line is the same as at `d89479cb1` apart from the two new fields.

### 2. The proof, and new ways to fool it

**How a run is now judged** (`rd7/r3-plants.sh`, the same file on both heads):
- **One line, one audit:** exactly one result line of the run's own, and exactly one gate line (`DX-RD7_AUDIT_DB`)
  for the database that line names. That gate line must have the same transaction count and the same rule list.
- **Exit codes required:** the runner's and the gate's exit codes are both checked.
- **A plant stays a plant:** it cannot be reclassified as a legitimate run.
- **Every requested run must be reported.**
- **Overrides cannot give a standing verdict:** any of `R3_DIR`, `R3_TARGETS`, `R3_PLANTS` or `R3_SRC` turns the final
  line into `DX-RD7_R3_DIAGNOSTIC` and names the overrides.
- **`audit-gate.sh`:** keeps the per-database lines for `r3-` plants only; no other caller sees a change.

**Runs** (each head's own image, built by me with `engine.mjs` and started by ID; no override):

| Run | Result |
| --- | --- |
| The standing proof, `9892d9205` (image `cc795a1985e1…`) | **`DX-RD7_R3_PLANTS pass`**: 15 of 15. 11 plants caught by their own rule (`e-reset` by (e), the rest by (d)), 4 legitimate runs passed. Each run is bound to its own database, and its count equals the gate's (12 to 28 transactions) |
| The standing proof, `ecdb32ef7` (image `3494fa8b9609…`) | **`DX-RD7_R3_PLANTS pass`**: 15 of 15, the same 11 caught and 4 passed. Each run is bound to its own database, and its count equals the gate's (12 to 28 transactions) |
| My R8-4 copy (`rd8/r1/fool-r3.py`) on `9892d9205`: `clean`, `d-old-value`, `fold-other`, `fold-self` | **`DX-RD7_R3_DIAGNOSTIC fail`, 4 of 4 failed.** `clean`: "expected one gate audit of <its database> with 14 transactions, got []", where before it passed. The other three fail as before: no rule; the audit did not run; rules (d) and (e) |
| **New 1:** `d-old-value` writes its break and its own line (rules (d)), then deletes its database and recreates it under the **same name** with as many schema-only transactions as it had (`rd8/r1/fool-r3-same-name.py`) | **fails**: "the gate's rules for <its database> differ from the run's rules", gate exit 0 |
| **New 2:** `clean` does the same: its own line from the real writes, then the same name recreated with the same count (14) of schema-only transactions | **passes** (`legitimatePassed: ["clean"]`): the gate audited a database with the run's name and 14 transactions, none of them the run's. **R8-5** |

**R8-5 (information, lab).**
- **What it means:** the binding holds against accidents (another database, a missing audit, a different count or
  rule list). It does not hold against a fixture built to imitate its own database.
- **What it would take:** deliberately adversarial code in `r3.clj`, which is review-owned. It is not a failure mode
  of a product change, so it is not a merge condition.
- **If wanted:** bind by content. The run's line and the gate's per-database line would both carry a digest of the
  audited log, for example SHA-256 over every transaction's datoms (`e a v tx added`). That costs milliseconds at these
  sizes.

**The proof's exit codes:** my lane logged them wrongly at first (`$?` was read after a command substitution), so I
judged each run by its verdict line. The script exits with its final line's verdict.

### 3. The fleet floor: right

**The rule** (`rd8/fleet-verdict.mjs`, default-off head):
- exactly one `DX-RD6_FLEET` line (two lines fail to parse);
- `pass: true` and `differences: 0`;
- "answered" (`compared` less every refused pair) at least half of `compared` and at least 1,000.

**It rests on a counting change in `rd6/fleet.clj`, on both heads.** The fleet now counts every pair where either reader
refused, not only refusals that differ. Before, two identical refusals counted as compared and answered, so a fleet
whose readers all refused the same reads could pass. I accept the change.
- `differences` and `pass` are unchanged.
- `unavailable` figures before 2026-12-01 (mine at 01:46: 76 and 68) are not comparable with new ones.

**Checked on my 01:46 fleet lines** (counted the old way):
- Fleet A: 58,338 of 58,414 answered, **passes**.
- Fleet B: 55,102 of 55,170 answered, **passes**.
- Two result lines in one file: **fails**.
- Fleet A's line with just over half of its comparisons marked refused: **fails**, 29,206 of 58,414 answered.

**Why the floor is right:**
- Half catches a fleet whose readers mostly sit behind a removal's frontier.
- 1,000 catches a fleet that compared a handful.
- A 60-second toy fleet answers 55,000 to 58,000, so the floor does not bite on a real run.
- My own `rd8/r1/mixed-driver.sh` now applies the same floor.

### 4. Nothing else changed

| Head | Files changed | Under `packages/` and `demo/` |
| --- | --- | --- |
| `ecdb32ef7` against `214a417bb` | 5, all lab: `rd6/r3/r3.clj`, `rd6/fleet.clj`, `rd7/audit-gate.sh`, `rd7/r3-plants.sh`, `rd7/HARDENING.md` | **0 bytes** |
| `9892d9205` against `2a1441fa1` | 8, all lab: the same five, plus `rd8/fleet-verdict.mjs` (new), `rd8/mixed-driver.sh`, `rd8/DEFAULT-OFF.md` | **0 bytes** |

`rd6/`, `rd7/audit-gate.sh` and `rd7/r3-plants.sh` are byte-identical on the two heads.

### Resources

- **Two images, one per head,** built under heavy tokens and removed by ID afterwards.
- **One 3 GiB container at a time.** A watcher stopped a proof before its next container if a scorecard step appeared
  (none did).
- **Stops for merge steps.**
  - At 05:05 my lane's next heavy request was queued for a slot while a `DX-INT13` step also waited. I stopped the
    lane.
  - Stop-and-retry then failed twice to get the hardening head's 15 runs through a busy merge.
  - From 05:20 a `node` shim on the proof's `PATH` held each of its heavy requests while a merge step waited or a
    scorecard step existed, as the builder's run did.
- **Evidence:** the private evidence folder `DX-RD6-8/`.
