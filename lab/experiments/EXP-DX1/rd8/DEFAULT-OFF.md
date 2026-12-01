# Pinned reads with both options off by default (DX-RD8)

Builder's page, branch `exp/DX-RD8-pinned-read-default-off`, from `exp/DX-RD7-pinned-read-hardening` at `4efbf5e02`
(the reviewer's final yes: `exp/DX-RD6-pinned-read-review` at `3385354d6`), then merged with the one branch at
`53f131393` (the removal merge, pushed 2026-12-01 00:05 EST) before the final checks, so the paired run's base is the
one branch as it now stands. `exp/DX-RD7-pinned-read-hardening` is not moved.

This branch exists so the merge is not held if the owner has not decided the default when the queue reaches the
pinned-read line: it carries the hardened cut lookup and the writers' audit gate with both options off unless set
to `1`. It changes exactly the list in `rd6/REVIEW-3.md`, "If the owner keeps both options off by default". Every
time is a Mac diagnostic, toy size.

## 1. The start-up rule

`setting` in `group_cut_guard.clj` (the only product change), for `TX2_PINNED_SHORTCUT` and `TX2_PINNED_CUT_LOOKUP`
each:

| Value at start | `4efbf5e02` (on by default) | This branch |
| --- | --- | --- |
| unset | on | **off** |
| `1` | on | on |
| `0` | off | off |
| anything else (`""`, `true`, `on`, `false`, `off`, `2`, …) | refuses to start | refuses to start (same values) |

The refusal reads `TX2_PINNED_SHORTCUT must be unset (off), 0 (off) or 1 (on), not "false"`. The guard (the hardened
cut lookup) and its `cutLookupGuard` counters in `/v2/admin/scan-stats` are installed only when the cut lookup is on,
as on `4efbf5e02`. A JVM that loads the read code without `main.clj` (the peer tools of `rd7/HARDENING.md` 8.5) keeps
`pinned.clj`'s and `group_cut.clj`'s own rule (on only with `"1"`), which now agrees with this one except that it does
not refuse.

## 2. Diff against `4efbf5e02`

**This line's own changes against `4efbf5e02`** (`git diff 4efbf5e02 HEAD`, less what `53f131393` brought):

| File | Kind | Lines (+/-) | What |
| --- | --- | --- | --- |
| `packages/datomic/gateway/src/triplex/gateway/group_cut_guard.clj` | **product** | 13 / 10 | `setting`: unset means off (the table above); its comment |
| `packages/datomic/gateway/src/triplex/gateway/main.clj` | **product** | the merge's conflict only | `removal-scope` before `group-cut-guard`, which stays last (section 4) |
| `demo/server-up.sh` | lab (the demo) | 2 / 2 | G7: only `1` counts as on |
| `lab/experiments/EXP-DX1/rd7/g4-attacks.sh` | lab | 11 / 4 | G4 sets both options to `1` (`G4_ENV`) and fails unless every setting's JVM reports the guard installed |
| `lab/experiments/EXP-DX1/rd7/harness.clj` | lab | 9 / 0 | `attack-main` prints `DX-RD7_GUARD_INSTALLED` (the installed lookup, and the attacks' base lookup, are the guard) |
| `lab/experiments/EXP-DX1/rd7/clj-run.sh` | lab | 2 / 2 | comment: a run that needs the guard sets both to `1` |
| `lab/experiments/EXP-DX1/rd8/mixed-run.sh`, `mixed-driver.sh`, `sweep.clj` | lab (new) | 84, 28, 76 | the mixed fleet with the review's readers, and the two byte-for-byte pairs |
| `lab/experiments/EXP-DX1/rd8/paired-unset.sh` | lab (new) | 19 | G3's paired run with both options unset |
| `lab/experiments/EXP-DX1/rd8/DEFAULT-OFF.md` | lab (new) | — | this page |
| `lab/experiments/EXP-DX1/v01/READINESS.md` | lab | 4 / 0 | a note at the head of the pinned-read section |

**What merging this branch onto the one branch brings to product files** (`git diff 53f131393 HEAD -- packages demo`):
`group_cut_guard.clj` (new, 66 lines: the guard, its counters and this rule), `main.clj` (+5/-1: the namespace loaded
last), `pinned_test.clj` (+2/-1: the review's `with-redefs` of the option to false; its comment still says "on by
default once main.clj is loaded", which is no longer true here and is harmless, since the test sets the value itself),
`demo/server-up.sh` (+3/-1: a comment; the check is the one branch's own `=1` rule).

## 3. What was shown

All on the head merged with `53f131393` (merge commit `1117eacd3`; later commits change lab files only), on my image
`9688995d1e43…` built from it, toy size on the Mac, one heavy token at a time (2026-12-01, 00:07 to 00:56 EST).
Evidence: the private evidence folder `DX-RD8/merged/`.

| Check | Command | Result |
| --- | --- | --- |
| **Both unset: stored log, replies, key store** | `rd8/paired-unset.sh OUT 53f131393` (b2-keys paired phase, both trees on one image) | **identical** to `53f131393`, with removals and without (unsealed and sealed in each): 2 of 2 comparisons |
| **Both unset: the reader byte for byte** | `rd8/mixed-run.sh` sweep, pair 8084 / 8085: the one branch's build (`53f131393`'s sources on the same image) nothing set, against this head nothing set; two fresh readers, the same 8,414 requests in the same order | **0 of 8,414 responses differ in a byte**, the scan-stats readback included (1,315 bytes each, `cmp` equal, no `cutLookupGuard`); all 200 |
| **Both `1`: the same behaviour as `4efbf5e02` with nothing set** | sweep pair 8086 / 8087: this head with `4efbf5e02`'s `group_cut_guard.clj` (on by default; an unpushed comparison commit, `5b62ac81f`, so both sides carry the same merge) nothing set, against this head with both `1` | **0 of 8,414 differ**, scan-stats included (1,404 bytes each, `cmp` equal): the same `pinnedShortcut` map, 158,252 current and 116,958 as-of answers, `cutLookupGuard` `{installed: true, accepted: 0, neverWritten: 0, fallbacks: 0}` on both |
| Both `1`: the fold test | `RD7_ENV="TX2_PINNED_SHORTCUT=1 TX2_PINNED_CUT_LOOKUP=1" rd7/clj-run.sh OUT fold ownerhead` | **pass**: 3 folds, 0 of 12 head reads and 0 of 126 pinned reads differ warm against cold or against before the fold; 6 fold counts under the exception, (d) 0 |
| The mixed fleet (the review's item 4) | `rd6/fleet.clj` through a writer of the one branch's build; readers: off (one branch, nothing set), on (this head, both `1`), unset (this head, nothing set) | **0 differences in 101,234 comparisons** (and 32,604 sweep comparisons); 5,721 saves, 72 removals; the unset reader reports `enabled: false` and no guard, the on reader the guard installed; the audit of the fleet's database passes, (a) to (e) 0. (The fleet's 503 `ErasureFrontierUnavailable` answers around removals are counted apart by the review's harness, on every reader.) |
| **Stored-function identities** | `rd7/g2-idents.sh OUT 53f131393 <image>` | **72 of 72 equal to `53f131393` in all 12 settings**: the 8 writer settings, the options unset, both `1`, both `0`, and the base setting with `0`; 0 new keys (72 since the removal merge, 70 before it) |
| The start-up rule | the review's `rd6/r3/flip-run.sh` on the image | 6 cases start: both unset, both `0`, either one `0` alone (all `enabled: false`, no guard), `TX2_PINNED_SHORTCUT=1` alone (short-cut on, no guard) and both `1` (both on, guard installed); 9 refuse to start with exit 1 and the message above (`false`, empty, `on`, `true`, `01`, ` 1` for the short-cut; `false`, empty, `off` for the cut lookup): the cases the review ran against the on-by-default head, where the same values refused |
| **G4 with both `1`** (the review's item 3) | `rd7/g4-attacks.sh OUT` (sets both to `1`) | **pass**: 9 settings, 8 tests each, 0 failures, 0 errors; **every setting's JVM reports the guard installed and the attacks' base lookup is the guard** (`installed: true, attacksBaseIsGuard: true`); planted breaks fail the audit (2 per setting, 3 in grouped); 30 product scopes pass |
| **The audit gate's plants** | `rd7/r3-plants.sh OUT <image>`, one plant per call | **unchanged**: clean, root-clean and fold-gate exit 0; d-old-value, e-reset, born-rename, fold-other, fold-self, born-pre-datom, fold-retire and fold-mark-inline exit 1 |
| **The audit gate, clean** | `rd7/audit-gate.sh`'s steps and its own summary code, run one gated heavy step at a time (the merge agent had priority; the steps and the layout are the gate's) | **pass, exit 0**: 22 databases, 19,474 transactions; (a) 0, (b) 0 / 0, (c) 0 of 348 removal transactions, (d) 0, (e) 0 in every part (server, serial, import, group, accounts-serial; and the production gate's PostgreSQL database, 2 databases, 942 transactions, R 840 of 840, S 88 of 88, wide 2 of 2, 0 expired); fold test 3 folds, 0 differences |

Before the merge (head `a0ad0af0a`, on `4efbf5e02` alone, image `9eb705b0a505…`), the paired run with both unset was
already identical to the then one branch `f3d229a76` (2 of 2), and G2 was 70 of 70 against `4efbf5e02` in all 12
settings; the coordinator then asked for the merge with `53f131393` before the final checks, and everything above was
run again on the merged head.

## 4. Merging onto a newer one branch

This branch is merged with `53f131393` (the removal merge). The one branch will move again before the queue reaches
this line (the row-text fix merges first). The merge with `53f131393` had one conflict, in `main.clj`'s namespace
list: both lines wanted the last place. `removal-scope` now loads before `group-cut-guard`, which stays last: the
guard defines no stored function, so loading it after `removal-scope` moves no identity (G2 below). A merge onto the
newer head must recheck:

1. **The paired run with both options unset** (`rd8/paired-unset.sh OUT <new head>`): stored log, replies and key
   store identical to the new head. Any line that changes the stored functions or the log shows here first.
2. **Stored-function identities** (`rd7/g2-idents.sh OUT <new head> <image>`): equal to the new head in the unset,
   `1` and `0` settings and the 8 writer settings. `group_cut_guard.clj` must stay the last namespace `main.clj`
   loads; a merge that adds a namespace after it, or edits `pinned.clj` or `group_cut.clj`, moves identities.
3. **The reader byte for byte** (`rd8/mixed-run.sh OUT <image> <new head> <comparison commit>`, the comparison
   commit being the merged tree with `4efbf5e02`'s `group_cut_guard.clj`): with nothing set, every response and the
   scan-stats readback equal to the new head's; with both `1`, equal to the on-by-default build's.
4. **The audit gate on the merged tree** (`rd7/audit-gate.sh`, and `rd7/r3-plants.sh`): removal and the row-text fix
   change writers, so every product writer must still count 0 under rules (a) to (e), the fold test must still pass,
   and every plant must still fail. The row-text fix changes the row texts `reach/parse-entity` reads, which is what
   rule (d)'s fold exception compares: recheck that product folds still land under it (G1's fold test and the
   `fold-gate` run).
5. **G4** (`rd7/g4-attacks.sh`, which now sets both options to `1` and requires the guard installed).
6. **The launchers.** Any launcher added on the one branch since `65a851d1b` that wants the options on must pass `1`;
   one that passes nothing gets off. The demo stack passes `1` (`demo/server/profile.mjs`), and its G7 check now
   counts only `1` as on.

## 5. R8-1 (2026-12-01): the plant proof reads each plant's own line

The confirming review (`rd8/REVIEW-1.md`, verdict: fit to merge as the default-off form, on two conditions) found
R8-1: `rd7/r3-plants.sh` took the gate's exit code as the verdict, and the gate also exits 1 when a plant never ran.
Fixed by one commit that is on both branches; the hardening page (`rd7/HARDENING.md`, section 10) has the rule and
the runs. In short: a plant counts as caught only with its own `DX-RD6R3_PLANT` line, `planted: true`, and the audit
failing on exactly its target rule; a legitimate run passes only when the audit ran and found nothing. On this head
(`b92b070a3`) all 15 runs pass the proof (11 plants caught for their own rule, 4 legitimate shapes passed); a plant
whose case was renamed, and a plant pointed at the wrong rule, each make the proof exit 1 naming the plant.

**The same weakness in this branch's own scripts:**

| Script | Verdict |
| --- | --- |
| `rd8/mixed-run.sh`, `rd8/mixed-driver.sh` | **fixed** (this branch only): the fleet phase took `rd6/fleet.clj`'s exit code, which is 0 for zero differences, as a fleet that compared nothing also has. The phase now passes only with its own `DX-RD6_FLEET` line, `pass: true` and at least one comparison (checked on the merged run's line: passes; on a line with nothing compared: fails). The sweep phase already required subjects and both pairs byte-identical, and a failed phase stops the run with its status |
| `rd8/sweep.clj` | **carries**: exits 1 unless there are subjects and both pairs have 0 differing responses |
| `rd8/paired-unset.sh` | **carries**: needs at least 2 comparisons, all identical |
| `rd7/g4-attacks.sh` | **fixed** in the shared commit (see the hardening page): planted tests must be present and caught |

## 6. R8-4 and TH3R-5 (2026-12-01): the plant proof bound to each run's database; the fleet's floor

The six files of the lab repairs builder's change (`exp/DX-TH3-lab-repairs` at `cb6806a8a`; ruled fit in
`th3/REVIEW-1.md`, to land here: TH3R-4) are taken whole as one commit. Four are shared with the hardening branch
(the plant proof; `rd7/HARDENING.md` section 11 has the rule and the runs on both heads); two are this branch's:

- `rd8/mixed-driver.sh` and the new `rd8/fleet-verdict.mjs`: the fleet phase keeps every `DX-RD6_FLEET` result line
  (a missing or duplicate result fails to parse) and needs refusal counts present, `pass: true`, 0 differences and
  more comparisons than refused reads.
- **TH3R-5, the floor (this branch's own commit).** `compared > refused` passed a fleet with one answered comparison.
  `fleet-verdict.mjs` now needs at least half of all comparisons answered, and at least 1,000 of them. Justified from
  the merged fleet of section 3 (101,234 comparisons, 140 refusals: 99.86% answered), where refusals come only from
  reads behind a removal's frontier; a floor per reader and route is not possible because `fleet.clj` does not report
  them. Offline cases (`node rd8/fleet-verdict.mjs`; pass mark: exit status, and one `fleet phase:` line):

| Fleet result line | Exit |
| --- | --- |
| the merged fleet of section 3 | 0: "101094 of 101234 comparisons answered, 140 refused" |
| 10 compared, 9 refused (1 answered, which the old floor passed) | 1: too few answered |
| 5,000 compared, 2,600 refused | 1: too few answered (2,400, under half) |
| 999 compared, none refused | 1: under 1,000 |
| 5,000 compared, 100 refused | 0 |
| a duplicate result line; no result line | 1 each (does not parse) |

The plant proof's summary already states `R3_DIR`, `R3_TARGETS` and `R3_PLANTS` (and `R3_SRC`) when set, in the
`DX-RD7_R3_DIAGNOSTIC` line, as the builder's change wrote it; no further change was needed.

On this head (`338fc3183`): the standing proof passes 15 of 15; the fooling copy's `clean` (which deletes its database
and lets the gate audit another holding one transaction) fails and names `clean`; a subset run prints only the
diagnostic verdict (`rd7/HARDENING.md` section 11).
