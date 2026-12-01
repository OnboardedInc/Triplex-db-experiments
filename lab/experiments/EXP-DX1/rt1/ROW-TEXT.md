# The stored row text must equal the checked row (DX-RT1)

Branch `exp/DX-RT1-row-text-equals-row`, from the one branch `origin/exp/DX-INT1` at `65a851d1b` (unchanged when
checked at the start, 13:53, and before the push, 16:17). Fixes R6-1, R6-3 and R6-4 of the save line's sixth
review ([REVIEW-6](../s5/REVIEW-6.md), section "For the fix branch"; the reviewer's tests are on this branch unchanged
from `514f79eff`). Started 2026-11-30 13:53 EST, written 2026-11-30 16:20 EST. Mac figures are toy-size and diagnostic (load
average 13 to 19). At most two heavy slots of this work ran at a time.

## Third pass: lab frames that changed rows after their texts (the merge's card)

Started 00:50 EST on 2026-12-01, on the merge agent's local merge `38d09fe31` (the one branch `53f131393` with
`271964ce6`; this branch fast-forwarded onto it, so its one `storage.clj` conflict keeps the merge agent's resolution).
**Lab files only; no gateway source or `packages/*/src` file changed** (`git diff --stat 38d09fe31` lists five lab
files).

**The failure.** The card's PREP1 mixed-ID step (`thin1/managed.ts` 440, `v01/prep1-mixed-test.clj`, test
`ordered-block-collision-keeps-old-ids-reserved`) exited 1: its saves for another owner were answered `400` "A row text
must decode to the row sent beside it". `prep1/subject_conflicts.clj` `on` moved a built frame (`wfix1` `edit-frame`,
whose texts `selftest/row-input` had computed) to `acct/other/person` with `clojure.walk/postwalk-replace`. That
replaces a value equal to the owner, so it rewrote the rows' `entity_id` and the request's `entities`, but not the
precomputed `rowTexts` (strings that contain the owner inside them).

**What was stored for the other owner before the row-text check.** Rows mode stored the texts as sent, so each such
save stored its rows on the entity `acct/other/person` (the gateway attaches a row by the decoded row's entity) with a
text naming `acct/test/person`: a read of those rows decoded the old owner. **No test's meaning depended on that.** At
each call site the other owner's save is a competing or occupying write, and the assertions are its outcome, the
positions, IDs' presence (`lean/by-id`, history: read by the ID prefix, not the entity), conflicts, and the plans of the
test owner's own frames.

**The fix.** One helper, `wfix1/regression.clj` `for-owner`: rewrite the owner in the rows (and inside each journal
record's JSON text, so a record names its row's entity), then compute the texts again from the rewritten rows
(`selftest/row-input`). Every lab site that moved a built frame to another owner now uses it.

| `subject_conflicts.clj` call site (`on`) | What the test checks | Still checked |
| --- | --- | --- |
| 34 `seed` | seeds the test owner and a second owner's row `other-old`, both stored `200` | yes: both `200` (CARD1) |
| 105 `legacy` (in `ordered-block-collision-keeps-old-ids-reserved`, the card's test) | an ID occupied and retired under the other owner stays reserved: the subject save is refused `400 IdentityConflict`, the ID is in history and not live | yes (CARD1) |
| 202 `fresh-peer` (in a `subject/plan` redefinition) | an unrelated append between plan and submit advances the clock and the prepared owner's save is stored at position 4 | yes (SUITES) |
| 215 `retire` (race-before-submit) | a global ID retired under another owner is still reserved: `400 IdentityConflict` | yes (SUITES) |
| 239 `insert` (missing-before-insert) | a point absence is the reference cut: the candidate is answered `409 CasConflict` | yes (SUITES) |
| 241 `retire` (shared target retirement) | a cross-subject retirement keeps the reference cut: `409 CasConflict` | yes (SUITES) |
| 243 `claim-value` (unique phantom) | a uniqueness predicate keeps the reference cut: `409 CasConflict` | yes (SUITES) |

**The sweep.** Every place in the lab that changes a save's rows after their texts exist (`postwalk-replace` on a
built frame, `assoc`/`update` on its rows, string replacement in a request body, a second row-text encoder), with the
standing gates that reach it.

| Site | Shape | Reached by | Status |
| --- | --- | --- | --- |
| `prep1/subject_conflicts.clj` `on` (7 call sites) | `postwalk-replace` of the owner on an `edit-frame` | the card (PREP1 mixed-ID step); `s1/suites-run.sh`; the w3 and w4 gates' tests phase; `w1/serial/gate.clj` | **fixed** (`for-owner`) |
| `prep1/subject_gate.clj` 191 `disjoint-people` offers | the same, 96 owners | loaded by the card's step (this test not run there); `s1/suites-run.sh`; w3, w4; `w1/serial` | **fixed** |
| `wfix1/regression.clj` `save` with another owner (callers `wfix1/regression.clj` 79 and 103, `wfix1/policy_test.clj` 36, `prep1/recovery.clj` 157) | `postwalk-replace` on `group_test/input`, whose texts are already computed | `wfix1-regression` and `wfix1-policy` suites (`s1/suites-run.sh`, w3, w4); PREP1's recovery campaign | **fixed** at the source |
| `erase1/parallel.clj` `frame` | `postwalk-replace` on an `edit-frame` | ERASE1's measurement server route `parallel-writer` only; the key gate mounts `erase1.clj` as an entry point and never calls that route | **fixed**; no standing gate reaches it |
| `s5/attack2_gate.clj` 448, "two record clocks in one strict commit" | `update` of one row's `recorded_at` after its text | the save line's gate (`era6/save-line-gates.sh` `attack2`, `s5/clj-run3.sh`, `s6/clj-run.sh`) | **fixed**: texts computed again, so the two clocks reach the commit as the case intends (left alone, the row-text check would refuse it first and the case would test nothing) |
| `prep1/gate.clj` 34, `w1/small/prepared_test.clj` 13, `w1/field/predecessor_test.clj` 15, `w1/field/policy_test.clj` 7 | `postwalk-replace`, then `row-input` | — | not needed: texts computed after |
| `prep1/owner_layout_gate.clj` `field-edit`, `prep1/subject_recovery.clj` `native-journal` | `update` of rows, then `row-input` | — | not needed |
| `s5/attack2_gate.clj` `drop-rows` | removes rows and their texts together | — | not needed |
| `s5/attack5_gate.clj` 194, `s6/fuzz6.clj` 19-20 | string replacement in a request body: `\u003a` and `\/` escapes | the save line's gate | not needed: the same JSON value, the same rows |
| `xq4/gate.clj` 738 | string replacement in a question body | — | not a save |
| `s5/rawtext6.clj`, `rt1/neighbours.clj`, `rt1r/attack.clj` | texts that disagree with their rows, by design | this branch's gate, the review's tests | not needed: each expects the refusal |
| `rt1/audit.clj`, `spike-s1/spike/main.clj` | a row-text encoder beside `selftest/row-text` | the audit reads only; the spike is no gate | not needed |
| `age1/.../erased_successor.clj` | rows changed through `envelope/protect`, which encodes their texts | AGE1's loader, no gate | not needed |
| TypeScript: `bench/lib/w0-http.ts`, `w1/small/wire5.ts`, `rd1/saves-gate/gate.ts` 98, and every `rows.map` in the lab | read a request's `rowTexts`, compare two encodings, plant a read result; or change rows before the SDK encodes them | the card's other steps go through the SDK | not needed: the SDK encodes the texts from the rows it sends |

The card's campaign (`thin1/managed.ts`) runs two Clojure files, `v01/prep1-mixed-test.clj` and `read-port.clj`; the
key gate, the load fix's gate, the removal gate and the Publish gates build their saves with `selftest/row-input` or
through the SDK; none of the sites above is in them except as listed.

**Runs** (image `tx2-dxrt1:4584ba5d7a34`, `sha256:27b52285…`, built from `4584ba5d7`, by ID; the lab files mounted from
the same head):

| Run | Result |
| --- | --- |
| The card's PREP1 mixed-ID step (`v01/prep1-mixed-test.clj`, run as `thin1/managed.ts` runs it: the card's options and JVM settings; in-memory storage in place of the card's stack) | **exit 0**: 1 test, **41 passed**, 0 failed, 0 errors (`DX_V01_PREP1_MIXED`) |
| The touched suites: `subject-conflicts`, `subject-gate`, `wfix1-regression`, `wfix1-policy`, with the card's options and every option off | 13 tests; card options 758 passed, 108 failed; every option off 648 passed, 106 failed. **The same on the one branch `53f131393` with its own lab files, failure for failure** (the same tests, the same counts): the operation receipt now carries `txId`, which those tests' receipt comparisons do not expect. Not from this change, not in the card |
| `erase1/parallel.clj` `run!` in process | "The removal did not publish" on this head and identically on `53f131393`: its route needs the ERASE1 server's removal setup; the frame's change is checked by reading |
| The save line's `attack2` phase (`era6/save-line-gates.sh`, `ERA6_PHASES=attack2`, this image by ID): server, accounts-on, accounts-on-general | **0 failures** (24, 68, 59 passed); `SAVE_LINE_EXPECTED OK`, exit 0. The two-clock case answers `200 committed`, as on the removal line before the row-text check (`DX-ERA6/sl-5bdfcb3a6-on`); left unrepaired, the check would have refused it `400` first |
| This page's gate (`rt1/gate.sh`) | **exit 0**: rawtext6 21 of 21, neighbours 138 of 138 (43 cases), the review's R1-2 and R1-6 cases 109 of 109, each in every option off, the card and group commit |
| Identities (`rt1/idents14.sh`, the head against `53f131393`) | **72 of 72 equal in each of the 14 settings** (`DX-S3_IDENTS_COMPARE equal`). No product file changed after `38d09fe31` (`git diff --stat 38d09fe31 -- packages` is empty) |


## Second pass: the first review's findings (R1-1, R1-2, R1-4, R1-5, R1-6)

The independent review ([REVIEW-1](REVIEW-1.md), `exp/DX-RT1R-row-text-review` at `74f8948ca`; its tests are on this
branch unchanged) ruled the first pass (`09e7724ac`) not fit to merge as pinned. Started 17:34 EST, written 21:02 EST, from
the one branch `b75d15488` (read from the remote at 19:52 EST, merged at 19:53). This section is the
second pass; the sections after "First pass" below are the first pass's page, unchanged except where marked.

### Verdict (second pass)

**Fixed: R1-1, R1-2, R1-4, R1-5 and R1-6, on the one branch's head `b75d15488` (the load fix merged). Ready for its
next review and a merge.** R1-3 is the second branch's (`exp/DX-RT2-journal-text-protected`, its own page).

- **R1-1 (High, the blocker), a first save refused because it called the check unloaded.**
  - The fix: `storage.clj` requires the check, last in its `ns` form. Nothing resolves it lazily any more.
  - Before (lazy, restart form): 1 of 2,352 first saves refused `400`, and 6 rounds lost to the reply path.
  - After (merged head): **2,400 of 2,400 stored, 0 refused, 0 setup failures** in 300 fresh gateways.
  - Identities: **70 of 70 in 14 settings, and 75 of 75 in 12 after a served start**.
  - LR2's inventory: **44 symbols, no new lazy one**.
- **R1-2 (High), a stored text carrying more than its row.**
  - The fix: every mode now requires the SDK's marker, one 17-element array and nothing after it.
  - Result: every review case refused, 8 of 8 per form and clock; 0 plain copies.
  - **The fixture encoder is corrected, not exempted.**
- **R1-6 (Low), an integer spelled beside a double, rows mode.** Refused; the SDK never spells it.
- **R1-4 (Medium), the audit.** It has `marker` and `body` rules, and fails closed on an unreadable declaration.
- **R1-5, the merge conflict.** Resolved as the review asked.
- **SDK-built saves are not refused:**
  - the review's generator: 0 of 7,432;
  - the fuzz: 0 of 5,196 saves, 120,068 rows;
  - the SDK suite: 489 / 53 / 0;
  - the PostgreSQL stacks under faults: 0 violations in 24,000 saves, plain and `save-wire`.
- **One gate change to know about.** The review's `race` and `race-route` tests are on the branch, unchanged, but are
  not in the gate. They remove the namespace, a state no product path reaches. On the eager form they fail every
  call, and on the hook they would fail as on the pin.

### R1-1: the check is loaded with `storage`, before any save can call it

**The fix: an eager `require`, not the hook.** `storage.clj` now requires `triplex.gateway.row-text` last in its `ns`
form and calls `row-text/rows-mode!` and `row-text/frame!` directly. Nothing resolves the check lazily any more, so no
save can find it interned and unbound, and LR2's lazy-symbol list and `main/answer-path-namespaces` need no entry.

**Why the eager require can be right here.** The coordinator's condition: prefer it only if stored-function identities
are equal under both checks. Both were run on this branch's code.

| Check | Settings | Base | This branch, eager | Result |
| --- | --- | --- | --- | --- |
| The 70-key check (`s3/idents.sh`, as `rt1/idents14.sh`) | 14: base, server, server-wide, server-wide-hints, serial-retire, owner-head, questions, prefetch, several, several-serial, create, index, accounts, import (the merge agent's 13 and `prefetch`) | `060ad0fdd` | `cb152e098` | **70 of 70 equal in each of the 14; 0 differ, 0 missing, 0 new** (`DX-S3_IDENTS_COMPARE equal`) |
| The same 70-key check on the merged head | the same 14 | `b75d15488` | `e71be3a7c` | **70 of 70 equal in each of the 14; 0 differ, 0 missing, 0 new** |
| The load fix's check after a served start (LR2's `review1/idents-served.clj`, which loads `account_claims.clj`; key gate `lr1` phase) | 12 | `b75d15488` (with this branch's fixture encoder, below) | `e71be3a7c` | **75 of 75 equal in each of the 12; 0 differ, 0 missing, 0 new**; installed stored functions equal in every scope (lean 3 to 6, legacy 1 to 4); `LR1R_COMPARE OK`; account-claims' 5 keys equal loaded first or by the hook |

A first measurement, before the 14-setting run, compared the lazy form with the eager form in 8 settings: 70 of 70
equal in each.

**Why `storage` is a safe place.**
- **Where it sits in the load order.** `main.clj` requires `triplex.gateway.storage` in its own `ns` form, so storage
  (and with it row-text) is loaded when `main` is loaded, before `serve!` runs and before Jetty accepts a request.
  Every other entry point that can reach a save (`ha_observer.clj`, `ha_shared.clj`, the engine's dedicated reader,
  the lab's servers) also loads storage in its `ns` form. Nothing loads storage lazily: no `requiring-resolve`,
  `resolve` or `load` names it.
- **Why that closes the race by construction.** A caller can reach `storage/tx-data` only after storage's `ns` form has
  finished, and that form finishes only after row-text is loaded. So there is no window in which the check is interned
  but unbound.
- **Why last.** Stored functions take their generated names from what has been loaded before them. Row-text is required
  after every namespace whose stored code is compared (`subject-owners`, `subject-create`), and it requires only
  `codec`, `lean` and `slim`, which storage has already loaded. So it adds no namespace earlier in the order. The two
  identity checks above confirm it.
- **What would make it unsafe.**
  1. Moving the require earlier in storage's `ns` form, or giving row-text a require that is not loaded yet. Either
     could load a namespace before a stored function's code and move its generated name.
  2. A request path that loads storage itself lazily. Then storage, not row-text, would have the R1-1 window.
  3. Calling the check through `requiring-resolve` again.
  LR2's standing inventory catches the third (a new `requiring-resolve` must be listed) and the second (a new `load`,
  `require` outside an `ns` form or lookup must be classified). The identity gate catches the first.

**Why not the hook.** It would also have worked: the reviewer showed LR2's gate passing with row-text in the hook. But
the hook keeps a lazy lookup on the path of every successful save and needs two places kept in step (the namespace
list and the lazy-symbol list). The eager require removes the lookup.

**The review's race tests fail on this branch, and they would fail on the hook as well** (`rt1r/attack.clj` `race`
and `race-route`, unchanged, run at `d890c30d6`, before LR2).
- **What they do:** before each round they remove the check's namespace (`remove-ns`, and drop it from the loaded
  libraries), then 8 threads call the check at once.
- **On this branch:** `race` 1,600 of 1,600 calls unbound and `race-route` 800 of 800 saves refused, in every setting
  (on the card one round also met `failures/note!` unbound, and with group commit 2 saves were answered `503`, both
  answer-path namespaces the in-process test loads lazily).
- **Why every call:** the call to `frame!` sits in an inner function whose class takes its vars when it is first used,
  at the first compact save. After `remove-ns` that lookup creates an empty namespace with an unbound `frame!`, and with
  the check required by storage nothing ever loads the file again.
- **Why this is not a product state:** no gateway code removes or unbinds a namespace (LR2's inventory counts every
  `remove-ns`, `ns-unmap` and `.unbindRoot` and finds none in the gateway). With storage loaded, the same first use
  finds the loaded namespace and its bound var.
- **The hook would fail them too, by reading:** with the hook the call is still `requiring-resolve`, which resolves
  before it takes the load lock. After the unload it is the pin's race again (the review: 22 of 2,400 calls unbound, 4
  of 800 saves refused). The hook runs at `serve!`, which the in-process test does not call.
- **So they stay on the branch, unchanged, as a record of the fault, and are not in the gate.** R1-1's product-shaped
  check is the restart form below: fresh gateways, simultaneous first saves, nothing unloaded.

**The restart form** (`rt1/restart.sh`). 300 fresh gateway JVMs (`triplex.gateway.main`, in-memory storage), 4 side by
side. Each answers 8 simultaneous first saves right after it reports healthy (4 compact, 4 rows mode, each on its own
new scope), then is killed.

| Tree | Rounds | Saves | Stored | Refused | Rounds whose setup failed |
| --- | --- | --- | --- | --- | --- |
| Lazy check (`1c3d93a24`, before LR2) | 294 of 300 | 2,352 | 2,351 | **1** (`400 TransactionRejected`, a rows-mode first save) | **6** |
| Merged head, eager (`e71be3a7c`, 19:54 to 20:07 EST) | **300 of 300** | 2,400 | **2,400** | **0** | **0** |

**The 6 setup failures were not the test's own setup.** They were the gateway's reply path. Each round creates its 8
scopes first. In 6 rounds one creation was answered "could not complete", and that gateway's log holds a failure line
with `"where":"reply"` and `java.lang.IllegalStateException`: the reply text's namespace (`triplex.gateway.reply`,
resolved lazily) called unbound by a request arriving while another loaded it. That is the race LR2's hook closes:
`triplex.gateway.reply` is in `main/answer-path-namespaces`. The driver of that run crashed on those rounds, which is
why 6 rounds are missing. The driver now records a failed setup as its own count (`8ad63d3b3`), and the summary fails
on any missing round. **On the merged head: 0 setup failures, and 0 failure lines of any kind in the four gateways' logs**
(the lazy run's logs held 7).

**LR2's standing gate on the merged head** (`b2-keys/gate.sh`, `B2_GATE_PHASES="paired suites lines lr1"`), this side
`e71be3a7c`, base `b75d15488` with this branch's fixture encoder (`selftest.clj`, so both sides send the same
requests; a local commit, `64bc15c7c`, not pushed).

| Phase or step | Result |
| --- | --- |
| paired, with and without removals, unsealed and sealed | **native log, replies and key store after a shred pass identical** |
| suites | base and this identical: 92 tests, 236,380 assertions, 0 failures, 1 error (feed-test `http-route`, the known one); `sweep-shapes-test` 1, 89, 0, 0 |
| lines | `B2_LINES` 10 checks, 0 failed; replies 9 and 15 checks (file, PostgreSQL), 0 failed; replies2 17 and 17, 0 failed |
| lr1 static | **`LR2C_INVENTORY OK`: 44 symbols, the review's list 44, new `[]`**; every plant caught (`LR2C_PLANT OK`). Nothing of this branch is resolved lazily |
| lr1 race, this side | inventory, lost-once, lost-always, hooked, loop: **all hold** (loop 1,600 of 1,600 typed `409`) |
| lr1 race, base side | **lost-once and lost-always did not hold**: the base already has the load fix, so the race cannot be planted there (`:planted false`). Rerun against the base before the fix (`060ad0fdd` with this branch's fixture encoder, `fc641261d`, local): **exit 0**; the base breaks as the step expects (lost-once `500`, lost-always escapes), this side holds every case |
| lr1 inventory | after the hook only `layout-replay/run!` unbound (the named exception) |
| lr1 served (2 trials) | **0 not bound at accept**, 64 answers, 0 wrong, in each |
| lr1 entries | **all 7 entry points** (main, observer, fleet, shared, reader, erase1, seed-smoke): 0 unbound at Jetty's first accept, 44 tracked |
| lr1 hook2, throws | hold |
| lr1 idents | 75 of 75 in 12 settings (the table above) |

The one command exits `1`, on the two base-side race cases only.

### R1-2: a stored text can no longer carry more than its row

**The fix** (`row_text.clj` `frame?`, every mode).
- After the 16 position digits, the rest of the text must be exactly one JSON array of 17 top-level elements whose
  closing bracket is the text's last character. A string-aware bracket scan checks this without a second parse; the
  decode that follows proves the array is JSON.
- The marker must be the one the SDK writes: `P` on a `:_tx/position` row and `-` on any other. That is
  `packages/datomic/src/rowText.ts` `encode`: `version === "2" && row.attribute === ":_tx/position" ? "P" : "-"`.
- A position row's payload (element 6) must be `null`, as `encode` writes it. The SDK's reader refuses any other
  payload by default.

**The fixture encoder is corrected, not exempted.** `selftest/row-text` now writes `P` and a null payload on position
rows.
- **Who used it:** almost every lab gate builds its inputs with it, the save line's frame included (`s5/fuzz.clj`,
  `wfix1`, `b2-keys/paired.clj`), and so did AGE1's loader (`age1/src/triplex/age/tape.clj`, `native.clj`).
- **What it wrote before:** `-` and the position as payload on every position row.

**The aged databases.**
- **What they hold:** recorded by `prep1/AGED-CACHE.md`, whose live gate read the aged journal.
  - Every AGE1 save carries one `:_tx/position` row in the fixture's old shape: positions 87,003 to 28,309,866, that
    is 28,222,864 rows.
  - The first 87,002 positions (the SCALE1 seed, written through the SDK) are canonical.
- **Does the SDK accept them today? No, not by default.** `rowText.ts` `decodeRowTextColumns` throws "Journal position
  payload must be null", and `decodeRowText` throws "Noncanonical row text header", unless
  `TRIPLEX_DATOMIC_LOADER_POSITION_ROWS=1` (`loaderPositionRows.ts`, opt-in for tools). That is why the aged
  database's change feed and journal reads throw through the SDK across AGE1's history (AGED-CACHE.md's table).
- **The gateway decodes them** (`lean/decode` overrides a position row's payload). The new check judges only new
  saves, so nothing already stored is refused. The audit's new `marker` and `body` rules report those rows.
- **Not read here:** I did not read the aged database itself; it is not on the Mac.

**Before and after.** These are the review's own cases, unchanged: `rt1r/attack.clj` `tails`, `tails2`, `spellings`
and `other`, every option off, on this branch's code at `45047356c`.

| Case (4 wire forms × server and client clock unless stated) | Before (the review, on the pin and the trial merge) | After |
| --- | --- | --- |
| Bytes after the array | stored as sent under the client clock (4 of 4); the reach answer is not JSON | **refused `400`, nothing stored, 8 of 8** |
| A fabricated row after the array | stored under the client clock (4 of 4); reach and row pages return it | **refused, 8 of 8**; reach returns no fabricated row |
| An 18th column | stored, both clocks (8 of 8) | **refused, 8 of 8** |
| The marker is `"` | stored, both clocks (8 of 8) | **refused, 8 of 8** |
| A journal change record (an 18th column, bytes after the array, a marker; each under both clocks) | stored; the SDK's feed reader refused the page | **refused, 6 of 6**; 0 stored texts the SDK's reader refuses |
| A `:subject/account` row of the same entity after the array, request naming `a7` | stored; reach gave the entity account `b8` | **refused, 2 of 2** |
| A sealed value in plain in a same-entity tail, then removal | 1 plain copy before and after the removal; reach served it | **refused, 2 of 2**; 0 plain copies |
| Totals | — | **6 tests, 109 assertions passed, 0 failed** |

**SDK-built saves are not refused** (the fixes of R1-2 and R1-6 together):
- my fuzz (`rt1/run.sh fuzz`): 5,196 saves and 120,068 new rows, among them a position row in every journal (`P`, null
  payload), **0 refused**;
- the review's generator (`rt1r/gen-run.sh`, every option off and the card, every wire form through the product path
  over real HTTP): **7,432 saves, 241,922 new rows, 0 refused, every mode exit 0**. These are the review's own counts.

### R1-6: an integer spelling beside a double

**The fix.** In rows mode a double column (`value_number`, `value_boolean`, `value_datetime`, `recorded_at`,
`valid_from`, `valid_to`) is compared with the number the request spelled, as the request's JSON reader read it.
- Two doubles compare by their raw bits.
- Any other two numbers compare by exact value, so `9007199254740993` is not `9007199254740992.0`.
- The SDK spells the row and the text with the same JavaScript number formatting, so it never differs; the fuzz and
  the generator above confirm it.

**Before and after (the review's `spellings`, every option off).**

| Spelling | Before | After |
| --- | --- | --- |
| A long integer beside its double, rows mode | stored; `/v1/read` answered `9007199254740993` | **refused `400`** |
| The same, compact map | stored | stored: there the text is the row; the request states that number and nothing else |
| `1.50` and `15e-1` beside `1.5` | stored as `1.5` | stored as `1.5`, the same double and the same read |
| `0` beside `-0`, rows mode | `400` | `400` |
| `-0.0` beside `-0` | stored | stored (the same double) |
| `"-0"` beside `0`, rows mode | `400` | `400` |
| A string spelled with escapes | stored, read `ABC` | stored, read `ABC` |

### R1-4: the audit

`rt1/audit.clj` has two new rules, and a third change:
- **`marker`:** `P` on a position row, `-` on any other.
- **`body`:** one array of 17 elements and nothing after it; a position row's payload null. It reads the logical text,
  so the gateway's own compressed forms pass.
- **An unreadable declaration fails:** a database that holds a protection ledger but whose declaration cannot be read
  reports `declarationUnreadable` and counts as failed. The `sealed` rule is never dropped silently.

The planted-rows test now plants 10 kinds. The journal rule of R1-3, as a read check, is on the second branch
(`rt2/journal_audit.clj`, its page), with the journal rule itself.

### R1-5: the merge conflict

Merging `060ad0fdd` (16:48) produced the one conflict the review named, in `main.clj` `request-json`. It was resolved
as the review says: one copy of the save line's not-JSON refusal, then this branch's not-an-object refusal
(`grep -c "The request body is not JSON"` = 1). `storage.clj` merged cleanly.

### The gates on the merged head

All on `e71be3a7c` (the merge of `b75d15488` plus this page; no code changed after it) unless stated. Mac, toy-size,
diagnostic.

| Gate | Result |
| --- | --- |
| This page's gate (`rt1/gate.sh`, 01:07:43 to 01:08:56 UTC, 73 s) | **exit 0**. rawtext6: 3 tests, **21 passed**, 0 failed, in each of every option off, the card and group commit. Neighbours and audit: 4 tests, 138 passed, 0 failed, 43 cases, × 3. The review's R1-2 and R1-6 cases (`tails`, `tails2`, `spellings`, `other`): 6 tests, 109 passed, 0 failed, × 3 |
| The review's `race` and `race-route` (not in the gate; above) | at `d890c30d6`: 1,600 of 1,600 unbound and 800 of 800 refused after `remove-ns`, every setting |
| LR2's static inventory | **`LR2C_INVENTORY OK`, 44 symbols, new `[]`** |
| LR2's key gate, `paired suites lines lr1`, against `b75d15488` (with this branch's fixture encoder) | paired: native log, replies and key store **identical**, with and without removals. Suites **equal to the base**: 92 tests, 236,380 assertions, 0 failures, 1 error (feed-test `http-route`, the known one). Lines 0 failed. lr1: everything on this side holds; exit `1` only on the base-side race cases (the base has the fix). The race step against the base before the fix: **exit 0** |
| Identities | 70 of 70 in 14 settings; 75 of 75 in 12 settings after a served start (tables above) |
| The restart form | 2,400 of 2,400 stored, 0 refused, 0 setup failures (above) |
| The SDK suite (`rt1/sdk-suite.sh`, at `bb0aa3a5f`) | **489 passed, 53 skipped, 0 failed** (the SDK's code is byte-identical to `b75d15488`) |
| The SDK fuzz (`rt1/run.sh fuzz alloff`) | **5,196 saves, 120,068 new rows (14,228 protected), 0 refused**, every wire form (rows, compact, ordered, fresh); position rows carry `P` and a null payload |
| The SDK end to end on PostgreSQL under faults, plain and `save-wire`, with the audit (`rt1/stack.sh`, image `tx2-dxrt1:bb0aa3a5f990`, `sha256:7b1efeae633d…`, the card's options) | **plain:** 12,000 saves, 12 faults (gateway and transactor kills, stops, terms), **12,000 ok, 0 unknown, 0 violations of 4 kinds**, positions contiguous, 1,887 subjects read back with 0 differences, constraints and replay ok; audit 2 databases, 129,913 rows, **0 disagreeing**. **`save-wire`:** the same counts (12,000 ok, 12 faults, 0 unknown, 0 violations, 1,887 subjects, 0 differences); audit 129,958 rows, **0 disagreeing** |

### Not tested (second pass)

- **The aged databases themselves.** Their marker and payload are taken from `prep1/AGED-CACHE.md`; the database is not
  on the Mac, so the new audit rules were not run over it.
- **The review's race tests as a pass condition** (above): they test a removed namespace, which no product path
  reaches. Covered instead by the restart form and LR2's gate.
- **A real server, a real transactor under load, or more than one gateway process at once.** Every figure here is from
  the Mac, toy-size and diagnostic; the restart form runs in-memory storage.
- **The PostgreSQL stack with group commit on**, and the stack with the account setting on: the stacks ran on the card
  (group commit off), plain and `save-wire`.
- **A client that writes `-` and a payload on position rows**, as the fixture encoder and AGE1's loader did: it is now
  refused `400` on every save (by construction; the SDK at this head writes `P` and a null payload). Whether any
  client other than those two writes that shape was not checked.

### Cleanup (second pass)

- **Containers:** every container of this pass was started with `--rm`; none of mine remain (checked by name prefix
  `tx2-dxrt1`).
- **Images:** `tx2-dxrt1:bb0aa3a5f990` is kept for the next review's stacks. The first pass's image is no longer present.
- **Local refs, not pushed:** `local/rt1-base-060` (`fc641261d`) and `local/rt1-base-b75` (`64bc15c7c`), the bases
  with this branch's fixture encoder. The trial worktree and its branch were removed.
- **Evidence:** in the project's evidence folder (`DX-RT1b`), outside the repository.

# First pass

## Verdict

**Fixed: R6-1, R6-3 and R6-4. Ready for its own independent review and then a merge onto the one branch.**

- **R6-1 (High), the stored text in rows mode.** It must now decode to the row the gateway checked, in all 17 columns.
  - Before: 6 of 6 disagreeing saves stored (value, account, sealed value).
  - After: 6 of 6 refused `400`, nothing stored; the controls are stored as before.
- **R6-3 (Medium), the text's header.** Its reference region and valid-time characters must be the row's, in every mode,
  and so must its position frame.
  - Before: 4 of 4 same-length regions stored and followed by reach; 4 of 4 longer regions refused, 2 of them as
    `503 OutcomeUnknown`.
  - After: 8 of 8 refused `400`.
- **R6-4 (Low), bodies that are not a JSON object.**
  - Before: 12 of 12 `503`, plus 6 of 6 non-JSON bodies `503`.
  - After: 18 of 18 `400`.
- **Nothing changed for SDK-built saves or with every option off:**
  - the paired gate's log, replies and key store are identical;
  - identities are 70 of 70 in 8 settings;
  - the suites are equal to the base;
  - the SDK suite is 489 / 53 / 0;
  - the SDK fuzz refused 0 of 120,068 rows;
  - the SDK stacks show 0 violations, plain and `save-wire`.
- **Cost, diagnostic.**
  - The text modes, which the SDK sends to a lean database, add about 1 µs per row.
  - Rows mode adds about 9 µs per row: 0.05 ms for a 1-fact save, 0.3 ms for 15 facts, 1.1 ms for 60. **The last is not
    small** (11% of the p50 bar).
- **The audit found 0 disagreeing rows** in every database it read, apart from the rows planted for it: 40 toy
  databases in each of 3 settings, and 179,636 stack rows across 3 runs. It reports each of the 8 planted kinds, and the
  report-only journal case (1 row).
- **Two neighbours remain open, reported, not fixed:**
  - 8b: a journal change record can carry a sealed value under another attribute's name. The audit finds it.
  - 19: the marker byte and body spelling, which only affect whether the SDK can read a subject.

## 1. The three faults, before and after

The review's tests, unchanged (`s5/rawtext6.clj` through `s5/rawtext6-run.sh`), every option off (`alloff`) and the
card (`server`). Before: the one branch `65a851d1b`'s gateway sources (13:53 to 13:56). After: this branch (14:02 to
14:03, and again inside the standing gate).

| Fault | Case | Before (per run of both settings) | After |
| --- | --- | --- | --- |
| R6-1 | the row's value is one value, its text another | 2 of 2 stored; the read shows the text's value | 2 of 2 refused `400`; nothing stored (read: no row) |
| R6-1 | a request naming A; the text gives the new entity B's account | 2 of 2 stored as B's; B then writes it (`200`) | 2 of 2 refused `400`; stored account none |
| R6-1 | sealed protected value written as another field's text | 2 of 2 stored in plain: reads `503 ErasureFrontierUnavailable` before and after; removal `200`; 1 plain datom stays | 2 of 2 refused `400`; 0 plain datoms; reads `200` |
| R6-1 | controls (row and text agree), sealed and unsealed | stored; sealed 0 plain datoms | the same, 4 of 4 |
| R6-3 | a same-length region naming another account's subject (rows and fresh texts) | 4 of 4 stored; reach returns `acct/b6/subject/x` | 4 of 4 refused `400`; reach returns only the row's own entity |
| R6-3 | a longer region | 4 of 4 not stored, answered `503 OutcomeUnknown` (2, every option off) and `400` (2, the card) | 4 of 4 refused `400` |
| R6-4 | a JSON number or string body on transact, fence, settings | 12 of 12 `503 OutcomeUnknown` | 12 of 12 `400 InvalidValue` |
| R6-4 | a body that is not JSON (the save line's half) | 6 of 6 `503 OutcomeUnknown` | 6 of 6 `400 InvalidValue` |
| Totals | `DX-S5R6_RESULT` | 3 tests, 7 passed, 14 failed, per setting | 3 tests, 21 passed, 0 failed, per setting |

Every reproduction count matched the task's expectations, so the work went on.

**The neighbour cases** (`rt1/neighbours.clj`, run on `65a851d1b`'s gateway with every option off, then on this branch):

| | Before (`65a851d1b`) | After |
| --- | --- | --- |
| 31 disagreeing saves (4 forms × 5 header and frame cases, 9 rows-mode columns, 2 legacy) | **26 stored**: valid times 9, reference region 5, position frame 5, columns 7. **5 not stored but answered `503 OutcomeUnknown`**: a region on a non-reference row ×4, a body that is not JSON | **31 refused `400`, 0 stored** |
| 9 controls | stored | stored |
| A staged read with a disagreeing text | `200`, and the answer **shows the text's value** | `400`, value not shown |
| The audit after each stored disagreeing save | flags 15 of the 26. The other 11 are texts with no internal contradiction: the request's row cannot be recovered from the store (`recorded_at`, `value_type`, `tx_id`, `created_by`, `schema_version`, a legacy value), or the commit function rewrote the body into canonical form when it assigned the record time (the frame cases) | 0 rows to flag |

After, in each of the three settings:
- 31 disagreeing saves refused `400`, nothing stored, 0 disagreeing rows found by the audit afterwards;
- 9 controls stored and read back;
- 1 staged read refused;
- 1 planted-audit case;
- 1 report-only case.

## 2. The fix

Three files under `packages/`; no SDK file and no stored function changes.

- **`row_text.clj` (new).** For each new row with a text, every wire form:
  - **The header must be the checked row's own, character for character:** `2`, the ID's length and the ID, the 16 hex
    characters of `valid_from` and of `valid_to` (16 dashes when it has none), the reference region's length and the
    region. The region is the row's `value_string` for a reference row and empty for any other row.
  - **Then one marker character** (not compared: the gateway never reads it; see the neighbours table).
  - **Then `["`, the row's position as 16 digits and `"`.** This is where the commit function writes the final position
    (`storage.clj` `offset`, computed from the row).
  - **Rows mode only:** the body, decoded as every gateway reader decodes a stored text (`lean` columns), must equal the
    decoded row in all 17 columns. Retraction columns are not compared: a text never carries them, and a born-retired
    row's text has them null. Two integers compare exactly. Any other two numbers compare as the double they denote
    (raw bits, so `-0.0` and `0.0` differ). Anything else compares by equality.
  - **In the text modes the row is the text's own decoding,** so only the header part applies there.
  - Refusal: `codec/invalid`, a decided `400` before anything is submitted. The transact route answers it as
    `400 TransactionRejected` with the check's message.
- **`storage.clj` `input-rows`:** two calls, one per mode, through `requiring-resolve`.
  - The check runs in the peer, in the one function every write path uses to read a request's rows: `tx-data`, and so
    every writer, group commit, the staged read and the HA lab server's `store/tx-data`.
  - **Why a namespace of its own, loaded on first use.** A new form in `storage.clj` would renumber the generated names
    of the namespaces `main` loads after it (`index-hints` has stored code). The identities below are unchanged.
- **`main.clj` `request-json`:**
  - a body that is not JSON is `400`: the save line's change, copied character for character, so the merge meets it;
  - a JSON value that is not an object is `400` on every route. The SDK sends an object on every POST.
- **Why decode and compare, not re-encode and compare bytes.** The codec is not canonical across the two encoders:
  - the SDK writes JavaScript number spelling;
  - the gateway's own fixture encoder (`selftest/row-text`, which the AGE1 loader used for 28.2 million saves) writes
    JVM spelling (`5.0`, `1.0E15`) and the `-` marker where the SDK writes `P`.
  - A byte comparison would refuse texts that mean exactly the row. The header is compared as bytes because its form is
    fixed: fixed-width lowercase hex and the ID and reference characters as they are.

## 3. Neighbours

Every place the gateway stores, forwards or later reads raw bytes a client sent beside a decoded form it checked. Each row
is one of:
- **compared:** a check now refuses a disagreement;
- **by construction:** the two cannot differ, and the row says why;
- **exposed:** the two can differ and nothing refuses it.

The neighbour tests are `rt1/neighbours.clj`: 43 cases in each of 3 settings (every option off, the card, group commit).
Each case is a save of one fact whose text was changed in one place, and in each form a control that must be stored.

| # | Where | Raw bytes beside the checked form | Status | Test |
| --- | --- | --- | --- | --- |
| 1 | Rows mode (`rows` + `newIds` + `rowTexts`), lean and legacy layouts, every writer | the text beside the decoded row | **compared** (was R6-1): header, position frame, 17 columns | rawtext6 `rows`; neighbours: valid times ×2, reference ×2, frame, 9 columns, legacy value and reference |
| 2 | The compact map (`rowMode texts`, `rowOrder`, map `rowTexts`) | the prefix beside the body the row is decoded from | **compared** (was R6-3): header and frame | neighbours `compact` ×5 + 2 controls |
| 3 | The ordered frame (`TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, `assertions-first-v1`) | as 2 | **compared**; `ordered-row-texts` turns it into form 2 before `input-rows` | neighbours `ordered` ×5 + 2 controls |
| 4 | Fresh texts (`freshTexts`) | as 2 | **compared** (`expand-fresh` → form 2) | rawtext6 `ref`; neighbours `fresh` ×5 + 2 controls |
| 5 | The commit function's stamp at `offset` (final position, record time) | `offset` is computed from the row; the text is written at it | **compared**: the frame check puts the 16 position digits exactly at `offset` (before, a text with a space wrote the position over the wrong characters, and a longer region answered `503`) | neighbours "a space", rawtext6 "a longer region" |
| 6 | Retirements (`rows` of retired rows; legacy rows' retraction columns) | none stored: the retirement marker is built by the gateway from the checked columns, and `[:triplex/retract entity id]` finds the stored text by ID | by construction | fuzz: retired and born-retired rows, 0 refused |
| 7 | Sealed protected values (`envelope/protect`) | the gateway rewrites the text from the checked row (`privacy/encode`) | by construction; and the client's own text is now checked first | rawtext6 sealed cases |
| 8 | Journal change records (`:_tx/change` `value_json`) | the gateway's checks parse the same stored string (`json/read-str`, last key wins as in `JSON.parse`) | by construction for text against row | the fuzz's journal rows |
| 8b | **The same record against the fact it describes** | under a sealed declaration, `envelope/protect` seals a change record's value only when the record's own `attribute` is protected | **exposed (open, reported):** a client whose change record names the protected row's `tripleId` under another attribute stores the plain value in the journal (1 plain copy, report-only case). The SDK writes the row's own attribute. The fix belongs in `envelope.clj`, which loads before the stored functions (its own identity care), so it is reported, not made here. **The audit finds it** (rule `sealed` checks the row the `tripleId` names) | neighbours "report only" |
| 9 | Per-subject, wide, several-owners and creation writers; owner layout | they take `tx-data`'s ops (texts already checked); none reads `rowTexts` | by construction (grep: `rowTexts` is read only in `storage.clj`, `envelope.clj`, `ha_shared.clj`) | rawtext6 and neighbours in the card setting |
| 10 | Group commit (`group.clj`, `group_prepare.clj`) | `prepared-for` reruns `tx-data` on the group's view, or reuses data `tx-data` built | by construction (the check runs once more for a rebuilt save) | neighbours with `TX2_GROUP_COMMIT=1` |
| 11 | Import (`TX2_IMPORT_PIPELINE`, whole-subject import), the `notice` write class, settlement frames | the transact route → `tx-data` | compared (same check) | — (same function) |
| 12 | A read with a staged save (`staged` + held snapshot) | `tx-data` on a speculative database; the answer shows the staged text | **compared**: refused `400 InvalidValue`; the text's value is not shown | neighbours "a staged read" |
| 13 | The batch route `/v2/batch`, read, reach | stored texts only; no client text | by construction once stored texts are right; the region reach reads raw is now equal at write; the audit covers what is already stored | rawtext6 reach checks |
| 14 | Replay capture, layout replay, `replay-after-restore`, failover replay | captured `tx-data` output, or the gateway's own removal entries | by construction | — |
| 15 | The HA lab server (`ha_shared.clj`) | `store/tx-data` | compared (same function; not started) | — |
| 16 | Claims (`commandId`, `txId`, `timestamp`) against journal command rows | parsed once; a journal that disagrees with its claims sets `feed-irregular` (the SPI rule), never refused | by construction for storage; not a text | — |
| 17 | `historyIdentityBounds` | client bounds beside the new IDs | compared in the commit function (`w1/new-range`) | — |
| 18 | `protectedWrite` (the encrypted body) | the decrypted body is the input | by construction | — |
| 19 | **Spelling a gateway reader ignores:** the marker byte, bytes after the JSON array, columns past 17 | the gateway decodes the same row; the SDK reader (`decodeRowText`) refuses a noncanonical header or a body that is not exactly 17 columns | **exposed to read availability only, reported.** Such a stored text can make the SDK refuse reads of that subject; no reader gets a different value. Comparing the marker would refuse the gateway's own fixture encoder (`selftest/row-text`, AGE1's loader). A canonical-body check in the text modes needs a second parse or a canonical encoder, more than a few lines | — |
| 19b | **Number spelling** | a number written with more digits than its double needs (say `9007199254740993` beside the double `9007199254740992`) | **accepted as the double it denotes**, the gateway's own rule for tagged doubles (`codec/decode-value` "double"). Every JavaScript reader, and every gateway path that converts to double, reads the same value. A gateway path that keeps the JSON integer would see the extra digits. The SDK never writes such a spelling, and two integers compare exactly | — |
| 20 | A JSON body that is not an object, any route | — | **compared** (R6-4): `400` | rawtext6 `bodies` |

## 4. Cost per save and per row

`rt1/cost.clj`, in the peer (one JVM, the lab VM, JIT warm, median of 7 rounds of 2,000 calls). **Diagnostic only:** the
Mac's load average was 16 to 19 throughout, so absolute times are inflated. Saves of 1 to 60 facts from the save line's
frame; each save also carries its journal rows, so "new rows" is larger than "facts".

| Facts | New rows | Rows mode: the check, per save | per row | Text modes: the check, per save | per row | The peer's whole preparation (`tx-data`), per save | Rows-mode check as a share of it |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 6 | 54 µs | 8.9 µs | 3.9 µs | 0.65 µs | 213 µs | 25% |
| 4 | 12 | 89 µs | 7.4 µs | 9.7 µs | 0.81 µs | 380 µs | 23% |
| 15 | 34 | 317 µs | 9.3 µs | 40 µs | 1.19 µs | 1,051 µs | 30% |
| 60 | 124 | 1,134 µs | 9.1 µs | 88 µs | 0.71 µs | 3,122 µs | 36% |

- **Rows mode costs one JSON decode per new row, about 9 µs per row here.** That is the price of exactness: in rows mode
  nothing else ever decodes the stored text, which is the whole fault.
  - Against the save bar (p50 10 ms, p99 50 ms) it adds about 0.05 ms to a 1-fact save and about 0.3 ms to a 15-fact
    save. That is up to 3% of p50 and under 1% of the measured 1-billion p99 (51.5 to 62.7 ms).
  - At 60 facts it adds about 1.1 ms, 11% of p50. **That is not small, said plainly.** It is about a third of the
    peer's own preparation of that save.
  - It runs outside the transactor's serial point (in the peer, before submission), so it adds to that save's
    latency, not to other saves' waits.
- **The text modes cost about 1 µs per row (4 to 88 µs per save):** a header string comparison.
  - The SDK sends the compact map whenever it opened the database and learned it is lean (`createScope`), and the v0.1
    database is lean.
  - **So the product's saves pay the text-mode cost.** Rows mode is what the SDK sends before it has learned a lean
    layout, and on legacy scopes.
- **Group commit** runs the check once more when a worker rebuilds a save (`prepared-for` falls back to `tx-data`).
- **The cheapest exact comparison.**
  - Byte comparison of a re-encoded row is not exact here (section 2): the codec is not canonical across the SDK and
    the gateway's own encoder.
  - A faster JSON reader could cut the rows-mode decode. It must keep `data.json`'s number semantics (integer, big
    integer, double). Not done; noted as the one lever.

## 5. What did not change

Against the base `65a851d1b` (each run on this branch's committed head of the time; the gateway files did not change
after `c529bf19b`):

| What | How | Result |
| --- | --- | --- |
| Stored log, replies, key store | `b2-keys/gate.sh` paired phase against `65a851d1b`, removals and none × unsealed and sealed | **identical in all four** (native log SHA-256, every reply, key files after one shred pass; 651, 696, 647 and 697 datoms on both) |
| Gateway suites | the same gate's suites phase | base and this branch: 92 tests, 236,380 assertions, 0 failures, **1 error (the known `feed-test` `http-route`)**; `sweep-shapes-test` 1 test, 89 assertions, 0 failures |
| Stored-function identities | `s3/idents.sh` on the base's and this branch's gateway sources, 8 writer settings (base, server, server-wide, server-wide-hints, serial-retire, owner-head, several, several-serial); `s3/compare-idents.py` | **70 of 70 equal in every setting**: 0 differ, 0 missing, 0 new |
| SDK suite | vitest from `packages/datomic` (`rt1/sdk-suite.sh`: builds core, testkit, datomic, qualification and w0 with their own tools, then the package's test command) | **489 passed, 53 skipped, 0 failed** (76 files passed, 17 skipped); the SDK files are byte-identical to the base's |
| SDK saves never refused: the fuzz | `rt1/sdk-fuzz.ts` → `rt1/fuzz.clj`. Random rows of every value family (string, ref, integer, number with signed zero and edge doubles, datetime, boolean, json, blob), protected rows, journal rows (position, instant, change), born-retired rows, retirements of older rows, IDs and strings with quotes, backslashes, NUL, lone surrogates, `/`, U+2028. Each save goes through the real `DatomicClient.transact` with only its HTTP call replaced, printed with the SDK's own request encoder. Each body goes to the gateway's `input-rows` and `tx-data` on a lean scope (rows-mode bodies also on a legacy scope) | **5,196 saves, 120,068 new rows (14,228 protected), 0 refused.** Wire forms: rows mode 1,884 saves / 40,019 rows; compact map 1,866 / 40,031; ordered frame (save-wire) 939 / 20,002; fresh texts 507 / 20,016. The second half ran with `TRIPLEX_DATOMIC_FAST_PATHS=row,fresh-texts,body` (the fast row and body encoders) |
| The SDK end to end on PostgreSQL under faults, plain and `save-wire` | `rt1/stack.sh` on this branch's image (`rt1/image.sh`, started by image ID), the card's options: `s6/sdk-stack.ts` through `s6/stack-run.sh`, then the audit | Image `tx2-dxrt1:5391be787ceb` (`sha256:0dc1b940c5db…`).<br>**plain:** 2,081 saves (the 420 s budget at load ~17), 27 faults, 2,073 ok, 8 unknown (8 stored); **0 violations of 4 kinds**; positions contiguous; 405 subjects read back, 0 differences; constraints and replay ok.<br>**`save-wire`:** 4,810 saves, 31 faults, 4,790 ok, 20 unknown (9 stored); **0 violations**; contiguous; 778 subjects, 0 differences; constraints and replay ok |

**The first stack run did not count, because of the one branch's stack driver, not this fix.**
- Run: `save-wire`, image `tx2-dxrt1:29411b551ff1`.
- What it showed: 9,707 saves under 30 faults, 9,703 ok. 4 were answered "Transaction outcome is unknown", and the
  one branch's driver counted them as failed; 3 of them were stored. So the driver reported 3 "reported failed but
  stored" and 11 read-back differences on one subject.
- Why: the one branch's `s6/sdk-stack.ts` does not recognise that message. It is REVIEW-6's 15.7 finding, fixed on
  the save line (`d4b1c19cc`, 3 lines).
- The audit on that run's databases: 2 databases, 105,169 rows, 0 disagreeing.
- What changed: this branch now carries the save line's driver change, character for character (it will merge
  cleanly). The two counted runs below used the rebuilt image.
| The default scorecard step | not run (section 8) | — |

**A first fuzz run refused 1,877 of 2,795 saves, all for faults of my harness, not of the gateway:**
- 913 (rows mode): the harness printed the captured body with `JSON.stringify`, which writes `-0` as `0`; the SDK's
  request encoder (`stringifyExact`) writes `-0.0`. The row then said `+0` where its text said `-0`, and the check
  refused it, correctly.
- 964 (compact map): the harness wrote retired rows with no `retract_tx_id`, which the gateway's existing check
  refuses ("Invalid compact row identities or retirements").

The harness now prints with the SDK's encoder and writes the retraction ID. The second run is the one counted.

## 6. The read-only audit

`rt1/audit.clj` (namespace `rt1-audit`). One peer pass over the current `:triplex.entity/row` datoms (`d/datoms :aevt`).
It reapplies to each stored text every rule a text-mode save now gets, decoded as the gateway decodes it:

| Rule | What it checks |
| --- | --- |
| `decodes` | the text decodes to a row at all |
| `prefix-id` | the prefix's ID equals the body's `id` |
| `entity` | the body's `entity_id` equals the `:triplex.entity/id` of the datom's entity (its owner's, for a version entity of the covering owner head) |
| `reference` | for a reference row, the prefix's region equals `value_string`; for any other row it is empty |
| `valid-times` | the prefix's 32 valid-time characters equal `valid_from` and `valid_to` |
| `position` | after the header and its marker, `[\"` + the row's 16 position digits + `\"` (on the logical text, so the gateway's own compressed and packed forms pass) |
| `sealed` | under a sealed declaration, a protected attribute's row holds its envelope token (or a removed marker). A journal change record naming such an attribute, or naming by its `tripleId` a row of one, carries the token |
| `account` | a `:subject/account` value equals the account the entity's ID names in clear (`acct/<a>/…`, `lazy/account/<kind>/<a>`, `notice:v2:<n>/<a>/…`) |

- **What it reports.** Counts per rule and up to five row IDs per rule. It never prints a stored value.
- **What it does not write.** It calls no transact; the report carries the basis t before and after.
- **Limiting it.** `:attributes` limits the pass to rows of those attributes, read from column 3 before the full decode.
- **What it cannot do:** recover what a request's rows said.
- **How to run it:**
  - in a peer, `(rt1-audit/audit db {:name <database>})`, which reads the declaration through `privacy/cut`, or
    `(rt1-audit/audit db {:protected #{…} :sealed true})`;
  - over every database of a storage, `(rt1-audit/audit-all "<URI template>")`;
  - from the command line, `clojure.main -m rt1-audit <URI> [name] [attribute …]`, which exits 1 on any disagreeing row.

**Results:**

| Database | Rows | Disagreeing |
| --- | --- | --- |
| Every toy database of the neighbour cases, 3 settings (43 cases each; 41 audited after their save) | after a refused save 0 (26 cases), or 6 where the case first stored a seed save for the reference (5): nothing of the refused save, journal rows included; after a control 6 (5) or 12 with its seed save (4) | **0** in every case, except the report-only journal case, where it finds exactly that shape: 1 of 6 rows, rule `sealed` |
| One planted row of each of the 8 kinds, written directly with `d/transact` (no gateway), audited with a sealed declaration of `:p/secret` | 9 (1 good + 8 planted) | **8, one per rule, each naming only its planted row's ID**; basis t 1006 before and after (nothing written); limited to `:p/secret` and `:subject/account`: 2 rows read, 7 skipped, 2 disagreeing (`sealed`, `account`) |
| The PostgreSQL databases the SDK stacks wrote (plain and `save-wire`, under faults), audited through a third peer with the stack still up | plain: 2 databases, 22,389 rows; `save-wire`: 2 databases, 52,078 rows; the uncounted first `save-wire` run: 105,169 rows | **0** in each; basis t equal before and after |

- **Not audited: the REAL2 production gate's own database** (`prep1/manage.py <out> production …`). That script admits only a
  fixed list of holders, and its stack stops at the end. The audit's command line above is what a holder would run on
  it.
- **The SDK stacks' databases are the closest stand-in:** saves through the product path (TriplesLive and the Datomic
  adapter), on PostgreSQL, with transactor and gateway kills.

## 7. The standing gate

One command, one exit code (`0` only when every part passes), about 4 minutes on the Mac under load (diagnostic):

    DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label <name> -- \
      bash lab/experiments/EXP-DX1/rt1/gate.sh <new dir under /Users> [<gateway tree>]

It runs two parts:
1. **The review's three tests, unchanged** (`s5/rawtext6.clj`), every option off and the card. Every disagreeing text is
   refused `400` with nothing stored, the controls are stored, and every body that is not a JSON object is `400`.
2. **`rt1/neighbours.clj`**, every option off, the card and group commit. It covers every wire form and the staged read,
   and runs the audit after every case and on the planted rows.

The SDK fuzz (`rt1/run.sh OUT TREE fuzz alloff`) and the PostgreSQL stack with the audit (`rt1/image.sh`, then
`rt1/stack.sh OUT IMAGE_ID`) are separate commands. They take longer (3 and 10 minutes) and are not in the gate.

**Its run on this branch** (`5391be787`, 16:16 to 16:17 EST, 84 s): **exit 0**.
- rawtext6: 3 tests, 21 passed, 0 failed, every option off and on the card.
- neighbours: 4 tests, 136 passed, 0 failed, 43 cases, in each of every option off, the card and group commit.

## 8. Not tested

- **The save line's setting on** (`s5/attack6_gate.clj`, R6-1's account case in the five setting-on settings): it needs the
  save line's code, which is not on the one branch yet. With the setting on, R6-1 is closed by the same function, since
  `check-row-accounts!` reads the rows `input-rows` returns, which now equal the stored texts.
- **The REAL2 production gate's own database:** not audited (section 6).
- **The default scorecard card:** not run. `v01/mac.ts` admits only its own two holders (`DX-V01`, `DX-THIN1`) and builds
  its managed image under them. Nothing the card's plan output is made from changed: this branch changes no file under
  `lab/experiments/EXP-DX1/v01` or `packages/` outside the gateway's three files. Its saves go through the SDK, so they
  are among the saves section 5 shows are never refused.
- **The HA lab server** (`ha_shared.clj`): not started. It calls the same `store/tx-data`, so it has the check.
- **Open, reported, not fixed:**
  - 8b: a journal change record can carry a sealed value under another attribute's name;
  - 19: the marker byte and noncanonical body spelling.
- **Load order under the account setting:** `row_text.clj` loads on the first save, after `account_claims.clj`, which
  also loads lazily. The identity gate does not see lazily loaded namespaces (R6-6). With every option off nothing of
  either is written (the paired gate is identical).
- **Scale:** toy sizes only. Every time on this page is diagnostic.
- **Stored databases written before this fix:** a database written only through the SDK cannot hold a disagreeing text
  (REVIEW-6, "Is anything already stored affected?"; the fuzz confirms the SDK side). Others need the audit run on them.

## 9. Cleanup

Removed:
- my images, by exact tag: `tx2-dxrt1:29411b551ff1` (after the first stack) and `tx2-dxrt1:5391be787ceb` (after the
  two counted stacks). The base tags `rt1/image.sh` made were removed by its own exit trap.
- my containers: every run used `--rm` and named its container `tx2-dxrt1-*`. One stack's wrapper was stopped while its
  container ran; the container had already exited when checked. 0 containers, 0 images, 0 volumes of this work remain
  in the lab VM.

Kept:
- the evidence as one archive, `evidence/DX-RT1-2026-11-30.tar.gz` (private, outside the repository, SHA-256
  `4df9c1c7…9bab2`), and its tree removed;
- the worktree `.claude/worktrees/dx-rt1` with its `node_modules` (store-linked) and built `dist`, for the review.
