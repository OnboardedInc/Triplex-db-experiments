# DX-LK2: review of the design "saves without the database-wide lock" (DX-LK1, design D3)

Branch `exp/DX-LK2-lock-design-review`, from `origin/exp/DX-LK1-protected-save-lock` at `be54b1077`. Lab files only; no
product file changed. Written 2026-12-01 from 02:13 EST.

Reviewed: `lk1/PROTECTED-SAVE-LOCK.md`, `lk1/probe.clj` and the result files beside them. Checked against the one
branch `origin/exp/DX-INT1` at `53f131393` (the removal line merged, every option off). File and line references below
are to `53f131393` unless a commit is named. Pending branches read: `exp/DX-ERA7-transport-check` `46eac5955`,
`exp/DX-ERA7-removal-option-fixes` `9aec768ca`, `exp/DX-RT1-row-text-equals-row` `b022fcd96`,
`exp/DX-RT2-journal-text-protected` `d2c37a899`. New runs: `lk2/probe2.clj`, results in `lk2/results-runs.md`; every
time measured on the Mac is diagnostic.

## Verdict

**Build D3 with named changes, and only on databases guarded per account.** The study's main claim holds for the
Datomic data on the PostgreSQL key store: every same-database race between a save and a removal is decided at Datomic's
serial point, on every writer and every save shape, and two windows the study did not run (a stale and a fresh save in
one group; a save sent between a removal's commit and its publication) ended exactly. Three parts of D3 as written must
change before it is built:

1. **D3 must not take effect on the database-wide rule, and its bounded wait (step 3) should be dropped.** There, D3
   turns the general and grouped writers' waits into failures a client sees: every save of every account in flight at a
   removal's commit is refused (run G1: an unrelated account's save, 409), and every save sent during a removal gets 503,
   which the SDK turns into a fenced, failed save. The bounded wait would rebuild the lock's pause of every account as a
   poll. On the per-account rule none of this happens (G1, R8 per account).
2. **Sealed saves on the file key store keep the lock (drop step 4).** Without it, one sealed save sent twice at once
   loses its value: the committed value's key file is replaced by the second send's key and the value reads 503 for
   good (run F1, 1 of 1 forced; with the lock, readable).
3. **A delivery naming its own database keeps its ticket check on the unlocked path.** On the database-wide rule that
   check exists only on the locked branch; no in-transaction check carries a delivery's ticket there. Scoping D3 to the
   per-account rule (change 1) closes this, because per account the ticket rides in the transaction.

Turning the per-account rule on (merged, off) already removes the lock from every ordinary save on every writer, the
grouped writer included (study table, last column). D3 per account then changes only ticketed derived writes, import
replays and same-database deliveries. In version 0.1 as configured today (per-account off, the Publish line not merged)
D3 changes nothing, so it is not urgent; build it with the Publish line's settlement frames, after the transport-check
fix.

## Findings

| # | Severity | What | Where |
| --- | --- | --- | --- |
| 1 | High (design) | D3 step 4 loses a sealed value on the file key store | `envelope.clj` 38-54; run F1 |
| 2 | High (build condition) | A same-database delivery's ticket is checked only on the locked branch on the database-wide rule | `main.clj` 752-765; `privacy.clj` 307; `storage.clj` 319-329 |
| 3 | High (scope) | On the database-wide rule D3 turns waits into failures for every account; step 3 rebuilds the lock as a poll | runs G1, R8; study R6; SDK `DatomicStorageAdapter.ts` 785-808 |
| 4 | Medium | The study's probes test the locked branch without its lock, not D3's routing; no control showed the oracle bites | `lk1/probe.clj` 36-52 |
| 5 | Medium (pre-existing, widened) | A per-account policy addition is fenced by nothing a save carries | `removal_commit.clj` 1610-1615, 1757-1798 |
| 6 | Low | The parallel-prepare group guard does not check the removal sequence; only the "small operation" rule keeps protected saves off it | `group_prepare.clj` 85-88, 100-109, 126-132 |
| 7 | Low | Restore replay can be made to fail by unlocked writes whose cut predates the restore (liveness) | `erase.clj` 194-196, 285-313 |
| 8 | Low (wording) | Two claims overstated: "a path in production use"; "the ticket check moved onto that path" | study §4 D3, §5 |

### 1. High (design): D3 step 4 loses a sealed value on the file key store

**Why it follows from the code.** On the file key store a value's key is a file named by its assertion ID.
`envelope/issue!` (`envelope.clj` 38-54) says "Called inside the scope's writer lock": it checks whether the file exists
(42), and if not writes a new random key to a temporary file and moves it into place with `ATOMIC_MOVE` (50), which
replaces an existing file on Linux and macOS. Two sends of the same save (same operation, same new IDs: a client's resend
while the first is still in the gateway) both find no file, both write a key, and the second move replaces the first.
The first send seals with its own key and commits; the second is refused `OperationDuplicate`; the key on disk is the
second's. With the lock, the second send cannot reach `issue!` until the first has committed, then it is refused before
sealing (`storage.clj` 694).

**Reproduced (run F1, `lk2/probe2.clj` `f1`).** General writer, database-wide, sealed, file authority; the two existence
checks forced to overlap. Lock as today: first 200, second 409 `OperationDuplicate`, the value reads 200. Lock removed:
first 200, second 409 `OperationDuplicate`, the committed value reads **503** (`javax.crypto.AEADBadTagException` in
`decode`). The value is lost, not exposed.

**Smallest change accepted.** Drop step 4: sealed saves on the file key store stay on the locked branch, as today
(`main.clj` 672 already sends them there). Alternatively `issue!` creates the key file only when absent (a hard link from
the temporary file, which fails on an existing target, then read the winner's key). The study's evidence for step 4
(R1 and R2b) cannot see this: neither sends one save twice.

### 2. High (build condition): a same-database delivery's ticket on the database-wide rule

**Why it follows from the code.** D3 step 1 sends every save that does not name another database to the unlocked branch,
deliveries naming their own database included. A delivery's ticket (`erasureSeq` with `erasureSourceDatabase`) is
checked only on the locked branch: `main.clj` 752-765 (`check-source!`, or `privacy/cut` of the source and
`privacy/ensure-seq!`). The check inside every save skips deliveries: `privacy/validate-write!` checks a ticket only
when `erasureSourceDatabase` is absent (`privacy.clj` 307-309). In the transaction, the database-wide fence carries the
request's cut, not the ticket (`storage.clj` 319-329). The one in-transaction carrier of the ticket,
`removal-commit/ticket-intent-ops` (`removal_commit.clj` 409-437, `[:db/cas scope :triplex.scope/removal-seq t t]`), is
added only on the per-account branch (`storage.clj` 320-328). So on the database-wide rule a delivery whose ticket is
older than its cut (a removal published between the derived writer's read and the send) is stored if D3 routes it to
the unlocked branch as that branch stands (`main.clj` 718-732). The design's text says to run "the ticket check" there;
the code it would reuse for that (`ensure-ticket!`) does not cover deliveries.

**Why the study's evidence cannot see it.** Its "lock removed" arm skips the lock inside `privacy/guard` and keeps the
locked branch's checks (`lk1/probe.clj` 36-52), so R5 "naming its own database" (0 of 22) ran the check that D3 would
drop.

**Smallest change accepted.** Scope D3 to databases guarded per account (finding 3), where the ticket is in the
transaction. Wherever D3 runs, one function holds the source check and both branches call it, and the gate has a row: a
delivery naming its own database with a ticket one behind its cut is refused 409 `ErasureFrontierChanged`.

### 3. High (scope): on the database-wide rule D3 turns waits into failures for every account

**What the runs show.** On the database-wide rule the removal sequence is one value for the whole database, so:

- **Every save in flight at a removal's native commit is refused, whatever its account.** Run G1 database-wide: the
  leader save of account c, which had nothing to do with the removal in account a, was refused 409 `CasConflict`
  (2 of 2); per account the same leader committed 200 (2 of 2). With the lock today, the general and grouped writers'
  in-flight saves make the removal wait instead.
- **Every save sent between a removal's intent and its publication is refused 503 `ErasureFrontierUnavailable`.** Run R8
  database-wide, lock removed: 503 in 4 to 9 ms (6 of 6); with the lock the guarded save waited the removal out (1.5 s)
  and got its correct answer. The study's R6 shows the same for another account's plain save (waited and 200 with the
  lock; 503 without).

**What a client sees.** A 503 on a save is an unknown outcome to the SDK: it looks the operation up and fences it
(`DatomicStorageAdapter.ts` 785-808), and during the removal those lookups are refused 503 too (the `operation` and
`fence` routes read the cut, `main.clj` 784-788). The save ends as `DatomicOperationNotApplied` (fenced, the caller's
save failed) or `TransactionOutcomeUnknown` past the deadline. An import frame (`transactResolved`) ends as
`DatomicOperationFenced` (`DatomicClient.ts` 1783-1801, 1923-1938). A 409 `CasConflict` is replayed by the SDK
(`DatomicStorageAdapter.ts` 748-761), so the G1 refusal costs a round trip, not a failure.

**Step 3 does not fix it cheaply.** A bounded poll for the publication holds every save of every account for the length
of every removal, which is the coupling the per-account rule removes, now with a poll of the authority per waiting save.
The database-wide removal's retry loop also has no bound (`erase.clj` 265); its overtakers are the saves in flight at its
intent, which D3 enlarges to every writer.

**Smallest change accepted.** The D3 option takes effect only where the request's cut is per account
(`(:per-account cut)`); on the database-wide rule routing stays as today, and step 3 is not built. This also closes
finding 2.

### 4. Medium: the study's probes test the locked branch without its lock

- **Emulation, not D3.** The "lock removed" arm binds `*bypass*` so `privacy/guard` runs its work without locking
  (`lk1/probe.clj` 36-52). The request still runs the locked branch (`main.clj` 734-781), with checks the unlocked branch
  lacks (finding 2) and without the transport check the unlocked branch lacks until `46eac5955`. The gate for D3 must run
  the built routing.
- **Counts.** "0 violations in 132 race runs" is six forced interleavings, each run once in 22 settings; each run is
  deterministic (promises), not a search.
- **No control.** Nothing showed that the races' check (`exact?`) reports a violation when one exists. Run M1 now does
  for R1: with the save's fence rewritten at submit to the sequence after the removal, the save committed 200 and the
  check reported the removed subject's new value readable. An R2b control (the removal's serial check skipped) was not
  run.
- **Windows not covered by lk1:** the removal between its native commit and its publication (now R8: exact); a group with
  a stale and a fresh member (now G1: exact); two key creations for one assertion ID (now F1: a lost value); restore
  replay, the completion worker and a policy addition with unlocked saves arriving; two gateway processes.
- **Hold points.** The save is held only at `storage/submit!` (after its cut read, checks and sealing) and the removal
  only before its native step (`lk1/probe.clj` 257-287). That covers R1, R2a, R2b; not the cut read itself, not sealing,
  not publication.

**Smallest change accepted.** The standing gate runs against the built option, keeps M1 and adds the R2b control, and
adds the rows in the Q6 list below.

### 5. Medium (pre-existing, widened by D3): a per-account policy addition is fenced by nothing a save carries

**Why it follows from the code.** On a database guarded per account, `protect!` adds attributes with one compare-and-set
of the stored policy (`removal_commit.clj` 1610-1615), under the database lock. No save's fence reads the policy: the
per-account fence guards entity and account counters only (`removal_scope.clj` 111-118), and the per-subject writers'
witness holds the scope flags and the removal sequence, not the policy (`subject_save.clj` 200-203). So a save planned
before an addition and committed after it stores the added attribute's value in clear and unchecked for type, though
the route promises "new values of an added attribute are protected from the addition on" (1741-1742). The addition's
check that the attribute holds only strings (1757-1798, "under the lock only the subjects written after t0 are read
again") is also overtaken by such a save; after that, every save of the attribute in every account is refused 400
`ProtectedTypeUnsupported` (`privacy.clj` 317-319). Per account, plain saves already skip the lock today, so this is
open now; D3 adds ticketed writes, import replays and deliveries. A value stored so is still removable: a removal
selects and masks clear values of added attributes (`erase.clj` 128-130), with no key to delete. Read, not run.

**Smallest change accepted.** The addition also sets a counter every per-account save's fence already checks: a
reserved pseudo-entity (an entity ID the row checks refuse, so no save can write it) whose `:triplex.removal/seq` the addition
moves and whose current value every save adds to its `fence-op` guards. The installed fence function reads any entity
counter as it is (`removal_scope.clj` 98-107), so no stored function changes. Or the owner accepts, in writing, that a
save in flight at an addition may store the added attribute in clear.

### 6. Low: the parallel-prepare group guard does not check the removal sequence

The prepared group path (`TX2_PARALLEL_PREPARE=1`) commits rendered data under `:triplex.group/apply-prepared-v1`,
whose witness flags (`group_prepare.clj` 85-88) lack `:triplex.scope/erasure-seq` and `:triplex.scope/erasure-ledger`,
and it never runs the commit function's fence. Protected saves stay off it only because `draft` requires every
operation to be a "small operation" (126-132), which the fence's `:db/cas` and the per-account fence call are not
(100-109). With the lock, protected saves could not be grouped at all; D3 removes that second barrier. Not reachable
today. **Smallest change:** a gate row asserting no protected save is ever drafted, or an explicit "no cut bound"
condition in `draft` (in a late namespace; this file loads before the stored functions).

### 7. Low: restore replay liveness

`erase/replay-after-restore!` holds the lock and replays each published removal with a head check (`erase.clj` 194-196).
Per account, a write whose cut was read before a data restore can still commit on an entity the lost removals did not
touch (its fence matches), which moves the head under the replay; the replay route then fails and must be sent again.
Today the guarded writes wait for the replay; D3 adds them to the unlocked set (plain saves per account are unlocked
already). Exactness is unaffected. **Smallest change:** a gate row (replay with unlocked writes arriving; the route
answers, or a second call does).

### 8. Low (wording)

- "D3 extends a path that is in production use" (study §5.2): the default path has never run with protection beyond
  the toy; the full scorecard ran with none (study §3.1).
- "The ticket check moved onto that path (two calls the guarded branch already makes)" (§5): for tickets without a
  source it is already on every path, inside the save (`privacy/validate-write!`, `privacy.clj` 307-309); what is
  missing is only the delivery's source check (finding 2).

## Question 1: is the lock what keeps removal exact for saves of the same database?

**Answer: no, with three exceptions** (findings 1, 2, 5). Every read and write a locked save makes, and what orders it
once the lock is gone:

| Step on a locked save's path (`main.clj` 734-781, then `storage/commit!`) | Outside the Datomic transaction? | What orders it without the lock |
| --- | --- | --- |
| `d/db` (742); the authority read, `privacy/cut` (747) or `request-cut` (744) | yes | Each read is consistent alone: head and intent in one statement (`authority_sql.clj` 68-73), publication in one transaction (92-103), the cache never goes back (`privacy.clj` 154, 183, 200). A decision taken on the cut is checked by **the fence** at commit |
| A removal pending at the cut read | yes | Database-wide: the cut read refuses 503 (`privacy.clj` 173). Per account: the published cut is served and the save is **fenced** on its subjects (`removal_scope.clj` 266-281) |
| `verify-data!` (751) | yes | A removal after it moves the database-wide sequence: **the fence**. Per account, `request-cut` checks the same (`removal_scope.clj` 87-96) |
| Ticket checks (`ensure-ticket!`, 766) | yes | Also inside every save (`privacy.clj` 307-309); then **the fence** (database-wide: the cut's sequence; per account: account guards in `fence-op` and `ticket-intent-ops`) |
| Delivery source checks (752-765) | yes | Another database: **only that source's lock** (kept by D3). Same database: per account **`ticket-intent-ops`** in the transaction; database-wide **nothing** but this check (finding 2) |
| `decline-check!` (769): declined commands, removals after the frame | yes, reads Datomic | A removal after the check moves a counter the save's fence reads; the refusal then goes through `after-refusal` (`removal_commit.clj` 1310-1332), which declines it: **the fence, then the rule** |
| `decline!` / `record-declined!` (Datomic writes) | yes, own transaction | Unique identity, one record per command, idempotent: **a database constraint** |
| `validate-write!`, `frame-check!`, the creation rule (`storage.clj` 280-283) | yes | Read the cut: **the fence** |
| Sealing, PostgreSQL key store: a key from the pool, a refill writes a batch (`envelope.clj` 86-111) | yes | **Nothing needed**: each handle is fresh and used once; the shred worker deletes only handles of identities in published removals (`envelope.clj` 203-220), which a removal selected from committed values (R1, R2b). The worker never ran under the lock |
| Sealing, file key store: a key file per assertion ID (`envelope.clj` 38-54) | yes | **Nothing** (finding 1) |
| The commit: general function, per-subject functions, group | no | **The fence** (Q2) |
| The removal's selection against a save committed after it | no | The removal's own serial check: `check-position-v1` (`erase.clj` 12-21, 196) or `commit-v1` per subject, then `hold!` (`removal_commit.clj` 462-505, 524-534) |
| The per-subject replan retry (`storage.clj` 590-608) | no | It rebuilds under the request's original cut: **the fence** |
| Reply and save ledger, journal rows, claims, index entries | no | In the same transaction: **the fence** |
| The answer's removal stamp headers (`main.clj` 711-714) | — | Database-wide the stamp equals the sequence at commit (the fence). Per account it is the published sequence at the cut; a later frame stated from it is judged conservatively (declined if a later removal named the family) |
| Policy addition (per account) | yes | **Nothing** (finding 5) |
| Intent, declaration, publication of a removal; the completion worker (`complete-pending!`, `complete-stale!`) | yes | Removals keep the lock among themselves; saves meet them as above (R8: exact on both rules) |
| Restore replay | yes | Database-wide: the native sequence is behind the cut, so `verify-data!` and the fence refuse. Per account: `request-cut` refuses; liveness only (finding 7) |
| Key shred worker | yes | Never under the lock; publication plus grace |

## Question 2: does every writer and every save shape carry the fence?

**Yes.** `storage/tx-data` adds the fence whenever a cut is bound (`storage.clj` 319-329), and a save to a protected
database always runs with a cut bound (`main.clj` 665-673, 741-748) or, if it was planned before the declaration, is
refused by the commit function. No save shape reaches the transactor without it.

| Writer or shape | Where the fence is checked | Per save or per group |
| --- | --- | --- |
| General writer (every shape it takes) | `commit.clj` 187-190: `TRIPLEX_ERASURE_FRONTIER` unless the ops hold `[:db/cas scope erasure-seq n n]` at the current `n`; per account the sentinel there plus `fence-v1` (`removal_scope.clj` 98-107) and `ticket-intent-ops` | per save |
| Per-subject writer | the plan's flags hold the removal sequence; the installed function refuses when any non-mutable flag changed (`subject_save.clj` 30-31, 108-117) | per save |
| Creation and two-to-four subjects | the same body and flags (`subject_create.clj` 59, 133-135, 185-188; `subject_owners.clj` 44, 115-117, 161-164) | per save |
| Group commit (reference path) | each member is evaluated alone on the database the group will commit on (`group.clj` 135-160); the group commits only at that basis (51); a stale member: database-wide the whole group falls back to one commit each (274-280), per account the member alone is refused (158) | **per save**; run G1: stale refused, fresh committed, on both rules |
| Prepared group (`TX2_PARALLEL_PREPARE`) | not reachable by protected saves (finding 6) | — |
| Command saves (`begin` then `transact`) | `begin` only reads (`storage.clj` 1110-1124); the commit is an ordinary transact | per save |
| Import, activation, notice frames (`writeClass`) | the same transact path | per save |
| Import replays (`erasureReplay`) | the cut's families (`privacy.clj` 310-321), then the fence; per account a removal naming an entity before it exists moves its counter (`removal_scope.clj` 68-76) | per save |
| Derived writes with a ticket | ticket against the cut (`privacy.clj` 307-309), then the fence; per account the account guards and `ticket-intent-ops` | per save |
| Deliveries | another database: the source's lock; same database: finding 2 | per save |
| Both clocks; lean scopes | the fence does not depend on the clock; a protected scope is always lean (`erase.clj` 65) | — |
| Settlement and Publish frames | not on the one branch; the SDK sends them as ticketed writes or deliveries (`DatomicClient.ts` 1645-1656) | — |

## Question 3: the study's evidence, and the runs that were missing

The study's races are able to find a violation in the windows they hold (M1 proves it for R1), but they hold only the
save at submit and the removal before its native step, and they emulate D3 instead of running it (finding 4). The runs I
added, all at `53f131393`, file authority, toy size (results: `lk2/results-runs.md`):

| Run | What it holds | Result |
| --- | --- | --- |
| **G1** a group with a stale and a fresh member | a leader save holds the group writer; A (the removed value, cut before the removal) and B (another account, cut after) queue into one batch | One batch `[A, B]` in all 4 runs. Database-wide: A 409 `CasConflict`, B 200, **the unrelated leader 409**. Per account: A 409 `ErasureReplayDeclined`, B 200, leader 200. Exact in 4 of 4 |
| **R8** commit-to-publication window | the removal held inside `privacy/publish!`, a save of the removed value (framed before) sent then | Exact in 20 of 20 (grouped, general, server; both rules; both seals; lock as today and removed). Database-wide unlocked: 503 in 4 to 17 ms. Per account: 409 `ErasureReplayDeclined` |
| **F1** one sealed save sent twice, file key store | the two key-file checks forced to overlap | Lock removed: **the committed value reads 503** (finding 1). Lock as today: readable |
| **M1** control for R1 | the save's fence rewritten to the post-removal sequence | The check reports the removed subject's new value readable: the oracle bites |

Still missing (not run): an R2b control; restore replay and the completion worker with unlocked writes arriving; a
policy addition racing a save; two gateway processes of the old and new builds on one PostgreSQL authority; the
PostgreSQL authority for the new runs; D3 itself (not built).

## Question 4: what the option changes

**Off.** D3 edits only `main.clj`'s routing (and, if step 3 were kept, a wait that must live in a late namespace), so
with the option off the replies and native log can be byte-identical; to be shown by the paired option-off log and
`s3/idents.clj`. No stored function moves if nothing is added to a file loaded before the commit function.

**On, per account (the scope this review accepts).** Disappear: ticketed derived writes and import replays queueing on
the database lock or on account locks behind each other and behind removals and the administrative routes; same-database
deliveries queueing on the database lock; two authority round trips per such write; a PostgreSQL session held per
waiting write. New refusals: a ticketed write whose accounts a removal declares while it is in the gateway is refused
503 tagged (and the gateway completes the removal) or 409 `ErasureFrontierChanged` at the serial point, where before the
removal waited. The SDK takes a 503 as an unknown outcome and fences it, and a 409 `ErasureFrontierChanged` as final;
the derived writer reads its ticket again. Starvation: the window this adds is the write's own time in the gateway
(milliseconds); the derived writer's own window (ticket read to send) is unprotected by the lock today too, so a storm of
removals in an account refuses that account's derived writes about as often as today. Other accounts are untouched.

**On, database-wide (not accepted).** Finding 3: refusals of unrelated accounts' in-flight saves at every removal commit
(G1), 503 for every save during every removal (R8, R6), which the SDK turns into failed saves. **The study's claim that
D3 must land with the per-account rule holds, and is stronger: D3 should do nothing on the database-wide rule.**

## Question 5: alternatives

- **D1 (skip the lock for saves without a protected value).** Dominated: the default writer already runs saves with
  protected values unlocked; D1 adds a new decision (the new rows' attributes) with its own attacks, for less gain.
- **D2 (narrower locks).** The study is right: with per-account fences it adds nothing.
- **D4 (`pg_advisory_lock_shared` for saves, exclusive for removals).** Exact by construction, nothing new to argue, and
  saves keep waiting for removals instead of failing on the database-wide rule. Its costs: two authority round trips
  and one PostgreSQL session per save, and a session held by every save that arrives during a removal. Sessions come
  from a pool of 8 idle with no cap (`authority_sql.clj` 7, 44-52): at the owner's ten-account load (28 to 352 commits a
  second) a removal of 20 to 1,500 ms holds up to about 500 sessions, past PostgreSQL's default 100 connections. Today's
  locked writers have the same hazard. It also touches `authority_sql.clj` and `privacy.clj`, which load before the
  commit function, so it needs a late hook. Worth it only if the owner wants the general or grouped writer on the
  database-wide rule.
- **Not considered by the study: turn the per-account rule on first.** It already removes the lock from every ordinary
  save on every writer (`main.clj` 665, `(or subject/enabled per-account)`; the study's run D formed groups of up to 15
  with protection), removes the 503 window, and bounds removal tries at 4 (`removal_commit.clj` 881-883). It is the
  larger part of D3's promised gain, with no new code.
- **Not considered: keep the lock exactly where a resource outside the transaction is keyed by assertion ID** (the file
  key store's sealing, finding 1). D3 should keep that one lock.

## Question 6: conditions, tests, gate and full-size runs

**Build D3 if and only if:**
1. It takes effect only on requests whose cut is per account; on the database-wide rule nothing changes; step 3 is not
   built.
2. Sealed saves on the file key store stay locked (or `issue!` stops replacing an existing key file).
3. A delivery naming its own database keeps its source check on the unlocked branch, through one function both
   branches call.
4. It lands after the transport-check fix `46eac5955` (which adds `ProtectedWriteRequired` to the unlocked branch,
   `main.clj` +674-678: without it D3 would move sealed general-writer saves past the transport rule) and is rebased on
   `9aec768ca` (which edits the same two blocks, `main.clj` 718-732 and 768-781 here).
5. The owner decides finding 5 (fence the policy addition, or accept it in writing).

**Tests that must exist before it merges** (one command, one exit code; the standing gate):
- The lk1 lock-count table on the built option: per account, 0 lock acquisitions for every same-database save shape
  (tickets, replays, same-database deliveries included), the source's lock only for a delivery from another database,
  1 database lock (plus account locks) for each removal, declaration, restore replay and administrative route; on the
  database-wide rule the table equals today's.
- lk1 races R1, R2a, R2b, R3, R4, R5 (both forms), R6, R7 against the built routing, not the bypass; R5 from another
  database with its lock removed must fail (the gate bites).
- lk2 G1, R8, F1 (must stay readable), M1 (must report its planted violation), plus an R2b control.
- New rows: a same-database delivery with a ticket one behind its cut (refused); a ticketed write per account while a
  removal of one of its accounts is declared (refused, then served after publication); restore replay with unlocked
  writes arriving; a removal left pending and completed by the worker while unlocked writes arrive; a policy addition
  racing a save (as the owner decides); no protected save drafted on the prepared group path.
- Two gateway processes, old and new builds, on one PostgreSQL authority under the S5 fuzz with removals.
- `s3/idents.clj` and the paired option-off log.
- Run on every head that touches `main.clj`'s routing, `privacy.clj`, `authority_sql.clj`, `envelope.clj`, `erase.clj`,
  `removal_commit.clj`, `removal_scope.clj`, `storage.clj`'s `tx-data` or `group.clj`'s `evaluate`.

**At 1 billion records (the next server session).** D3 is not built, so no run there can show its gain directly. What
the session can show:

| Arm | Shows | Prediction, written before any run | What would show me wrong |
| --- | --- | --- | --- |
| The study's S2 against S1 (per-subject writer, sealed, database-wide) | protection's cost on the default path | as the study: p50 +0.3 to 1.0 ms, p99 at most +5 ms, no lock taken by a tape save | a tape save taking the lock; p50 more than +3 ms |
| S2-acct: S2 with the per-account rule on | the per-account rule's cost, the path D3 builds on | p50 and p99 within 1 ms of S2 | a regression over 3 ms at p50 |
| The study's S4 against S3, and **S4-acct** (grouped writer, sealed, per account) | the lock's cost on the grouped writer, and its removal by the per-account rule alone | S4 capped near 70 to 120 commits a second; S4-acct within 10% of S3's rate with groups forming | S4-acct capped like S4 |
| The study's S5, per account | the queue of ticketed derived writes that D3 would remove | derived-write p99 30 to 80 ms at 20 a second; tape saves unchanged | derived p99 under 15 ms (then D3 is not worth building) |
| **S6: exactness beside the load** (S2-acct, plus one removal a second over tape subjects with protected values, plus a ticketed derived stream naming the removed accounts) | a violation on the unlocked path that D3 widens | after the run and the shred grace: 0 removed values readable; 0 key handles of published removals left in the authority's key table; refusals only for saves and derived writes of the removed subjects and accounts (a few per removal); 0 refusals of other accounts | any removed value readable; any surviving handle; any refusal of an unrelated account per account |

S6 is the run that would show a violation; S4-acct and S5 show the gain. If D3 is built before the session, add S5 with
D3 on (prediction: derived-write p99 within 2 ms of S2's tape saves).

## What the pending branches change

- **Transport check `46eac5955`:** adds `ProtectedWriteRequired` on the unlocked branch before the path is chosen. D3
  must land after it (condition 4); with it the transport rule holds on both branches.
- **Removal option fixes `9aec768ca`:** runs `account-claims/guard!` before `decline-check!` on both branches (the same
  lines D3 edits: rebase only); starts the key shred worker on fleet gateways (`start-fleet-removal-work!`), which does
  not touch the lock (the worker never took it); setting parsing. No change to the review's findings.
- **Row text `b022fcd96` and journal text `d2c37a899`:** checks inside `storage/tx-data`, before
  `privacy/validate-write!`, on every path and under the request's cut; the journal rule reads a retired row from the
  peer's database and answers 409 `CasConflict` when the peer does not see it yet. Nothing in them depends on the lock.

## What held

- The fence is on every writer and shape (Q2), and per save inside a group (G1).
- The removal's own serial checks catch saves committed after its selection (study R2b; code `erase.clj` 12-21, 196;
  `removal_commit.clj` 462-505).
- The PostgreSQL key store needs no lock: fresh handles, shredding by published identity only, a worker that never ran
  under the lock.
- The commit-to-publication window is exact on both rules (R8, 20 of 20).
- The study's R1 oracle can see a violation (M1).
- The code's own note: "a late native write is fenced even if its peer request timed out. Rejected: releasing the
  gateway lock and trusting the delayed transactor outcome" (`storage.clj` 317-318): exactness never rested on the lock
  for these saves.

## What I did not check

- D3 itself: not built; every "lock removed" result is the study's emulation.
- The PostgreSQL authority for my runs (file authority only); two processes; full size.
- Restore replay, the completion worker and a policy addition with unlocked writes: read only.
- The SDK's higher-level handling of `WriteError` with `ErasureFrontierChanged` (whether a derived writer re-reads its
  ticket by itself): not traced past `DatomicStorageAdapter.ts`.
- The interaction of the journal-text rule with unsealed protected values being retired after their removal: not
  looked into (outside the lock question).

## Runs, evidence and cleanup

One ordinary heavy token (label `DX-LK2`), taken by a private launcher only when a slot was free, no `DX-INT` heavy step
was waiting and no `DX-INT` scorecard step ran; `lk2/batch.sh` checked the newest `DX-INT*` queue log for a
`REFUSED-ROOM` tail before each container. Five containers, one at a time, 2026-12-01 02:07:44 to 02:08:28 EST: each
`--rm`, `--network none`, 3 GiB, 2 CPUs, named `tx2-dxlk2-*`, labelled `tx2.holder=DX-LK2`, on the shared runtime image
`sha256:21a67288007d…` by ID with the sources of `53f131393` mounted read-only. No image built; no PostgreSQL container.

How to run again (the lab VM socket and a new absolute directory in place of the placeholders):

```
DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label DX-LK2 -- \
  bash lab/experiments/EXP-DX1/lk2/batch.sh <new dir> 53f131393 <private evidence folder>
```

Evidence: one archive in the private evidence folder, `DX-LK2/DX-LK2-runs-2026-12-01.tar.gz` (SHA-256
`642dea25c76cd721458785a88c6b65548a1b221645827bf4bbd68e3ae512393e`, 69 entries); the unpacked tree removed.

**Cleanup:** 0 containers, networks, volumes or images of mine in the lab VM (checked by label and by name after the
batch); the scratch copy of the gateway sources removed; this branch's worktree kept (`.claude/worktrees/dx-lk2`,
removable with `git worktree remove`). Nothing touched outside this worktree, the private evidence folder and the lab
VM.
