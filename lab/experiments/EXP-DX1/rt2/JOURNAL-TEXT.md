# A save's journal must describe its own facts (DX-RT2)

Branch `exp/DX-RT2-journal-text-protected`, from the one branch `origin/exp/DX-INT1` at `060ad0fdd`, merged with `b75d15488` (the load fix; read from the
remote at 19:52 EST, merged at 19:53). Fixes R1-3 of the
RT1 review ([REVIEW-1](../rt1/REVIEW-1.md); the reviewer's tests are on this branch unchanged from `74f8948ca`), which
widened the builder's 8b. Started 2026-11-30 18:00 EST, written 21:18 EST. Mac figures are toy-size and diagnostic. At
most two heavy slots of this work (with RT1's) ran at a time.

## Fourth pass: the third review's findings

The third review ([REVIEW-3](REVIEW-3.md), `exp/DX-RT1R-row-text-review` at `7780cffc2`; its `rt2r3/` cases and the
page are on this branch unchanged from that commit) ruled the third pass (`d4a6b9b16`) **not fit as pinned; fit once
RT2R3-1 is fixed and rechecked**. Started 10:02 EST on 2026-12-01, written 21:42 EST on 2026-12-01.

**The merge first.** `origin/exp/DX-INT1` at `756bea034` (the row-text fix, the transport check `96ff4eaf9`, the test
repairs) merged into this branch as `80f990684`: **clean**, a three-way merge with no conflict; `row_text.clj` and its
hook (`storage.clj` requires `row-text` before `journal-rule`, `row-text/rows-mode!` and `row-text/frame!` in the
decode) are present afterwards.

### Verdict (fourth pass)

**Every item of the third review is answered in code or on this page, and every gate the review's standing list names has now run on `aab09602c`.** RT2R3-1, RT2R3-3 and RT2R3-2 are refused with a typed `400` and nothing stored; N1 is done; RT2R3-5 and RT2R3-4 are corrected below. With every option off the head equals the base `756bea034` in each comparison that was run: the 13 SDK live files and the other five, plain and `save-wire`, file by file; the same 13 over the protected transport; the SDK request comparison (26 lines `EQUAL`, 0 `DIFFER`, the four call-count maps empty); the stored log by its printed `XQ4_EXIT loghash 0` line. No recording holds an answer that starts "A journal record must describe this save's facts" (0 in each of 14 recordings).

**What a reader must know before relying on that:**
- **This section was completed by the orchestrator** from the builder's draft and the recorded outputs. The builder's session and three successors were ended by the agent provider's content filter before the gates finished; the remaining gates were run from the builder's own script queue (evidence folder `DX-RT2d`, `queue.log` and `gates-table.md`). No gate script was changed to make a gate pass.
- **One test fails on head and base alike over the protected transport:** `commit-fast`, "prefetches once, preserves duplicates/stale conditions/lost ACK, releases failed handles", `AssertionError: promise resolved "[ …(33) ]" instead of rejecting`. It predates this branch and is put to the coordinator as a finding on the one branch.
- **One live test timed out once:** the head's plain run of `reach` hit its own 600 s limit at 16:55 (load average 22 on the host); the same file alone passed 3 of 3 in 441 s at 20:35, and takes 403 to 512 s in the other three runs. Both runs are in the table.
- **For the reviewer's ruling:** the one test fixture changed in this pass (`speculative-layout-pricing` now writes its position row, so its shape-D count is 2, was 1), and the hybrid unit run's one error that follows from it (`RT2R3_UNITS_RUN hybrid exit 1 … :error 1`).

### The items, before and after

| Item | Before (`d4a6b9b16`) | After |
| --- | --- | --- |
| **RT2R3-1** (blocks the merge): a journal names an entity only another journal of the save changed | stored; the entity's history lists a transaction that did not change it | **refused** `400` "a changed-entity row names an entity its own transaction writes". The review's test `rt2r3-1-a-journal-names-only-what-its-own-transaction-writes`, unchanged: passes in both forms and its two controls are stored; the review's whole file ``rt2r3/run3.sh` prints `"test":4,"pass":202,"fail":0,"error":0` in all four settings (`alloff`, `server`, `group`, `accounts-on`; `run3.out`, lines 2 to 5)` |
| **RT2R3-3** (High, on the one branch): a later save adds rows to an earlier save's journal entity | stored; the commit marks the database `feed-irregular`, and every entity's history and the feed answer `{"declined":"irregular"}` for good | **refused** `400` "a journal row belongs to a journal this save creates (no :_tx/position row of `<journal>` in this save)", nothing stored, the flag not set, the next save stored and the history and feed still answering (my route case, both forms: below) |
| **RT2R3-2** (Low): a change record sits in another journal of the save than its row's transaction | stored; the history and feed put the change at the other journal's position | **refused** `400` "a change record sits in the journal of the transaction that made its change" (the review's case and mine, both forms) |
| **RT2R3-N1** (note): a retirement's entity taken as sent | the rule passed it; the commit refused it (`400 TransactionRejected`, "The gateway could not complete the request") | the rule refuses it (`400` "a changed-entity row names an entity this save writes"): the entity comes from the stored row when this peer has it |
| **RT2R3-5**: the table of writers missed four ways a save is built; S4 had no case in my gate | — | the table below has them; S4 (born retired across two journals) through the route in my gate, both forms |
| **RT2R3-4**: my reading of the other five live files | "connect to `127.0.0.1:8470`, where nothing listens" | wrong; corrected below |

**The rule's code** (`journal_rule.clj`, `b54586bc5`):
- RT2R3-1 is the review's condition as its diff wrote it, with one difference that is not weaker: the entities a
  journal's own transaction retires are read from the stored row when this peer has it (N1), where the diff read them
  as sent. The two differ only when a retirement is sent with another entity than its stored row's, and then the
  save-wide check (the entities this save writes, also from the stored row) refuses first.
- RT2R3-3 runs before anything else: every group of new journal rows (by entity) must contain its `:_tx/position` row.
- RT2R3-2 runs on each record before its keys are compared.
- N1 changes one answer only, the review's case: a retirement sent with another entity than the stored row's. The
  commit refused that save before (`400 TransactionRejected`), so its status does not change, only its code and message
  (`400 InvalidValue`, the rule's message). Every other answer is the same: my gate, the review's file and the second
  review's cases answer as before in every other case (below).
- The audit (`rt2/journal_audit.clj`): an assert record outside its row's transaction's journal is reported (rule
  `fields`).

### RT2R3-3: every writer that adds a row to a journal entity, from the source, before the refusal

| Writer (source) | Adds rows to which journal | The journal created in the same save? |
| --- | --- | --- |
| The SDK: `Triples.transact` (core `store/TriplesLive.ts` lines 488-491, `store/transactionMetadata.ts` `metadataInputs`) | its own transact's `txId` entity: position, instant, the meta rows, changed-entity rows, records, inserted together at the end of the transact | **yes**: `metadataInputs`' first row is `:_tx/position` |
| Several transacts in one adapter `withTransaction` (`DatomicStorageAdapter.ts` `withTransaction`) | one journal per transact, each its own `txId` | **yes**, each with its position row |
| SPI writes (`insert`, `batchInsert`, `retract`) and `transactSystemUnjournaled` | none: business rows only (the live files' SPI writes carry `_tx/…` transaction IDs on business rows, never a `_Transaction` row) | no journal row |
| Imports under the import clock (`withDatomicImportClock`, `TransactionContext.ts`; `DatomicStorageAdapter.ts` `transactionInstant` with `ImportClock`; lab `import1/edges.ts`, `native.ts`) | the transact's own journal, at the source instant | **yes**: the clock changes the instant, not the journal |
| The Publish line (`actv-lazy/store.ts` `commit`, line 256: `h.triples.transact` inside `withTransaction`; `join/archive.ts` settlement frames, `join/account.ts`, `join/definitions.ts`, `join/staging.ts`, `join/settle-live.ts`, `join/account-settings.ts`, `join/settlement-control.ts`, all through `commit`; `join/recorded.ts` and `join/held-ledger.ts` read journals only; `join/gate.ts` through `comp.transact`) | the transact's own journal | **yes** |
| The notice receiver (`notify1/receiver.ts` line 73, `db.commit`) | the transact's own journal | **yes** |
| The removal route (`erase.clj` lines 147-217) | a new journal `_tx/erase-<uuid>` with position, instant, actor, command, changed-entity and `erase` records, through `d/transact` | **yes**, and not through the rule (not a save) |
| Removal acknowledgements, commit and repair (`removal_ack.clj`, `removal_commit.clj`, `removal_repair.clj`) | rewrite stored rows through `d/transact`; add no row to a journal entity | not through the rule |
| The HA lab entry (`ha_shared.clj` `transact!`, through `storage/tx-data`) | `write`: the SDK's body as sent; `import`: an earlier save's whole body copied to another database | **yes**: each body carries its own journal's position row |
| A staged read's save (`storage.clj` `read-db` and `read-rows`: `tx-data` on `d/with`) | the open transaction's rows so far | **yes**: a transact inserts its journal rows together at its end (`mintTripleId` makes IDs locally; no read in between), so a staged read sees a journal whole or not at all |
| Group commit (`group.clj`, `storage.clj` `prepared-for`) | each member as sent | as the member's writer |
| The cross-subject index and its backfill (`cross_index.clj`, `cross_find.clj`) | index datoms only, after the checks or through `d/transact` | no journal row |
| The XQ4 loader (`xq4/gate.clj` `save-input`, `batch-input`, `import-input`) | its own journal `_tx/<token>00` or `_tx/<op>`: position, instant, command, changed-entity rows | **yes** |
| The lab frames: `s5/fuzz.clj` `frame`; `group_test.clj` `input` (used by `prep1/gate.clj` and `wfix1/regression.clj`, which add records to that same journal) | the frame's own journal | **yes**: each writes its position row |

**No product writer appends to an earlier journal**, so the refusal does not refuse a product shape. One test fixture
did: `selftest.clj` `speculative-layout-pricing` wrote a journal with a record and a changed-entity row but no position
row (refused by the new check in its first run, `units-noposition`). It is a fixture, not a writer; it now writes the
position row, and its shape-D count follows (shape D keeps every row but the change and changed-entity rows: the fact
and now the position row, 2, was 1). The reviewer rules on that change.

**Not fixed here, for the coordinator (a finding):**
- **A database already marked `feed-irregular` cannot recover.** Nothing retracts `:triplex.scope/feed-irregular`
  (`schema.clj` line 15; set in `storage.clj` lines 370-385 and `commit.clj` line 329; read by `journal.clj` line 16 and
  `reach.clj` line 405, which decline every history, feed and reach read). There is no route, option or repair that
  clears it; a database marked today stays declined.
- **Other ways one save can still set the flag**, all the DX-B4 answer to a malformed SPI journal, which this rule does
  not refuse (a live test, `reach.test.ts`' irregular SPI guards and the review's row 8, depends on at least one):
  a new journal without a `datetime` instant row, or with two position or two instant rows (`storage.clj` 360-370); a
  new journal whose entity already exists in the database (the same; and `commit.clj` 327-329 at the serial point);
  two journals of a save at the same position (375); a `:_tx/command-id` row with no matching claim, typed or untyped
  (378-382); a save that retires or extends an existing journal row (384-385). With one database for every account, any
  of them stops every account's history and feed as RT2R3-3 did. The SDK sends none of them (each transact writes one
  position and one instant, claims its command, and never touches an older journal row); refusing them would change
  answers the live files expect, so that is a ruling for the coordinator.

### RT2R3-5: the table of writers, corrected

Rows added to the third pass's table ("Every writer and save shape, and the case that covers it", below):

| Writer (source) | Journals and records it sends | Covered by |
| --- | --- | --- |
| **Imports under the import clock** (`withDatomicImportClock`: a named `import-history-…` database, the source instant as record time on a non-strict scope; lab `import1/edges.ts`) | as one transact, at a historical record time | `imports` run on this head, every request recorded: `edges exit 0`, "rule refusals in the recording: 0" (`imports/log`; 41 requests recorded) |
| **Account-scoped saves** (`claimAccount`: `account` in the body; `account-claims/check-row-accounts!` runs on the decoded rows before the rule) | as one transact | the review's file in the account setting (`accounts-on`): `accounts-on: RT2R3_RESULT {"test":4,"pass":202,"fail":0,"error":0,…}` (`run3.out`, line 5) |
| **A save stating the removal it saw** (`removalSeen`; sent once the replay rule, an option, hands out a stamp) | as one transact | not run: every option off never sends it |
| **The HA lab entry** (`ha_shared.clj`: SDK bodies through `storage/tx-data`, the rule applies) | as the SDK's body | not run: no gate of this branch starts it |
| **The rule runs on a staged read's save** (`storage.clj` `read-db`, `read-rows`: `tx-data` on `d/with`): a refusal there fails a read | the open transaction's rows | the live files' nested reads (journal-fast, read-pins), and the fuzz's nested saves |
| **A row born retired across two journals** (S4) | an assert record in one journal, its retract record in the next | my gate through the route (`the-third-review-through-the-route`, both forms: stored, read back retired, the history lists both journals), at the rule, the fuzz's nested saves, the review's `no-plain-copy-through-a-new-shape` |

**RT2R3-4, my reading of the other five live files, corrected.** I wrote that `reach`, `layout-differential` and
(`save-wire`) `concurrent-commits` "connect to `127.0.0.1:8470`, where nothing listens". That was wrong: at the dev
settings' 160 MiB class-memory caps the stack's gateway ended with `OutOfMemoryError: Metaspace` during `reach`, and every
later test met a dead gateway (the review, RT2R3-4). I also wrote that `history-grouping`'s seeder was "answered `400`":
the SDK refuses a save over 4 MiB before sending it; no such answer reached the gateway. This pass runs all 18 files on
stacks with the raised caps (transactor 512 MiB, gateway 768 MiB), one file per run, and checks the stack after each.

### Gates on `aab09602c` (base `756bea034`)

Each row is one step of the script queue; a step that ran more than once shows every attempt, earliest first. File names are in the evidence folder `DX-RT2d`.

| Step | Start time | Exit code | Mark (file and test totals are passed / failed / skipped) |
| --- | --- | --- | --- |
| `gate` | 2026-12-01T10:08:07-0500<br>2026-12-01T10:13:19-0500 | `1`<br>`0` | `DX-RT2_GATE_EXIT 1 2026-12-01T15:08:56Z` (`gate-msgcut.out`)<br>`DX-RT2_GATE_EXIT 0 2026-12-01T15:14:11Z` (`gate.out`) |
| `run3` | 2026-12-01T10:08:56-0500 | `0` | `accounts-on: RT2R3_RESULT {"test":4,"pass":202,"fail":0,"error":0,"settings":{"TX2_ACCOUNT_CLAIMS":"1","TX2_GROUP_COMMIT":"0","TX2_LEAN_NATIVE_LOG":"1","TX2_LEA` (`run3.out`) |
| `journal` | 2026-12-01T10:10:03-0500 | `0` | `group: RT1R_RESULT {"test":10,"pass":801,"fail":0,"error":0,"settings":{"TX2_GROUP_COMMIT":"1"}}` (`journal.out`) |
| `units` | 2026-12-01T10:11:26-0500<br>2026-12-01T10:12:44-0500 | `1`<br>`1` | `RT2R3_UNITS_RUN base exit 0 RT2R3_UNITS {:test 34, :pass 54448, :fail 0, :error 0}` (`units-noposition.out`)<br>`RT2R3_UNITS_RUN base exit 0 RT2R3_UNITS {:test 34, :pass 54448, :fail 0, :error 0}` (`units-shapeD.out`) |
| `engine-head` | 2026-12-01T10:14:11-0500<br>2026-12-01T10:53:22-0500<br>2026-12-01T15:32:07-0500<br>2026-12-01T15:39:45-0500 | `0`<br>`3`<br>`3`<br>`0` | `engine-head exit 0` (`queue.log`). The attempt’s stdout was unavailable.<br>`engine-head exit 3` (`queue.log`). The attempt’s stdout was unavailable.<br>`engine-head exit 3` (`queue.log`). The queue records a stray log in the shared Datomic extraction.<br>`Successfully tagged tx2-dxthin-jre21:0492a34c0bf77ac1` (`engine-head.out`) |
| `engine-base` | 2026-12-01T10:14:35-0500<br>2026-12-01T10:53:48-0500<br>2026-12-01T15:32:09-0500<br>2026-12-01T15:40:05-0500 | `0`<br>`3`<br>`3`<br>`0` | `engine-base exit 0` (`queue.log`). The attempt’s stdout was unavailable.<br>`engine-base exit 3` (`queue.log`). The attempt’s stdout was unavailable.<br>`engine-base exit 3` (`queue.log`). The queue records a stray log in the shared Datomic extraction.<br>`Successfully tagged tx2-dxthin-jre21:3ba9854c622cfaaf` (`engine-base.out`) |
| `xq4log` | 2026-12-01T10:54:54-0500 | `0` | `XQ4_EXIT loghash 0` (`xq4log.out`) |
| `xq4on` | 2026-12-01T10:59:41-0500 | `0` | `XQ4_EXIT loghash-on 0` (`xq4on.out`) |
| `gen` | 2026-12-01T11:14:08-0500 | `0` | `RT1R_GEN_RUN_EXIT 0` (`gen.out`) |
| `fuzz` | 2026-12-01T11:30:14-0500 | `0` | `RT2_FUZZ_RUN_EXIT 0` (`fuzz.out`) |
| `idents-base` | 2026-12-01T11:39:18-0500 | `0` | `DX-S3_IDENTS_DONE import 7582 bytes` (`idents-base.out`) |
| `idents-head` | 2026-12-01T11:48:06-0500 | `0` | `DX-S3_IDENTS_DONE import 7582 bytes` (`idents-head.out`) |
| `keygate` | 2026-12-01T11:52:34-0500 | `0` | `LR1_IDENTS account-claims loaded first (base) against loaded by the hook (this): equal (5 keys)` (`keygate.out`) |
| `race` | 2026-12-01T12:14:59-0500 | `0` | `LR1_SUMMARY {:case "lost-once", :ok true, :hook true, :detail {:answer [409 "ProtectionPolicyMismatch"], :planted false}}` (`race.out`) |
| `p13-head-plain` | 2026-12-01T15:32:10-0500 | `0` | Files `13/0/0`, tests `53/0/0` (`p13-head-plain/log`) |
| `p13-base-plain` | 2026-12-01T15:35:46-0500 | `0` | Files `13/0/0`, tests `53/0/0` (`p13-base-plain/log`) |
| `p13-head-wire` | 2026-12-01T15:40:14-0500 | `0` | Files `13/0/0`, tests `53/0/0` (`p13-head-wire/log`) |
| `p13-base-wire` | 2026-12-01T15:43:24-0500 | `0` | Files `13/0/0`, tests `53/0/0` (`p13-base-wire/log`) |
| `imports` | 2026-12-01T15:46:54-0500 | `0` | `imports exit 0` (`queue.log`). No verdict in `imports.out`. `rule refusals in the recording: 0 2026-12-01T15:47:14-0500` (`imports/log`) |
| `l5-head-plain` | 2026-12-01T15:47:14-0500 | `0` | Files `3/1/1`, tests `11/1/1` (`l5-head-plain/log`)<br>`reach` exit 1 — `Error: Test timed out in 600000ms.` (`l5-head-plain/vitest-reach.out`) |
| `l5-base-plain` | 2026-12-01T16:55:34-0500 | `0` | Files `4/0/1`, tests `12/0/1` (`l5-base-plain/log`) |
| `l5-head-wire` | 2026-12-01T18:12:53-0500 | `0` | Files `4/0/1`, tests `12/0/1` (`l5-head-wire/log`) |
| `l5-base-wire` | 2026-12-01T19:17:39-0500 | `0` | Files `4/0/1`, tests `12/0/1` (`l5-base-wire/log`) |
| `reach-head-plain` | 2026-12-01T20:27:39-0500 | `0` | Files `1/0/0`, tests `3/0/0` (`reach-head-plain/log`) |
| `p13-head-key` | 2026-12-01T20:27:51-0500 | `0` | Files `12/1/0`, tests `52/1/0` (`p13-head-key/log`)<br>`commit-fast` exit 1 — `AssertionError: promise resolved "[ …(33) ]" instead of rejecting` (`p13-head-key/vitest-commit-fast.out`) |
| `p5-head-key` | 2026-12-01T20:45:22-0500 | `0` | Files `4/0/1`, tests `12/0/1` (`p5-head-key/log`) |
| `p13-base-key` | 2026-12-01T21:30:19-0500 | `0` | Files `12/1/0`, tests `52/1/0` (`p13-base-key/log`)<br>`commit-fast` exit 1 — `AssertionError: promise resolved "[ …(33) ]" instead of rejecting` (`p13-base-key/vitest-commit-fast.out`) |

1. In plain mode, p13 had 13/13 files equal. l5 had 5/5 files equal using `reach-head-plain` (`reach` exit 0, 3 passed). The earlier `l5-head-plain` `reach` run timed out at 600 s (exit 1, 2 passed, 1 failed). In save-wire mode, p13 had 13/13 files equal. l5 had 5/5 files equal.
2. With protected transport, p13 had 13/13 files equal. `commit-fast` had one failed test on each side with the same message, `AssertionError: promise resolved "[ …(33) ]" instead of rejecting`.
3. Each recording had the following count of lines containing “A journal record must describe this save's facts” (14 recordings). `imports/requests.jsonl` 0, `l5-base-plain/requests.jsonl` 0, `l5-base-wire/requests.jsonl` 0, `l5-head-plain/requests.jsonl` 0, `l5-head-wire/requests.jsonl` 0, `live-head-plain/requests.jsonl` 0, `p13-base-key/requests.jsonl` 0, `p13-base-plain/requests.jsonl` 0, `p13-base-wire/requests.jsonl` 0, `p13-head-key/requests.jsonl` 0, `p13-head-plain/requests.jsonl` 0, `p13-head-wire/requests.jsonl` 0, `p5-head-key/requests.jsonl` 0, `reach-head-plain/requests.jsonl` 0.

**The SDK request comparison** (`era3/sdkdiff.sh`, 21:40): `EQUAL` 26, `DIFFER` 0; "datomic.api calls that differ in total (one branch, head): {}" four times (`sdkdiff/compare.txt`, lines 134 to 140). A first try at 21:39 exited 2 in one second because the copy of the base's SDK lacked its `SOURCE` file; the copy was checked equal to `756bea034`'s sources and the file added.

## Third pass: no save the SDK can build is refused

The merge of the second pass (`d2c37a899`) onto the row-text head was stopped: the rule refused two saves the SDK's own
live files make, and the stored-log gate's loader (XQ4 G8). The coordinator ruled the rule wrong, not the shapes
(2026-12-01 03:46 EST). Started 03:46 EST, written 05:04 to 05:27 EST. The commits:
- `511d39ebc`: the rule's third pass, the audit, the gate's cases, the fuzz's nested saves;
- `20e748426`: the merge of `origin/exp/DX-RT1-row-text-equals-row` at `54fda3ac2` (conflicts resolved as the merge
  agent's local merge `6178a80bf` did; `rt1r/` and `rt2/REVIEW-2.md` are the second review's, unchanged from `2774d31c4`);
- `7bd8eee30`: the merge of the one branch `origin/exp/DX-INT1` at `0a14aa4ca` (the coordinator, 04:15 EST: its product
  tree equals `54fda3ac2`'s; it adds `era3/r9one_eq.py` and `v01/READINESS.md`, which no gate here reads);
- `b4a8c79e9`, `f67026838`, `962ee6de2`, `3707ebaa1`, `89d2881a6`: the fuzz's own harness (below); then this page.

One heavy slot at a time, each step after reading the slot owners and waiting while a `DX-INT` job waited.

### Verdict (third pass)

**Fixed: the rule no longer refuses a save the SDK builds, and it still refuses everything RT2-1, RT2-2 and RT2-4
named. Ready for a new independent review.** Two checks of the second pass were wrong for SDK shapes, not one (the
merge agent's note); a third refused shape was the XQ4 loader's.

- **The SDK's live files** (the 13 of the seventh review's list), on a dev stack of an engine image built from this
  head: **53 of 53 plain and 53 of 53 with `save-wire`, 0 skipped**. The second pass: 51 of 53 in both.
- **XQ4 G8's stored-log phase:** `XQ4_EXIT loghash 0` (the second pass: "XQ4 commit refused").
- **The shapes the SDK builds, built through the SDK:** my fuzz now wraps two or three `Triples.transact` and SPI
  inserts in one adapter `withTransaction`. In each of 2 settings, 716 such saves were stored, carrying 1,801
  journals, 376 SPI inserts and 481 rows created by one journal and retired by the next; **0 refused**.
- **What is still refused:** RT2-1, RT2-2 and RT2-4 as before, a change recorded twice, and the changed-entity faults
  judged per journal. My gate: 10 tests, 445 passed, 0 failed, 111 cases, in each of 3 settings (the second pass: 9
  tests, 438, 96 cases); the review's nine original journal cases refused clean in each setting.
- **Nothing else moved:** identities 72 of 72 in each of 14 settings against `0a14aa4ca`'s tree; the paired run's native
  log, replies and key store identical to `0a14aa4ca`'s; the load fix's two commands exit 0.

### What was refused, and by which check

| Save | Where it comes from | The second pass's answer | Check |
| --- | --- | --- | --- |
| One save, two journals (`_tx/…04` and `_tx/…05`), both naming `e2` | `journal-fast.test.ts` line 65: two `Triples.transact` inside one adapter `withTransaction` | `400` "one changed-entity row for each entity the records name" | changed-entity rows counted once per save (`e1`, `e2`, `e2`: a duplicate) |
| One journal and an unjournaled SPI `insert` (`tail-row`, entity `maintenance`) | `journal-fast.test.ts` line 177 (`[DX-B4-T1]`) | `400` "one change record for each new row and each retired row" | one record required for every new row |
| Journals with position, instant, command and changed-entity rows, no change records; retirements with no record | the XQ4 loader (`xq4/gate.clj` `batch-input`, `save-input`, `import-input`), G8's `loghash` phase | `XQ4 commit refused` (the reply was not captured; by reading, `400` "one change record for each new row and each retired row", the first of the two checks it fails) | both: no record for its rows; changed-entity rows naming entities no record names |

So two checks were wrong, not one: the record count per row, and the changed-entity set per save.

### The rule, restated

A save's journal is refused only when it would leak or lie. **It leaks** when a change record could keep a value in
clear that the row holds sealed, or that a removal on request deletes: a key the SDK does not write, a row-derived key
that is not its row's (RT2-1), or a number spelled as another value (RT2-4); a retract record's row-derived keys are
replaced with the retired row's own, so whatever a client wrote there is never stored (RT2-2). **It lies** when the
change feed would show a change that did not happen, or show it wrongly: a record naming a row this save neither writes
nor retires, or with another entity, attribute, value or time than its row; the same change (`op`, `tripleId`) recorded
twice; and, judged per journal, a record whose entity has no changed-entity row in its journal, a changed-entity row
repeated in one journal, or a changed-entity row naming an entity this save writes nothing to. **Everything else is
stored**: a row with no record (the SDK's maintenance and SPI writes take a position without a journal), several
journals in one save, the same entity named by several of them, a row created by one journal and retired by the next,
and a journal whose changed-entity rows name entities it carries no record for.

RT2-1, RT2-2 and RT2-4 are unchanged (their gate cases, the review's cases and the audit's rules are the second pass's).
**RT2-3 becomes:** a change recorded twice is refused, and the changed-entity rows are judged per journal (distinct,
covering the journal's own records, naming only entities the save writes); a missing record is not a fault.

### The shapes the second pass refused that are now stored

For the reviewer's ruling, each with why it cannot carry a protected value in clear or misdescribe a stored fact:

| # | Shape | Why it cannot leak | Why it cannot misdescribe |
| --- | --- | --- | --- |
| S1 | A new row with no change record, beside a journal (the second pass's RT2-3 "the fact has no change record") | No record exists, so the only copy of the value is the row, which `envelope/protect` seals by its attribute like every row and the removal on request deletes like every row | The journal says nothing about the row. Every record that is present is still compared with its row. The feed omits the change, as it does for every SPI and maintenance write (`[DX-B4-T1]`) |
| S2 | A retired row with no retract record ("the update has no retract record") | As S1: no record, no copy | As S1: the feed omits a retirement the SDK's adapter `retract` also makes without a journal |
| S3 | Two or more journals in one save, each with its own `_tx/<id>` entity, and the same entity named by more than one | Every record of every journal is still compared key by key with its row, and every retract record replaced, exactly as for one journal | Each journal's changed-entity rows are compared with that journal's own records. The second pass compared one set for the whole save, which is wrong as soon as a save has two journals, not stricter |
| S4 | A row created by one journal and retired by the next in the same save (born retired) | Its assert record is compared with the row; its retract record carries the retirement and is replaced from the row as the save holds it | Both records name the row; each journal's changed-entity row names its entity |
| S5 | A journal whose changed-entity rows name entities it carries no record for (the XQ4 loader; a journal beside SPI rows) | A changed-entity row holds an entity ID only (a reference), never a value | Each must name an entity this save writes (a new or a retired row's), so "this entity changed in this transaction" is true; one naming any other entity is refused |

### Every writer and save shape, and the case that covers it

The SDK's source, then the product's own writers, then the lab producers the gates use. "Rule" is what
`journal_rule/check!` sees; "at the rule" cases are `journal_gate.clj` `the-shapes-the-sdk-builds-at-the-rule`
(decoded rows given to `check!` directly, rebuilt from the shapes, not from the recorded bodies).

| Writer (source) | Journals and records it sends | Covered by |
| --- | --- | --- |
| One `Triples.transact` (core `store/TriplesLive.ts`, `metadataInputs`, `transactionChangeFromTriple`) | One journal: position, instant, optional actor, command, correlation, causation and config rows; one changed-entity row per distinct record entity; one `assert` per new triple; one `retract` per retired row (retract by ID, and each row a `retract-pattern` matches) | the review's generator (every wire form), my fuzz, the 13 live files, the gate's controls |
| Several `Triples.transact` inside one adapter `withTransaction` (`DatomicStorageAdapter.ts` `withTransaction`: a nested call joins its parent, one physical save) | One journal per transact; the same entity in several; a row created by one and retired by a later one | `journal-fast.test.ts` line 65; my fuzz's nested saves (`RT2_NESTED=1`, two or three transacts, born-retired rows); at the rule: S3, S4, "three journals" |
| SPI writes with no journal: adapter `insert`, `batchInsert`, `retract` (core `storage/StorageAdapter.ts`) | Rows only. Alone: no journal row, the rule returns at once. Beside journaled writes: rows with no record | alone: `journal-fast.test.ts` line 65's maintenance write; beside: line 177, my fuzz's nested saves (SPI inserts between journals), at the rule: S1, S2, "an SPI insert between the second and third journal" |
| Journal-suppressed system writes (`transactSystemUnjournaled`: `operational/ConsumerCheckpoint.ts` cursors) | No journal row at all | the rule's first line (no new journal row: returned unchanged); every SDK suite that runs a consumer |
| System writes (`transactSystem`: `config/ConfigStore.ts`, `config/EntityValidation.ts`, derived writes in `derivation/Materialization.ts`) | As one `Triples.transact` (only the reserved-attribute check differs) | as one transact |
| Commands (meta `commandId`: a `:_tx/command-id` row and a claim) | As one transact, with a command row | the generator and fuzz (every save carries a command ID), the live files |
| Imports and import replays (write class `import`; fresh-text encoding) | As one transact; a replay resends the same body | the generator's import mode, my fuzz's fresh mode; a resend is the same body, and the rule reads only the body and the peer's view of retired rows |
| Activation, Publish and settlement frames (`actv-lazy/store.ts` `commit`: one `Triples.transact` with command, actor, correlation and preconditions inside `withTransaction`; `join/bulk.ts` tags the write class) | As one transact with actor and correlation rows | the fuzz's saves with actor and correlation rows (about 30%); the journal shape does not depend on the write class |
| Notices (write class `notice`, the same `commit`) | As Publish | as Publish |
| Retries and resends (`withTransaction` attempts; `transactResolved` after an unknown outcome) | The same body again | the rule is a function of the body and the peer's view; a retired row the peer does not see yet is answered as before (`409` under the client's clock or legacy, passed under the server's clock) |
| Both record clocks (`recordClock.ts` `assignRecordTime`) | Client: rows, retirements, instant and records' times moved together; server: as sent | the gate's cases under both clocks; my fuzz under both clocks |
| Every wire form (rows, the compact map, the ordered frame, fresh texts, the protected-write envelope) | The same decoded rows (`storage/input-rows`, `expand-fresh`) | the generator (all five), my fuzz (four), the live files plain and `save-wire`, the 2^69 case in four forms |
| Staged reads inside a `withTransaction` (`read`/`rows` with `staged`) | The transaction's rows so far, through `tx-data` on `d/with`; a journal appears only once its transact ended | the live files and the fuzz's nested saves (each later transact reads the earlier one's rows). **Corrected in the fourth pass:** the rule runs on this save, so a refusal there fails a read |
| Group commit (`group.clj`; members prepared through `tx-data`) | Each member as sent | the gate's `group` setting |
| The cross-subject index (`cross_index.clj`) and its backfill (`cross_find.clj` `backfill!`) | Index datoms the gateway adds after `tx-data`'s checks, or writes with `d/transact`; no journal row passes the rule | the index's saves are the shapes above; G8 `loghash` |
| The removal routes (`erase.clj`, `removal_commit.clj`, `removal_repair.clj`, `removal_ack.clj`) | The gateway's own `erase` records and rewritten rows, through `d/transact`, never through a save; an `erase` record sent in a save stays refused (the SDK never sends one) | every gate case removes after saving; the gate's "the record's op is erase" |
| **Added in the fourth pass (RT2R3-5):** imports under the import clock (`withDatomicImportClock`, a named `import-history-…` database, the source instant as record time; lab `import1/edges.ts`) | As one transact, at a historical record time | the fourth pass's `imports` run |
| **Added in the fourth pass:** account-scoped saves (`claimAccount`: `account` in the body; `account-claims/check-row-accounts!` runs before the rule) | As one transact | the third review's file in the account setting |
| **Added in the fourth pass:** a save stating the removal it saw (`removalSeen`, sent once the replay rule hands out a stamp) | As one transact | not run (an option; never sent with every option off) |
| **Added in the fourth pass:** the HA lab entry (`ha_shared.clj` `transact!`: SDK bodies, and copies of earlier bodies, through `storage/tx-data`) | As the body it carries | not run (no gate of this branch starts it) |
| Lab producers: the XQ4 loader (`xq4/gate.clj`), `s5/fuzz.clj`'s frame (most gates) | XQ4: journals with changed-entity rows and no records, retirements with no record. `s5`: one journal in the SDK's shape | G8 `loghash`; at the rule: S5; every gate on `s5`'s frame |

### The gates on the merged head

Mac, toy-size, diagnostic. Every step through `lab/bin/heavy.mjs`, one at a time. "Head" is the tree each ran on;
`20e748426`, `7bd8eee30` and the later commits differ only in the two lab files of `0a14aa4ca` and the fuzz's harness.

| Gate | Head | Result |
| --- | --- | --- |
| This page's gate (`rt2/gate.sh`), every option off, the card, group commit | `20e748426`, again on `7bd8eee30` | **exit 0** both times: 10 tests, **445 passed, 0 failed**, 111 cases, in each of the 3 settings; the review's nine original journal cases **refused clean** in each (`9 cases, 9 refused clean, wrong []`) |
| The SDK's live files: the 13 of the seventh review's list, on a fresh dev stack (`engine.mjs up --slot dev`) of an engine image built from this branch | `20e748426` | plain: **13 files, 53 passed, 0 failed, 0 skipped**; `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`: **13 files, 53 passed, 0 failed, 0 skipped**. The image (`tx2-dxthin-jre21:b122e2c2df26b9d1`, ID `5abec505c1ad…`) was built again from `7bd8eee30`: the same build-input hash and the same image ID, so the live files ran the merged head's gateway |
| The other 5 files that read `DATOMIC_INTEGRATION` (not on the list), on the same stacks | `20e748426`; history rerun on `7bd8eee30` | plain: 11 tests, 5 passed, 5 failed, 1 skipped; `save-wire`: 1 passed, 9 failed, 1 skipped. **Corrected in the fourth pass (RT2R3-4):** what I wrote here, that `reach`, `layout-differential` and `concurrent-commits` "connect to `127.0.0.1:8470`, where nothing listens", was wrong: at the dev settings' 160 MiB class-memory caps the gateway ended with `OutOfMemoryError: Metaspace` during `reach` and every later test met a dead stack; and `history-grouping`'s 4 MiB save is refused by the SDK before sending, not "answered `400`" by the gateway. These runs say nothing about the rule. The fourth pass runs all 18 files with the raised caps |
| The review's generator (`rt1r/gen-run.sh`, the second review's, unchanged), every option off and the card | `962ee6de2` | **exit 0**: in each setting 4,106 saves, 131,018 new rows, **0 refused**, 0 other failures, in 8 wire forms (compact, compact with the fast encoders, rows, rows with the fast encoders, ordered, fresh texts, import, the protected-write envelope); 21,138 rows read back, **0 differences** |
| My fuzz (`rt2/fuzz-run.sh`, `RT2_NESTED=1`), every option off and the card | `89d2881a6` | **exit 0**, every mode in both settings (compact, rows, ordered, each under both clocks; fresh texts). In each setting: **1,973 saves stored, 0 refused**, 0 other failures; 716 of them nested (1,801 journals, 376 SPI inserts, 481 rows born retired inside the save); 56,961 new rows, 2,275 retirements; 12,990 rows read back, **0 differences**. Apart, not refusals: 19 `409 CasConflict` answers the SDK retried (each save then stored); 1,001 nested attempts stopped on the client by the sealed scope's staged read (no save sent); 1 save over 4 MiB refused by the SDK before sending; 170 values outside the domain, refused by the SDK before sending. The two settings gave identical counts (one sequential client per mode, fixed seeds) |
| XQ4 G8, the stored-log phase (`xq4/gate.sh g8log`, this head's gateway mounted on the shared production image `da58aea16b31…`) | `3707ebaa1` | **`XQ4_EXIT loghash 0`** (the second pass on the local merge: "XQ4 commit refused") |
| Identities, 14 settings, against `0a14aa4ca`'s gateway tree (`rt1/idents14.sh`, `s3/compare-idents.py`) | `3707ebaa1` | **72 of 72 equal in each of the 14**, 0 differ, 0 missing, 0 new keys (`DX-S3_IDENTS_COMPARE equal`) |
| The restart form (300 fresh gateways × 8 first saves at once) | `3707ebaa1` | **2,400 of 2,400 stored**, 0 refused, 0 setup failures |
| The load fix's key gate, `paired suites lines lr1` (lr1 without its race step), against `0a14aa4ca` | `3707ebaa1` | **exit 0**. Paired: native log, replies and key store after a shred pass **identical**, with and without removals (SHA-256 `9626b282…`, `7174651b…`, `c4660ab8…`, `ad4dd53c…`, the same as INT11's and INT12's). Suites **equal to the base**: 93 tests, 236,387 passed, 0 failed, 1 error (the known feed-test `http-route`) on both sides; sweep shapes 89 of 89. Lines 10 checks, 0 failed; replies 9, 17, 15, 17 checks, 0 failed. lr1: the served start 0 not bound at accept, 64 answers, 0 wrong (two trials); identities **81 of 81 in each of 12 settings**; `LR1R_COMPARE OK` |
| The load fix's race step against `060ad0fdd` | `3707ebaa1` | **exit 0**: on this side every case holds (the loop: 1,600 answers `409 ProtectionPolicyMismatch`, 0 wrong; lost-once and lost-always `409`); on the base, as designed, lost-once answers `500 GatewayError` and lost-always escapes |
| The SDK on PostgreSQL under faults with the journal audit (`rt2/stack.sh`, image `tx2-dxrt2:3707ebaa1688`) | `3707ebaa1` | **plain:** 12,000 saves, 12 faults (gateway and transactor kills, stops and terms), 12,000 ok, 0 unknown, 0 violations, positions contiguous, 1,884 subjects read back, 0 differences; journal audit (every rule) **89,442 records in 2 databases, 0 disagreeing**. **`save-wire`:** 12,000 saves, 11 faults, 12,000 ok, 0 unknown, 0 violations, 1,890 subjects, 0 differences; audit **89,409 records, 0 disagreeing**. Exit 0 both |

### The fuzz's own faults, found on the way (harness, not rule)

- **The product store does not hand out its adapter.** `makeDatomicRuntime` keeps the adapter inside its layer, so the
  first nested run failed every nested save with "Service not found: StorageAdapter" (no save sent). The nested saves
  now run on a second runtime built as `journal-fast.test.ts` builds one, on the same database and proxy.
- **SPI rows need the SDK's ID forms.** An insert under a transaction ID like `spi-…` is stored, but the SDK's own read
  of the row refuses it (`TransactionId` must be `_tx/` and 26 characters). Now a 26-character triple ID and a `_tx/` ID.
- **Two counts kept apart, not refusals:** `409 CasConflict` (the second client interleaves with the store's; the SDK
  reads again and retries; every such save was then stored), and the staged read on a sealed scope: the SDK reads the
  row it retires inside the nested save, and the gateway answers "A protected row preview requires a guarded save"
  before any save is sent. That limits nested saves on sealed scopes; rows mode runs with plain protection and has none.

### Not tested (third pass)

- **The 5 live files outside the list** (above): they did not reach the rule on this stack, so they say nothing about
  it; not run against a base.
- **Nested saves on a sealed scope** reach the gateway only when no later transact retires a row (the staged read
  above); with plain protection every shape is reached.
- **Clients other than the SDK and the lab's frames**, the Cloudflare adapter's journal, journals already stored (the
  rule judges new saves; the audit reports old ones), legacy-scope journals in the audit, a self-consistent forgery
  (a record and its row agreeing on a false value), and a journal attribute the SDK does not write (outside the rule by
  design): as in the second pass.
- **Which journal a record sits in.** A record in the second journal of a save describing a row the first journal
  wrote is not refused: both journals belong to the same physical save and every key of the record is still its
  row's. No SDK shape sends it.
- **A real server, a real transactor under load, more than one gateway process.**

### Cleanup (third pass)

- **Containers:** every container of this pass ran with `--rm`; none of mine remain (checked by name prefix
  `tx2-dxrt2`); the dev slot was brought down after each live-file run (it is now another builder's).
- **Images (two):** `tx2-dxrt2:3707ebaa1688` (the stacks) and `tx2-dxthin-jre21:b122e2c2df26b9d1` (the live files'
  engine image), kept for the review. The second pass's `tx2-dxrt2:c82d62789eda` and RT1's two images are removed.
- **Evidence:** `DX-RT2c` in the project's evidence folder, outside the repository (with the fuzz runs that found the
  harness faults, kept as `fuzz-broken-adapter`, `fuzz-smoke1`, `fuzz-smoke2`, `fuzz2-sizerule`); the exported source
  trees used for the identity base were removed after use.
- **Heavy slots:** one at a time; before each step the slot owners and the `ps` list were read and the step waited
  while a `DX-INT` job waited for a slot (it waited 4 times).

## Second pass: the review's RT2-1 to RT2-4

The independent review ([REVIEW-1](REVIEW-1.md), `exp/DX-RT1R-row-text-review` at `9d1aac6da`; its tests are on this
branch unchanged) ruled the first pass (`f6f9c49dc`) fit to merge as a partial fix: R1-3 not closed. Started 22:05 EST,
written 23:21 EST, merged with the one branch `f3d229a76` (the Publish line; read from the remote at 22:20 EST).
This section is the second pass; the sections after "First pass" are the first pass's page, unchanged except where
marked "Corrected".

### Verdict (second pass)

**Fixed: RT2-1 (High), RT2-2 (Medium), RT2-3 (Low), RT2-4 (Low); with the first pass, R1-3 is closed. Ready for its
next review and a merge.** R2-1 is the first branch's (`row_text.clj`), left listed there.

- **RT2-1, a copy under another key the SDK writes.** Every key of an assert record must now equal its row's, each
  present exactly when the row has it, and a retract record's own keys must equal the save's retirement.
  - Before: 28 of 28 such saves stored; sealed, a plain copy after the removal in 12 of 14.
  - After: 28 of 28 refused `400`, 0 copies, both clocks, sealed and unsealed, in three settings.
- **RT2-2, a retract record's value under the client's clock.** The record's row-derived keys are now replaced in the
  peer by the retired row's own, under both clocks, as the commit function already does under the server's clock.
  - Before: a plain copy after the removal under the client's clock.
  - After: 0 copies under both clocks.
  - No stored function changed: identities 70 of 70 in 14 settings, and 75 of 75 in 12 after a served start.
- **RT2-3, a missing or repeated record.** Exactly one record per new and retired row, and one changed-entity row per
  entity.
  - Before: 20 of 20 such saves stored.
  - After: all refused. Reversed order is still stored.
- **RT2-4, a number spelling.** Numbers compare as the SDK prints a double.
  - Before: `9007199254740993` beside `...992` was stored.
  - After: it is refused, and the SDK's 2^69 spelling is still stored.
- **The 41-refusal class is not back:**
  - the review's generator: 0 of 12,318 SDK-built saves refused (393,054 rows, 0 read-back differences);
  - my fuzz: 0 of 5,490 refused, under both clocks (168,426 rows, 0 read-back differences);
  - SDK suite 494 / 53 / 0;
  - stacks: 24,000 saves, 0 violations, journal audit 0 disagreeing.
- **Two findings of my own on the way, both fixed:**
  - Three gateway unit tests built journals no writer produces; they are corrected, not exempted.
  - The group test showed the first version of this pass refusing `400` a valid retirement of a row the peer cannot
    see yet (an earlier save of the same group batch). The rule now leaves that to the commit, or answers `409`.
- **Corrected on this page:** the first pass's sentence "sealing by attribute then covers every journal copy" did not
  hold.
- **Outside the rule by design:** a journal attribute the SDK does not write (`:_tx/memo`).

### What the SDK writes (from its source, not from the review)

core `store/transactionMetadata.ts`:
- **`transactionChangeFromTriple`**, one record per saved or retired row:
  - always: `op`, `tripleId`, `entityId`, `attribute`, `value`, `validFrom`, `recordedAt`;
  - when the row has them: `entityType`, `validTo`, `assertionTxId`;
  - on a retract only: `retractedAt` (the save's instant) and `retractionTxId` (the save's ID).
- **`metadataInputs`**: one `:_tx/changed-entity` row per distinct `entityId` of the records, then the records. With
  the meta's journal suppressed (`isJournalSuppressed`), no journal row at all.
- **`TriplesLive` `transact`**: an `assert` record per asserted triple; a `retract` record per retired row, the row as
  the SDK read it from the store; a born-retired row (asserted, then matched by a `retract-pattern` in the same save) has
  one of each.
- **The client's clock** (`datomic/src/recordClock.ts` `assignRecordTime`) moves the new rows' recorded time, every
  retirement, the instant, the records' `recordedAt` (new rows) and `retractedAt` together, so the SDK never sends a
  record whose times differ from its row's.

### The rule now

`journal_rule.clj` `check!`, called from `storage/tx-data` (unchanged place), on a save with any new journal row:

| Record | What must hold | Otherwise |
| --- | --- | --- |
| Any | a JSON object of the writer's keys only; `op` `assert` or `retract` | `400` |
| `assert` | names a new business row of this save; carries no `retractedAt` or `retractionTxId`; **every other key equals the row's**: entity, attribute, value (as `commit.clj` `recorded-row` reads a row), entity type, both valid times, recorded time, assertion ID, each present exactly when the row has it | `400` |
| `retract` | names a row this save retires, with that row's entity and attribute; **`retractedAt` and `retractionTxId` equal the save's retirement of that row** | `400` |
| `retract`, the row-derived keys | **replaced with the retired row's own** (value, both valid times, recorded time, entity type, assertion ID), read from the store (`commit/recorded-row` on a lean scope, `storage/row` on a legacy one) or, for a born-retired row, from the save; left as sent when they already agree (every SDK-built record) | — |
| `retract`, a row this peer does not see yet | **not refused `400`**: a row created by an earlier save of the same group batch, or committed through another gateway this peer has not caught up with, is not visible when the save is prepared, and the gateway serves such batches. Under the server's clock on a lean scope the record passes as sent and the commit function replaces it from the row it reads in the transaction (a row it does not hold conflicts there); under the client's clock or on a legacy scope nothing would replace it, so the save is answered `409 CasConflict`, which the SDK retries after reading again | `409` |
| The journal as a whole | **exactly one `assert` record per new business row and one `retract` record per retired row; exactly one changed-entity row per entity the records name, and no other** | `400` |
| Numbers | a spelling and a double agree when they denote the same decimal, the double read as JavaScript prints it (the shortest round-trip decimal): `590295810358705700000` matches 2^69; `9007199254740993` does not match 9007199254740992 | `400` |

**RT2-2: why the retract record is replaced, not compared.** The review offered either. I replace, in the peer, under
both clocks:
- **It is what the commit function already does under the server's clock** (`commit.clj` `change-code`: the stored
  row's `recorded-row` merged over the record). Doing it in the peer before sealing makes the stored record the same
  under both clocks, and no stored function changes, so no identity can move (measured below).
- **It cannot refuse an SDK-built save.** The SDK's retract record already carries the row as it read it; a comparison
  would add one more way to refuse it (the 41-refusal class) for no gain.
- **A comparison cannot work for a sealed row:** the store holds the envelope token, the client sends the value it
  read. Replacement plus `envelope/protect` handles sealed and plain rows the same way.
- **The lab's frame** (`s5/fuzz.clj`, used by most gates) writes retract records that cannot know the stored row's
  recorded time or assertion ID (`_tx/earlier`, `1000.0`); they are replaced, so those gates keep their requests.
- The keys that are this save's own (`retractedAt`, `retractionTxId`) and the identity (`entityId`, `attribute`) are
  compared and refused.

**RT2-3: order is not judged.** The change feed reads a journal's records as a set (the review: one commit, one
record time); reversed records and records before the business rows stay accepted (gate control).

**RT2-4 and R2-1.** RT2-4 is fixed here. R2-1 (the first branch's compact form keeps `9007199254740993`) is in
`row_text.clj`, the first branch's code, not this one's comparison: **left listed against the first branch.**

**Outside the rule by design** (the review's N1): a journal attribute the SDK does not write (for example `:_tx/memo`)
carrying a secret is an ordinary unprotected field of the transaction entity, the same as writing the secret under
any unprotected attribute. The gate records it (stored, kept after the removal); the rule does not judge it.

### Before and after

The rule's own gate (`rt2/journal_gate.clj`, this pass's cases), every option off. **Before:** the same gate on the
first pass's gateway sources (`f6f9c49dc`): 8 tests, 209 passed, 223 failed. **After:** this branch. "Copies" counts
stored datoms holding the sealed value as plain text after its removal on request (sealed cases; unsealed protection
keeps the fact's own plain text by design).

| Shape | Before (first pass) | After |
| --- | --- | --- |
| RT2-1: an assert record carries the sealed value in `entityType`, `assertionTxId`, `validTo`, `validFrom`, `recordedAt`, `retractedAt` or `retractionTxId` | **28 of 28 stored; sealed: a plain copy after the removal in 12 of 14** (the server's clock overwrote `recordedAt` and `retractedAt`) | **refused `400`, 28 of 28** (7 keys × sealed and unsealed × both clocks); 0 copies |
| RT2-1 on a retract record: the secret in `assertionTxId`, `validTo` or `entityType` | stored, 6 of 6; a plain copy after the removal under the client's clock, 3 of 3 | **stored with the keys replaced by the retired row's: 0 plain copies after the removal**, 6 of 6 (3 keys × both clocks) |
| RT2-1 on a retract record: the secret in `retractedAt` or `retractionTxId` | stored, 4 of 4; a plain copy in 3 (`retractionTxId` both clocks, `retractedAt` client clock) | **refused, 4 of 4** |
| RT2-2: a retract record carries the secret as its value | stored, 2 of 2; client clock: a plain copy after the removal | **stored with the value replaced: 0 copies**, both clocks |
| RT2-3: a fact with no change record; two identical records; no changed-entity row; two changed-entity rows | stored, 16 of 16 | **refused, 16 of 16** (4 × sealed and unsealed × both clocks) |
| RT2-3: an update with no retract record; with two | stored, 4 of 4 | **refused, 4 of 4** |
| RT2-4: `9007199254740993` beside `9007199254740992`, rows mode and compact | stored, 2 of 2 | **refused, 2 of 2** |
| Controls: the save as framed; its journal rows reversed; an update; the SDK's 2^69 spelling | stored | **stored** |
| N1: a `:_tx/memo` row carrying the secret | stored, kept | stored, kept (outside the rule) |
| A retirement of a row the store does not hold, its record carrying the secret (both clocks) | — | **`409 CasConflict`, nothing stored, 0 copies**, 2 of 2 |
| **Totals, every option off** | 8 tests, 209 passed, 223 failed (without the last case) | **9 tests, 438 passed, 0 failed, 96 cases**; the same on the card and with group commit |

**The review's own cases** (`rt1r/attack.clj`, unchanged), `journal`, `journal2`, `journal3`, every option off, the
card and group commit, on the final rule (9 tests, 25 passed, 4 failed in each):
- `journal` (the first review's nine): **9 of 9 refused, 0 copies**.
- `journal2`, RT2-1 (`entityType`, `assertionTxId`, `validTo`, both clocks): **6 of 6 refused**; the envelope token
  instead of the value: refused; RT2-3's three and RT2-4: **refused**.
- `journal3`, server clock: reverse order stored; a retract record for a live row, an assert record for an older row,
  `op` `erase`, an array, no `op`: refused; the retract-value copy (server clock): stored, 0 copies.
- **The 4 failures, 2 kinds:**
  - **N1** (the `:_tx/memo` row, both clocks): the review's test asserts 0 plain copies after the removal; it is
    stored and kept, as the review's own note N1 says it must be.
  - **The client-clock retirement, control and copy:** refused `an assert record's recordedAt is its row's`. The
    review's `client-clock` helper moves the rows' recorded time to a new value and leaves the records' `recordedAt`
    (and `retractedAt`, and the instant) at the frame's `1000.0`: a save no SDK writes (`recordClock.ts` moves them
    together). Refusing it is what RT2-1's fix asks for. The same case with the times moved together, as the SDK does
    (my gate's `later`), is stored, and its retract-value copy leaves 0 plain copies.

### Gateway unit tests whose journals no writer produces

Three gateway unit tests built journals the SDK never writes, and the rule refused them (the key gate's suites: this
side 3 failures and 6 errors where the base has the 1 known error). Each is corrected to the SDK's shape, not exempted
(the review ruled the first such correction right, its question 3):
- **`selftest` `speculative-layout-pricing`:** its record now also carries the fact's own recorded time, valid times
  and assertion ID, and the journal its changed-entity row.
- **`group_test`:** its journals had a changed-entity row and no change record; each save now carries the assert
  record for its fact and the retract record for its retirement. One test moves a save to another account by
  rewriting the owner; the rewrite now reaches the owner inside the record's JSON text too.
- **`journal_page_test`** (new with the Publish line): its journals had no change record; each now carries its fact's.
- **What the group test showed about the rule:** a save in a group batch may retire a row an earlier save of the same
  batch creates, which the peer cannot see when the later save is prepared. The rule first refused that `400`; it now
  leaves it to the commit or answers `409` (the rule table above).

### The audit (the review's N2)

`rt2/journal_audit.clj` has the same checks, so an existing database can be scanned for each:
- **`keys`**: also a retraction's keys on a retract only, and always there.
- **`fields`** (new): every row-derived key equals the row as first written, present exactly when the row has it,
  numbers by the rule's decimal comparison; a retract's value too (not for a sealed row); a retract's `retractionTxId`
  is its journal's own ID and its `retractedAt` its journal's instant.
- **`count`** (new): exactly one record for each row the journal's save wrote (`tx_id`) or retired (`retract_tx_id`);
  a journal the SDK suppressed, and the removal's own journals, are skipped.
- **`changed-entity`**: also every entity a record names has exactly one changed-entity row.
- Its own test plants one journal per kind (7 kinds and one whole journal): each kind reported once, by its own rule
  only; the whole journal by none.
- Lean scopes only, as before.

### SDK-built saves

**No SDK-built save is refused**, the class that refused 41 under the first pass's first form. On the final rule
(`c82d62789`) merged with `f3d229a76`:

| Run | Saves | New rows | Refused | Read back |
| --- | --- | --- | --- | --- |
| The review's generator (`rt1r/gen-run.sh`, unchanged: 8 wire forms, its edge values: 2^53 and neighbours, 2^63, 2^64, 1e20, 1e22, 1e300, the datetime bounds, Unicode normal forms, 100,000-character strings), every option off, the card, group commit | **12,318** | **393,054** | **0** | 63,414 rows, **0 differences**; 0 other failures |
| My fuzz (`rt2/fuzz-run.sh`, `rt2/journalfuzz.ts`: the same product path under the server's and the client's record clock, rows with no or other entity types, bounded validity at edge offsets, journal metadata; compact, rows, ordered and fresh forms), three settings | **5,490** (2,595 under the client's clock, 2,895 under the server's; 4,995 retirements) | **168,426** | **0** | 27,549 rows, **0 differences**; 0 other failures (603 more were refused by the SDK itself before sending: `InvalidTripleError`, its value domain) |
| The SDK suite (`rt2/sdk-suite.sh`) | 494 passed, 53 skipped, **0 failed** | | | |

**What the fuzz found that is not the rule.** Its first form also used `retract-pattern`: the SDK refuses a pattern
read on a scope with sealed protection outside a guarded save (before sending), and with plain protection the same
saves met `409 CasConflict` and read-back differences. **The one branch's own sources, with no journal rule, gave the
identical counts** (10 and 12 conflicts, 102 and 114 differences), so none comes from the rule; I took the shape out
(a pattern retires what a retract by ID retires, and cannot reach a born-retired row through `TriplesLive`). Part of
those differences was my model's own (it treated a row whose validity ends in the future as not live; corrected); the
conflicts were not investigated further.

### The gates on the merged head

All on the final rule, `c82d62789` (gate and identities) and its successors that change only tests and this page,
merged with the one branch `f3d229a76`. Mac, toy-size, diagnostic; after 23:15 EST one heavy slot at a time.

| Gate | Result |
| --- | --- |
| This page's gate (`rt2/gate.sh`), three settings | **exit 0**: 9 tests, 438 passed, 0 failed, 96 cases, × 3; the review's 9 journal cases refused clean × 3 |
| The review's `journal`, `journal2`, `journal3` cases, three settings | 9 tests, 25 passed, 4 failed in each; the 4 are the review's N1 (stored by design) and its client-clock pair no SDK writes (refused, 0 copies), both below |
| LR2's static inventory | **OK**: 44 symbols, the review's list 44, new `[]` |
| LR2's key gate, `paired suites lines lr1` (lr1 without its race step), against `f3d229a76` | paired: native log, replies and key store **identical**, with and without removals; lines 0 failed; replies 9, 15, 17, 17 checks, 0 failed; lr1: inventory, served (0 not bound at accept, 2 trials), all 7 entry points, hook2, throws hold; **75 of 75 in each of 12 settings**. Suites (rerun after the unit-test corrections): **equal to the base**, 93 tests, 236,387 passed, the 1 known error (feed-test `http-route`); sweep shapes 89 of 89; exit 0 |
| LR2's race step against `060ad0fdd` (the race control) | **exit 0**: every case holds on this side; on the base, as designed, lost-once and lost-always break |
| Identities, the 70-key check, 14 settings, against `f3d229a76` | **70 of 70 in each of the 14** |
| The restart form (300 fresh gateways × 8 simultaneous first saves) | **2,400 of 2,400 stored, 0 refused, 0 setup failures** |
| The SDK on PostgreSQL under faults with the journal audit (`rt2/stack.sh`, image `tx2-dxrt2:c82d62789eda`) | **plain:** 12,000 saves, 12 faults, 12,000 ok, 0 unknown, 0 violations, 1,884 subjects read back, 0 differences; journal audit (every rule, `fields` and `count` included) **89,439 records, 0 disagreeing**. **`save-wire`:** 12,000 saves, 28 faults, 12,000 ok, 0 unknown, 0 violations, 1,889 subjects, 0 differences; audit **89,412 records, 0 disagreeing** |
| The SDK suite | 494 passed, 53 skipped, 0 failed (the Publish line's SDK) |

### Not tested (second pass)

- **R2-1** (the first branch's compact form keeps `9007199254740993`): not this branch's code; left listed.
- **Journals already stored.** The rule judges new saves only; the extended audit reports old records of each kind
  and nothing repairs them. Not run over an existing database here (the aged databases are not on the Mac).
- **Legacy-scope journals in the audit:** it reads lean rows only, as before.
- **A self-consistent forgery:** a record and its row that agree on a false value. Neither the rule nor the audit can
  tell it from a true save.
- **A journal attribute the SDK does not write** (N1): outside the rule by design; recorded in the gate.
- **A save whose meta suppresses the journal:** it has no journal rows, so the rule has nothing to judge (no record
  exists to carry a copy); the feed shows nothing for it, as the SDK intends.
- **Clients other than the SDK and the lab's frames;** the Cloudflare adapter's journal.
- **A real server, a real transactor under load, more than one gateway process.** Every figure is from the Mac,
  toy-size and diagnostic. The PostgreSQL stack ran on the card's options, not with group commit or the account
  setting on.

### Cleanup (second pass)

- **Containers:** every container of this pass was started with `--rm`; none of mine remain (checked by name prefix
  `tx2-dxrt2`).
- **Images:** `tx2-dxrt2:c82d62789eda` (the final rule) is kept for the review's stacks; the first pass's and an
  intermediate image of this pass are removed.
- **Evidence:** in the project's evidence folder (`DX-RT2b`), outside the repository; the exported source trees used
  for the before column and the identity base were removed after use.
- **Heavy slots:** at most two at a time, and one at a time from 23:15 EST (the coordinator's hold for the removal
  merge).

# First pass

## Verdict

**Fixed: R1-3 (High) and the builder's 8b. Ready for its own independent review and then a merge.**

- **The fault.** A client writing its own journal could do four things:
  - keep a plain copy of a sealed value past a removal on request (the record names the protected row under another
    attribute, copies the value into another key, or adds a second record with the attribute misspelled);
  - make the change feed name another account's entity;
  - show a value no read ever had;
  - store `erase` records.
- **The fix.** One rule in the peer, before anything is checked or sealed. Every new journal record must describe
  this save's own facts, in the SDK's keys. Sealing by attribute then covers every journal copy. **[Corrected in the
  second pass: this did not hold, RT2-1.]**
- **Before:** every shape stored. Sealed 8b, the copied key and the misspelled record each **left 1 plain copy after
  the removal**.
- **After:** **every shape refused `400`, 0 plain copies**, every option off, the card and group commit.
  - The review's own 9 journal cases: refused clean in each setting.
- **SDK-built saves are not refused:**
  - the review's generator on the final rule: **0 of 7,432 saves (241,922 rows)**, every wire form;
  - the restart form: 2,400 of 2,400;
  - PostgreSQL stacks under faults: 24,000 saves, 0 violations, 0 disagreeing journal records, plain and `save-wire`.
- **The failure this work must never ship, named.** The rule's first form refused 41 of 677 SDK rows-mode saves per
  setting: a `number` of 2^69, which the SDK spells as the integer `590295810358705700000` beside a row the gateway
  reads as a double. Fixed (numbers compare as the gateway reads a double), named in the gate, and the generator reran
  at the review's volume.
- **Loaded with storage, not lazily.** LR2's inventory: 44 symbols, no new one. Identities: 70 of 70 in 14 settings,
  and 75 of 75 in 12 after a served start.
- **One finding of my own on the merged head.** A gateway unit test wrote a change record no SDK writes, and the rule
  refused it. The test is corrected; the suites now equal the base (section 3).

## 1. The findings, before and after

`rt2/journal_gate.clj` through the transact route, every option off. **Before:** the one branch `060ad0fdd`'s gateway
sources with this branch's tests. **After:** this branch. "Plain copies" counts stored row datoms (current database)
that contain the protected value as plain text.

| Shape (the review's R1-3 and the builder's 8b, and their neighbours) | Sealed, before | Sealed, after | Unsealed, before | Unsealed, after |
| --- | --- | --- | --- | --- |
| 8b: the record names the protected row under another attribute | stored; **1 plain copy after the removal** | **refused `400`**, nothing stored, 0 copies | stored | refused |
| The record copies the value into another key | stored; **1 plain copy after the removal; the feed still shows it** | refused, 0 copies, the feed shows none | stored; the feed shows it after the removal | refused |
| A second record with a new `tripleId` and the attribute misspelled (`:p/Secret`) | stored; **1 plain copy after the removal; the feed still shows it** | refused, 0 copies | stored (3 plain copies) | refused |
| The record names another account's entity | stored; the feed names it | refused | stored | refused |
| A changed-entity row names another account's entity | stored | refused | stored | refused |
| The record's value is not the fact's | stored (sealed: the token is sealed in by attribute) | refused | stored; the feed shows a value no read ever had | refused |
| The record's op is `erase` (the gateway's own op) | stored | refused | stored | refused |
| Control: the journal as the save line's frame writes it | stored; 0 plain copies after the removal | the same | stored (unsealed protection keeps plain text by design: 2 before and after the removal) | the same |
| An update that retires the earlier value (control) | — | stored | — | — |
| A retract record naming another attribute | stored (the commit function's rewrite then corrects it) | refused | — | — |
| An SDK number spelling (2^69 as the integer 590295810358705700000), rows mode and compact | — | stored, 2 of 2 | — | — |
| Totals (every option off) | 3 tests, 33 passed, 56 failed | **4 tests, 91 passed, 0 failed, 21 cases**; the same on the card and with group commit | | |

**The review's own journal cases** (`rt1r/attack.clj` `journal`, unchanged), at `9b775f3bb`, every option off, the card
and group commit: **9 of 9 refused `400` in each setting**, nothing stored, 0 plain copies before and after the removal,
no feed naming the other account's entity or showing a value no read had. On the pin the review found each of them
stored.

**The rule's first form refused SDK-built saves, and that must never ship.** The review's generator, run on it, refused
**41 of 677 rows-mode saves in each setting**: "an assert record carries its row's value".
- **Which spelling:** a `number` value of 2^69. The SDK spells that double as the integer `590295810358705700000`
  (JavaScript prints the shortest round-trip digits, padded with zeros), in the tagged row and in the change record
  alike.
- **Why rows mode only:** the gateway reads the tagged row as a double (`codec/decode-value` "double"), and the first
  rule compared the record's integer with that double's exact value (590295810358705651712). In the compact map the row
  is decoded from the text, which spells the same integer, so it matched.
- **The fix:** a record and its row compare as the gateway reads a double: two integers exactly, any other two numbers
  by the double each denotes. That is the gateway's own rule for a tagged double.
- **The named case:** it is now in the gate ("an SDK number spelling", rows mode and compact, both stored).
- **Volume:** the generator reran on the final rule at the review's volume: 0 refused (section 3).

## 2. The fix

**One rule, in the peer, before anything is checked or sealed** (`journal_rule.clj` `check!`, called from
`storage/tx-data` right after the rows are decoded, so it covers every writer, every wire form, group commit and the
staged read). On every new journal row of a save (entity type `_Transaction`):

- **`:_tx/change`:**
  - The record is a JSON object with only the keys the SDK writes (core `transactionChangeFromTriple`): `op`,
    `tripleId`, `entityId`, `attribute`, `entityType`, `value`, `validFrom`, `validTo`, `recordedAt`, `retractedAt`,
    `assertionTxId`, `retractionTxId`.
  - `op` is `assert` or `retract`. `erase` records are the gateway's own (written by the removal, never through a save).
  - An `assert` names by `tripleId` a new business row of this save, a born-retired one included. Its `entityId`,
    `attribute` and `value` equal that row's: the value as the commit function and the feed read a row
    (`commit.clj` `recorded-row`); numbers compare exactly.
  - A `retract` names a row this save retires, with that row's `entityId` and `attribute`. An older row's attribute is
    read from its stored text.
  - **Why a retract record's value is not compared:** under the server's record clock the commit function already
    replaces it with the stored row's (`commit.clj` `change-code`). With the attribute equal, `envelope/protect` seals
    it.
- **`:_tx/changed-entity`:** it names an entity this save writes or retires.
- **Otherwise** the save is refused `400` before anything is submitted.
- **Why sealing by attribute is then enough:** every journal copy of a protected value now sits under that value's
  own attribute, which `envelope/protect` seals. No change to the sealing code is needed, so no stored function's code
  can move. The identities below confirm it. **[Corrected in the second pass: this did not hold. `envelope/protect`
  seals a record's `value` only, so a copy in any other key the SDK writes stayed plain (RT2-1), and a retract record's
  value was left to the commit function, which replaces it under the server's clock only (RT2-2).]**

**Load order.** The rule is a namespace of its own (`journal_rule.clj`), required by `storage.clj` last in its `ns` form,
and called directly from `tx-data`.
- **Why not resolved lazily:** RT1's R1-1. A lazily resolved check can be called unbound by a save that arrives while
  the first save loads the file, and the transact route answers that `400`: a valid save refused. The rule's first form
  here was lazy; it is eager since `1e2c09594`.
- **Why eager and not LR2's hook:** the same decision as RT1's second pass, on the same evidence. `storage` is loaded by
  `main`'s `ns` form before any request, so the rule is loaded before `tx-data` can be called, and nothing on a save's
  path resolves anything lazily.
- **Identities:** with the rule required last, the 70 stored-function keys are equal to `060ad0fdd` in each of 14 writer
  settings (section 3). After a served start (LR2's check), 75 of 75 in each of 12
  settings (section 3).

## 3. What did not change

**SDK-built saves are not refused.** The review's generator (`rt1r/gen-run.sh`, unchanged: the product path, the SDK's
own encoders, real HTTP, every wire form), run on the final rule (`9b775f3bb`; its checks are unchanged since, only how it is loaded):

| Mode | Saves | New rows | Refused, every option off | Refused, the card |
| --- | --- | --- | --- | --- |
| compact, sealed | 1,000 | 30,797 | 0 | 0 |
| compact, plain, `row,body` | 367 | 10,037 | 0 | 0 |
| rows mode, sealed (where the first form refused 41) | 677 | 20,011 | **0** | **0** |
| ordered, sealed, `save-wire` | 685 | 20,003 | 0 | 0 |
| fresh texts, sealed | 195 | 20,085 | 0 | 0 |
| import write class, plain | 420 | 10,025 | 0 | 0 |
| protected-write envelope, sealed | 372 | 10,003 | 0 | 0 |
| **Total** | **7,432** (both settings) | **241,922** | **0** | |

Every mode exit 0, 0 read-back differences. These are the review's own volumes.

**On the merged head** (`b75d15488` merged as `585e22879`):

| Check | Result |
| --- | --- |
| LR2's static inventory | **`LR2C_INVENTORY OK`: 44 symbols, the review's list 44, new `[]`**. The rule is not resolved lazily |
| Identities, the 70-key check, 14 settings, against `b75d15488` | **70 of 70 equal in each** (and against `060ad0fdd` before the merge, eager form: 70 of 70 in each) |
| Identities after a served start (LR2's check), 12 settings | **75 of 75 equal in each**; installed stored functions equal; `LR1R_COMPARE OK` |
| LR2's key gate, `paired suites lines lr1`, against `b75d15488` | paired: native log, replies and key store **identical**, with and without removals. Lines 0 failed. lr1: static OK; served 0 not bound at accept (2 trials); all 7 entry points 0 unbound at first accept; hook2 and throws hold; 75 of 75 in 12 settings. The command exits `1` on two things: the base-side race cases (the base already has the load fix, so the race cannot be planted there; the race step against `060ad0fdd`: **exit 0**), and **one suite error the base lacks**, which is a finding (below) |
| Suites, rerun after the finding's fix (`65d30d394`), against `b75d15488` | **equal to the base: 92 tests, 236,380 assertions, 0 failures, 1 error** (feed-test `http-route`, the known one); `sweep-shapes-test` 1, 89, 0, 0; exit 0 |
| The restart form (RT1's `rt1/restart.sh`: 300 fresh gateways, 8 simultaneous first saves each, 20:13 to 20:22 EST) | **300 of 300 rounds, 2,400 of 2,400 saves stored, 0 refused, 0 setup failures**, 0 failure lines in the gateways' logs |
| This page's gate | **exit 0**: 91 passed, 0 failed, 21 cases, × 3 settings; the review's 9 journal cases refused clean × 3 |
| The SDK on PostgreSQL under faults, plain and `save-wire`, with the journal audit (`rt2/stack.sh`, image `tx2-dxrt2:65d30d3949e1`, `sha256:f474009a964a…`, the card's options) | **plain:** 12,000 saves, 12 faults, **12,000 ok, 0 unknown, 0 violations**, positions contiguous, 1,890 subjects read back with 0 differences, constraints and replay ok; journal audit 2 databases, 12,070 journals, 89,361 records, **0 disagreeing**. **`save-wire`:** 12,000 saves, 17 faults, 12,000 ok, 0 unknown, 0 violations, 1,887 subjects, 0 differences; audit 89,424 records, **0 disagreeing**. (The stack's protection is declared unsealed, so the audit's `sealed` rule had nothing to judge there; the gate covers sealed.) |
| The SDK suite | the SDK's code is byte-identical to `b75d15488` and to RT1's merged head; run there: **489 passed, 53 skipped, 0 failed** |

**A finding on the merged head: the rule refused a gateway unit test's own save.** `selftest.clj`
`speculative-layout-pricing` (a test of the layout replay's pricing, `DX-T1-11`) wrote a `:_tx/change` record that no
SDK writes: no `op`, no entity, attribute or value, and a `text` key carrying escaped characters. The rule refused it
(`a change record has only the SDK's keys`), which the key gate's suites showed as a second error (base 1, this 2).
- **The fix is to the test, not the rule** (as RT1 corrected its fixture encoder instead of exempting it). The record
  is now the SDK's shape (`op`, `tripleId`, `entityId`, `attribute`, `recordedAt`, `value`), and the escapes the test
  needs (quotes, commas, brackets, a backslash, `λ`) ride in the fact's own value, which the record now carries.
- **Nothing else in the gateway builds a journal through `tx-data`:** every caller passes a client's request (the
  transact route, group commit, the staged read). The removal writes its `erase` records in its own transaction.

## 4. The journal audit

`rt2/journal_audit.clj` (namespace `rt2-journal-audit`) reads stored journal records against the facts they describe.
It writes nothing, and its report carries the basis t before and after. It is R1-4's journal half (RT1's
`rt1/audit.clj` covers the row texts).

| Rule | A record fails when |
| --- | --- |
| `keys` | it is not a JSON object with only the SDK's keys (the gateway's own `erase` records, with `erasureSeq`, pass) |
| `target` | an `assert` or `retract` record does not name, by `tripleId`, a row the store holds or held (history) with the record's `entityId` and `attribute` |
| `value` | an `assert` record's value is not its row's as first written (not judged for a sealed attribute: the `sealed` rule applies) |
| `sealed` | under a sealed declaration, a record whose own or whose row's attribute is protected carries a value that is not the envelope token for its `tripleId` |
| `changed-entity` | a `:_tx/changed-entity` row names an entity that no change record of the same journal names |

- **Failing closed:** a database that holds a protection ledger but whose declaration cannot be read reports
  `declarationUnreadable` and counts as failed.
- **What it reports:** rules, counts and at most five journal row IDs per rule, never a value.
- **What it cannot see:** a self-consistent forgery, that is, a record whose row says the same false thing, when the
  store holds nothing else to compare with.
- **Its own test** (in the gate): one planted record of each kind, written below the rule, is reported, 5 of 5 and
  only those. Each gate case's database is audited after the case: 0 disagreeing records on every control.
- **On the PostgreSQL stack** it runs over every database the driver wrote, at the end of `rt2/stack.sh` (section 3).

## 5. The standing gate

One command, one exit code (`0` only when every part passes), about 1 minute on the Mac under load (diagnostic):

    DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label <name> -- \
      bash lab/experiments/EXP-DX1/rt2/gate.sh <new dir under /Users> [<gateway tree>]

1. **`rt2/journal_gate.clj`**, every option off, the card and group commit:
   - every shape in section 1, sealed and unsealed, refused `400` with nothing stored and 0 plain copies after the
     removal on request;
   - the controls stored: the save line's own journal, an update that retires, and the SDK's spelling of 2^69 in rows
     mode and the compact map (**the spelling that refused 41 SDK-built saves under the rule's first form, now a named
     case**);
   - the audit's planted records.
2. **The first review's journal cases** (`rt1r/attack.clj` `journal`, unchanged), every option off, the card and group
   commit. They assert little (they were written to show the fault), so the gate reads their lines: 9 cases per setting,
   each refused `400`, no plain copy, no feed naming another account's entity.

**Its run on the merged head** (`c46a5d600`): **exit 0**.
- journal gate: 4 tests, 91 passed, 0 failed, 21 cases, in each of every option off, the card and group commit;
- the review's journal cases: 9 of 9 refused clean in each of the three settings.

## 6. Not tested

- **Journals already stored.** The rule judges new saves only. A database written before it may hold records of these
  shapes; the journal audit reports them (by rule, count and row ID), and nothing repairs them. Not run over any
  existing database here (the aged databases are not on the Mac).
- **A self-consistent forgery:** a record and its row that say the same false thing. Neither the rule nor the audit
  can tell it from a true save.
- **A client that writes `erase` records itself:** none was looked for; such a save is now refused `400`.
- **A real server, a real transactor under load, more than one gateway process.** Every figure is from the Mac,
  toy-size and diagnostic.
- **The PostgreSQL stack with group commit on, and with the account setting on:** the stacks ran on the card.
- **The review's race tests** (`race`, `race-route`) on this branch: they concern RT1's row-text check (see RT1's
  page); this rule is loaded with storage the same way, and the restart form covers it.

## 7. Cleanup

- **Containers:** every container of this work was started with `--rm`; none of mine remain (checked by name prefix
  `tx2-dxrt2`).
- **Images:** `tx2-dxrt2:65d30d3949e1` is kept for the review's stacks.
- **Packages:** installed in this worktree from the shared store (`pnpm install --frozen-lockfile --offline`), and
  the SDK packages built there for the stack's bundle; both are ignored by git.
- **Evidence:** in the project's evidence folder (`DX-RT2`), outside the repository. The exported base tree of
  `060ad0fdd` used for the "before" column was removed after use.
