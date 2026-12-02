# Recorded notices after a removal on request (DX-ACT11)

Branch `exp/DX-ACT11-notices-after-removal`. Its base is `7b593a01c`: `exp/DX-ACT12-sdk-removal-tx-id` at `690cdda1b`
(the SDK reads a removal's transaction) merged with the one branch `origin/exp/DX-INT1` at `756bea034` (the test
repairs), so this branch contains `756bea034`. Every option and switch off. The fault:
section 9 of the sixth review (`lab/experiments/EXP-DX1/era9/REVIEW-6.md` on `exp/DX-ERA5-derived-copies-review-6` at
`64d656ad4`), filed High. Every time on this page is from `date` on the Mac; Mac times are diagnostic only.

## 0. What this branch does, and what it does not close

**Part (a), the per-account removal rule.** A removal in one account no longer stops another account's recorded notices,
deliveries or settlement: the four checks read the frontier for the account and compare in the narrow form (section 2).

**Part (b), the way on.** When a removal reaches an account (any removal under the database-wide rule), its notice
stream restarts from a snapshot evaluated after the removal instead of stopping for good, and a release published before
the removal is settled, closed as superseded, or refused with a typed answer (section 3).

**What it does not close:**
1. **Earlier packets and ledgers stay stored.** With plain protection and every option off, a packet or ledger
   written before the removal can hold the removed value in clear in the database. This branch never reads them again,
   but they are stored. Closing that is the derived copies option's job (`TX2_DERIVED_SEAL`), not this fix's.
   - The dump check proves the other half: no datom written AFTER the removal holds the removed value (section 5).
2. **Accounts with the `archive` setting get a typed refusal, `NoticeRestartUnbuilt`,** and their stop remains, typed
   and visible. Which accounts: every account whose settings were ever turned on. A settings transition stores
   `ledger: "parts", archive: true` whatever it turns on (`account-settings.ts`); it runs in a process with
   `TX2_ACCOUNT_KEYS=1`, `TX2_SETTLE_FRAME_GUARDS=1` or `TX2_LEDGER_CAP_AT_PUBLISH=1` (held accounts). With every option
   off no account has it. (The refusal is read in the code, `recorded.ts` `turn`; no run here sets the setting.)
3. **A steady stream of removals starves an account's notices, and this fix does not bound it.**
   - **The mechanism.** Each removal that reaches an account restarts its snapshot; under the database-wide rule that
     is every removal, for every account.
   - **The limit.** While such removals come more often than once per snapshot, the account records and delivers no
     new notice. Nothing is lost: the next snapshot after they slow carries every item in force.
   - **The run.** 100 subjects, snapshot 1,110 ms, 22 removals 288 to 360 ms apart: 23 restarts begun, 0 snapshots
     completed while the removals came. When they stopped, the stream completed.
   - **The number, as a rate.** A restarted stream makes no progress while removals that reach the account come
     faster than one per snapshot time. The snapshot takes 11 to 14 ms per census subject on the Mac (diagnostic):
     - 100 subjects (1.1 to 1.4 s): more than about 0.7 to 0.9 removals a second;
     - 1,000,000 subjects (3.1 to 3.9 hours): more than one removal per 3.1 to 3.9 hours, which is 0.00007 to 0.00009
       removals a second (section 3.6).
   - **When the storm ends**, the next turn restarts once more, under the last removal's sequence, and completes the
     snapshot; the stream then records on. In the run: the call that began 17 ms after the last removal restarted at
     sequence 23 and completed the snapshot in 1,052 ms; the next call returned `completed` in 14 ms.
4. **A delivery to a recipient in another database can be refused once** by a removal that lands in its flight (the
   gateway checks a cross-database delivery against the source's whole sequence); the next delivery goes on.
5. **A W0 account whose roster subject had a value its rules read removed stays stopped.** With every option off W0
   evaluates a removed value only on `ssn` (an erased marker on any other field is `W0.E_VALUE`), and an account's
   install refuses `ssn` input ("Protected input requires a retention ruling"). So the restarted stream's snapshot
   cannot evaluate that subject, and the account's recorder refuses at it on every turn (section 5,
   `ACT11_W0_ROSTER_REMOVAL`). A removal outside the roster, or of a value no rule reads, goes on (section 5). Closing
   it needs a ruling on how W0 evaluates a removed value; the derived copies line's W0 ruling is where it is decided.

## 1. The starting point

- **A database with sealed protection cannot use the Publish line at all with every option off.** The gateway answers
  409 `ProtectedPreviewUnavailable` to every in-transaction preview on it (`storage.clj` `read-rows` and `read-db`), and
  installing an account's census needs a preview. This branch does not change that.
- **A database with plain protection runs the line until the first removal on request.** One removal of any value in
  any account moves the database's removal sequence. From then on every account's writers refuse with
  `ErasureFrontierChanged`, for good:
  - reading its recorded packets (`recorded.ts` 410), and so delivering them;
  - a recipient taking a packet (`receiver.ts` 20-23);
  - settling a release published before the removal (`account.ts` 946, the release record; `archive.ts` 306);
  - recording notices (`recorded.ts` 198-199).
- It fails closed and loses nothing. Under `TX2_REMOVAL_PER_ACCOUNT=1` it is the same: the checks compare with the
  database's whole sequence.
- **Two more stops on the way, found here.**
  - The SDK refused every read that met a removal's transaction ("Schema validation failed"). Fixed on its own branch,
    DX-ACT12 (`act12/REMOVAL-TX-ID.md`), which this branch is based on.
  - Past that, a W0 account's Publish after a removal stopped at the account's own walk ("Unclassified native writer
    left the joined source open", `account.ts` `suffix`): the walk had no class for a removal's transaction. Part (b)
    accepts it (section 3.5).

## 2. Part (a): the per-account rule

- **The account.** A held account's subjects live under `acct/<account>/`, the gateway's bucket for them
  (`removal_scope.clj` `bucket`). `removalAccount(s)` names it; a store that is not a held account has none.
- **The four checks** read the frontier for that account and compare with `stampCurrent`, the narrow form
  `recheckErasure` already used for an account: a stamp is current while no removal published after it touched the
  account or an entity outside every account (`sequence <= seq`, `accountSeq <= sequence`, `unscopedSeq <= sequence`).
  - the notice cursor (`recorded.ts` `turn`);
  - each recorded packet (`orderedPackets`);
  - the receiver (`receiver.ts`; `deliver` reads the frontier for the account);
  - the release's stamp: the release record (`account.ts` `marker`) and every settlement check (`archive.ts`).
- **The frames' tickets.** On a database guarded per account, a held account's settlement and notice frames name the
  account (`ticketOf`, carried by `bulkClaim`), so the gateway refuses such a frame only for a removal that reaches the
  account or the unscoped entities.
- **Unchanged.**
  - Database-wide rule, or a store that is not a held account: the same requests and comparison as before.
  - The account's own removals still make its stamps stale: part (b) is the way on.
  - A Publish (its ticket is the database-wide one) and a cross-database delivery's commit (section 0, item 4).

## 3. Part (b): the way on after a removal

This applies whenever a writer's stamp is no longer current: under the database-wide rule after any removal, under the
per-account rule after a removal in the account or outside every account. The design was sent to the coordinator
before the code (sent 05:31 EST); the coordinator's ruling (received 05:32 EST) set five conditions, each answered
below. The field is named `restart`, not `generation` (condition 3, section 3.2).

### 3.1 The notice recorder restarts its stream

- **When.** The recorder's turn finds its cursor's stamp not current (before: `ErasureFrontierChanged`).
- **The restart.** It is numbered by the removal sequence the recorder read (`restart: r`, larger than any before). The
  cursor keeps `restart` and `since` (the event its snapshot is taken at). Both are absent on a stream that never
  restarted, so nothing is written differently before any removal.
- **What is recorded again: the snapshot.**
  - `L` is the last event the stream completed (the cursor's event minus one; event 1 when none completed). A stream
    overtaken inside its own snapshot takes the same `L` again.
  - The snapshot evaluates every subject of the account's census (not only the subjects L selected) with
    `notices.work` at L's position, valid time and release, now, after the removal.
  - Each subject's items are folded from an empty ledger: every item in force gets sequence 1.
  - It is written in ordinary frames, in census order, as event L. Then events L+1 onwards are recorded on top as usual.
- **What is dropped.**
  - Every packet of the earlier stream: the line never reads it again (`packets`, `streamPackets` and `deliver` read the
    cursor's stream only), so a recipient that had not taken it never receives it. It stays stored (section 0, item 1).
  - Every subject's earlier ledger: the snapshot replaces it in the frame that writes the new one (the old row is
    retracted). It is read only to be replaced, never as the fold's input.
  - Nothing a recipient took: it keeps it.
- **Keys.** A restarted stream's packets are `recorded-notices:r<r>:<n>` from 1, chained from
  `hash([account, epoch, "receiver-genesis", r])`. A stream that never restarted keeps today's keys and genesis.

### 3.2 The consumer's contract (written once, for this line and the derived copies line)

Two fields can restart an item's sequence. They have different names because they restart different things:

| Field | Written by | Restarts | When |
| --- | --- | --- | --- |
| `restart` (on a packet, and on the cursor) | this line, every option off | the account's whole notice stream: a new chain from packet 1, and every subject's received state from empty | a removal reached the account (any removal under the database-wide rule) |
| `generation` (on a delivery, per subject; on an archive row) | the derived copies line, under `TX2_DERIVED_SEAL` (`origin/exp/DX-ERA9-derived-option-fixes`, `era9/OPTION-FIXES.md` 1.1) | one subject's items: that subject's received state from empty | a record of that subject opens as removed |

**For a consumer, in both cases:**
- **Sequences.** After a restart (of the stream, or of one subject's generation), every item of the subjects it covers
  starts again at sequence 1. Within one stream and one generation, order and exactness are as before.
- **The snapshot.** A restarted stream's first packets carry `snapshot: true`: every item in force at event L, for
  every subject of the census, at sequence 1. Then every change after L, as usual.
- **Telling a repeat from a change,** by item ID, against the projection the consumer holds from before the restart:
  - same ID, same payload: a repeat;
  - same ID, another payload: the item changed (the removal's effect, or a change in a packet it never took);
  - an ID it does not hold: new.
- **No longer in force:** an ID it holds that the restarted stream's snapshot (or, for a generation, the subject's
  deliveries in the new generation) never delivers.
- **The receiver** keys a restarted stream's progress and per-subject state by `hash([account, epoch, "restart", r])`
  (a stream that never restarted: `hash([account, epoch])`). The derived line keeps one origin and keeps a generation
  per subject in its sealed state (`g`).

**Where the two lines meet** (the derived line's `ed7df9601` and `8a07b41f1`, read; neither is merged):
- **The recorder** (`recorded.ts` `turn`): under the option the derived line reads the frontier after the cursor and
  never refuses (`sealOn`); option off it throws on a stale stamp. This branch replaces that throw with the restart.
  So under the option no stream restarts and `restart` never appears; option off no subject generation is written.
- **The packet read** (`orderedPackets`): the derived line wraps the stamp check in `servedCurrent` (no check under the
  option). The merge passes this branch's account through it: `servedCurrent(comp, p.erasureSeq, account)`; the keys
  and genesis of a restarted stream apply option off only.
- **The receiver:** the derived line skips the stamp compare under the option (`!sealOn && ...`); this branch's compare
  becomes `!sealOn && !stampCurrent(...)`. The restart's origin applies option off; `sealedReceive`'s per-subject
  generation applies under the option.
- **The settlement** (`archive.ts`): the derived line reads the frontier without a check under the option and wraps
  the stored-value checks in `servedCurrent`. This branch's stale-release handling (section 3.4) is the option-off
  branch of that code, and its readers check `frontier.erasureSeq ?? marker.erasureSeq`, which the merge passes to
  `servedCurrent`. `marker`'s check becomes `if (m.storage !== "owed") await servedCurrent(...)`.
- **Also touched by both:** `bulk.ts` (the derived line's `derivedAccount`, this branch's ticket accounts),
  `datomic-erasure.ts` (`stampOnly`; `stampCurrent`, `removalAccount`, `ticketOf`), `ledger-parts.ts` `largestCursor`.

### 3.2.1 The derived copies line's table of the places both lines touch, row by row (its `OPTION-FIXES.md` 4.7 at `cf0807f26`)

The derived line's table describes this branch from the design message (05:31), which used the word `generation`.
This branch's field is `restart` (per account recorder); `generation` stays the derived line's (per subject, under
the option). Each row, this branch's side (line numbers on this branch):

| Place | The derived line's row says, for this branch | Confirmed or corrected |
| --- | --- | --- |
| The recorder's cursor check (`recorded.ts` `turn`, 201; the restart at 233-270) | option off: `ErasureChanged` when the cursor's sequence differs; ACT11 adds "an account-wide new generation" there, option off only | **Corrected in its words, confirmed in substance.** Part (a) compares with `stampCurrent` and the account; part (b) restarts the stream (field `restart`, not `generation`) instead of refusing. It still refuses with `ErasureChanged` when the frontier cannot be read, and with `NoticeRestartUnbuilt` for an account with the `archive` setting. All of it sits in the option-off branch. Under the option the recorder never refuses, so no stream restarts, as the row requires. |
| The packet read (`orderedPackets`, 443) | option off: the packet's sequence rechecked; "packets of earlier generations never read again" must not apply under the option | **Confirmed.** Part (a) rechecks with the account. Part (b) reads only the cursor's stream: keys `recorded-notices:r<r>:<n>` once restarted, today's keys otherwise. Under the option no stream restarts, so the keys never change and a sealed packet stays readable. A merge applies the restart's keys and genesis option off only, and passes the account through `servedCurrent`. |
| The receiver (`notify1/receiver.ts` 12-14, 28-29, 37) | "ACT11 keys the receiver's progress by generation: the option's branch must read the same key" | **Corrected.** The receiver keys a stream's progress by `hash([account, epoch, "restart", r])` only for a packet that carries `restart`. A stream that never restarted keeps today's key, `hash([account, epoch])`, and so does every stream under the option. The option's branch therefore reads its key unchanged. The compare becomes `!sealOn && !stampCurrent(...)` in a merge. |
| The settlement (`archive.ts` 352-365 and the stored readers; `account.ts` 955) | "ACT11's account argument (part a) in the option-off branch" | **Corrected: part (b) changes more there**, all option off. The progress row's `erasureSeq` covers values started after a removal. A stale release that has not started settles now; one started before the removal is refused with `ReleaseSettlementStale`, or closed as `superseded` once displaced; the stored readers check `frontier.erasureSeq ?? marker.erasureSeq`; `marker` checks only records that are not owed. Under the option the derived line reads the frontier without a check, so none of these paths runs. A merge keeps them in the option-off branch, with `servedCurrent` around the readers' stamps. |
| One more (its last paragraph): old ledgers retracted in the frame that writes the new one | the snapshot frame is the under-priced kind | **Confirmed, and measured** in section 3.7. |

### 3.3 Why no removed value can come back

- Every delivery and ledger item of a restarted stream comes from `notices.work`, which reads the subjects' worlds from
  the store after the removal. The gateway serves no removed value at any position (a removed row reads as its marker).
- Nothing is copied from an earlier packet or ledger: earlier packets are never read, and an earlier ledger is read
  only to be retracted.
- Every frame carries the frontier read at its own turn as its ticket. A removal that lands during the snapshot refuses
  the frame at the gateway; the next turn finds the stamp stale and restarts again (section 3.6).

### 3.4 A release published before the removal (values settlement)

- **The release record.** An owed release's record holds its definitions, cut, census hash and notice hash: no
  subject's value. Its stamp check in `marker` stays for records that carry values computed at the Publish (stored,
  staged, envelopes) and is dropped for owed ones. The writers that use an owed record check their own stamps
  (settlement, the recorder). Section 5 checks every release record of the runs (condition 5).
- **Values not started before the removal** (no progress row): settled now. The progress row records the stamp the
  values start under (`erasureSeq`); every frame carries the current ticket; every reader of the stored values
  (`stored`, `storedStream`, the archive reader) checks that stamp instead of the release's.
- **Values started before the removal** (pages written under the old stamp):
  - if a later release displaced it, it closes as `superseded` (no values are needed or served);
  - otherwise it is refused with `ReleaseSettlementStale`, naming the release and both sequences. **The publisher's way
    on is to publish again**: the new release displaces it, and its next turn closes it as superseded (section 5).
  - Its pages from before the removal are never served (its readers check the release's stamp, as before).
- **Already stored or superseded before the removal:** its turn returns its status and writes nothing; its stored
  values stay refused to readers, as before. So a loop that settles every release goes on past it.

### 3.5 The account's walk, restart, and what is not built

- **The walk** (`account.ts` `suffix`, W0 accounts) accepts a removal's own transaction (actor `privacy-erasure`, every
  change `erase`): it changes the source without a notice event, and the recorder's restart covers it.
- **Restart.** The stream, the snapshot's progress and every ledger are in the cursor and the documents, written frame
  by frame under the cursor's guard. A recorder opened afresh in the middle of a snapshot continues it; one that finds
  the stamp stale again restarts again.
- **Not built (typed refusal):** accounts with the `archive` setting (section 0, item 2).

### 3.6 What one removal costs, and removals faster than a snapshot (conditions 1 and 2)

**What one removal costs an account it reaches** (a W0 account of `N` census subjects; Mac, toy sizes, every option
off; `act11/notices.ts` at 20 and 100 subjects, `act11/storm.ts` at 100; section 5 names the runs):

| Quantity, per removal | Measured at 20 | Measured at 100 | Per subject | At 1,000,000 | Ten accounts of 1,000,000 |
| --- | --- | --- | --- | --- | --- |
| Snapshot frames (count frames of 4 subjects) | 5 | 25 | 0.25 | 250,000 | 2,500,000 |
| Snapshot packets (one per frame) | 5 | 25 | 0.25 | 250,000 | 2,500,000 |
| Items re-delivered (every item in force, at sequence 1) | 41 | 201 | 2 (the items in force per subject here), +1 | 2,000,001 | 20,000,010 |
| Requests of the snapshot alone (`storm.ts` baseline: a restart with no new event) | | 476 | 4.76 (19 a frame) | about 4,760,000 | about 47,600,000 |
| Requests of the restart and R2's own recording together (`notices.ts`) | 230 | 1,130 | 11.25, +5 | 11,250,005 | 112,500,050 |
| Snapshot time on the Mac (diagnostic; the final run and three before the merge) | | 1,110 to 1,407 ms | 11 to 14 ms | about 3.1 to 3.9 hours | each account the same |

- **The items re-delivered scale with the items in force**, not only with the census: this toy account holds 2 a
  subject. An account whose subjects hold `k` items re-delivers `k` times its census.
- **Under the database-wide rule every account restarts on every removal in the database**, so the last column is
  what one removal anywhere costs a database of ten deep accounts. Under the per-account rule only the account the
  removal reached (and every account, for a removal outside every account) restarts.
- **Every frame stays inside the frame limit.** A snapshot frame is an ordinary count frame of 4 subjects, written by
  the same writer and checked by the same estimate as every recording frame (`archive.ts` `write`: "Bulk batch exceeds
  W1 service estimate" refuses a frame over it). The cursor's two new fields are priced into the largest cursor
  (`ledger-parts.ts` `largestCursor`). No notice frame of any run, snapshot or not, was refused by the estimate. (A
  values frame was, in a first run: R3's first count frame of 16 held subjects under 4 policies. R3 was published after
  the removal, so this branch writes that frame exactly as before; the runs give every release at most 3 policies.)
- **The snapshot is resumable across turns and restarts.** Its progress is the cursor (`restart`, `since`, `start`)
  and the documents, written frame by frame under the cursor's guard. The runs stop the recorder after its first frame
  after the removal, open every writer afresh, and continue: the stream completes and its notices equal the fold
  (section 5). A stream overtaken by another removal inside its own snapshot takes the same `since` again.

**Removals faster than a snapshot: an account can be starved, and this fix does not bound it.** `act11/storm.ts`
(100 subjects, the database-wide rule; the final run `runs-f/head-storm-100`, which logs every call in `storm.jsonl`):
the baseline snapshot took 1,110 ms (25 frames, 476 requests); removals were then asked every 277 ms (a quarter of the
snapshot) and committed 288 to 360 ms apart (mean 306 ms), 22 removals in 6.4 s (sequences 2 to 23). The recorder was
called back to back: 23 calls, each beginning a restart, and **none** completed while removals came. Each refusal was
typed: 10 frames refused by the gateway (a removal overtook the frame's ticket), 4 frontier reads that raced a
removal's publication, 8 of the same wrapped as `ReadError`. Printed: `ACT11_STORM STARVED {"census":100,
"snapshotMs":1110,"interval":277,"removals":22,"restartsBegun":23,"snapshotsCompleted":0}`, then `ACT11_STORM_AFTER
completed 14ms restart=23`. Three runs before the merge (at `0d62f4e75`, `ca916c209` and `3ec6adac1`): snapshots of
1,192, 1,309 and 1,407 ms, removals asked every 298, 327 and 351 ms. Two printed `STARVED`. The 1,309 ms run printed
`NOT-STARVED`, with one completion during the storm; it did not log its calls, so the window that completion ran in
is not known.
- **The limit, stated plainly.** A restarted stream completes only if no removal that reaches the account lands during
  its snapshot. While removals that reach an account arrive more often than once per snapshot, that account records and
  delivers no new notice. Nothing is lost: when they slow down, the next snapshot completes and carries every item in
  force.
- **The number at which it bites:** one removal reaching the account per snapshot time, 11 to 14 ms per census
  subject on the Mac (diagnostic: the final run and the three before the merge). As a rate:
  - 100 subjects: more than about 0.7 to 0.9 removals a second;
  - a deep account of 1,000,000 subjects: more than one removal every 3.1 to 3.9 hours on the Mac (0.00007 to 0.00009
    a second).
  Under the database-wide rule every removal in the database counts, so ten deep accounts starve together at that rate.
  A server's snapshot time is not measured here.
- **What the stream does when the storm ends.** The next turn finds the stamp stale once more, restarts under the last
  removal's sequence and completes the snapshot. The stream then records the events after it as usual. In the final
  run, the last removal (sequence 23) committed at 6,445 ms; the recorder call that began at 6,462 ms restarted at 23
  and completed its snapshot at 7,514 ms (1,052 ms); the next call returned `completed` in 14 ms with the cursor at
  `restart` 23.
- **Not papered over with a wait.** Bounding it needs a snapshot that survives a removal: for example, one that
  continues under the new stamp after re-evaluating only the subjects the removal touched. That is a design change,
  not part of this fix.

### 3.7 What the restarted stream's frames send, against their estimate (the derived copies line's finding)

**The finding** (`exp/DX-ERA9-derived-option-fixes` `cf0807f26`, `era9/OPTION-FIXES.md` 4.2). `frames.ts`
`frameEstimate` prices a retraction as `{op: "retract", id}`. The SDK sends the retracted row whole, plus its
`:_tx/change` record (the value again, escaped twice). A frame that retracts old ledgers beside new ones, as the
snapshot does, is the kind that finding says is priced low.

**Measured** with `act11/price.ts`, the derived line's `era9/price.ts` method:
- `DX_ACT7_FRAME_COUNTERS=1` pairs every frame's estimate (its µs and its wire: 4,096 + 3 × its ops' JSON) with the
  request the SDK was given (`bulk.ts` `requestBytes`).
- "Priced with the bytes sent" is the estimate's µs plus the model's 70 µs per KiB for every byte sent above the
  estimated wire. The bound is 8,000 µs.
- The workload: one W0 account of `N` subjects (subject X holds `D` expired documents). R1 with `F` forms is
  published, settled and recorded. Then OTHER's expiry is removed, and the recorder records R1 again: **the restart and
  its snapshot**, every subject's new ledger beside the retraction of its old one. Then **the restarted stream's next
  frames**: R2 with `F-1` forms, then R3 with 2 forms (a ledger that shrinks).
- **A control** runs the same releases with no removal (`PRICE11_NO_REMOVAL=1`). Its R2 and R3 frames retract R1's
  ledgers instead of the snapshot's.
- Mac, toy sizes. At this branch's head `942278073`, in one heavy step that ended at 09:17:24 EST (each of the four
  arms exit 0, `price-f/status`). Evidence `agents/DX-ACT8/act11/price-f/` (`<arm>/price11.jsonl` per frame kind and
  phase, `<arm>/driver.log` per step; `pricetable.py` prints the cells below). The runs before the merge (`price1/`,
  `price2/`) gave the same verdicts: no snapshot frame over the bound, and the same R2 and R3 frames over it. Frames
  cut by bytes vary a little from run to run (random IDs): the snapshot at 200 forms with the switches was 8 frames
  there and 9 here.

Notice frames, case `F:D:N`. Each cell gives frames / sent more than their estimated wire / the worst request against
its estimated wire / the largest µs priced with the bytes / frames over 8,000 µs:

| Arm | Case | R1 (before the removal) | **The snapshot** | **The restarted stream: R2** | R3 (shrinks) | Control, no removal: R2 ; R3 |
| --- | --- | --- | --- | --- | --- | --- |
| every option off | 5:2:3 | 1 / 1 / 23,012 vs 19,771 / 6,919 / 0 | 1 / 1 / 15,310 vs 13,144 / 5,943 / 0 | 1 / 1 / 26,846 vs 13,210 / 7,857 / 0 | 1 / 1 / 26,902 vs 13,222 / 7,860 / 0 | 26,700 vs 13,132, 7,846, 0 ; 26,756 vs 13,144, 7,850, 0 |
| every option off | 40:0:1 | 1 / 0 / 26,834 vs 30,877 / 7,006 / 0 | 1 / 0 / 21,774 vs 22,840 / 6,457 / 0 | 1 / 1 / 22,800 vs 14,302 / 6,679 / 0 | 1 / 1 / 22,824 vs 14,290 / 6,681 / 0 | 22,654 vs 14,224, 6,670, 0 ; 22,678 vs 14,212, 6,671, 0 |
| every option off | 60:0:1, the largest one-subject case recorded (ledger 3,772 characters, then 3,788) | 1 / 0 / 34,130 vs 41,821 / 7,754 / 0 | 1 / 0 / 26,670 vs 30,184 / 6,959 / 0 | 1 / 1 / 27,600 vs 17,902 / 7,007 / 0 | 1 / 1 / 27,632 vs 17,902 / 7,010 / 0 | 27,454 vs 17,824, 6,998, 0 ; 27,486 vs 17,824, 7,000, 0 |
| every option off | 20:10:3 and 80:0:1 | nothing recorded: the recorder's frame is refused by the estimate (below) | nothing | nothing | nothing | |
| the two switches | 20:10:3 | 2 / 1 / 21,986 vs 20,233 / 7,536 / 0 | 1 / 0 / 25,335 vs 27,883 / 6,802 / 0 | 1 / 1 / 39,927 vs 22,969 / **8,751 / 1** | 1 / 1 / 40,095 vs 23,113 / **8,761 / 1** | 39,781 vs 22,891, 8,740, **1** ; 39,949 vs 23,035, 8,752, **1** |
| the two switches | 200:10:3 | 12 / 3 / 17,855 vs 13,915 / 7,990 / 0 | 9 / 3 / 12,501 vs 8,506 / 8,000 / 0 | 6 / 3 / 52,027 vs 16,468 / **9,352 / 3** | 6 / 3 / 52,166 vs 16,624 / **9,362 / 3** | 51,881 vs 16,390, 9,343, **3** ; 52,020 vs 16,546, 9,352, **3** |
| the two switches | 600:10:3 | 30 / 2 / 25,417 vs 25,249 / 8,000 / 0 | 21 / 3 / 13,819 vs 10,471 / 8,000 / 0 | 15 / 3 / 97,601 vs 7,660 / **12,693 / 3** | 15 / 3 / 97,628 vs 7,660 / **12,695 / 3** | 97,455 vs 7,582, 12,683, **3** ; 97,482 vs 7,582, 12,685, **3** |

"The two switches" are `TX2_SETTLE_FRAMES=bytes` and `TX2_NOTICE_LEDGER=parts`.

- The switched arm recorded ledgers of 13,040 characters at 200 forms and 37,388 at 600 forms, both before the
  removal and in the restart snapshot (`price-f/switches/driver.log`). The largest measured ledger used about 41%
  of the nine-part cap of 92,160 characters. A case near that cap, estimated at about 1,450 forms, remains unmeasured.

**What it shows:**
- **The snapshot frames are not over the bound in any case.** At most 8,000 µs priced with the bytes sent (the bound
  itself, not over it); at most 3,995 bytes sent above the estimated wire.
- **The frames over 8,000 µs are the next ones** (R2, R3: a subject's ledger in parts replaced, its old parts
  retracted), and only with the two switches. R3 at 600 forms reached 12,695 µs, with 97,628 bytes sent against
  7,660 estimated.
  - The control without a removal sends the same frames, within 150 bytes and 11 µs. So the restart adds no
    under-priced frame; these are the one branch's own (the derived line measured 97,390 against 7,531, 12,678 µs, on
    the one branch with no removal).
  - With every option off no frame goes over 8,000 µs: the worst is 7,860.
- **Every option off, at 20 forms and above with three subjects, nothing is recorded at all**, before any removal.
  The count frame of 3 subjects is refused by the estimate ("Bulk batch exceeds W1 service estimate", the one branch's
  count-frame limit). With one subject the recorder is refused at 80 forms (60 records; at 60 forms R1's values frame
  is already refused by the same estimate, before any removal). So no subject reaches the whole-ledger cap (11,586
  characters) with every option off. The largest whole ledger recorded here is 3,788 characters (one subject, 60 forms
  then 59); the snapshot frame that rewrote its 3,772-character ledger priced 6,959 µs.

**The finding, and what closes it.** With the two switches, 3 frames a release at 200 and 600 forms go over the
8,000 µs bound when priced with the bytes they send (12,695 µs at most). They are the frames that retract a ledger's
old parts, with or without a removal.
- **What closes it** is what the derived line did under its option: move retractions out of the frame. Old rows are
  retracted as units at the subject's next change, so a frame carries only what its estimate prices.
- **Not changed here.** `frameEstimate` stays as it is: changing it changes which frames the one branch accepts with
  every option off, and that is a separate decision (the coordinator's instruction).
- **This branch's own snapshot frame** retracts each subject's old ledger beside its new one and measured within the
  bound. With the two switches it is one of the frames the deferred retraction would also move.

## 4. What changes with every option off

**On a database with protection declared** (the database-wide rule; part (a) needs `TX2_REMOVAL_PER_ACCOUNT=1`, so with
every option off only part (b) and the walk change answers). After a removal on request:

| # | Call | Before (the base `7b593a01c`: ACT12's SDK fix with the one branch at `756bea034`) | After |
| --- | --- | --- | --- |
| 1 | Recording notices (`RecordedNotices.record`) | `ErasureFrontierChanged` "Recorded notices belong to an earlier removal sequence", for good | the stream restarts: the cursor gains `restart` and `since`; the snapshot and later events are recorded under `recorded-notices:r<r>:<n>` |
| 2 | Reading packets (`packets`, `streamPackets`) | `ErasureFrontierChanged` "Discard the old protected input cut", for good | before the recorder's next turn: the same refusal (the stream's stamps are stale); after it: the restarted stream's packets (`restart`, and `snapshot: true` on the snapshot's) |
| 3 | Delivering (`deliver`, `receiveOrdered`) | refused, for good | as 2; a restarted stream's packets are received under their own origin, from packet 1, every subject's state from empty |
| 4 | Settling a release published before the removal, values not started | `ErasureFrontierChanged`, for good | settled; its progress row carries `erasureSeq` |
| 5 | The same, values started before the removal | `ErasureFrontierChanged`, for good | `ReleaseSettlementStale` (typed), or `superseded` once a later release displaced it |
| 6 | The same, already stored or superseded | `ErasureFrontierChanged` | its status, nothing written |
| 7 | Reading the stored values of a release settled after the removal (`stored`, `storedStream`, the archive reader) | (no such release) | served while no later removal reaches it (checked against its progress's stamp) |
| 8 | Reading an owed release's record (`receipt`, `noticeSelection`) | `ErasureFrontierChanged`, for good | read (records that carry Publish-time values keep the check) |
| 9 | A W0 account's Publish after the removal | "Unclassified native writer left the joined source open" (`account.ts` `suffix`; on `0a14aa4ca`, before ACT12, "Schema validation failed" came first) | lands |
| 10 | Any of 1 to 3 for an account with the `archive` setting | `ErasureFrontierChanged` | `NoticeRestartUnbuilt` (typed) |
| 11 | Recording notices after a removal of a value a W0 roster subject's rules read | `ErasureFrontierChanged`, for good | `W0.E_VALUE` for that subject, on every turn (section 0, item 5); nothing written |

**Requests that change (no answer changes):**
- a held account's frontier reads carry `?account=<account>` (on a database-wide database the answer has the same
  fields; with no protection both answer `protected: false` and the writers see no frontier);
- an owed release's record is read without a frontier read (one request fewer each time);
- the archive reader (count frames) reads the release's progress row before serving a stored answer, on a database
  whose release carries a stamp (one request more per stored answer served).

**On a database with no protection declared:** no answer changes (every stamp is absent, `stampCurrent(undefined,
undefined)` is true, no stream restarts, no settlement path changes); the requests change as in the list above.

**With an option on** (not part of the gate): under `TX2_LEDGER_CAP_AT_PUBLISH=1` with whole ledgers, the largest
ledger a Publish admits is priced with the restarted cursor's two fields: 11,586 characters (was 11,642); ledgers in
parts are unchanged (9 parts, 92,160 characters).

## 5. Results

`act11/notices.ts` through `act11/run.sh` (one container: this checkout's gateway on an in-memory Datomic, the file
removal authority, every `TX2_` variable empty on the client; `account` sets `TX2_REMOVAL_PER_ACCOUNT=1` on the
gateway), all in one heavy step that ended at 09:15:06 EST (evidence `agents/DX-ACT8/act11/runs-f/`, outside the
repository: `status` holds each run's exit and verdict lines, `<run>.txt` its output, `heads` the commits). The base
`7b593a01c` and this branch `942278073` run this branch's driver; part (a) `22d5519f1` runs its own. The runs before
the merge (`runs-b5`, at `3ec6adac1` on ACT12's `400d7c905`) gave the same verdicts.

**Pass mark: the exit status** (0 exactly when `ACT11_FAULT ABSENT`, `ACT11_WAYON PASS` and `ACT11_ISOLATION` not
`FAIL` are printed; part (a)'s driver: `ACT11_FAULT ABSENT` and `ACT11_ISOLATION` not `FAIL`).

| Run | Exit | `ACT11_FAULT` | `ACT11_ISOLATION` | `ACT11_WAYON` | `ACT11_R3` | `ACT11_RECORDS` |
| --- | --- | --- | --- | --- | --- | --- |
| base, wide | 1 | REPRODUCED | N/A | FAIL w0 A B | refused w0 A B | CLEAN |
| base, account | 1 | REPRODUCED | FAIL | FAIL w0 A B | refused w0 A B | CLEAN |
| part (a), wide | 1 (the fault remains under this rule, by design) | REPRODUCED | N/A | FAIL w0 A B | refused w0 A B | |
| part (a), account | **0** | ABSENT | PASS | FAIL w0 A; B pass | refused w0 A; B ok | |
| this branch, wide | **0** | ABSENT | N/A | PASS w0 A B | ok w0 A B | CLEAN |
| this branch, account | **0** | ABSENT | PASS | PASS w0 A B | ok w0 A B | CLEAN |
| this branch, wide, 100 W0 subjects | **0** | ABSENT | N/A | PASS w0 A B | ok w0 A B | CLEAN |

**Notices against the fold** (this branch; every lane's recorded deliveries equal, in order, the line's own evaluations
folded from empty ledgers, the restarted stream from its snapshot at `since`):

| Run | w0 | A | B |
| --- | --- | --- | --- |
| wide | restart 1, since 1: 61 deliveries of 61, ledgers equal | restart 1, since 1: 80 of 80 | restart 1, since 1: 80 of 80 |
| account | restart 1, since 1: 61 of 61 | restart 1, since 1: 80 of 80 | no restart (untouched): 80 of 80 |
| wide, 100 W0 subjects | restart 1, since 1: 301 of 301 | 80 of 80 | 80 of 80 |

In every run, no delivery and no ledger holds a removed value (`removedInDeliveries 0`, `removedInLedgers 0`), and
a second delivery takes nothing (`deliverAgain 0`, `deliverR3Again 0`). The restart in the middle (the recorder
stopped after its first frame after the removal, every writer opened afresh) is in every run.

**A release published before the removal** (condition 5, the publisher's way on):
- A and B settled R2's first values frame (16 of 20 subjects) before the removal. After it, under the database-wide
  rule, both answer `ReleaseSettlementStale`: "Release 2: its values were settled in part under removal sequence 0,
  and removal sequence 1 came after; publish it again (the new release supersedes it)". R3 is published, settled and
  recorded, and R2's next turn answers `superseded`. Under the per-account rule the same holds for A; B, untouched,
  settles R2 to `stored`.
- w0 had not started R2's values: it settles them after the removal (`stored`, 20 values; 100 in the larger run).

**Nothing removed is written after the removal** (the gateway's dump, every datom of every database with history,
packed values opened): `2019-02-13` (OTHER's expiry) and A's note appear only in datoms written before their removal
(`before 2`, `before 1`, `after 0` in every run).
- **Both halves stated (section 0, item 1):** those `before` datoms are the stored originals and the packets written
  before the removal. They stay stored. The dump proves only that nothing written after the removal holds the value.

**Every release record holds no subject value** (condition 5): every release record of every lane is owed, and none holds a
protected value or any other string value of the lane's subjects. Constants of the releases' own definitions are set
apart, and none of them coincides with a subject's value. The shapes covered:
- w0: census and an expired document;
- A and B: a held account's native source.

The derived copies line's kept sets do not exist with every option off.

**The W0 roster removal** (section 0, item 5; the last step of every run): subject 0's document expiry removed; the
recorder answers `W0.E_VALUE for pl:s00000000` on this and the next turn; a Publish after it lands; the second dump
finds the value in no datom written after it (`after 0`).

**Removals faster than a snapshot** (`act11/storm.ts`, 100 W0 subjects, wide; section 3.6). `runs-f/head-storm-100`,
exit 0: snapshot 1,110 ms; removals asked every 277 ms, committed 288 to 360 ms apart; 22 removals. The stream
completed no snapshot while they came: `ACT11_STORM STARVED`, then `ACT11_STORM_AFTER completed 14ms restart=23`. The
three runs before the merge are in section 3.6.

The refusals during the storm (22 of 23 calls), each typed and each followed by the next turn:
- 10 × "Native write had no receipt: Datomic transaction was rejected (ErasureFrontierChanged, 409)": a frame whose
  ticket a removal overtook, refused by the gateway;
- 4 × "The current erasure sequence cannot be verified": a frontier read that raced a removal's publication;
- 8 × the same, wrapped as `ReadError: Datomic read failed`.
The 23rd call began after the last removal and completed the snapshot.

## 6. Gates

**Where the gates ran.** The one branch moved to `756bea034` (the test repairs: test and lab files only) while this
branch was built. Under part (a) this branch has a base `7b593a01c`: ACT12's pushed head `690cdda1b` merged with
`756bea034`. Every gate below that this branch reruns ran at:
- part (a) `22d5519f1`;
- part (b) `942278073`;
- the base `7b593a01c`.
The pushed commits differ from these only in this page (6.3).

Earlier runs at the pre-merge commits (`runs-b5`, `inproc-a`/`-b`, `price1`/`price2`, `a-`/`b-lr1rest`) are kept in
the evidence folder. The merge changed a file they read (`lab/bench/lib/replica-reads.ts`, reached by every driver's
imports), so they are not the evidence for the final head.

Every option and switch is off unless a gate sets its own (as the one branch runs it). Evidence paths are under
`agents/DX-ACT8/act11/` (outside the repository) unless named.

### 6.1 Rerun on this branch

**Which gates are rerun.** Every gate whose inputs include a file this branch changes. For the TypeScript drivers that
is decided by their imports: `closure.py` (evidence folder) follows every import of a driver at `942278073` into the
repository and the package sources, and reports which of the seven code files this branch changes it reaches
(`lab/bench/lib/datomic-erasure.ts`, the five `actv-lazy/join` files, `notify1/receiver.ts`). ACT12's route driver
reaches all seven, so it is rerun; the 13 live files reach none, but the merge changed one of them
(`commit-fast.test.ts`) and the gateway's `feed_test.clj`, so they are rerun at the merged commit too.

**The image.** `sha256:dea9c2c5561e…`, built by `engine.mjs build` from `942278073` (receipt `image-942278073.json`).
The held gates (at `22d5519f1` and `942278073`; `srccheck.mjs` confirms each commit's Datomic sources equal the
image's) and the live files ran on it.

For the resumed `s3` runs, `codex/held.sh` verified `git rev-parse HEAD` against the requested commit in each
prepositioned worktree. The sandbox forbids Git writes, so this replaced the checkout step. The gate commands,
environment switches and Datomic source check were carried over from `held.sh`.
The earlier admission refusals for part (a)'s 200-form gate are recorded in `pool-at-refusal.log`. The resumed run
waited for room outside the heavy queue, as shown in `codex/held-fa-r3c.log.turn`.

| Gate | What ran | Pass mark | Base | Part (a) `22d5519f1` | Part (b) `942278073` | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| The notices runs | `act11/notices.ts` through `act11/run.sh`, `wide` and `account`; `wide` again at 100 W0 subjects | exit 0 (section 5) | `7b593a01c`: exit 1, both rules (`ACT11_FAULT REPRODUCED`) | `wide` exit 1 (the fault remains under that rule, by design); `account` **exit 0** | **exit 0**, all three | `runs-f/status`, `runs-f/<run>.txt` |
| Removals faster than a snapshot | `act11/storm.ts`, 100 subjects, `wide` | exit 0, printed as `ACT11_STORM_AFTER completed` | | | **exit 0**: `ACT11_STORM_AFTER completed 14ms restart=23` | `runs-f/head-storm-100.txt` |
| The frame prices | `act11/price.ts`, four arms (section 3.7) | each arm exit 0 (it measures; its findings are in 3.7) | | | **exit 0**, four arms | `price-f/status` |
| The in-process tests | `inproc.sh`: the 15 `act10` files, the 11 `actv-lazy/join` files, `datomic-erasure.test.ts` | exit 0 (every file exit 0) | | **exit 0**: 27 files, 137 pass, 0 fail, 5 skipped, "files failed: 0" | **exit 0**: the same counts | `inproc-fa/t-summary.log`, `inproc-fb/t-summary.log` (last line) |
| ACT12's route gate | `act12/routes.ts`, both rules, and its two unit files (`act12/heads.sh`) | exit 0, `ACT12_VERDICT PASS` printed | `7b593a01c`: exit 0, `ACT12_VERDICT PASS` (32/35 and the 3 Datalog refusals), both rules; `ACT12_PUBLISH refused` "Unclassified native writer left the joined source open"; unit files "Tests 6 passed (6)", "Tests 5 passed (5)" | **exit 0**, the same lines | **exit 0**, the same, and `ACT12_PUBLISH ok` (the W0 Publish after the removal lands: section 4, row 9) | `routes-f/status` (09:40:46 EST) |
| The load fix's lazy-resolution and layout-replay steps (INT13 `b2-lr1rest`) | `b2-keys/gate.sh`, phase `lr1`, steps `static inventory served entries hook2 throws idents`, against `756bea034` | exit 0 | | **exit 0**: `LR2C_INVENTORY OK` (`fa-lr1rest.out:4`), `LR1R_COMPARE OK` (`:60`) | **exit 0**: the same lines (`fb-lr1rest.out:4`, `:60`) | `held.status` |
| The SDK suites | `vitest` in `packages/core` and `packages/datomic` (`act12/suites.sh`) | exit 0 | `756bea034`: exit 0, "Tests 863 passed (863)"; "Test Files 79 passed \| 17 skipped (96)", "Tests 509 passed \| 55 skipped (564)" | | exit 0, "Tests 865 passed (865)"; "Test Files 80 passed \| 17 skipped (97)", "Tests 514 passed \| 55 skipped (569)" | `suites-f-base/status`, `suites-f-head/status` |
| The type checks | `tsc --noEmit` in core, datomic, cli, host | exit 0 | `756bea034`: core exit 2, 6 errors; the others 0 | | the same: core the same 6 errors at the same lines; the others 0 | the same, `*-typecheck.log` |
| The request differential | `act12/sdkdiff1.sh`: `756bea034`'s SDK against `942278073`'s, one gateway at `756bea034` (equal at the head) | `sdkdiff1_cmp.py` exit 0, the ten lines `EQUAL` | the "one" side | | **exit 0**: the ten lines `EQUAL` (152 requests each); "datomic.api calls that differ in total (base, head): {}", plain and save-wire | `sdkdiff-f/compare.txt`, `sdkdiff-f/refs` |
| The held gate, every option and permission off, with the ID scan | `engine.mjs ha1 --experiment load-fair --diagnostic` on s3, save-wire, `DX_ACT3_HELD=1 DX_ACT8_GATE=1`, the review's settler settings, `DX_ACT10_IDSCAN=1` | exit 0, `[act8] PASS {… "notices":6764}` and `[act10-idscan] {… "duplicates":[],"intrusions":0 …}` | | **exit 0** (10:08 to 10:17 EST): `[act8] PASS {"between":{"publishes":49,"positions":529,"reads":4232},"racing":{"before":120,"after":17,"reads":137},"notices":6764}` (line 17); `[act10-idscan] {… "transactions":49122,"orderedSaves":47862,"generalIds":4539,"duplicates":[],"intrusions":0,"inRange":0 …}` (18) | **Exit 0**. `[act8] PASS {"between":{"publishes":49,"positions":485,"reads":3880},"racing":{"before":148,"after":15,"reads":163},"notices":6764}`. The `[act10-idscan]` line includes `"transactions":47073,"orderedSaves":45813,"generalIds":4537,"duplicates":[],"intrusions":0,"inRange":0`. | `held-fa-g4off.log`, `codex/held-fb-g4off.log:18–20` |
| 200 forms | the same stack, `DX_ACT6_GATE=1 DX_ACT6_PART=all DX_ACT6_FORMS=200 TX2_SETTLE_PRECONDITION=progress` | exit 0, `{"forms":200,"subjects":72,… "stops":4,… "notices":{"release2":14400,"release3":7200,"all":21672},"deliveredTwice":[21672,0]` | | **Exit 0**. Line 3 includes `"forms":200,"subjects":72,"precondition":"progress","stops":4` and `"notices":{"release2":14400,"release3":7200,"all":21672},"deliveredTwice":[21672,0]` | **Exit 0**. The same quoted fields appear on line 3. | `codex/held-fa-r3c.log:3,9`, `codex/held-fb-r3c.log:3,9` |
| The 13 live files | `DATOMIC_INTEGRATION=1`, plain then save-wire, each on a fresh 3.5 GiB `dxact11` stack (`codex/live13p.sh`) | exit 0 in each mode, `Test Files 13 passed (13)`, `Tests 53 passed (53)`, none skipped | | | **Retry exit 0 in each mode.** Both printed `Test Files 13 passed (13)` and `Tests 53 passed (53)`, with zero skips and 13 healthy-stack observations each. The first attempt exited 1 in both modes (below). | `codex/live13p.log:3–14`, `codex/live13p-plain.out:179–180`, `codex/live13p-save-wire.out:181–182`, `codex/live13p-checked.log` |

**First live attempt.** Plain and save-wire each printed `Test Files 13 passed (13)`, `Tests 53 passed (53)` and
`Errors 13 errors`, then exited 1. Each `Unhandled Reporter Error` was
`AssertionError: private stack reported a memory error`. The reported line was the JVM's `Launching with Java options`
line containing `-XX:+ExitOnOutOfMemoryError`. The reporter matched the exception name inside the option and logged
zero successful health observations per mode. Both stacks were removed with exit 0. The raw output and original
reporter are retained under `codex/live13p-first/`. The retry corrects exception matching in the lab-only reporter
and retains the same tests, Vitest pass marks, container identity and readiness checks, and both memory-error checks.
The retry preflight exited 8 when it found two freshly generated `route-equivalence.test.ts` oracle directories in
the checkout. It started no test or container. Both directories were moved to durable evidence and the clean
checkout at `942278073` was verified again (`codex/live13p-first/retry-preflight.log`).

**Live retry.** The private slot used 512 MiB of transactor direct memory and class-memory caps of 512 MiB for the
transactor and 768 MiB for the gateway, as read back from both boots (`codex/live13p-checked.log`). Each file's
observation checked the same container start, gateway health and JVM logs. Both stacks were removed with exit 0.
The generated oracle archives are in `evidence/DX-ACT11C/`. `DX-ACT11C-SHA256SUMS` records their checksums.

The suites' and type checks' base is the one branch (`756bea034`), as for ACT12. The seven tests more on this branch
are ACT12's (`Branded.test.ts` 2, `removal-transaction.test.ts` 5); this branch changes no file under `packages`. The
six core type errors are the one branch's own (ACT12's page, 6.1).

Part (b)'s 200-form gate had two refusals before the stack started. The engine printed `[lab] REFUSED: Diagnostic
slot unavailable. Release the ordinary heavy token before retrying.` The admission logs are
`codex/held-fb-r3c.log.admission-435` and `codex/held-fb-r3c.log.admission-473`.

The load fix's steps ran on ACT12's head image (`sha256:2eebe88f48f0…`, from `400d7c905`), as INT13 ran them on its
head's image: `gate.sh` mounts the checkout's gateway source and the base's over the image, which supplies the Datomic
runtime. The two images' sources differ only in `feed_test.clj`, a test file. They are rerun because their static step
(`lr1/lr2c/inventory.py`) reads every tracked `.clj`, `.ts`, `.mjs`, `.js`, `.sh` and `.py` file, this branch's among
them.

### 6.2 Cited, not rerun: their inputs are unchanged

The gateway-level gates below read no file that differs between the cited run's commit and this branch's head. Each
is cited from the one branch's INT14 run at `3eb11bb23` (evidence `evidence/DX-INT14/gates/`). `3eb11bb23` is an
ancestor of `756bea034`, which this branch contains.

**(1) This branch changes no product file.** `git diff --stat 7b593a01c 942278073 -- packages demo` prints nothing (0
files). From ACT12's pushed head the same command, `git diff --stat 690cdda1b 942278073 -- packages demo`, prints
exactly the five files the merge of `756bea034` brings (`feed_test.clj` and four datomic test files: "5 files changed,
55 insertions(+), 25 deletions(-)"), the same as `git diff --stat 690cdda1b 7b593a01c -- packages demo`.

**(2) Each cited gate, the files it reads or mounts, and the diff of exactly those files** (`citations2.sh`; output
`citations-f.txt`). "The gateway" is `packages/datomic/gateway` and `packages/datomic/src/codec-spec.json`.

| Gate | The files it reads or mounts (count at `942278073`) | `git diff --stat 3eb11bb23 942278073 -- <those files>` |
| --- | --- | --- |
| `era3/idents7.sh` | `era3/idents7.sh`, `era3/idents7_cmp.py`, `s3/idents.clj`, `s3/compare-idents.py`, the gateway (103) | empty |
| `era3/idents9.sh` | `era3/idents9.sh`, `era3/idents9_cmp.py`, `lr1/review1`, the gateway (112) | empty |
| `era3/paired7.sh` | `era3/paired7.sh`, `era3/paired7_cmp.py`, `era2/paired.clj`, `wfix1/regression.clj`, the gateway (103) | empty |
| The key gate, paired and suites (`b2-keys/gate.sh`, phase `b2`) | `b2-keys/gate.sh`, `paired.clj`, `lines.clj`, `wfix1/regression.clj`, `lr1/race.clj`, `lr1/idents-hook.clj`, `lr1/review1`, `lr1/review2`, `lr1/lr2c`, `erase1/erase1.clj`, `w1/group/seed-smoke.clj`, the gateway (131) | empty |
| The load fix's race step (`b2-keys/gate.sh`, phase `lr1`, `race`) | the same (131) | empty |

**(3) The cited runs** (the one branch's INT14 run at `3eb11bb23`, `evidence/DX-INT14/gates/`):

| Gate | Pass mark | The cited line |
| --- | --- | --- |
| `era3/idents7.sh` | `IDENTS7_VERDICT OK` | `a-idents7-t1.out:19` `IDENTS7_VERDICT OK` |
| `era3/idents9.sh` | `IDENTS9_VERDICT OK` | `a-idents9-t1.out:39-40` `IDENTS9_SUMMARY settings 12 with a moved, missing or differently installed identity: 0`, `IDENTS9_VERDICT OK` |
| `era3/paired7.sh` | `PAIRED7_VERDICT OK` | `a-paired7-t1.out:55` `PAIRED7_VERDICT OK` |
| The key gate, paired and suites | both comparisons identical; the suites with no failure | `a-b2-ps-t1.out:12,17` `B2_PAIRED_COMPARE removals native log identical \| replies identical \| key store after a shred pass identical` (and `none`); `:34-38` the suites, `this` `{:test 93, :pass 236390, :fail 0, :error 0}` against the base's `{… :error 1}`: the one expected difference, "B2_SUITES differ from the base" |
| The load fix's race step | the hook's run with `:wrong 0` | `a-race-060-t1.out:14` the control (no hook) `:wrong 4`; `:32` the hook `:wrong 0` |

### 6.3 At the pushed heads

- Part (a)'s pushed commit `fc725b616` differs from the tested `22d5519f1` only in this page. Its follow-up results
  are also recorded in the part (a) evidence copy, `page-a.md`, sections 4.1 and 4.2.
- Part (b)'s pushed commit `a60eb54e2` differs from the tested `942278073` only in this page. Section 6.1 records
  the gates run on each head and section 6.2 records the cited gates. The follow-up adds the results to this page.
- Both contain `756bea034`. Part (b) awaits independent review.

## 7. The proposed standing gate

**What.** At every merge that touches the Publish line, removal on request or the SDK's read decoders, with every
option and switch off:
1. `act11/notices.ts` through `act11/run.sh`, under `wide` and under `account` (one container, one heavy token each,
   about 25 seconds a run on the Mac, diagnostic). **Pass mark: exit status 0**, which is printed as `ACT11_FAULT ABSENT`,
   `ACT11_WAYON PASS`, `ACT11_RECORDS CLEAN` and, under `account`, `ACT11_ISOLATION PASS`.
2. `act11/storm.ts` under `wide`, 100 subjects. **Pass mark: exit status 0**, printed as `ACT11_STORM_AFTER completed`:
   the recorder completes once removals stop. `ACT11_STORM` is reported, not judged (section 3.6 states the limit).

**What it catches.** A removal that stops any account's notices, deliveries or settlement for good; a removed value
read or written after the removal (the dump check); a subject value in an owed release record; a notice lost,
repeated or reordered for an account the removal did not touch; the SDK refusing a removal's transaction (the W0
Publish after the removal).

**Where it meets the derived copies line** (ERA8 `ed7df9601`, ERA9 `8a07b41f1`). Under `TX2_DERIVED_SEAL` the
recorder never refuses a stale stamp, so no stream restarts and this gate's restart path is not exercised; the derived
line's own `era9/offseq.ts` is the gate there. When the two lines merge, both run: `notices.ts` with every option off
(this gate) and `offseq.ts` with the option on. The places where their code meets are listed in section 3.2.
