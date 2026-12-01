# RT2 review 3: the journal rule's third pass

Reviewer's branch `exp/DX-RT1R-row-text-review`. Under review: `origin/exp/DX-RT2-journal-text-protected` at `d4a6b9b16`
(pinned; read from the remote at 05:26 EST on 2026-12-01), which contains the one branch `origin/exp/DX-INT1`
`0a14aa4ca` (the row-text fix merged). Its product diff against `0a14aa4ca`: `journal_rule.clj` (new, 210 lines),
`storage.clj` (+17), `selftest.clj`, `group_test.clj` and `journal_page_test.clj`; the third pass's own code change is
`511d39ebc` (the rule only). Page `rt2/JOURNAL-TEXT.md`, section "Third pass". Started 05:27 EST, written 09:00 to 10:05 EST. Closed at 10:00 EST at the coordinator's request, so the fix can start: the base's live runs and the imports under the import clock were not done in this pass and move to the recheck (section 6).
Every figure is toy-size and diagnostic; Mac correctness only. One heavy slot at a time, every step through
`lab/bin/heavy.mjs` behind a wrapper that waits while a merge step (`DX-INT`) waits for a slot or a merge scorecard step
runs, withdraws from the queue when one starts waiting, and checks again inside the slot (`evidence/DX-RT2R3/step.sh`);
the stacks are my own (engine slot `s3`; my scripts take `s2` or `s1` when another agent holds it), from my own slot
file with the raised class-memory caps of the rules' section "The shared dev slot and `--fresh`", never the shared dev slot. The builder's
gates are claims; every number below is from my own runs. [RT2 review 2](REVIEW-2.md) · [RT2 review 1](REVIEW-1.md)

## Verdict

**Not fit as pinned; fit once RT2R3-1 is fixed and rechecked.** RT2R3-1 is an exactness fault in what a read returns (a
stored save makes the entity history list a transaction that did not change the entity), opened by the third pass and
refused by the second. The fix is one condition in `journal_rule.clj`; I applied it to a review copy of the gateway and
it changes exactly the two answers of that save, every other gate of mine and the builder's unchanged (section 3,
"RT2R3-1 in full"). The questions asked, in order:
1. **No save the SDK builds is refused.** My list of writers from the source has 28 shapes (section 1); the builder's
   table misses four of them (RT2R3-5). In my live recordings on the pin, 49,111 saves the SDK built through the 18 live
   files (L1p 23,834, L1w 25,277; and 14 large L1p saves over the proxy's first cap, all stored) were classified by
   shape, and **none was refused by the rule**; the shapes the second pass refused (two journals naming one entity, an
   SPI write beside a journal) were stored every time.
2. **The live files on the pin:** all 18 files, plain and `save-wire`, raised caps: the 13 of the list **53 passed, 0
   failed, 0 skipped** in both modes; the other 5: 8 passed, 2 failed, 1 skipped in both modes (`history-grouping`: its
   seeder's save is over the SDK's own 4 MiB limit and never sent; `layout-differential`: its 900 s timeout), with the
   same messages as the removal reviewer's run on `9aec768ca`; not compared with `0a14aa4ca` here (the base runs were not done in this pass; they move to the recheck, section 6); the skipped one
   is `record-time-peer` (it needs a second gateway). The questions index's stored-log phase prints `XQ4_EXIT loghash 0`
   and `XQ4_LOGHASH … 7cd30f5f…` (33,609 datoms, 620 positions), equal to the one branch's, and the index-on loader's
   log equals the one branch's too.
3. **RT2-1, RT2-2 and RT2-4 stay closed** (the second review's cases: 912 of 912 in each of three settings), and **no
   newly stored shape reopens the original fault**: 0 plain copies of a sealed value before or after a removal in every
   shape the third pass newly stores, both forms, both clocks, four settings; on the one branch the same born-retired
   shape keeps a plain copy, which the third pass removes. **But one newly stored shape lies** (RT2R3-1): a journal may
   name an entity that only another journal of the save changed, and the entity's history then lists a transaction that
   did not change it. The second pass refused it; the SDK never sends it; the fix is one condition.
4. **The three test changes:** `selftest.clj`'s is needed and fit; `group_test.clj`'s and `journal_page_test.clj`'s are
   no longer needed under the third pass and are fit.
5. **Options off:** nothing moved: identities 72 of 72 in each of 14 settings; the key gate's paired run identical
   (native log, replies, key store), suites equal, lines and lr1 clean, the served start bound before accept; the race
   step as designed; the SDK request differential equal in both modes; the generator (8 wire forms) and the fuzz (nested
   saves) **0 refused** in every setting.

**Conditions:** RT2R3-1 refused before the merge (the diff in section 3 or an equivalent; my test
`rt2r3-1-a-journal-names-only-what-its-own-transaction-writes` already asserts it and fails on the pin), then the rule's
gates, my cases and all 18 live files in both modes once more on the fixed head. RT2R3-2 and RT2R3-3 are older than this
branch (the second pass and the one branch store both) and are not conditions; RT2R3-3 is High on the one branch and the
rule is the place to close it.

**After the transport check (`46eac5955`) merges:** recheck the order of refusals on a gateway that requires the
protected transport, the generator's envelope mode, both live-file runs (also with the SDK's write key set), identities
and the paired run (section 6).

**My second review, in one line:** it took the generator's single-transact saves as what the SDK builds and let "53
skipped" pass without asking which tests they were (the live files); this one listed the writers from the source, ran
all 18 live files on stacks of my own in both modes, classified every save they sent, and attacked every newly stored
shape through the route with a removal.

## Findings

- **RT2R3-1 (blocks the merge: an exactness fault in a read, new in the third pass): a journal may name an entity that only another journal of the same save
  changed, and the entity's history then lists a transaction that did not change it.** S5 lets a journal's
  changed-entity rows name any entity the save writes, judged against the whole save, but each journal is its own
  transaction at its own position. My case: two journals at positions 1 and 2, the first names M, M's only fact is the
  second journal's; stored, and M's history lists positions 2 and 1 (section 3). The second pass refused this save (my
  run on `d2c37a899`: `400` "one changed-entity row for each entity the records name"), so the third pass opened it; the
  one branch has no rule and stores it. The SDK never sends it: 0 of the saves in my live recordings name an entity
  beyond their own records (section 1), and the XQ4 loader, which does, puts one journal in each save. **Fix:** a
  changed-entity row that names an entity none of its journal's records names must name an entity written by a row of
  that journal's own transaction (its `tx_id`, or for a retirement its `retract_tx_id`, equal to the journal's entity);
  the SDK's shapes and the XQ4 loader's frames stay stored.
- **RT2R3-2 (Low): a change record may sit in another journal of the save than its row's transaction.** The rule
  compares every key of a record with its row, `assertionTxId` included, but not the journal the record sits in. My case
  moves the first journal's assert record into the second journal: stored, and the entity's history and feed put the
  change at position 2 while its row was recorded at position 1 by the first transaction. Stored by the second pass too
  (my run on `d2c37a899`) and by the one branch: not opened by the third pass. The builder listed it as not tested.
  **Fix:** an assert record sits in the journal its row's `tx_id` names, a retract record in the journal its
  `retractionTxId` names (every SDK-built record does: section 1's recorded nested saves).
- **RT2R3-3 (High, on the one branch; not introduced by this branch and not a condition of its merge): one save can stop
  the journal history and the feed of the whole database for good.** A save whose journal rows name an earlier save's
  journal entity (a record and a changed-entity row with no position row in this save) passes the rule and is stored;
  the commit then marks the scope `feed-irregular` (`storage.clj` lines 364 to 370, the DX-B4 answer to a malformed SPI
  journal), and from then on the history (`/entity-transactions`) and the feed (`/transactions`) answer
  `{"declined":"irregular"}` for every entity, and nothing clears the flag (`journal.clj` `supported!`; no code retracts
  it). The same on `0a14aa4ca` (my run `a3-base`) and on the second pass: not opened by this branch, in every setting I
  ran on the pin (every option off, the card, group commit, the account setting). With one database for every account,
  that is one account stopping every account's history and feed. The rule is the natural place to refuse it: every new
  journal row's entity must be a journal this save creates (its `:_tx/position` row is new in the save), which the SDK,
  the XQ4 loader and the lab frames all satisfy.
- **RT2R3-4 (Low, a claim and not the rule): the builder's reading of the other five live files was wrong, and they were not compared
  with a base.** At the dev settings' 160 MiB class-memory caps my stacks of the pin ended with `OutOfMemoryError:
  Metaspace` during `reach` (container exit 1, the same start time before and after), so every later test met a dead
  gateway: that is the builder's "ECONNREFUSED, nothing listens on 8470", not a test that connects to the wrong port.
  With the raised caps (transactor 512 MiB, gateway 768 MiB) the pin's stack stays up: 8 passed, 2 failed, 1 skipped in both modes: `history-grouping` (its seeder's save is refused by the SDK itself, over 4 MiB, before sending) and `layout-differential` (its 900 s timeout); neither recording holds a refusal by the rule. The two failures: same messages as the removal reviewer's run on `9aec768ca`; not compared with `0a14aa4ca` here (the base runs were not done in this pass; they move to the recheck, section 6).
- **RT2R3-5 (Low): the builder's table of writers misses four ways a save is built, and one stored shape has no live
  case.** Not in the table: the imports under the import clock (`withDatomicImportClock`; the table's "imports" row is
  the write class), account-scoped saves (`account` in the body; the account check runs before the rule), a save stating
  the removal it saw (`removalSeen`), and the HA lab entry (`ha_shared.clj`, which builds through `storage/tx-data`, so
  the rule judges it). The table also does not say that the rule runs on a staged read's save (`storage.clj` lines 965
  and 1090: `tx-data` on `d/with`), so a refusal there fails a read. A row born retired across two journals (S4) is in
  none of the 18 live files (0 such saves recorded); only the fuzz and my cases build it. 
- **RT2R3-N1 (note): the rule takes a retirement's entity as sent.** Its `written` set uses a retired row's `entity_id`
  from the request and falls back to the stored row's only when none is sent, so a retirement of my own row sent with
  another account's entity, and a journal naming that entity, pass the rule. The commit refuses the retirement (`400
  TransactionRejected`, the generic "The gateway could not complete the request", with a `transaction-rejected` line in
  the gateway log), so nothing is stored, the same as on the one branch. Reading the entity from the stored row when the
  peer has it would make the rule's own answer exact.
- **RT2R3-N2 (note, lab): the lab frames write changed-entity rows as strings.** `s5/fuzz.clj`'s frame and the XQ4
  loader write `:_tx/changed-entity` with value type `string`; the SDK writes a reference, and the lean history walk
  (`journal.clj`) reads only references. So no history read in a gate built on those frames sees their journals (my
  first pass of A3 read empty histories for that reason; my frames now write references).
- **RT2R3-N3 (note, process): my first stacks ran at the dev settings' 160 MiB caps** before the coordinator's rule on
  raised caps; their 13-file results stand (the stack was up through them), their other-five results are void and were
  run again.

## 1. Every way a save is built, from the source

**How the list was made.** From the source at the pin, before reading the builder's table: every TypeScript file that
writes a `:_tx/change` or `:_tx/changed-entity` row (only core `store/transactionMetadata.ts`, through
`store/TriplesLive.ts`; `kv/layers/KvTriplesLive.ts` is the KV store's, not this one's), every caller of the save entry
points in `DatomicClient.ts` (`transact`, `transactResolved`, `transactCommand`, `transactBulkFrames`) and
`DatomicStorageAdapter.ts` (`withTransaction`, the SPI, `ImportClock`), every request field the gateway's save path
reads (`storage.clj` `(get input …)`), and every caller of `storage/tx-data`, which is where the rule runs (not
`commit!`: every writer that builds its datoms through `tx-data` meets the rule). Then every save of my live runs was
recorded at a proxy and classified by `rt2r3/shapes.py` (every wire form decoded, row texts included).

**Run names used below.** L1p and L1w: my live runs on the pin, all 18 files that read `DATOMIC_INTEGRATION`, plain
and `save-wire`, every request recorded. L0p and L0w: the same on `0a14aa4ca`. G: the second review's generator. F: the
builder's fuzz with nested saves. A3: my third-pass cases (`rt2r3/attack3.clj`). J: the second review's journal cases
(`rt1r/attack.clj`). I: the imports under the import clock. X: the questions index gates. K: the load fix's key gate.

**My list, and where each shape was stored on the pin.** Counts from L1p and L1w are saves recorded and classified;
"stored" is answered 200. In L1p, 23,834 saves were recorded (and 14 bodies over the proxy's then 256 KiB cap, all
answered 200, the `history-grouping` seeds; the cap was 8 MiB for the later runs); none was refused by the rule (no
answer's message starts "A journal record must describe"). In L1w, 25,277 saves were recorded (every body, under the 8 MiB cap), 22,189 answered 200, the rest the same kinds of `409` conflicts the tests provoke (ClockConflict 2,142, CommandConflict 433, CasConflict 507, CommitOrderGap 2, IdentityConflict 1, OperationDuplicate 1) and the same two deliberate `400`s; again none from the rule.

| # | Shape, and the writer that builds it (source) | What the rule sees | In the builder's table, with a case? | Stored on the pin, by which run of mine |
| --- | --- | --- | --- | --- |
| 1 | One `Triples.transact` with a journal: assert, retract by ID, retract-pattern (resolved to retract rows on the client), preconditions, meta command, actor, correlation, causation (core `store/TriplesLive.ts`, `store/transactionMetadata.ts` `metadataInputs`, `transactionChangeFromTriple`) | one journal, one record per new and retired row, one changed-entity row per record entity | yes | L1p: 8,941 one-journal saves, 6,780 stored, the rest `409` conflicts the tests provoke (ClockConflict, CasConflict, CommandConflict); L1w 9,596, 7,018 stored, the rest `409` the same way; G; F |
| 2 | Two `Triples.transact` in one adapter `withTransaction` (`DatomicStorageAdapter.ts` `withTransaction`: a nested call joins the open transaction, one physical save) | two journals at consecutive positions | yes | L1p: 101 saves with two journals, 101 stored; L1w 101, all stored |
| 3 | The same entity named by both journals (`journal-fast.test.ts` line 65) | an entity in two journals | yes | L1p: 57, all stored; L1w 57, all stored; A3 (two forms) |
| 4 | A row created by one journal and retired by the next (born retired across journals) | an assert record in one journal, its retract record in the next | yes, the fuzz only | **0 in every live run**; F (nested saves); A3: stored in two forms × both clocks × sealed and unsealed |
| 5 | Three or more transacts in one save | three journals | yes, the fuzz only | 0 in every live run; F |
| 6 | SPI writes alone: adapter `insert`, `batchInsert`, `retract` (core `storage/StorageAdapter.ts`) | no new journal row: the rule returns at once | yes | L1p: 14,792 saves with no journal, 14,282 stored (2,954 with retirements, 50 born retired), the rest 508 `409` conflicts and two `400`s the tests provoke (IdentityConflict; "Unsafe position"); L1w 15,580, 15,070 stored (3,420 with retirements, 66 born retired), the rest the same 508 `409` and two `400` |
| 7 | An SPI write beside a journaled write in one save (`journal-fast.test.ts` line 177) | a new row with no record | yes | L1p: 1, stored; L1w 1, stored; A3 |
| 8 | An SPI retirement of an old journal row (a live test's malformed journal) | no new journal row | no (it is not the rule's) | L1p: 1, stored (the scope is marked irregular, by design) |
| 9 | Journal-suppressed system writes (`transactSystemUnjournaled`: `operational/ConsumerCheckpoint.ts`) | no journal row | yes | the shape of row 6; not told apart on the wire |
| 10 | System writes (`transactSystem`: `config/ConfigStore.ts`, `config/EntityValidation.ts`, derived writes in `derivation/Materialization.ts`) | as row 1 | yes | the shape of row 1 |
| 11 | Commands (`meta.commandId`; claims) and two commands in one nested save | a command row and a claim per journal | yes | L1p: 8,414 saves with a claim, 1 with two; L1w 9,069 and 1 |
| 12 | Retries and replays (`frameSourceK`, `replaySafe`; a `409` read again and resent; `transactResolved`) | the same body again, or rebuilt | yes | L1p: 5,234 saves carrying `frameSourceK`, 4,141 stored |
| 13 | The client's record clock (`assignRecordTime: false`; `recordClock.ts` moves rows, retirements, the instant and the records together) | records' times equal to their rows' | yes | L1p: 21,828 saves; L1w 23,257 |
| 14 | The server's record clock | records as sent; the commit sets the times | yes | L1p: 2,006 saves, all stored; L1w 2,020, all stored |
| 15 | Wire forms: legacy rows; compact (row texts by ID); ordered (`assertions-first-v1`, `save-wire`); fresh texts; the protected-write envelope; the fast encoders | the same decoded rows | yes | legacy: L1p 20,210; compact: L1p 3,624; ordered: L1w 3,494 (and legacy 21,091, compact 692); fresh texts, the envelope, the fast encoders: G only (no live file sends them) |
| 16 | **Imports under the import clock** (`withDatomicImportClock`, `ImportClock` in `DatomicStorageAdapter.ts`: a named history-import database, the source instant as record time; lab `import1`) | one journal at a historical record time on a strict scope | **no**: the table's "imports" row is the write class | I: **not done in this pass**; moved to the recheck, on the fixed head |
| 17 | Write classes (`transactBulkFrames`: `import`, `activation`, `notice`) | as row 1 with `writeClass` | yes (as one transact) | G's import mode; none in the live files |
| 18 | **Account-scoped saves** (`claimAccount`: `account` in the body; `account-claims/check-row-accounts!` runs on the decoded rows before the rule) | as row 1 | **no** | J and A3 with the account setting: A3 with the account setting (`TX2_ACCOUNT_CLAIMS=1`): 196 of 196, every answer as with every option off; its saves name no account, so the named-account check runs only in J's two cases that name one ("a tail with a fabricated `:subject/account` row … the request naming the account": refused `400` in each setting); J (`RT1R_ONLY=journal,journal2,journal3,journal4`) with the account setting: 10 tests, 801 passed, 0 failed, 377 cases (237 refused, 140 stored), no plain copy after a removal except the out-of-rule `:_tx/memo` case |
| 19 | **A save stating the removal it saw** (`removalSeen`; sent only once the replay rule, an option, hands out a stamp) | as row 1 | **no** | none (option on; see section 7) |
| 20 | Group commit (`groupAccount`; members prepared through `tx-data`, a prepared member reused or prepared again on the batch's view, `storage.clj` 520-533) | each member as sent, judged when prepared | yes | J and A3 in the group setting: J: 912 of 912; A3: 196 of 196, every answer as with every option off |
| 21 | **A staged read's save** (`staged`: `tx-data` on `d/with`, `storage.clj` 965 and 1090): the rule runs on a read | the transaction's rows so far | listed as a shape; not that the rule runs on a read | the live files' nested reads (L1p) |
| 22 | The questions index: its datoms added to a save after the checks; its own commits and backfill through `d/transact` | not through the rule | yes | X |
| 23 | The XQ4 loader (`xq4/gate.clj`): one journal per save, changed-entity rows, no records | S1, S2, S5 | yes | X: `XQ4_EXIT loghash 0`, `XQ4_LOGHASH` `7cd30f5f…` (33,609 datoms), equal to the one branch; index on, alone: `XQ4_EXIT loghash-on 0`, `61c589a1…` (33,632 datoms), equal to the one branch (section 2) |
| 24 | Activation, Publish, settlement and notice frames (`actv-lazy/store.ts` `commit`: one `Triples.transact` with command, actor, correlation, preconditions) | as row 1 | yes | the shape of row 1 (G, F); not run as flows |
| 25 | The removal routes (`erase.clj`, `removal_commit.clj`, `removal_repair.clj`, `removal_ack.clj`) through `d/transact` | not through the rule | yes | every A3 and J case removes after saving |
| 26 | The gateway's own `d/transact` writers: `account_claims`, the owner layout fold, `feed_live` | not through the rule | no (not saves) | — |
| 27 | **The HA lab entry** (`ha_shared.clj` `transact!`: SDK-shaped bodies through `store/tx-data`) | the rule applies | **no** | not run (section 7) |
| 28 | Lab producers on the merge card (s5 and s6 frames, the production tape and SCALE1 loader, `prep1`, `imp2`, `era2`, `b2-keys`) | their own journals | partly (s5, XQ4) | K (`b2-keys` paired and suites); the rest not run with the rule |

## 2. The SDK's live files, and the questions index gates that write

**The files.** Every file under `packages/datomic/test` that reads `DATOMIC_INTEGRATION`: 18. The 13 of the seventh
review's list in one vitest run (`--no-file-parallelism`), then the other 5 (`concurrent-commits`, `history-grouping`,
`layout-differential`, `reach`, `record-time-peer`) in a second, as the builder ran them, with `DATOMIC_INTEGRATION=1`
and `DX_INT1_SEED_ERRORS=1`; `save-wire` adds `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`. Each run on a fresh stack of my
own (`engine.mjs up --slot s3 --fresh` with my slot file), from an engine image built from the tree under test
(the pin: `tx2-dxchk1-jre21:b122e2c2df26b9d1`, ID `ff9a5cb883b7…`, source hash `ae797ac16a5dd4da`, the same as the
builder's image; the base: `tx2-dxchk1-jre21:59b42427d65b4e3a`, ID `4d519795ba61…`, from `0a14aa4ca`'s checkout), the
SDK from the pin's checkout (its packages equal the base's: no diff under `packages/datomic/src`, `packages/core/src`
or `packages/datomic/test`), every request through a recording proxy.

**My stacks were not disturbed.** Slot `s3`'s events (`lab/locks/events.jsonl`) show only my own acquire and release
around each of my runs; another agent (DX-ACT8) held `s3` from 06:13:34 to 06:15:37 EST, between my runs, and my next
run waited for its lock to clear before `up` (it now checks the lock and the count of other live stacks first). In
every run the container's start time is the same before the first vitest run and after the last, with 0 restarts.

| Run | Tree | Caps (transactor / gateway class memory) | The 13 files | The other 5 | Stack after the last test |
| --- | --- | --- | --- | --- | --- |
| L1p (`live-pin-plain-r`) | pin | 512 / 768 MiB | **13 files, 53 passed, 0 failed, 0 skipped** | 5 files: 2 passed (`concurrent-commits`, `reach`), 2 failed, 1 skipped; tests 8 passed, 2 failed, 1 skipped | up, health 200, 0 restarts |
| L1w (`live-pin-wire-r`) | pin | 512 / 768 MiB | **13 files, 53 passed, 0 failed, 0 skipped** | the same: 2 passed, 2 failed (the same two tests, the same messages), 1 skipped; tests 8 passed, 2 failed, 1 skipped | up, health 200, 0 restarts |
| L0p (`live-base-plain-r`) | `0a14aa4ca` | 512 / 768 MiB | **not done in this pass**: started 09:57 EST on slot `s2` and stopped at 10:00 during its 13 files, at the coordinator's request; moved to the recheck | — | brought `down` by me |
| L0w (`live-base-wire-r`) | `0a14aa4ca` | 512 / 768 MiB | **not done in this pass**; moved to the recheck | — | — |
| `live-pin-plain` (first) | pin | 160 / 160 MiB (the dev settings) | 13 files, 53 passed | tests 4 passed, 6 failed, 1 skipped | **exited, `OutOfMemoryError: Metaspace`** during `reach` |
| `live-pin-wire` (first) | pin | 160 / 160 MiB | 13 files, 53 passed | tests 0 passed, 10 failed, 1 skipped | **exited, the same** |
| `meta-pin-plain` | pin | 160 / 512 MiB | not run | tests 0 passed, 10 failed, 1 skipped | **exited, the same**: raising the gateway alone is not enough (the log does not say which JVM ended) |

**The two failures with the raised caps, L1p** (each read from the vitest output):
- `history-grouping` "keeps 1,000 worlds and pinned cuts exact…": `seed command dxt1-history-…:seed:s0-53 failed 8
  times: WriteError … (400 InvalidValue Request too large)`. No such answer is in the recording: the SDK refuses a save
  over 4 MiB before sending it (its fourteen largest saves, 0.28 to 3.56 MB, were sent and stored). The rule never
  sees the refused save. On the base: same messages as the removal reviewer's run on `9aec768ca`; not compared with `0a14aa4ca` here (the base runs were not done in this pass; they move to the recheck, section 6).
- `layout-differential` "compares 300 deterministic scenarios…": `Test timed out in 900000ms`, with no refusal in the
  recording. On the base: same messages as the removal reviewer's run on `9aec768ca`; not compared with `0a14aa4ca` here (the base runs were not done in this pass; they move to the recheck, section 6).

**Skipped: 1 in every run, `record-time-peer.test.ts`**, skipped unless `DATOMIC_READ_URLS` names a second gateway.

**The base I ran is `0a14aa4ca`**, the one branch the pin contains. The one branch moved to `756bea034` at 08:49 EST
with the test repairs, which repair `history-grouping` and `layout-differential`; a merge onto it must run all 18 files
and expect those two to pass there.

**What the builder's "other five" row got wrong.** At the dev settings' 160 MiB caps the gateway's stack ends during
`reach` with `OutOfMemoryError: Metaspace` (my first runs, both modes; the same in the coordinator's report of other
branches), and every later test then fails against a dead stack ("Invalid gateway JSON" through my proxy, which is
`ECONNREFUSED` without one). The builder read those as tests that connect to a port where nothing listens, and did not
compare with a base run.

**The questions index gates that write** (`xq4/gate.sh`, the shared production image by ID, the tree's gateway
mounted; judged by the printed lines, since the script exits 0 whatever a phase prints):

| Run | Phases | Printed result |
| --- | --- | --- |
| Pin (`xq4-pin`) | `g8log` (the stored log, index off) | `XQ4_LOGHASH {"datoms":33609,"head":620,"sha256":"7cd30f5f141ae954ae3aca016e55fcc76fc6fdbdc065fab728bd338ca4bf042b"}`, `XQ4_EXIT loghash 0` |
| Base `0a14aa4ca` (`xq4-base`) | `g8log` | the same three numbers, `XQ4_EXIT loghash 0`: **equal to the pin's**, and the expected `7cd30f5f…` (620 position rows) |
| Pin (`xq4on-pin`), alone | `g8logon` (the same loader, index on) | `XQ4_LOGHASH {"datoms":33632,"head":620,"sha256":"61c589a1597d17ffb215a03249521ecbdd2bf64d7f4948a6de8d24c06ad1f989"}`, `XQ4_EXIT loghash-on 0` |
| Base (`xq4on-base`), alone | `g8logon` | the same three numbers, `XQ4_EXIT loghash-on 0`: **equal to the pin's** |
| Pin (`xq4-pin`), after `g8log` in one container | `g8logon` | **"XQ4 commit refused", `XQ4_EXIT loghash-on 1`**: the gate's own clash, not the rule. Run again with a copy of the gate that prints the refused reply (`xq4both-pin`, `xq4both-base`): on the pin and on the base alike, `XQ4_REFUSED {"op":"lh-acc-a-0","status":409,"body":{"code":"OperationDuplicate",…}}`: both phases open the same database (`open! "loghash"`), so the second one's first save repeats an operation the first committed. Run alone, each phase passes on both trees (rows above) |
| Pin (`xq4-pin`) | `g3`, then `world` and `replay` (16 phases: b1, seed, declare, group, more, replay-index, g2, check, g4, g5, e1, …) | every `XQ4_EXIT` 0; every printed `pass` true (B5, fallback, G3, D3, B1, G7 before and after the backfill, fence, G7 new code, group cancel, G2, placement, G4, E1; G1 `differences` 0) **except `XQ4_G5 {"pass":false}`** under `XQ4_EXIT g5 0` |

**`XQ4_G5` is a read-only phase** (64 concurrent bounded finds and 200 pinned reads beside them): its pass mark failed on
two `400 GatewayError` answers among the 64 finds and a 68.9 ms answer over its 60 ms bound. No save is made in it and
the rule runs only on saves and staged reads, so it does not bear on this branch; I did not run it on the base. That
the gate exits 0 on a printed failure is a fault of the gate (the rules' "a script that exits 0 whatever it prints").

## 3. What the restated rule still refuses, and what it now lets through

### RT2-1, RT2-2 and RT2-4: still closed

By my second review's own cases, unchanged (`rt1r/attack.clj`, `RT1R_ONLY=journal,journal2,journal3,journal4,aged,
tails,tails2,spellings`), on the pin in three settings (every option off, the card, group commit): **10 tests, 912
passed, 0 failed, 0 errors in each** (`RT1R_RESULT`), 434 cases each, 283 refused and 150 stored in each setting, the
same case by case.
- **RT2-1 (a record key that is not its row's):** "an assert record carries the secret in one key" (every key the SDK
  writes and two it does not, sealed and unsealed, both clocks, four wire forms: rows, compact, fresh texts, ordered)
  refused 144 of 144; its 16 controls (the record unchanged) stored. The three of the second pass (`entityType`,
  `assertionTxId`, `validTo` carrying the sealed value), 8b (the record under another attribute), a copy in another
  key, a second record under a misspelled attribute, another account's entity in a record or a changed-entity row: all
  refused.
- **RT2-2 (a retract record's value):** "a retract record carries a copy of the secret in one key": 64 refused (`retractedAt`,
  `retractionTxId`, and the two keys the SDK does not write, 16 each), 112 stored (the six row-derived keys, 16 each,
  and 16 controls) with **0 copies in the store before and after the removal**: the row-derived keys are replaced from
  the retired row, under both clocks; the client-clock case of the
  second pass stored with no copy.
- **RT2-4 (numbers):** 9007199254740992 spelled 9007199254740993 refused; of the other spellings, the 8 that denote the
  same double stored and the 4 that do not refused.
- **0 plain copies of a sealed value** in the store or the feed after any removal, in every setting, except the
  `:_tx/memo` case, a journal attribute the SDK does not write and outside the rule by design (review 1's N1),
  recorded and not asserted, as before.
- One change in the outcomes, by design: "a fact with no change record" is now stored (S1). "No changed-entity row for
  a written entity" and "one fact with two identical change records" stay refused.

**The builder's own gate on the pin** (`rt2/gate.sh`, `rt2gate-pin`): `DX-RT2_GATE_EXIT 0`; `DX-RT2_RESULT
{"test":10,"pass":445,"fail":0,"error":0,"cases":111}` in each of three settings; "9 cases, 9 refused clean, wrong []"
in each. The builder's claim holds.

### The shapes the third pass stores: can they carry a protected value in clear?

**No.** My cases (`rt2r3/attack3.clj`, test `no-plain-copy-through-a-new-shape`) send each newly stored shape through
the save route of a fresh database with `:p/secret` declared protected, then remove the subject's `:p/secret` on request
and count the stored datoms (`:triplex.entity/row` and `:triplex.entity/retired`) and the feed page that contain the
value in clear, before and after the removal. Two forms (compact, rows) × both record clocks × sealed and unsealed, on
the pin, every option off (`a3-try2`: `RT2R3_RESULT {"test":3,"pass":196,"fail":0,"error":0}`). The two controls are the
SDK's own shapes (one journal recording the fact; two journals, nothing retired).

| Shape (the builder's #) | Sealed: plain copies before / after the removal | Unsealed: before / after | A client-written copy stored |
| --- | --- | --- | --- |
| Control: one journal records the protected fact | 0 / 0 in all 4 | 2 / 2 (the row, its record) | — |
| Control: two journals, the first records it | 0 / 0 in all 4 | 2 / 2 | — |
| S4: born retired across two journals (the first asserts, the second retires) | 0 / 0 in all 4 | 3 / 3 (the row, both records) | — |
| S4: the same, the retract record's `value` and `entityType` set to a copy of the value | 0 / 0 in all 4 | 3 / 3 | **0** in all 8 (the record's row-derived keys replaced from the row) |
| S1: the protected fact with no record, beside a journal recording another fact | 0 / 0 in all 4 | 1 / 1 (the row only) | — |
| S5: the same, its entity named by the other fact's journal | 0 / 0 in all 4 | 1 / 1 | — |
| S3 + S1: two journals, the second with no record, naming the protected fact's entity | 0 / 0 in all 4 | 1 / 1 | — |

The feed held no plain copy after any removal (all 56). Unsealed values are stored in clear by design and a removal does
not delete them (only a sealed value's key is destroyed), so for unsealed the question is whether a shape adds a copy:
none does; each holds the row's copy plus one per record, as the controls do. **The original fault is not reopened by
any newly stored shape:** a record still carries only its own row's value, compared key by key (assert) or replaced
from the row (retract), in every journal of the save. S2 (a retirement with no record) writes no value at all.

**The same in every setting.** The whole file on the pin in four settings (`a3-pin`: every option off, the card, group
commit, the account setting), `RT2R3_RESULT {"test":3,"pass":196,"fail":0,"error":0}` in each, every case's answer the
same in all four.

### Can they misdescribe a stored fact? Yes, two of them, and a third shape the rule has never judged

The cases of test `what-a-journal-may-name` (compact and rows, the same answers in both, and in all four settings) read each entity's
history (`/v2/db/<n>/entity-transactions`, the lean walk lists a journal by its `ref` changed-entity rows) and the
feed after the save. (The lab frames of `s5/fuzz.clj` and the XQ4 loader write changed-entity rows as strings, which
that walk does not read, so their journals never appear in a history; my frames write references, as the SDK does.)

| Case | Rule | What the history and feed then say |
| --- | --- | --- |
| Two journals, both naming E2 (`journal-fast.test.ts` line 65's shape) | stored | E2: positions 2 and 1. True |
| A journal names an entity written only by an unjournaled row in the save | stored | M: position 1, where its row was written. True |
| A journal with no record names the save's entity (the XQ4 loader's shape) | stored | E: position 1. True |
| **The first journal names the second journal's entity, which it does not change** (S5 across journals) | **stored** (the second pass refused it: one changed-entity row per entity per save) | **M: positions 2 and 1; M's only fact was written by the second journal, at position 2.** The history says M changed in a transaction that did not change it |
| **The first journal's record of its own fact moved into the second journal** (the builder's "which journal a record sits in", untested) | **stored** | **E: position 2 only; E's fact was recorded by the first journal's transaction at position 1** (its `tx_id`, the record's `assertionTxId`) |
| A later save adds a record and a changed-entity row to an earlier save's journal entity | stored | The scope is marked `feed-irregular` (the journal has no position row in this save, `storage.clj` 364-370): **the history and the feed answer `{"declined":"irregular"}`** for every entity of the database from then on |
| A retirement sent with another account's entity `V`, the journal naming `V` | passes the rule (its `written` set takes a retirement's entity as sent), refused by the commit: `400 TransactionRejected` "The gateway could not complete the request" | nothing stored; `V`'s history unchanged |
| Control: a second journal names an entity no row writes | `400` "a changed-entity row names an entity this save writes" | nothing stored |
| Control: the same change recorded in both journals | `400` "one change record for each change (a record is repeated)" | nothing stored |

### RT2R3-1 in full (the coordinator's five questions)

**1. The request that stores it.** One save, two journals, as two `Triples.transact` calls inside one adapter
`withTransaction` send them, plus one row: journal A (`_tx/…`, position 1) asserts E's fact `:a/f0 "v"` with its
record and names E; journal B (position 2, no command) asserts M's fact `:a/f0 "w"` with its record and names M; the
added row is a `:_tx/changed-entity` row of journal A naming M (value type `ref`). The exact bodies, both wire forms, as
my test sends them: `rt2r3/rt2r3-1-request-compact.json` and `rt2r3/rt2r3-1-request-rows.json` (toy values, written by
the test's `RT2R3_REQUEST` lines). On the pin both are answered **200** (`a3-rt1-pin`).

**2. What a read then returns that it should not.** After the save (`a3-rt1-pin`, the same in both forms), for M:
- the entity history, `POST /v2/db/<n>/entity-transactions {"entityId": M, "limit": 100, "basis": {"recordedPosition": 2}}`,
  returns `[["_tx/…RP4ZPW00", 2], ["_tx/…RP4ZKW00", 1]]`: **journal A at position 1, which changed nothing of M**;
- the feed (`/v2/db/<n>/transactions`) carries a row naming M in journal A (position 1) and in journal B (position 2);
- a read of M at position 1 (`/v1/db/<n>/read`, `"basis": {"validAt": 5, "recordedPosition": 1}`) returns no row,
  and at position 2 returns `[":a/f0", "w", recorded at 2]`.
So the history says M changed at position 1, and the read at position 1 says M had no fact.

**3. Why no SDK or product writer sends it.** The only TypeScript writer of `:_tx/changed-entity` is core
`store/transactionMetadata.ts` lines 51 to 53: one row per distinct `entityId` of the `changes` passed in, and
`store/TriplesLive.ts` lines 488 to 491 passes each transact its own `changes` (its own triples, its own `txId`), one
journal per transact. Every other mention under `packages/*/src` reads (core `store/entityTransactionHistory.ts` line
65, `datomic/src/replica/source.ts` line 47, `replica/inlineSource.ts` line 68) or names the attribute (`utils/id.ts`).
The gateway writes no changed-entity row through `tx-data` (its own writers use `d/transact`). The lab's journal
writers that the gates use put one journal in each save: the XQ4 loader (`xq4/gate.clj` `save-input` and
`batch-input`, lines 52 to 85, whose fact rows and retirements carry that journal's ID) and `s5/fuzz.clj` `frame`
(lines 54 to 88). Recorded: of the 49,111 (L1p 23,834 recorded and 14 large ones unrecorded; L1w 25,277) saves of my live runs, **0** have a changed-entity row beyond its
journal's own records.

**4. The fix, as a diff I would accept** (`evidence/DX-RT2R3/rt2r3-1-fix.diff`, against the pin's `journal_rule.clj`;
applied in a review copy of the gateway, `trees/fix1`, never pushed):

```diff
-        (doseq [[_ js] (group-by :entity_id journal-rows)]
+        (doseq [[tx js] (group-by :entity_id journal-rows)]
           (let [entities (map :value_string (filter #(= ":_tx/changed-entity" (:attribute %)) js))
-                own (set (keep #(some-> (get records (:id %)) (get "entityId")) js))]
+                own (set (keep #(some-> (get records (:id %)) (get "entityId")) js))
+                ;; [RT2 review 3, RT2R3-1] the entities this journal's own transaction writes: its new rows (`tx_id`)
+                ;; and the rows it retires (`retract_tx_id`). Each journal is its own transaction at its own position,
+                ;; so a changed-entity row beyond the journal's records must name one of these, not an entity only
+                ;; another journal of the same save changed.
+                mine (into #{} (remove nil?) (concat (keep (fn [r] (when (= tx (:tx_id r)) (:entity_id r))) (vals fresh))
+                                                     (keep (fn [[id r]] (when (= tx (:retract_tx_id r)) (or (:entity_id r) (get (prior id) "entityId"))))
+                                                           retired)))]
             (when-not (= (count entities) (count (set entities)))
               (refuse! "one changed-entity row for each entity in a journal (a row is repeated)"))
             (when-not (every? (set entities) own)
               (refuse! "a changed-entity row for each entity the journal's records name"))
             (when-not (every? written entities)
-              (refuse! "a changed-entity row names an entity this save writes"))))
+              (refuse! "a changed-entity row names an entity this save writes"))
+            (when-not (every? #(or (own %) (mine %)) entities)
+              (refuse! "a changed-entity row names an entity its own transaction writes"))))
```

It leaves every SDK save as it is (each changed-entity row names an entity of the journal's own records, so the new
condition never applies to one) and the XQ4 loader's frames (one journal, whose rows carry its ID). On the review copy with the fix (`trees/fix1`), every
option off, the card, group commit and the account setting:
- my whole file (`a3-fix`): `RT2R3_RESULT {"test":4,"pass":202,"fail":0,"error":0}` in each of the four; against the
  pin, exactly two answers change, both cases of this save, from `200` to `400` "A journal record must describe this
  save's facts: a changed-entity row names an entity its own transaction writes"; every other case answers as on the
  pin;
- the builder's own gate (`rt2/gate.sh OUT trees/fix1`): `DX-RT2_GATE_EXIT 0`, `DX-RT2_RESULT {"test":10,"pass":445,
  "fail":0,"error":0,"cases":111}` in each of three settings and "9 cases, 9 refused clean, wrong []", the same as on
  the pin (`rt2gate-pin`), its at-the-rule SDK shapes (three journals, the XQ4 loader's frame, an SPI retirement)
  still stored;
- the second review's journal cases (`journal-fix`): 912 of 912 in each of three settings, every answer the same as
  on the pin;
- the XQ4 stored-log loader on the fix: `XQ4_EXIT loghash 0`, `XQ4_LOGHASH` `7cd30f5f…` (33,609 datoms), and index on
  `XQ4_EXIT loghash-on 0`, `61c589a1…` (33,632 datoms): both equal to the pin's and the one branch's.
Not run on the fix: the live files (an image of the fixed tree); by the recordings no SDK save meets the new condition,
and the builder's recheck on the fixed head must run them.

**5. The test that fails without it:** `rt2r3/attack3.clj`
`rt2r3-1-a-journal-names-only-what-its-own-transaction-writes` (both forms): the save above must be refused `400`,
and two controls must be stored (the same save without the extra row, the SDK's shape; and a journal naming an entity
that its own transaction writes without a record, the XQ4 loader's and an SPI row's shape). On the pin it fails in both forms (`a3-rt1-pin`: `RT2R3_RESULT {"test":4,"pass":200,"fail":2,"error":0}`, both
failures "expected: (= 400 (:status reply)), actual: (not (= 400 200))"), and both controls are stored.

**Is it an exactness fault?** **Yes.** After the save, the entity history read (`/v2/db/<n>/entity-transactions`,
and the SDK's `entityTransactionHistory`, which reads the same changed-entity rows) lists for M a transaction at a
position where no fact of M was recorded; a reader following it reads M at that position and finds nothing. That is a
wrong answer from a read, produced by a save the rule exists to judge ("a change the feed shows that did not happen"),
so it blocks the merge until fixed and rechecked. It is not a leak: no value is carried.

**The same file on the second pass and on the one branch** (every option off), to tell what the third pass opened:

| Case | Second pass `d2c37a899` | One branch `0a14aa4ca` (no rule) | Third pass (the pin) |
| --- | --- | --- | --- |
| The SDK's two shapes (line 65, line 177) | refused `400` (the fault the merge found) | stored | stored |
| The first journal names the second journal's entity | refused `400` | stored | **stored (RT2R3-1)** |
| A record moved to the second journal | stored | stored | stored (RT2R3-2) |
| A later save writes into an earlier journal entity | stored, the database's history and feed then declined | the same | the same (RT2R3-3) |
| The retract record of a fact born retired across two journals carries the value | refused `400` | **stored, with a plain copy of the sealed value before and after the removal (1 datom), in all 4 sealed runs**: the original fault through the new shape | stored, **0** copies |
| A retirement sent with another account's entity | refused `400` by the rule | refused `400` by the commit ("The gateway could not complete the request") | refused by the commit, the same answer |
| The two refused controls | refused | stored | refused |

`RT2R3_RESULT` on the second pass: 192 passed, 4 failed (its refusals of the SDK's shapes); on the one branch: 168
passed, 28 failed (its stored leaks and controls). Both are the expected answers of those trees.

## 4. The three unit tests

The third pass changed no test: the three files' diffs against `0a14aa4ca` are the second pass's. Each adds what the
SDK writes to a fixture journal. The question is whether each change is still needed under the third pass's rule, and
whether it hides anything. My run (`evidence/DX-RT2R3/units.sh`): the three namespaces (`group-test`,
`journal-page-test`, `selftest`) in one JVM per tree, every option off, from the lab runtime image by its ID, on three
trees: the pin as it is; the pin's gateway with the one branch's own three test files (the hybrid: are the changes
still needed?); and `0a14aa4ca` as it is.

Run as the key gate runs its suites (its image `sha256:21a67288…` by ID, the sources through
`DATOMIC_EXT_CLASSPATH`, `DATOMIC_URI_TEMPLATE='datomic:mem://{db}'`; my first try had no template, and every case that
opens a database failed to reach a transactor, on all three trees alike, so it decides nothing and is kept apart as
`units-try1`):

| Tree | Result (`RT2R3_UNITS`) |
| --- | --- |
| The pin | 34 tests, **54,448 passed, 0 failed, 0 errors** |
| The pin's gateway with the one branch's three test files (hybrid) | 34 tests, 54,430 passed, 0 failed, **1 error**: `speculative-layout-pricing` (`selftest.clj`), "A journal record must describe this save's facts: a change record has only the SDK's keys" |
| `0a14aa4ca` | 34 tests, **54,448 passed, 0 failed, 0 errors** |

**My ruling on each change:**
- **`selftest.clj` (`speculative-layout-pricing`): needed, and fit.** The one branch's fixture record (`{"tripleId",
  "recordedAt", "text"}`: no `op`, a key the SDK does not write) is refused by the rule, which is right. The new record
  is the SDK's, and the escapes the old `text` key carried (quote, comma, brackets) now ride in the fact's own value,
  which the record carries, so the test still prices a layout over escaped JSON. Its added changed-entity row is needed
  too (a journal with a record must name the record's entity).
- **`group_test.clj`: not needed under the third pass, and fit.** With the one branch's fixture (journals with a
  changed-entity row and no records) the namespace passes on the pin's gateway: S1 and S2 store a row with no record.
  The change makes the fixture SDK-shaped (an assert or retract record per row) and rewrites the owner inside the
  records' JSON as well as in the rows, so the records keep naming their rows' entity after the rewrite. It hides
  nothing the rule judges; it does stop this namespace from exercising a journal with no records, a shape the third
  pass stores on purpose and the builder's gate covers at the rule.
- **`journal_page_test.clj`: not needed under the third pass, and fit**, for the same reason (the one branch's fixture
  passes on the pin's gateway); the added assert record is the SDK's.

## 5. Options off, against `0a14aa4ca`

Both sides share the corrected fixture encoder (the row-text fix is in both), so each comparison is direct.

| Check (my run) | Pass mark, printed | Result |
| --- | --- | --- |
| Identities, 14 settings (`rt1/idents14.sh` on `0a14aa4ca`'s and the pin's gateway trees, `s3/compare-idents.py`) | `DX-S3_IDENTS_COMPARE equal` | **72 of 72 equal in each of the 14**, 0 differ, 0 missing, 0 new keys |
| The load fix's key gate, `paired suites lines lr1` against `0a14aa4ca` (`b2-keys/gate.sh`) | exit 0 | **exit 0.** Paired, with and without removals: "native log identical \| replies identical \| key store after a shred pass identical" (SHA-256 `9626b282…`, `7174651b…`, `c4660ab8…`, `ad4dd53c…`, as the builder's). Suites: 93 tests, 236,387 passed, 0 failed, 1 error on both sides (the known feed-test `http-route`), sweep shapes 89 of 89 on both. Lines `{:checks 10, :failed 0}`. lr1: the served start `{:not-bound-at-accept 0, :answers 64, :wrong 0}` in both trials; identities **81 of 81 in each of 12 settings**; `LR1R_COMPARE OK` |
| The load fix's race step against `060ad0fdd` | exit 0 | **exit 0**: with the hook, the loop 1,600 answers `409 ProtectionPolicyMismatch`, 0 wrong, lost-once and lost-always `409`; without it, as designed, lost-once `500 GatewayError` and lost-always escapes |
| The SDK request differential (`era3/sdkdiff.sh`: the one branch's SDK on `0a14aa4ca`'s gateway against the pin's SDK on the pin's gateway, plain and `save-wire`, four protection settings, 152 requests each) | the compare lines | **requests, answers and step outcomes EQUAL** in both modes; on each gateway the two SDKs EQUAL and stable; `datomic.api` calls per request: no difference |
| The second review's generator (`rt1r/gen-run.sh`), every option off and the card, 8 wire forms (compact, compact with the fast encoders, rows, rows with the fast encoders, ordered, fresh texts, import, the protected-write envelope) | `RT1R_GEN_RUN_EXIT 0` and each mode's totals | **exit 0**: in each setting 4,106 saves, 131,018 new rows, 7,642 retirements, **0 refused**, 0 other failures; 21,138 rows read back, **0 differences** |
| The builder's fuzz with nested saves (`rt2/fuzz-run.sh`, `RT2_NESTED=1`), every option off and the card, 7 modes (compact, rows, ordered, each under both clocks; fresh texts) | `RT2_FUZZ_RUN_EXIT 0`, each mode's `firstRefusals` and `otherErrors` | **exit 0**: in each setting 1,973 saves stored, **0 refused** (`firstRefusals` and `otherErrors` empty in every mode); 716 nested saves carrying 1,801 journals, 376 SPI writes and 481 rows born retired inside the save; 56,961 new rows, 2,275 retirements; 12,990 rows read back, **0 differences**. The 1,172 attempts not stored stopped in the SDK before a save was sent: 1,001 staged reads on a sealed scope ("A protected row preview requires a guarded save"), 170 values outside the storage domain, 1 over 4 MiB; and 19 `409` conflicts were retried and then stored. The builder's counts, exactly |

## 6. Verdict, conditions, standing gate, and the merge after the transport check

**Verdict: not fit as pinned; fit once RT2R3-1 is fixed and rechecked** (section "Verdict" above, item by item).
**Conditions:** the RT2R3-1 condition in the rule (the diff in section 3 or an equivalent), my test
`rt2r3-1-a-journal-names-only-what-its-own-transaction-writes` passing on the fixed head (it fails on `d4a6b9b16`), and
the standing gate below run once more on the fixed head, the live files included. Not conditions, and to be scheduled: RT2R3-3 (High on the one branch; refuse a journal
row whose journal has no position row in the save), RT2R3-2 (a record in the journal of its own transaction), RT2R3-N1
(read a retirement's entity from the stored row).

**The standing gate for anything that can refuse a save** (each with its pass mark):
1. **All 18 live files**, not the 13 of the list, plain and `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, on a fresh stack
   of an image built from the head with the raised class-memory caps (transactor 512 MiB, gateway 768 MiB), every
   request recorded at a proxy, with the same run on the one branch. Pass: every file's result equal to the one
   branch's, test by test; the skipped count stated with its reason (`record-time-peer`: no second gateway); 0 answers
   whose message starts "A journal record must describe this save's facts" (`rt2r3/shapes.py` over the recording).
2. **XQ4 G8's stored-log phase**, judged by its printed `XQ4_EXIT loghash 0` and `XQ4_LOGHASH` lines, never by the
   script's exit status (it exits 0 whatever it prints).
3. **The builder's gate** (`rt2/gate.sh`, its pass mark `exit 0` with the nine original cases "refused clean"), **my
   cases** (`rt2r3/run3.sh`, `RT2R3_RESULT` with `"fail":0,"error":0` in alloff, server, group and accounts-on, the
   RT2R3-1 test included), and
   the second review's journal cases (`rt1r/run.sh attack` with `RT1R_ONLY=journal,journal2,journal3,journal4`).
4. **The generator and the fuzz with nested saves** (`rt1r/gen-run.sh`, `rt2/fuzz-run.sh`): 0 refused.
5. **Options off against the one branch**: the key gate's paired run, suites, lines and lr1 (exit 0, the paired
   hashes equal), the race step, identities in 14 settings (`DX-S3_IDENTS_COMPARE equal`), the SDK request
   differential.
6. **The three gateway unit-test namespaces** on the head, and on the head with the one branch's test files (section 4).

**A merge after the transport check (`46eac5955`, ERA7) must recheck.** ERA7's product change is one check in
`main.clj` (a sealed database's save over the plain transport, when the gateway requires the protected transport, is
refused `400 ProtectedWriteRequired` before the path is chosen); its branch starts at `53f131393`, before the row-text merge, so a
plain diff against `0a14aa4ca` shows `row_text.clj` removed; a three-way merge keeps it, a tree copy would not. It does
not touch `storage.clj` or the rule's hook. What to recheck on the merged head:
1. **The order of refusals:** on a gateway that requires the protected transport, a plain save to a sealed database
   is refused by the transport check before the journal rule runs (`tx-data` is reached only after it), so the
   journal cases that save to a sealed database (mine, the second review's, the builder's gate) must run over the
   protected transport, or on a gateway that does not require it, and say which.
2. **The protected-write envelope with the rule:** the generator's envelope mode (`rt1r/gen-run.sh`), 0 refused, and
   my sealed cases sent through the envelope.
3. **Both live-file runs** (all 18, both modes, raised caps), and with `TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY` set against a
   gateway that requires the transport, since that is the only way the SDK's saves meet the new check.
4. **Identities and the paired run** against the merged base, and that `row_text.clj` and its hook are present.

**The recheck of the fixed head** (the builder fixes RT2R3-1, RT2R3-3 and RT2R3-2 in the rule on a head merged with
`756bea034`): my test `rt2r3-1-a-journal-names-only-what-its-own-transaction-writes` (must pass), my case for RT2R3-3
(a later save writing into an earlier journal entity, which must then be refused), my whole file (202 cases) in four
settings, the builder's gate, all 18 live files in both modes **on the fixed head and on `756bea034` itself** (where
`history-grouping` and `layout-differential` are repaired, so the comparison is test by test), **the imports under the
import clock on the fixed head** and the other three writers RT2R3-5 names where they can be run, and the
transport-check items above.

**My second review, in one line.** I took the generator's and the s5 frame's single-transact saves as the definition of
"what the SDK builds" and accepted "53 skipped" in the SDK suite without asking which tests they were: they were the
live files, the only place nested `withTransaction` saves and an SPI write beside a journal are built. In this one the
list of writers came from the source first, I ran all 18 live files myself in both modes on stacks built from the pin,
recorded and classified every save they sent, stated every skipped test with its reason, and pushed every newly
stored shape through the route with a removal.

## 7. What I did not run

- **`record-time-peer.test.ts`**, the one skipped test in every live run of mine: it is skipped unless
  `DATOMIC_READ_URLS` names a second gateway (a reader peer), and each stack of mine has one gateway. Its saves are
  5,000 single `Triples.transact` calls, the shape every other file sends.
- **The HA lab entry** (`ha_shared.clj`): it builds its datoms through `storage/tx-data`, so the rule judges its saves;
  it is a lab entry point and no gate of this branch starts it.
- **A save stating the removal it saw** (`removalSeen`): the SDK sends it only after the replay rule (an option) hands
  it a stamp; with every option off it is never sent.
- **The protected-write envelope through the live files** (the SDK's `TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY` against a
  gateway that requires it): only the generator sends that form here.
- **The product's activation, Publish, settlement and notice flows as flows**: each saves through one
  `Triples.transact` (the lab's `actv-lazy/store.ts` `commit`, line 256), the shape the live files and the generator send.
- **The rest of the merge card's lab producers** with the rule on (the production tape and SCALE1 loader, `prep1`,
  `imp2`, `s6`, `era2` and `era3` gates): their journals are lab-built; I ran K and X only. The second pass's merge
  (`DX-INT12`) stopped before the card's lane C.
- **More than one gateway, group commit under the live files, a real server.**
- **The builder's SDK-on-PostgreSQL stacks under faults with the journal audit** (`rt2/stack.sh`, plain and
  `save-wire`): not run, for time; its numbers stand as the builder's claims.
- **The live files on the fixed tree** (an engine image of `trees/fix1`): the builder's recheck must run them.
- **The base's live runs on `0a14aa4ca` (plain and `save-wire`) and the imports under the import clock:** not done in
  this pass (closed at 10:00 EST); moved to the recheck.
- **XQ4's `world` phases on the base**, so `XQ4_G5`'s printed failure on the pin is not compared with the base.

## 8. Evidence and cleanup

- **In this branch:** `rt2r3/attack3.clj` and `rt2r3/run3.sh` (my cases, the RT2R3-1 test among them),
  `rt2r3/shapes.py` (the save classifier), `rt2r3/rt2r3-1-request-compact.json` and `rt2r3/rt2r3-1-request-rows.json`
  (the exact RT2R3-1 request, toy values), this page.
- **Outside the repository** (private: request bodies, logs), the evidence folder `DX-RT2R3` in the project's evidence
  folder: every run's log and vitest output, the recordings (`requests.jsonl`) and their `shapes.txt`, the step queue
  (`queue.log`), the scripts (`step.sh`, `live.sh`, `units.sh`, `imports.sh`, the chains), my slot files
  (`slots-raised.json`), the engine receipts, the review copy of the gateway with the RT2R3-1 fix (`trees/fix1`) and
  its diff (`rt2r3-1-fix.diff`), the copy of the XQ4 gate that prints a refused reply. Archived as
  `DX-RT2R3-2026-12-01.tar.gz` (SHA-256 `3f7cb7293b96…`, in `DX-RT2R3-2026-12-01.SHA256SUMS`).
- **Heavy slots:** one at a time, each step through `step.sh`, which waits while a merge step waits for a slot or a
  merge scorecard step runs, withdraws from the queue when one starts waiting, and gives the slot back (exit 75) when
  no engine slot is free or two other live stacks are up; after the coordinator's 08:50 rule, my s3 steps waited until
  DX-ERA10R had held `s3` once or 20 minutes had passed (`s3turn.sh`: "20 minutes passed" at 09:16:22 EST).

- **Closed at 10:00 EST:** the base's plain live run stopped during its 13 files and its stack on `s2` brought `down`
  by me (`engine.mjs down --slot s2 --holder DX-RT2R3`: "reservation and slot lock released"; the slot's standard
  volume retained, as the engine keeps it); the imports and the base's save-wire run not started; no heavy token of
  mine held; no container of mine left (checked by name). My two engine images removed by ID: `ff9a5cb883b7…` (the
  pin's) and `4d519795ba61…` (the base's). The scratch copy of the one branch's SDK (`era3-sdk-one`) removed from the
  pin's checkout. Kept for the recheck: my review worktree, the evidence folder and its scripts, the scratch checkouts
  of the pin and of `0a14aa4ca` (clean), the review copy of the fix.
