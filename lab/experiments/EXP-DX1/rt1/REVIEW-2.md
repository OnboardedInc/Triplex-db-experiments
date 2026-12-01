# RT1 review 2: the row-text fix's second pass (confirming)

Reviewer's branch `exp/DX-RT1R-row-text-review`, which now holds the second pass `271964ce6` (merged in; nothing under
`packages/` differs from it). Under review: `origin/exp/DX-RT1-row-text-equals-row` at `271964ce6`, read from the
remote at 21:18 EST on 2026-11-30, merged with the one branch `b75d15488`; page `rt1/ROW-TEXT.md`, section "Second
pass". Against `b75d15488` the product diff is four gateway files: `row_text.clj` (new, 156 lines), `storage.clj` (+15),
`main.clj` (4), `selftest.clj` (8, the fixture encoder). Started 21:19 EST, written 22:09 EST. Every figure is
toy-size and diagnostic; Mac correctness only. At most two heavy jobs of this review ran at a time.
[Review 1](REVIEW-1.md) · [RT2 review 1](../rt2/REVIEW-1.md)

## Verdict

**Fit to merge.** Sent to the coordinator by 21:57 EST. R1-1, R1-2, R1-4 and R1-5 are closed; R1-6 is closed in rows
mode and still open in the compact form (R2-1, Low; the verdict message said closed, and the RT2 message corrected
it). No new finding above Low.

- **R1-1, the blocker, is closed by construction.** `storage.clj` cannot finish loading without `row_text.clj`, and both
  calls sit in `storage/input-rows`, which only the save path calls. Both identity checks equal (70 of 70 in 14
  settings; 75 of 75 in 12 after a served start). LR2's gate passes against the base with the load fix, and its race
  step holds against `060ad0fdd`.
- **R1-2 is closed:** every tail, 18th column and marker refused in all 4 wire forms under both clocks; 0 plain copies.
- **Nothing SDK-built is refused:** 12,318 generated saves with the new edge values on both branches merged (A's checks
  are a subset), 0 refused, 0 read-back differences; the SDK suite 489 / 53 / 0; both stacks 12,000 of 12,000 under
  faults with 0 violations.
- **Old rows (aged databases):** every read route serves them as before; the gateway now refuses those texts only when
  a save sends them again; a save that retires or updates such a row is stored.

## Findings

| # | Severity | What | Reproduction | Numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- | --- |
| R2-1 | Low (every option off; not SDK-reachable) | **R1-6's compact half is still open.** In the compact form the text is the only copy of the row, so nothing compares its spelling with a double. A number column spelled `9007199254740993` is stored, and `/v1/read` answers `9007199254740993` (the read keeps the JSON integer). Any reader that goes through the double sees `9007199254740992`. The second pass closed the rows-mode half only (the row beside the text) | `rt1r/attack.clj` `spellings`, compact form | compact: stored `200`, read `9007199254740993`. Rows mode: `400` ("A row text must decode to the row sent beside it") | In `frame!` (every form), refuse a number or datetime column whose JSON spelling is an integer outside ±2^53, or one whose double is not that integer. The SDK never writes one (`JSON.stringify` writes the double) |
| R2-2 | Note (pre-existing, unchanged) | **The SDK's feed decoder refuses the old fixture encoder's position rows**, the rows AGE1's loader wrote into the aged databases (marker `-`, the position as the payload): "Journal position payload must be null". With `TRIPLEX_DATOMIC_LOADER_POSITION_ROWS=1` it accepts them. The same before and after this branch: the branch changes neither the SDK nor the stored rows | `rt1r/feed-decode.mjs` on the `aged` case's feed page | plain: 1 of 17 texts refused; with the flag: 0 of 17 | None for this merge. An aged database's feed needs the flag, as before |
| R2-3 | Note | **On an aged database the audit reports every loader-written position row under `marker`.** `audit.clj` says so in its own rules (about 28 million rows in AGE1's databases, by the builder's count). It cannot then tell a loader row from a forged one | reading `rt1/audit.clj` lines 14-17 and 116 | — | Optional: count a `-` position row whose payload is the row's own position separately, as `loader` |

## 1. Question 1: the eager require against the hook, and `storage` as its place

**The eager require is better than the hook here.**
- **The race is closed by construction, not by timing.** A caller reaches `storage/tx-data` only after storage's `ns`
  form has finished, and that form finishes only after `row_text.clj` has loaded. Nothing loads storage lazily (no
  `requiring-resolve`, `resolve` or `load` names it), and `reply.clj` and `main.clj` require it in their `ns` forms.
- **No lazy lookup is left on the path of a successful save.** The hook would keep one and need two lists kept in step.
- **Both calls are in one function:** `git grep "row-text/"` at `271964ce6` finds only `storage.clj` 47
  (`rows-mode!`) and 72 (`frame!`), both inside `input-rows`. No read path calls the check.

**`storage` is safe to carry it**, measured, not argued:

| Check | Settings | Compared | Result |
| --- | --- | --- | --- |
| 70-key identities (`rt1/idents14.sh`, run by me) | 14: base, server, server-wide, server-wide-hints, serial-retire, owner-head, questions, prefetch, several, several-serial, create, index, accounts, import | `b75d15488` against A | **70 of 70 equal in each of the 14; 0 differ, 0 missing, 0 new keys** (`DX-S3_IDENTS_COMPARE equal`) |
| Identities after a served start (LR2's `idents-served`, in its gate's `lr1` phase) | 12 | the base with the load fix (`b332029e1`) against A | **75 of 75 equal in each of the 12**; `LR1R_COMPARE OK` |

**LR2's whole gate against that base** (`b2-keys/gate.sh`):
- paired phase: native log identical, replies identical, key store after a shred pass identical (with and without
  removals);
- suites: 92 tests, 236,380 passed, the 1 known error, on both sides; sweep shapes 89 of 89;
- inventory: 75 sites, 44 symbols, the review's list 44, 0 new, 0 no longer resolved;
- served start: 0 bound late at the first accept, 64 answers, 0 wrong.

**The race step against `060ad0fdd`** (the one branch before the load fix): every case holds on A; on the base, as
designed, `lost-once` and `lost-always` do not hold.

**Restart form** (`rt1/restart.sh`, on both branches merged, which carries A's require unchanged: 100 fresh gateways,
4 side by side, each answering 8 simultaneous first saves right after it is healthy): **100 of 100 rounds, 800 of
800 saves stored, 0 refused, 0 start or setup failures**, 0 driver errors.

## 2. Question 2: my race and race-route tests, out of the gate

**Ruling: the builder is right to leave them out.** They test `remove-ns`, not the product.
- **What they do.** Before each round they remove the check's namespace and drop it from the loaded set. A function
  class of the namespace first initialised after that binds its var through `RT.var`, which creates a new, empty
  namespace, so the var is interned and unbound for the rest of the JVM's life. Which classes are first initialised
  after the removal depends on test order inside the JVM.
- **Measured.** Run alone in their own JVM against A: **160 of 160 calls unbound**; the route case fails on the test
  harness's own unbound helper. Run beside the other cases in one JVM (my lane 1), they left later rows-mode saves
  refused with the generic `400` and the old-encoder case unable to resolve its vars. Neither happens without them.
- **What covers R1-1 instead.** No product path removes a namespace. With the eager require there is no window to race;
  LR2's race step (section 1) tests the window the product does have, the load before Jetty's first accept.

## 3. Question 3: the final `frame!` attacked again, and the aged databases

**Every edit is refused in every form and both clocks** (`rt1r/attack.clj`, run 3 times in 3 settings: every option
off, the card, group commit):

| Case | Forms × clocks | Result |
| --- | --- | --- |
| A text that carries more than its row: a fabricated row after the array, bytes after the array, an 18th column, the marker a quote | 4 forms (rows, compact, ordered, fresh) × 2 clocks × 4 edits | **32 of 32 refused `400`** in each setting |
| A tail with a fabricated row of the same entity carrying a sealed value; one with a fabricated `:subject/account` row | 2 clocks each | **4 of 4 refused**; 0 plain copies |
| Journal texts the SDK's feed reader refuses (18th column, bytes after, marker) | 3 × 2 clocks | **6 of 6 refused** |
| Two rows' texts swapped; a second row with the same ID and another value | — | both refused |
| `rawtext6` (R6-1, R6-3, R6-4) | — | **21 of 21**, run 3 times |
| The builder's own gate, `rt1/gate.sh` | 3 settings | exit 0; review part 109 of 109 passed |

**Number spellings:** in rows mode the long integer beside its double, `0` beside `-0` and `"-0"` beside `0` are
refused; `1.50`, `15e-1`, `-0.0` and escaped strings are stored, and each reads as the row. In the compact form the long
integer is stored and read as written (R2-1).

**Rows the old fixture encoder wrote** (`rows-of-the-old-fixture-encoder`: a save written with the pre-second-pass
encoder through the store as it was, then the new check active):

| Step | Result |
| --- | --- |
| The marker those rows carry | **`-`**, with the position as the payload, as in AGE1's databases |
| `/v1/read`, reach, the row page | **200, 200, 200**: the values written (`written before`, `5.0`); reach parses, 0 fabricated rows, no plain copy |
| The SDK's feed decoder, plain | refuses the old position row ("Journal position payload must be null"): 1 of 17. Before this branch the same (R2-2) |
| The SDK's feed decoder with `TRIPLEX_DATOMIC_LOADER_POSITION_ROWS=1` | 0 of 17 refused |
| The same old texts sent again in a new save | **400** (the frame message): intended; only a save's input is checked |
| A save that retires the old row and writes its update | **200**; the read shows `written after` |
| Another subject's save beside it | **200** |

**No read path starts refusing old rows:** the check runs only in `storage/input-rows`, on a save's input (section 1).

## 4. Question 4: the audit tool, and the request-json merge

- **R1-4 is closed.** `audit.clj` has `body` (one array, 17 columns, nothing after; a position row's payload null) and
  `marker` (`P` only on `:_tx/position`), and fails closed when the declaration cannot be read (`managed?` throws:
  treated as protected). On both stacks it read 129,900 and 129,854 rows, 0 disagreeing. On an aged database it reports
  loader rows, as its own docstring says (R2-3).
- **R1-5 is closed.** `request-json` keeps the one branch's `with-meta` (wire bytes) and adds the non-object `400`; it
  merges without conflict onto `b75d15488` and onto the removal line's head `360b71cad`.

## 5. Question 5: unchanged behaviour, and no SDK-built save refused

| Check | Where | Result |
| --- | --- | --- |
| The reviewer's generator, the new edge values (numbers at ±2^53, 2^63, 2^64, 1e22, 1e300, the smallest normal, 5e-7; datetimes and valid times at ±8.64e15; Unicode normal forms, BOM, ZWJ, RTL, astral, CRLF; empty strings and 100,000-character strings; JSON nested 20 deep) | A + RT2, 3 settings × 8 modes (compact, compact with fast paths, rows, rows with fast paths, ordered, fresh, import, envelope) | **12,318 saves, 393,054 new rows, 0 refused, 0 other failures, 0 read-back differences** (63,414 rows compared). A's checks are a subset of the merged head's, so A alone refuses none |
| The same generator, earlier run | A + RT2 | 12,300 saves, 0 refused |
| SDK suite | image of A + RT2 | **489 passed, 53 skipped, 0 failed** |
| PostgreSQL stack, plain | image of A + RT2 | 12,000 of 12,000 under 11 faults; 0 violations; 1,891 subjects read back, 0 differences; audit 129,900 rows, 0 disagreeing |
| PostgreSQL stack, `save-wire` | same | 12,000 of 12,000 under 12 faults; 0 violations; 1,889 subjects, 0 differences; audit 129,854 rows, 0 disagreeing |
| Paired phase, suites, inventory, served identities | LR2's gate against `b75d15488` with the load fix | identical; equal; OK; 75 of 75 in 12 (section 1) |
| The load fix's race control | against `060ad0fdd` | A holds; the base breaks (section 1) |

## 6. Not tested

- Any size above toy; any timing (diagnostic only, under the lab's quiet rule not met: two lanes ran at once).
- An aged database itself (AGE1's stores are archived): the old rows were made by the old encoder in a fresh store.
- The audit on an aged store (read only, R2-3).
- Linux hosts other than the lab VM; any client other than the SDK and the lab's frames.

## 7. Cleanup

Final (22:13 EST): 0 containers and 0 images of this review remain (lane 2's image and lane 6's
`tx2-dxrt1r:488b27bf67eb`, `sha256:ee669a7d138d…`, removed by their IDs after their runs); the scratch checkout of
RT1+RT2 is removed (`git worktree remove`); the local-only merge commits (RT1+RT2 `488b27bf6`; with the removal line
`6f1dd5dd6` and `8db117ad8`) were never pushed. No stack or restart was started after the coordinator's 22:08 EST hold
(lane 6's `save-wire` stack was stopped before it began). Evidence, outside the repository:
`evidence/DX-RT1R2-2026-11-30.tar.gz` (6.7 MB, sha256 `d3c88d1d…`; 944 files, `SHA256SUMS` inside), the exported
trees deleted before archiving and the raw folder after.
