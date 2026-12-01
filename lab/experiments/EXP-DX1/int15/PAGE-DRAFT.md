## The read options merged, off by default (2026-12-01)

`origin/exp/DX-RD8-pinned-read-default-off` `9892d9205` merged onto `756bea034` (merge commit `363a52844`), every option
and switch off. The confirming review (`exp/DX-RD6-pinned-read-review` `154647be8`, `rd8/REVIEW-1.md` with its two
addenda) ruled it fit to merge as the default-off form; R8-1 and R8-4 are closed on this head, R8-5 is information only.

| Merge | Commit | What it brings |
| --- | --- | --- |
| `exp/DX-RD8-pinned-read-default-off` `9892d9205` | `363a52844` | **No conflict.** Product: `group_cut_guard.clj` (new, 66 lines), `main.clj` (+5/-1: `group-cut-guard` loads last, after `removal-scope`), `pinned_test.clj` (+2/-1). Lab: `rd6/`, `rd7/` (the audit gate, its plant proof, G2, G4), `rd8/` (the paired run with both options unset, the mixed fleet, the fleet floor), `demo/server-up.sh` (only `1` counts as on), the launchers that pass `0` or `1` |
| This page | this page's commit | |

**What changes with every option off:** nothing a caller sees. With `TX2_PINNED_SHORTCUT` and `TX2_PINNED_CUT_LOOKUP`
unset or `0`, the gateway runs the one branch's read path. With `1`, the short-cut and the guarded cut lookup run. Any
other value refuses to start (the start-up table below).

**Open, from the review (none holds the merge):**
- **R8-5, information:** the plant proof binds a run to its database by name and transaction count, not by content.
- **The one setting where the two rules differ in effect:** `TX2_PINNED_CUT_LOOKUP=1` in a JVM that loads the read code
  without `main.clj` gets the unguarded lookup. No tool on the merged tree does this (review section 4).

### Gates on the merged head

Every option and switch off. Images, all started by ID:
- the head's engine image `sha256:00fdecedda09d60aae4901239d452a44aaaf139769776e0df3755ead3c5c4d88`, built from
  `363a52844` (`evidence/DX-INT15/head/datomic-image-receipt.json`);
- for the base's inventory stack, the test repairs merge's engine image `sha256:a8b23f585c64…`
  (`evidence/DX-INT14/head/datomic-image-receipt.json`; `3eb11bb23`'s packages equal `756bea034`'s), from the base
  checkout at `756bea034`.

The comparison base is `756bea034`. No s6 image was built: the save line's sources (`s5/`, `s6/`) and the SDK are
unchanged, and the gateway's one change is a namespace that does nothing with both options off (G2, the paired runs and
the identities below). Paths are under `evidence/DX-INT15/gates/` (private evidence) unless named.

**The read options line's standing gate (`rd8/REVIEW-1.md` section 7, the eight commands, against `756bea034`):**

| # | Gate | Pass mark | The line, its evidence |
| --- | --- | --- | --- |
| 1 | `rd8/paired-unset.sh` | exit 0, one summary line | `DX-RD8_PAIRED pass {"compares":2,"identical":2,"base":"756bea034","thisEnv":"(pinned-read options unset)"}` (`r-paired-t1.out:1`); `B2_PAIRED_COMPARE removals native log identical \| replies identical \| key store after a shred pass identical`, `none` the same (`r-paired-t1/gate.log`) |
| 2 | `rd7/g2-idents.sh` | exit 0 | `DX-RD7_G2 pass {"settings":12,"settingsEqual":12,"identities":72,…}` (`r-g2-t1.out:1`) |
| 3 | The key gate's `lr1` steps but `race` ; `race` alone, control `060ad0fdd` | exit 0 each | `LR2C_INVENTORY lazy lookups: 186 sites, 104 symbols; review's list 104; new []` (`r-lr1rest-t1.out:2`), 12 settings `vars 81 base, 81 pin; equal 81; differ 0; missing 0; new 0` (`:50-59`), `LR1R_COMPARE OK` (`:60`) ; control `LR1_SUMMARY {:case "loop", :ok true, :hook false, :detail {:hook false, :wrong 1, …}}` (`r-race-060-t1.out:10`), head `LR1_SUMMARY {:case "loop", :ok true, :hook true, :detail {:hook true, :wrong 0, :answers {[409 "ProtectionPolicyMismatch"] 1600}}}` (`:28`) |
| 4 | The reader byte for byte (the reviewer's `rd8/r1/mixed-run.sh`, copied byte for byte from `154647be8`; writer and reference `756bea034`'s sources; "one" pair against this head with `4efbf5e02`'s `group_cut_guard.clj`) | exit 0; fleet floor; 0 bytes | fleet A (off against both `1`): `"compared":70116`, `"differences":0`, refused 4,221, so 65,895 answered; the on reader `cutLookupGuard {installed: true, …}`; its database's audit 7,146 transactions, 0 violations. Fleet B (off against unset): `"compared":93482`, `"differences":0`, refused 7,014, 86,468 answered; the unset reader `enabled: false`, no guard; audit 10,290 transactions, 0 violations. `DX-RD8R1_DRIVER_EXIT fleet A 0`, `fleet B 0` (`r-mixed-t1.out:1-4`). Sweeps: `"pair":"unset","bytesDiffer":0,"requests":14757`, scan-stats 1,321 bytes each; `"pair":"one","bytesDiffer":0,"requests":14757`, 1,410 bytes each (`:5,7`) |
| 5 | `rd7/audit-gate.sh` (G1) | exit 0 | `DX-RD7_AUDIT_GATE pass`: 22 databases, 19,525 transactions, 0 violations, 348 removal transactions, 0 retracting a subject's datom; server, serial, import, group, accounts-serial each pass (group `s5Differing 1`, which the harness leaves to the save line's gate); the fold test `"folded":3`, warm against cold and against before the fold 0 and 0; the production gate's database 2 databases, 942 transactions, 0 violations (`r-audit-t1/summary.txt`) |
| 6 | `rd7/r3-plants.sh` (the standing proof) and each plant's own line | `DX-RD7_R3_PLANTS pass`; each plant's own line `planted: true` with its target rule | `DX-RD7_R3_PLANTS pass {"head":"363a5284444aceb34d575b9eb78ae856ef9257da","runs":15,…}` (`r-plants-t1.out`, last line). Each run's own line, read from its own log (`r-plants-own-lines.txt`): `clean`, `root-clean` `planted: false`, `rules: []`; `birth-raw` `planted: true`, `rules: []`; `fold-gate` `DX-RD6R3_FOLD_GATE … "rooted":4 … "rootsGone":4`, 4 folds under the exception, `rules: []`; `e-reset` `planted: true`, `rules: ["e: a subject's revision asserted at or below the one it replaces"]`; the other ten (`d-old-value`, `born-rename`, `fold-other`, `fold-self`, `born-pre-datom`, `fold-retire`, `fold-mark-inline`, `mark-inline`, `fold-swap-markers`, `fold-root-mask`) `planted: true`, `rules: ["d: a subject's rows changed without its revision moving"]`; each line names the database and transaction count its `DX-RD7_R3_RUN` line was bound to: `R3_BIND all 15 runs bound to their own line: True` (`r-plants-binding.txt`) |
| 7 | `rd7/g4-attacks.sh` (both options `1`) | exit 0 | `DX-RD7_G4 pass`: 9 settings, 8 tests each, 0 failures, 0 errors; in every setting `installed: true, attacksBaseIsGuard: true, cutLookup: true, shortcut: true`; planted breaks failing 2 per setting, 3 in `grouped`; `problems: []` (`r-g4-t1.out`) |
| 8 | The start-up table (the reviewer's `rd8/r1/flip-run.sh`) | 7 start, 9 refuse | started: `both-unset`, `both-0`, `cut-0-only`, `shortcut-0-only` (all `enabled: false`, no guard), `shortcut-1` (short-cut on, no guard), `cut-1-only` (guard installed, short-cut off), `both-1` (both on, guard installed); refused with `IllegalArgumentException) at triplex.gateway.group-cut-guard/setting (group_cut_guard.clj:20)`, exit 1: `shortcut-false`, `-empty`, `-on`, `-true`, `-01`, `-space1`, `cut-false`, `-empty`, `-off` (`r-flip-t1.out`) |

**Every option off, equal to the base `756bea034`:**

| Gate | The line, its evidence |
| --- | --- |
| Key gate `paired suites` | `B2_SUITES base B2_SUITES {:test 93, :pass 236390, :fail 0, :error 0}`, `B2_SUITES this B2_SUITES {:test 93, :pass 236390, :fail 0, :error 0}`, sweep-shapes `{:test 1, :pass 89, :fail 0, :error 0}` on both (`a-b2-ps-t1.out:31-34`); paired `B2_PAIRED_COMPARE removals native log identical \| replies identical \| key store after a shred pass identical`, `none` the same (`:11,16`); exit 0 |
| Gateway suites | `INT15_SUITES base-plain exit 0 B2_SUITES {:test 93, :pass 236390, :fail 0, :error 0}`, `INT15_SUITES this-plain exit 0` the same, `INT15_SUITES base and head equal` (`a-gw-suites-t1.out`) |
| Identities, 13 settings ; `era3/idents7.sh` ; `era3/idents9.sh` (`IDENTS_NO_NEW_KEYS=1`) | `DX-XQ10_IDENTS_COMPARE equal`, `72 before, 72 after; equal 72; differ 0; missing 0; new keys 0` (`a-idents-compare.txt`) ; `IDENTS7_VERDICT OK` (`a-idents7-t1.out:19`) ; `IDENTS9_SUMMARY settings 12 with a moved, missing or differently installed identity: 0`, `IDENTS9_VERDICT OK` (`a-idents9-t1.out:39-40`) |
| `era3/paired7.sh` | `PAIRED7_VERDICT OK` (`a-paired7-t1.out:54`) |
| SDK differential | 26 `EQUAL` lines; `datomic.api calls that differ in total (one branch, head): {}` four times (`a-sdkdiff-t1/compare.txt`) |
| SDK suite from the package directory ; from the root, save-wire | `Tests  509 passed \| 55 skipped (564)` (`a-sdk-pkg-t1.out:24`) ; the same (`a-sdk-root-wire-t1.out:21`) |
| SDK suite from the root, plain | **the named `read-busy` failure, below** |
| Self-test ; unit ; launch guard ; plans ; core ; tsc | `{"test":29,"pass":54160,"fail":0,"error":0,"type":"summary"}` ; `# tests 87`, `# pass 87`, `# fail 0` ; `cases=142 mismatches=0` ; `INT15_PLANS OK` ; `Tests  863 passed (863)` ; exit 0 (`a-selftest-t1.out`, `a-unit-t1.out`, `a-guard-t1.out`, `a-plans-t1.out`, `a-core-t1.out`, `a-sdk-tsc-t1.out`) |
LIVE_ROWS
CMP_ROWS
LANEE_ROWS

NAMED

MEASURE

### Cleanup
CLEANUP
