# Pinned reads with both options off by default (DX-RD8)

Builder's page, branch `exp/DX-RD8-pinned-read-default-off`, from `exp/DX-RD7-pinned-read-hardening` at `4efbf5e02`
(the reviewer's final yes: `exp/DX-RD6-pinned-read-review` at `3385354d6`). `exp/DX-RD7-pinned-read-hardening` is not
moved. This branch exists so the merge is not held if the owner has not decided the default when the queue reaches
the pinned-read line: it carries the hardened cut lookup and the writers' audit gate with both options off unless set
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

DIFF_TABLE

## 3. What was shown

RESULTS

## 4. Merging onto a newer one branch

The one branch will have moved before the queue reaches this line (removal and the row-text fix merge first; it was
at `f3d229a76` when this ran, which already differs from this line's fork point `65a851d1b` by the save line's sixth
pass, the load race fix and the Publish line). A merge onto the newer head must recheck:

1. **The paired run with both options unset** (`rd8/paired-unset.sh OUT <new head>`): stored log, replies and key
   store identical to the new head. Any line that changes the stored functions or the log shows here first.
2. **Stored-function identities** (`rd7/g2-idents.sh OUT <new head> <image>`): equal to the new head in the unset,
   `1` and `0` settings and the 8 writer settings. `group_cut_guard.clj` must stay the last namespace `main.clj`
   loads; a merge that adds a namespace after it, or edits `pinned.clj` or `group_cut.clj`, moves identities.
3. **The reader byte for byte** (`rd8/mixed-run.sh OUT <image> <new head> 4efbf5e02`): with nothing set, every
   response and the scan-stats readback equal to the new head's.
4. **The audit gate on the merged tree** (`rd7/audit-gate.sh`, and `rd7/r3-plants.sh`): removal and the row-text fix
   change writers, so every product writer must still count 0 under rules (a) to (e), the fold test must still pass,
   and every plant must still fail. The row-text fix changes the row texts `reach/parse-entity` reads, which is what
   rule (d)'s fold exception compares: recheck that product folds still land under it (G1's fold test and the
   `fold-gate` run).
5. **G4** (`rd7/g4-attacks.sh`, which now sets both options to `1` and requires the guard installed).
6. **The launchers.** Any launcher added on the one branch since `65a851d1b` that wants the options on must pass `1`;
   one that passes nothing gets off. The demo stack passes `1` (`demo/server/profile.mjs`), and its G7 check now
   counts only `1` as on.
