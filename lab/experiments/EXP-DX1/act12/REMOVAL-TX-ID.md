# The SDK reads a removal's transaction (DX-ACT12)

Branch `exp/DX-ACT12-sdk-removal-tx-id`, from the one branch `origin/exp/DX-INT1` at `0a14aa4ca`, merged with it again
at `96ff4eaf9` (commit `400d7c905`) before the final gates. Found by DX-ACT11 (the Publish after a removal failed),
filed as a fault of its own. Every time on this page is from `date` on the Mac; Mac times are diagnostic only.

## 1. The fault

- **What fails.** With removal on request in use and every option off, an SDK read that meets a removal's transaction
  fails with "Schema validation failed" (`ReadError: Datomic read failed`).
- **Why.** A removal is a transaction of the journal, written by the gateway in its own form (`erase.clj`
  `make-entry` and `journal-rows`):
  - its ID is `_tx/erase-<UUID>`;
  - its journal entity holds rows `<txId>/row/<n>`: position, instant, actor `privacy-erasure`, command ID, each
    changed entity, and one `erase` change per removed value (with its `erasureSeq`).
  The SDK brands every transaction ID it reads (`unsafe.transactionId`, `TransactionId`), and the brand's pattern was
  `/^_tx\/[0-9A-Z]{26}$/` (a client transaction's ULID form). The removal's ID does not match, so the brand throws.
- **Where it bit: every route that reads the removal's own transaction or its journal rows, not a reach of a
  subject.** `reach(S1)` over a subject with a removed row answered on `0a14aa4ca` too (its rows read as erased
  markers). On `0a14aa4ca` ten SDK read routes failed with "Schema validation failed", by name (`act12/runs3`, both
  rules):
  1. `history` of the removal's journal entity;
  2. `transaction` of the removal;
  3. `transactionByCommand` of the removal's command;
  4. `transactions` after 0;
  5. `transactions` across the removal;
  6. `transactionsForEntity(S1)` ("Corrupt entity transaction journal index");
  7. `transactionsForEntity(D1)` (the same);
  8. `entityPage({entityType: "_Transaction"})`;
  9. the replica source's `feed` after 0;
  10. the inline replica source's `feed` after 0.
- **Why the Publish failed.** The reach decoder (`packages/datomic/src/reach.ts` `decodeEntity`, line 76) decodes every
  journal page: `DatomicStorageAdapter` `getTransactionsAfter` (the store's transaction feed, line 1285) and both
  replica sources' feeds read through it. A W0 Publish reads that feed, so the next Publish after a removal failed.
- **The rest of the SDK already expected removals.** Core reads an `erase` change in a transaction record
  (`transactionMetadata.ts` `decodeChange`), the portable feed validates `erase` changes (`feed/index.ts`), the replica
  sources accept `erase` changes and erased values, and every reader decodes a removed value's row as the erased marker
  (`decodeReadValueColumns`). Only the brand refused the removal's ID.

## 2. The decision: one brand, two forms

- **The change.** `TransactionId` (`packages/core/src/Branded.ts`) accepts `_tx/<ULID>` (a client's transaction) and
  `_tx/erase-<UUID>` (a removal, lowercase hex as the gateway's `UUID/randomUUID` writes it). Anything else is refused
  as before, including near misses (upper-case UUID, a row ID under the removal, `_tx/erase-<ULID>`).
  `isRemovalTransactionId(id)` tells the two apart.
- **Why not a separate brand and a union.** Every read field that carries a transaction ID means the same thing, the
  transaction of the journal that wrote this row or record: `Triple.txId`, `Triple.retractTxId`,
  `TransactionRecord.txId`, a change's `assertionTxId`/`retractionTxId`, `CommandAlreadyCommittedError.transactionId`,
  the feed's `txIds`. Core's model already has removals inside it (a `TransactionRecord` whose changes are `erase`). A
  union would make every caller handle two types for that one meaning, while the code paths that need to know which
  kind it is already read the record's changes (`op: "erase"`) or its actor.
- **What the SDK writes is unchanged.** It makes only the 26-character form (`generateTransactionId`'s ULIDs, and the
  ordered save identities of `orderedSaveIdentity.ts`, `_tx/<token>00` and `_tx/<token>W00`). Nothing in the SDK makes
  or sends a removal's ID as a save's transaction.

## 3. Every decoder and schema that reads a field the removal routes write in their own form

**What the removal routes write in their own form** (the gateway, `erase.clj`, `privacy.clj`, `feed.clj`):
- the removal's transaction: ID `_tx/erase-<UUID>`; journal rows with IDs `<txId>/row/<n>`, entity `_Transaction`,
  schema version 0, `created_by` null, valid from 0, `:_tx/actor` `privacy-erasure`, one `erase` change per removed
  value (`erasureSeq` a number in the journal row, a canonical string in the native log's feed entry);
- a removed value's row, on every read: `value_type` `erased` and the marker `{type, valueType, erasedAt,
  erasureTxId}` in `value_json`, its own assertion's `id` and `tx_id` unchanged (`privacy.clj` `masked`);
- the frontier's `erased` map (the same markers), and the removal's receipt (`t` a string, `position`, `seq`,
  `erasedAt`, `txId`, `identities`).

**The sweep** (`git grep` of every `unsafe.transactionId`, `TransactionId`, `TripleId` brand, row and feed validator in
`packages/core`, `packages/datomic`, `packages/host`, `packages/cli`; each read route then run live, section 4):

| # | Where | What it checks | Meets the removal's form when | Before | After |
| --- | --- | --- | --- | --- | --- |
| 1 | core `Branded.ts` `TransactionId` | pattern | any read below | refused `_tx/erase-<UUID>` | accepted (the fix) |
| 2 | datomic `reach.ts` `decodeEntity` (line 76) | `tx_id` branded | every journal page; a reach that reaches a removal's journal entity | refused | accepted |
| 3 | datomic `DatomicStorageAdapter` `getTransactionsAfter` (line 1285), and the journal paging under it | through #2 | the store's transaction feed across a removal | refused | accepted |
| 4 | datomic `replica/source.ts` feed | through #2; `:_tx/change` op in assert, retract, erase; changed entities are refs | a replica following the journal across a removal | refused | accepted |
| 5 | datomic `replica/inlineSource.ts` feed | through #2; inline replacement rows | the same, inline source | refused | accepted |
| 6 | datomic `replica/decodeRows.ts` (line 45) | `publicMetadata.txId` branded | a replica row of a removal's journal entity | refused | accepted |
| 7 | core `TriplesLive` row decoder (lines 100-102) | `tx_id`, `retract_tx_id` branded | `history`, `entity`, `match` of a removal's journal entity; the transaction scan fallback | refused | accepted |
| 8 | core `TriplesLive` `transactionByCommand` (lines 735, 742) | the command's transaction ID branded | the removal's command ID | refused | accepted: the removal's record |
| 9 | core `TriplesLive` `transactions` (line 776) | the page's IDs branded | the feed across a removal | refused | accepted |
| 10 | core `transactionMetadata.ts` `transactionRecordsFromTriples` (line 160) | the entity ID as a transaction ID | `entityPage({entityType: "_Transaction"})`, `transactionsForEntity` | refused ("Corrupt entity transaction journal index") | accepted |
| 11 | core `transactionMetadata.ts` `decodeChange` | `erase` with a whole `erasureSeq` of at least 1, no `value`; triple and entity IDs | every removal record | accepted | accepted |
| 12 | core `TriplesLive` `transact` (lines 275, 293) | a save's own transaction ID (the SDK's), and the command's original transaction ID | a save whose command ID a removal already claimed (the claim is shared) | refused: a schema error instead of the typed answer | accepted: `CommandAlreadyCommittedError` naming the removal's transaction (read in the code, not run) |
| 13 | core `Triple.ts` (`txId`, `retractTxId`), `derivation/Materialization.ts`, `errors/index.ts`, `snapshots/SnapshotServiceLive.ts` (lines 82, 98) | `TransactionId` | a triple or record of a removal | refused | accepted (the triple and record types through the routes above; the snapshot service read, not run: no snapshot capability in these runtimes) |
| 14 | core `Value.ts` `decodeReadValueColumns` | the erased marker: four keys, `erasedAt` a whole number, `erasureTxId` a nonempty string (not branded) | every read of a removed value's row | accepted | accepted |
| 15 | core `feed/index.ts` `validateFeedEntry`, datomic `DatomicClient.log` | feed IDs nonempty; `erase` changes carry a canonical `erasureSeq` string | the native log across a removal | accepted | accepted |
| 16 | datomic `DatomicClient.erasureFrontier` | `erased` is an object | every frontier read | accepted | accepted |
| 17 | datomic `rowText.ts` `decodeRowTextColumns` | a journal position row's payload is null; entity type, schema version | a removal's position row (the gateway writes it null) | accepted | accepted |
| 18 | host `Protocol.ts` `Transaction { transactionId }` | `TransactionId` | a host client asking for a removal's transaction | refused | accepted (read, not run) |
| 19 | host `Protocol.ts` `Get { tripleId }`, core `TripleId` | 26-character pattern | asking for one of a removal's journal rows by its ID (`<txId>/row/<n>`) | refused | refused, unchanged: these rows are read through the transaction routes, which return them |
| 20 | cli `program.ts` `transaction-id` argument | `TransactionId` | `triplex ... <removal ID>` | refused | accepted (read, not run) |
| 21 | core `KvTriplesLive` (lines 183, 186, 468, 825) | `TransactionId` | never: the KV store has no removal on request | not met | not met |

**What each caller does with a removal's row or transaction** (unchanged by this branch, read in the code):
- **A removed value's row** reads as the erased marker on every route (#14). The replica sources and `Replica` replace
  a row the frontier lists as erased by its marker (`Replica.ts` 104-116).
- **A removal's transaction** is a `TransactionRecord` with actor `privacy-erasure` and one `erase` change per removed
  value (no `value`): the store's feed (`transactions`), `transaction`, `transactionByCommand` and
  `transactionsForEntity` return it in position order like any other; the replica sources take its changed entities
  and read them again at its position (the read answers the erased marker).
- **The native log** carries it as a commit whose changes are `erase` with their `erasureSeq` (#15).
- **Nothing in the SDK writes either form.**

## 4. Reproduction and results

**Unit tests** (no gateway), each failing on `0a14aa4ca` and passing on this branch (`act12/runs3`, 05:50 EST, and
again in `act12/runs4`, 06:12 EST, and `act12/runs5` at `96ff4eaf9` and `400d7c905`, 06:20 EST, the same counts):
- `packages/core/test/Branded.test.ts`: the two forms, their near misses, `isRemovalTransactionId`. Base: 2 of 6 fail
  (the two new cases); this branch: 6 of 6.
- `packages/datomic/test/removal-transaction.test.ts`: the removal's journal entry built as `erase.clj`
  `journal-rows` encodes it, read through the journal decoder, the adapter's transaction feed (a local gateway
  answering `/transactions` with a client transaction and the removal), the replica source's feed and the replica row
  decoder; and an erased value's row through the reach decoder. Base: 4 of 5 fail, "Schema validation failed" (the
  erased row's case passes on both: it is the regression check); this branch: 5 of 5.

**Live** (`act12/routes.ts`, run by `act12/run.sh`: the checkout's gateway on an in-memory Datomic, file removal
authority, every `TX2_` variable empty on the client; RULE `wide`, or `account` with `TX2_REMOVAL_PER_ACCOUNT=1` on the
gateway and the database moved to it). One lean database (removal on request needs the lean layout: a legacy
database refuses the protection declaration, 409 `ProtectedScopeNeedsMigration`), `:person/note` protected (plain).
Saves: S1 (`acct/a1/s1`: a name, a note, a ref to D1, which holds a note), S2 (`acct/a2/s2`); both notes removed; S1's
name saved again after the removal. Then 35 reads. **Pass mark: the exit status, and the printed line it carries**:
`ACT12_VERDICT PASS` exactly when every route answers (Datalog apart, below) and no answer holds a removed value in
clear, and the driver exits 0 exactly then (from `425f7ffec`; before it the driver exited 0 whatever it printed).

Results (`act12/runs5`, 06:20 EST, after the merge, the driver at `400d7c905` on both heads; `act12/runs4` at 06:12,
`0a14aa4ca` against `425f7ffec`, and `act12/runs3` at 05:50 gave the same lines):

| Head | Rule | `ACT12_ROUTES` | Failed routes | `ACT12_VERDICT` | Exit |
| --- | --- | --- | --- | --- | --- |
| `96ff4eaf9` | wide | 22/35 answered, 3 unsupported, clear=0 | the 10 of section 1, each "Schema validation failed" | FAIL | 1 |
| `96ff4eaf9` | account | 22/35 answered, 3 unsupported, clear=0 | the same 10 | FAIL | 1 |
| `400d7c905` | wide | 32/35 answered, 3 unsupported, clear=0 | none | PASS | 0 |
| `400d7c905` | account | 32/35 answered, 3 unsupported, clear=0 | none | PASS | 0 |

- **The 3 unsupported, by name: `queryAll(note)`, `query(note)` and `queryAll(note)` at a basis before the removal.**
  The lean layout serves no Datalog. The gateway refuses with a typed answer, 409 `LayoutUnsupported`
  (`packages/datomic/gateway/src/triplex/gateway/lean.clj` line 20, `unsupported!`: "Lean layout does not support
  q"), and the SDK returns it as the typed `ReadError` ("Datomic Datalog failed", `DatomicQueryExecutor.ts` line 206).
  The same answer comes on `0a14aa4ca` and on this branch, and without any removal: the driver asks the same query
  after the two saves and before the removal, and prints it (`datalog-before-any-removal`: "ReadError: Datomic Datalog
  failed <- Error: Lean layout does not support q", on both heads). Not a removal matter.
- **No removed value in clear** in any answer, on any head (the removed rows read as their erased markers).
- **The routes that answered on both heads** (22): `get` of the removed row and of another row, `entity` (now and
  before the removal), `entities`, `reach` (now and before), `match` by attribute and by entity, `history` of S1 and D1,
  `transaction` and `transactionByCommand` of a client save, `entityPage(Person)`, `currentPosition`,
  `dependencyState`, the client's `rows`, `erasureFrontier`, native `log` and the removal's `operation`, both replica
  sources' `page`.

**The W0 Publish after a removal** (`ACT12_PUBLISH`, reported, not judged): on `0a14aa4ca` it failed on the SDK's read
("Schema validation failed"); on this branch it passes the SDK and stops at the Publish line's own walk
(`account.ts` `suffix`: "Unclassified native writer left the joined source open"), which has no class for a removal's
transaction. That walk is the Publish line's; DX-ACT11 (on this branch) accepts a removal's own transaction there.

## 5. Gates

The one branch moved from `0a14aa4ca` to `96ff4eaf9` (the transport check: five lines in the gateway's `main.clj`, and
the fixed `era3/` gate scripts). This branch merged it at `400d7c905` before its final gates, so the gates' base is
`96ff4eaf9` and the code under test is `400d7c905`. The first round, against `0a14aa4ca` at `425f7ffec`, gave the
same lines in every gate below that it ran. Every option off, no protection declared, no removal, unless the row says
otherwise. Evidence in the agent's folder `agents/DX-ACT8/act12/` (outside the repository).

| Gate | What ran | Pass mark | `96ff4eaf9` | `400d7c905` |
| --- | --- | --- | --- | --- |
| The SDK suite, core | `vitest --run` in `packages/core` | exit 0 | exit 0, "Tests 863 passed (863)" | exit 0, "Tests 865 passed (865)": the two new `Branded` cases |
| The SDK suite, datomic | `vitest run` in `packages/datomic` | exit 0 | exit 0, "Test Files 79 passed \| 17 skipped (96)", "Tests 509 passed \| 53 skipped (562)" | exit 0, "Test Files 80 passed \| 17 skipped (97)", "Tests 514 passed \| 53 skipped (567)": the new file's 5 tests |
| The type check | `tsc --noEmit` in core (and its runtime and entity test configs), datomic, cli, host | exit 0 | core exit 2, 6 errors (section 6.1); datomic, cli, host exit 0, 0 errors | the same: core the same 6 errors at the same lines; datomic, cli, host 0 |
| The request differential | `sdkdiff1.sh` (below), `96ff4eaf9`'s SDK against `400d7c905`'s | `sdkdiff1_cmp.py` exit 0, the ten lines below `EQUAL` | the "one" side | exit 0; the ten lines `EQUAL`; calls per request `{}` |
| The 13 live files, plain | `DATOMIC_INTEGRATION=1`, a fresh datomic stack of this branch's image, raised class-memory caps (below) | exit 0 | not rerun: the one branch's own run at `6ded666de` gave "Tests 53 passed (53)" (`evidence/DX-INT13/gates/d-e2e-plain-t1/vitest.out:6`), and the request differential covers the base | exit 0: "Test Files 13 passed (13)", "Tests 53 passed (53)", none skipped |
| The 13 live files, save-wire | the same with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` | exit 0 | the same (`d-e2e-wire-t1/vitest.out:6`) | exit 0: "Test Files 13 passed (13)", "Tests 53 passed (53)", none skipped |
| With a removal: the SDK's read routes | `act12/routes.ts`, both rules (section 4) | exit 0, and `ACT12_VERDICT PASS` printed | exit 1, `ACT12_VERDICT FAIL` (22/35), both rules | exit 0, `ACT12_VERDICT PASS` (32/35 and the 3 Datalog refusals), both rules |
| The new unit tests | `Branded.test.ts`, `removal-transaction.test.ts` | exit 0 | exit 1: "Tests 2 failed \| 4 passed (6)", "Tests 4 failed \| 1 passed (5)" | exit 0: "Tests 6 passed (6)", "Tests 5 passed (5)" |

**The live files' run** (08:14 to 08:22 EST; the script `live13.sh` and its outputs `live13-*.out` are in the
evidence folder `agents/DX-ACT8/act12/`, outside the repository):
- **The stack.** Slot s3, the coordinator's turn. The image `sha256:2eebe88f48f0…` (`tx2-dxact8-jre21:9b4e104bc96d54e0`)
  was built by `engine.mjs build` from `400d7c905` and started by its receipt. Both modes ran on a fresh stack (`up
  --fresh` on the slot this step acquired), and the step took the stack down at the end.
- **The raised class-memory caps.** `TX2_SLOTS_FILE` was the test hygiene branch's `lab/config/slots.json`
  (`14def2828`), with s3 given the same caps as its dev slot: transactor `-XX:MaxMetaspaceSize=512m`, gateway `768m`,
  5 GiB.
- **The files.** `journal-fast`, `adapter`, `commit-fast`, `head-version`, `clock-order`, `read-pins`,
  `position-regularity`, `strict-order`, `w0-page`, `layout-unsupported`, `route-equivalence`, `cache-budget`,
  `predecessor`.
- **The results.** No file failed and none skipped, plain and save-wire. Plain took 243.8 s, save-wire 227.8 s.

**The skipped datomic files.** 17 files skip without `DATOMIC_INTEGRATION=1` and a live gateway, the same 17 on both
heads. 13 are the live files run above. The 18 files that read `DATOMIC_INTEGRATION` are those 13 and
`concurrent-commits`, `history-grouping`, `layout-differential`, `reach` and `record-time-peer`; they are not in the
13-file list, which holds the files that run to a verdict on this Mac's stack.

**The ways the SDK builds a save** (the rule for anything that can refuse a save): one route, `POST
/v1/db/<db>/transact` (`DatomicClient.ts` line 1690), with three body forms: the row texts with their IDs (plain); the
ordered compact form under `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` (line 1615); the fresh-texts form under
`fresh-texts` (line 1628, an option, off in every run here). After a lost answer the SDK asks `POST /v1/db/<db>/fence`
(line 1917) and replays. This branch changes none of them: it changes what a read accepts, and the request
differential shows every request the SDK sends unchanged, plain and save-wire.

**The request differential (`sdkdiff1.sh`; `96ff4eaf9` against `400d7c905` at 06:16 to 06:17 EST, and `0a14aa4ca`
against `425f7ffec` at 06:08 to 06:11 EST, the same lines).** This branch changes the SDK side only (core's
`Branded.ts`); the gateway source, the datomic SDK source and `era3/` are the same at both heads (the script checks
it), so one gateway container (3 GiB cap) serves both SDKs. `sdkdiff1.sh` and `sdkdiff1_cmp.py` are in the evidence
folder. `era3/sdkdiff.ts`, unchanged, runs its fixed workload
(four databases: protected unsealed, sealed, `sealed` left out, unprotected; saves, reads, a conflict and its replay,
a lost answer, a 503 answered by the proxy, a derived write, a removal, reads after it, saves after it) with the
base's SDK and core, this branch's, and the base's again, plain and save-wire. `sdkdiff1_cmp.py` is
`era3/sdkdiff_cmp.py` cut to one gateway (its header lists the three changes). Printed, all ten:

```
gw-one.plain stability one/one requests: EQUAL (152 requests)
gw-one.plain differential one/head requests: EQUAL (152 requests)
gw-one.plain stability one/one answers: EQUAL (152 requests)
gw-one.plain differential one/head answers: EQUAL (152 requests)
gw-one.plain step outcomes one/head: EQUAL
gw-one.save-wire stability one/one requests: EQUAL (152 requests)
gw-one.save-wire differential one/head requests: EQUAL (152 requests)
gw-one.save-wire stability one/one answers: EQUAL (152 requests)
gw-one.save-wire differential one/head answers: EQUAL (152 requests)
gw-one.save-wire step outcomes one/head: EQUAL
plain: 148 requests with the base's SDK, 148 with the head's
   datomic.api calls that differ in total (base, head): {}
save-wire: 148 requests with the base's SDK, 148 with the head's
   datomic.api calls that differ in total (base, head): {}
```

("one" is the base's SDK. 152 requests leave the client and 148 reach the gateway: in each of the four databases the
proxy answers the 503 step itself.) The workload's own removal and its reads after it (`A reads a1 after (entity)`, `(Reach)`) answer
on both heads: they read a subject, not the removal's transaction, as in section 1.

**With protection declared, the answers that change.** On a database with protection declared and a removal made,
exactly the ten routes of section 1 change, from "Schema validation failed" to an answer (the removal's transaction
record, or a feed or page holding it), and the next W0 Publish then gets past the SDK (section 4). With protection
declared and no removal yet, nothing changes: no removal's transaction exists to read. Without protection, nothing
changes: a removal is refused (`EraseNotProtected`, 400, the differential's `none` database).

## 6. Findings for others

### 6.1 The core type check fails on the one branch already

`tsc --noEmit` in `packages/core` exits 2 with the same six errors on `0a14aa4ca` and on this branch, so the type check
cannot show a new error in core until they are repaired. For the test repairs:

| # | Where | Error | What it says |
| --- | --- | --- | --- |
| 1 | `src/derivation/Derivation.ts` (220,46) | TS2345 | `tripleValueConstant(triple.value)`: a triple's value may be the erased marker (`type: "erased"`), and the parameter's union has no such member |
| 2 | `src/derivation/Overlay.ts` (93,3) | TS2322 | `inputFrom`: the erased marker is not a `TripleInput` value |
| 3 | `src/entity/EntityCodec.ts` (208,66) | TS2345 | `decodeStoredValue(..., fact.value)`: the erased marker is not a stored value |
| 4 | `src/snapshots/canonical.ts` (112,43) | TS2345 | `tripleValueToSnapshotValue(triple.value)`: the erased marker is not a snapshot value |
| 5 | `src/store/writeEventUtils.ts` (141,13) | TS2322 | a record's change `op` may be `erase`, and `TripleChange.operation` is `assert` or `retract` only |
| 6 | `src/Pagination.ts` (183,3) | TS2322 | the cursor envelope's `basis.recordedAt` is `number \| undefined` where `PageBasis` (with `exactOptionalPropertyTypes`) wants it absent or a number |

Five of the six are the removal's own types: the read model holds the erased marker and the `erase` change, and four
consumers of a triple's value and one consumer of a record's changes are typed without them. What those five do at run
time when a removed value or an `erase` change reaches them was not run here (no derivation, overlay, entity codec,
snapshot or write-event path is in this branch's routes); it is a question for the derived copies line and the test
repairs.

### 6.2 The engine lets a second holder replace the shared dev stack (a lab fault, and what it did on 2026-12-01)

- **The cause.** `lab/bin/engine.mjs` (`0a14aa4ca`), `acquireSlot`, line 711: when the slot's lock directory exists, it
  reads the owner and refuses only if `owner.holder !== holder && info.mode !== 'resident'` (line 720). The datomic
  `dev` slot is `"mode": "resident"` (`lab/config/slots.json`), so `up --slot dev` by a second holder is not refused.
  `up` (line 739) then reserves the pool and, with `--fresh` (line 779), runs `docker rm -f` on the running container
  (line 780) and removes its volume (line 781) before starting the caller's own.
- **What it did.** This agent's live-files step ran `up --lane datomic --slot dev --holder DX-ACT8 --fresh` at 05:57:04
  EST while DX-ERA10R held dev (since 05:51:22) and ran its live suite on it; the step's save-wire `up` began about
  06:01:07. Both are in `lab/locks/events.jsonl` as `reserved` with no `slot-acquired`. The removal reviewer's results
  from 05:51 to about 06:02 are void and were rerun. This agent's step failed ("not ready after 240s") and produced no
  results.
- **The rule since** (`_OPUS-AGENT-RULES.md`, "The shared dev slot and `--fresh`"): read `lab/locks/datomic-<slot>`
  immediately before `up`; never `--fresh` on a slot not acquired in the same step. This agent's `live13.sh` checks
  that the lock directory is absent immediately before its first `up`, and runs `--fresh` only while the owner file
  names DX-ACT8.
- **The repair the lab tool needs.** `acquireSlot` should refuse `--fresh` (and any `up` that would replace a running
  container) when the resident slot's owner is another holder.
