# S6: fixes to the save line after the S5 review

Branch `exp/DX-S6-save-line-fixes`, based on the save line's head `2d78680f7` with the review branch (`316d13d22`)
merged. The review's tests are now a standing gate phase (`s6/clj-run.sh` modes `fuzz` and `attack`). Mac figures
are toy-size and diagnostic. Every option stays default off. Written 2026-11-24. Evidence: the archive
`DX-S6-save-line` (`final-959634af4.tar.gz` sha256 `75c4112f…`, `earlier-runs.tar.gz` `d319ca1f…`), kept outside the
repository.
[The review](../s5/REVIEW.md) · [Creation saves](../s4/CREATION-SAVES.md) · [Save shape](../v01/SAVE-SHAPE.md)

**In brief, after the second review (S6b, section 12).**

- **One stored form per ID.** An operation ID is stored as sent everywhere, so a fence and its save can never
  disagree (R2-1, both paths). A command ID's form is chosen once (`stored-ids`) and re-applied by the replan retry.
- **The account setting is in the database and one-way.** Turning it on moves every save-writer function to a twin
  ident and leaves a refusal under the old one, so a save prepared before the transition and every save of an older
  build are refused, never stored under the plain key.
- **One mechanism for both lines.** The Publish builder's join layer drops its own `joined:v2` form and uses this one
  (section 12.4).
- **R2-2:** a replay carries its first attempt's source; a replay framed before a removal of a family it writes is
  declined.
- **R2-3 to R2-11** are fixed or stated in section 12.3; R2-10 is measured.

**In brief (S6).**

- **F1 is fixed on every write route.** A failure after the transaction is handed to Datomic is a refusal only when
  a stored function or Datomic decided it. Anything else, including anything unrecognised, is answered
  `503 OutcomeUnknown`.
- **The SDK now decides an unknown outcome.** It looks the operation up, and when it is not stored it calls a new
  fence route. The fence stores the operation ID without a position, so the original can never commit.
- **The answer is then exact.** Either the original receipt, or `DatomicOperationNotApplied`, a conflict that a
  replay-safe save replays under a fresh operation ID.
- **F2:** lookups are priced in the estimate. An import frame reads only what it writes. With `TX2_READ_SET_BOUND=1`
  every class refuses a repeated name or a read set of more than 4,096 names.
- **F3:** a save racing a removal on request is `409 CasConflict` on every writer. It is `ErasureFrontierChanged`
  only when the request itself named the frontier.
- **F4 and F11:** a creation framed after the removal commits. A removal made on a gateway without the creation option
  now counts too.
- **F5:** the card fails a run in which no eligible save took the per-subject writer.
- **F6:** the 5 values are restored to the base's.
- **F9:** the several-owners and creation writers use `group/classify`'s account rule.
- **F7, F8 and F10** are stated (sections 7 and 8).
- **Command and operation IDs across accounts** (the Publish builder's finding), section 9.
  - Today, one account can deny another's IDs and read back its transaction.
  - With `TX2_ACCOUNT_CLAIMS=1` (default off) and the SDK's `claimAccount`, both IDs are the account's own. Over
    10,000 two-account schedules, each account got exactly its answers alone, except the shared assertion IDs, which are
    database-wide by design.
- **The SDK end to end on PostgreSQL:** 12,000 saves under 27 faults, with no stored save reported failed, no unstored
  save reported stored, and every receipt the stored one (section 1.3).
- **Identities:** equal to the base in every setting with every option off. All gates ran on the image built from the
  head (sections 6 and 10).

## 1. F1: decided or unknown

**The rule** (`outcome.clj`, `storage.clj` `commit!`, `main.clj` both catches):

1. **Before the transaction is handed to Datomic**, nothing was sent. Every failure keeps today's decided answer.
2. **After it is handed over**, a failure is decided only when the cause chain carries one of these:
   - a stored function's refusal marker;
   - Datomic's `:db.error/cas-failed`, `unique-conflict` or `datoms-conflict`;
   - the gateway's own 4xx.
3. **Everything else after hand-over is unknown:** `503 OutcomeUnknown`, with the failure's class named in the answer.
4. **On the other write routes** (`erase`, `protection`, `restore-erasure`, `create`, `delete`, `fence`), a failure
   without a status is 400 only when decided, and otherwise `503 OutcomeUnknown`.

**The fence** (`POST /v1/db/<db>/fence {"operationId"}`):

- It transacts `{:db/id "datomic.tx" :triplex.tx/operation-id id}`, a transaction with no position.
- `:triplex.tx/operation-id` is `:db.unique/value`. A late original is therefore refused `TRIPLEX_OPERATION_DUPLICATE`
  by its own function, and the fence of a committed save fails with a unique conflict.
- After a unique conflict the gateway syncs and answers the operation's state: committed with its receipt, or absent
  and fenced.
- `storage/operation` answers `{"status":"absent","fenced":true}` for a fenced ID.
- The feed and the log skip the fence: it has no position, so the log names it `non-triplex`.
- Positions, the head and the next save are unchanged (section 1.2).

**The SDK** (`DatomicStorageAdapter.ts` `persist`, `DatomicClient.ts`):

- After a transport failure, a 5xx or `OperationDuplicate`, it looks the operation up.
- If the save is committed: the original receipt.
- If it is absent and not fenced: fence. The fence answers committed (the receipt) or fenced (decided not applied).
- If either call fails: ask again until `resolutionTimeoutMs`, which is the stated bound (default 45 s).
- A fenced save throws `DatomicOperationNotApplied` (a `DatomicSerializationConflict`). `TriplesLive.transact` is
  replay-safe, so it is re-read and re-staged with a new operation ID; the fenced one can never commit.
- `transactResolved` gives import and settlement frames (`transactBulkFrames`) the same resolution.
- `transactCommand` fences when the command is not found.
- `erase` and `declareProtection` resend on an unknown outcome. Both are keyed and idempotent: a removal by its
  command, a declaration by its attributes.

### 1.1 Every exception the commit path can see, and its class

| Exception | Where it arises | Class | Answer |
| --- | --- | --- | --- |
| Codec `InvalidValue`, malformed request | gateway, before submit | Decided | `400 InvalidValue` |
| Operation ID already stored (pre-check) | gateway, before submit | Decided | `409 OperationDuplicate` |
| Frame bound, import bound, read-set refusals (`BulkFrameTooLarge`, `ImportCommitTooLarge`, `ReadSetTooLarge`, `ReadSetDuplicate`, `ImportReadSetNotWritten`, `ImportReadOnlyPredecessor`) | gateway, before submit | Decided | 400 or 413 with its code |
| Privacy checks (`ErasureFrontierChanged` from `ensure-seq!`, `ErasedAssertionIdentity`, `ErasureReplayDeclined`, `ProtectedTypeUnsupported`, `ProtectedWriteRequired`), `OwnerLayoutRequired` | gateway, before submit | Decided | 4xx with its code |
| `WriteQueueFull`, `CommitOrder*` (order queue) | gateway, before submit | Decided | its own status |
| Any other failure while preparing (`tx-data`, plans) | gateway, before submit | Decided (nothing sent) | 400 or 409 by marker, as before |
| `TRIPLEX_CONFLICT`, `TRIPLEX_IDENTITY`, `TRIPLEX_SLIM_LAYOUT_MISMATCH` | stored function | Decided | `409 CasConflict` / `IdentityConflict` |
| `TRIPLEX_CLOCK`, `TRIPLEX_CLOCK_EXHAUSTED` | stored function | Decided | `409 ClockConflict` / `ClockExhausted` |
| `TRIPLEX_ERASURE_FRONTIER` | general writer | Decided | `409 CasConflict`, or `ErasureFrontierChanged` when the request named `erasureSeq` (F3) |
| `TRIPLEX_OPERATION_DUPLICATE`, `TRIPLEX_COMMAND_DUPLICATE` | stored function | Decided | `409 OperationDuplicate` / `CommandConflict` |
| `TRIPLEX_IMPORT_PREDECESSOR` | general writer | Decided | `409 ImportPredecessorMissing` |
| `TRIPLEX_SUBJECT_REPLAN` | per-subject writer | Decided, then re-planned on the general writer | the retry's answer |
| `TRIPLEX_GROUP_STALE` | group scheduler | Decided | retried by the scheduler |
| `TRIPLEX_ERASE_HEAD_MOVED`, `TRIPLEX_PROTECTION_MIGRATION_REQUIRED` | removal and declaration functions | Decided | retried, or `409 ProtectedScopeNeedsMigration` |
| `:db.error/cas-failed`, `:db.error/unique-conflict`, `:db.error/datoms-conflict` | Datomic | Decided | 409 by attribute (`CasConflict`, `OperationDuplicate`, `CommandConflict`, `IdentityConflict`) or 400 |
| Deref of the transaction timed out (5 s) | gateway | Unknown | `503 OutcomeUnknown` |
| Receipt does not match the plan (`verify-report`) | gateway, after commit | Unknown | `503 OutcomeUnknown` |
| Anomaly `unavailable`, `interrupted`, `busy`, `fault`; "Transactor not available"; `:db.error/transactor-unavailable` | peer | Unknown | `503 OutcomeUnknown` |
| Connection reset, `SocketException`, `IOException`, `TimeoutException`, `InterruptedException` (in `ExecutionException`) | peer | Unknown | `503 OutcomeUnknown` |
| Any other exception after submit, including ones the gateway has never seen | anywhere | Unknown | `503 OutcomeUnknown` |
| `ErasureFrontierUnavailable` (`privacy/unavailable!`, also after a removal's transact timed out) | removal and declaration | Unknown (5xx) | the client resends the same command |
| The fence's own transact fails or times out | fence route | Unknown | `503 OutcomeUnknown`; the client asks again |

**The other write routes.** Every one of them goes through the same rule.

- Import frames and settlement frames are `transact` with a write class, so they go through `commit!`.
- Publish writes through `TriplesLive.transact`, so it goes through `commit!` too.
- Removal, declaration, restore, and creating or deleting a scope go through `main.clj`'s catch: a failure without a
  status is 503 unless decided.

### 1.2 In process: every fault point, every writer (`s6/outcome_gate.clj`)

**The setup.** 4 writers (one-owner per-subject, several-owners, creation, and the general writer) times 12 faults,
injected at `d/transact-async`. The faults:

- the transactor unavailable before and after apply;
- interrupted after apply;
- `:db.error/transactor-unavailable` after apply;
- a connection reset before and after apply;
- a `TimeoutException` after apply;
- an unrecognised exception before and after apply;
- the 5 s deref timing out, with the save never applied, applied before the answer, or arriving after the fence.

**The result: 48 cases per setting, 419 of 419 checks, in each of `server` (every per-subject writer on) and `general`
(every one off).**

- Every case was answered `503 OutcomeUnknown`.
- Lookup plus fence gave the truth in all 48: 28 found committed with the original position, 20 fenced.
- In the 4 "arrives after the fence" cases, the original was refused `TRIPLEX_OPERATION_DUPLICATE` by its own function.
- A resend of the same operation was `409 OperationDuplicate`. The next save committed, and positions stayed
  contiguous.

**Decided refusals stay decided.** A stale predecessor is `409 CasConflict` on all 4 writers: not stored, not fenced.

**The fence itself** (`fence-leaves-feeds-and-positions-alone`):

- a second fence answers the same fenced state;
- the fence of a committed save answers its receipt;
- the feed lists 2 transactions for 2 saves around a fence.

**Removal and declaration with the transactor failing after and before apply:** both are answered
`503 OutcomeUnknown`, never 400. A resend answers 200, and exactly one removal is stored (sequence 1).

**SDK unit tests:**

- `packages/datomic/test/outcome-fence.test.ts`, 5 of 5: the original receipt after a lost connection or a 503;
  fenced means decided; lookup failures are retried; a 409 stays final.
- `command-recovery.test.ts` 6 of 6.
- The whole SDK suite: 470 passed, 53 skipped (they need a gateway).

### 1.3 The SDK end to end on PostgreSQL, with faults (`s6/stack.sh`, `s6/sdk-stack.ts`)

**The stack.** In the lab VM, by image ID on the image built from the head:

- PostgreSQL with `fsync`, `synchronous_commit` and `full_page_writes` on;
- a real transactor;
- two HTTP write gateways under a supervisor that restarts them;
- the SDK: `TriplesLive` over the Datomic adapter with `orderedSaves`, `saveSizeRule`, `severalOwners`, `creationSaves`
  and the replay loop. Four stores, two per gateway, eight workers.

Each store reaches its gateway through a proxy that drops 2% of write connections: half before forwarding (a lost
request), half after the gateway answered (a lost reply).

**The faults, at random while the SDK saves:**

- the transactor stopped (SIGTERM) or killed (SIGKILL) and restarted;
- the transactor paused 6 s (SIGSTOP), which times out the gateway's 5 s deref;
- either gateway killed (SIGKILL).

Then the stack is quiet, and every reported outcome is checked against the log and a read-back of every subject.

| Run (head, image) | Faults | Dropped requests / replies | Saves | Stored | Reported stored but absent | Reported failed but stored | Receipt not the stored one | Unknown at the bound | Positions contiguous | Subjects read back exactly |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `959634af4`, `sha256:8afa5f298ef3…` | 27: 9 SIGTERM, 4 SIGKILL, 4 SIGSTOP of the transactor; 10 gateway SIGKILL | 442 / 462 | 12,000 | 11,844 | 0 | 0 | 0 | 0 | yes (11,844) | 1,862 of 1,862 |
| `18962f332`, `sha256:1b6b073831df…` | 7: 2 SIGTERM, 2 SIGKILL, 1 SIGSTOP; 2 gateway SIGKILL | 274 / 285 | 12,000 | 11,852 | 0 | 0 | 0 | 0 | yes | 1,861 of 1,861 |
| `ce8eb2d31`, `sha256:116b8cc74687…` | 7, the same mix | 264 / 274 | 12,000 | 11,856 | 0 | 0 | 0 | 0 | yes | 1,865 of 1,865 |

**What the SDK reported for the saves it did not store** (156, 148 and 144):

- one `Cannot acquire Datomic source cut` per run: a read before submit;
- all the others `DatomicOperationNotApplied`: fenced, replayed, and out of replays while the transactor restarted.

None was stored. No save ended `TransactionOutcomeUnknown`. Save latency (diagnostic, toy): p50 17 to 19 ms, p99 120
to 143 ms, outages included.

**The kinds of save in each run:** one owner 4,818, wide 1,800, two owners 2,396, creation 1,793, general 1,193.

**Constraint attacks, quiet, after the faults** (the first run, `959634af4`):

- **A unique rule on an attribute two creations write at once:** 20 pairs, each through the other gateway. Exactly
  one committed in 20 of 20. The other answered `ConstraintViolation`.
- **A reference-target rule whose target is retired while a creation refers to it:** 20 runs, 0 dangling references.
  Exactly one of the two committed each time; the other answered `ConstraintViolation`.
- **A release that adds a unique rule between the save's read of the definitions and its commit:**
  - The save names the definitions it read (EntityState precondition) and is refused `TransactionConflict`.
  - A save that read them outside the transaction ("stale definitions") commits under the old rules. The store cannot
    know what a caller did not read.

The earlier `ce8eb2d31` run's precondition case used a `TripleLive` precondition, which TriplesLive refuses without a
matching retraction. Its result is not counted.

## 2. F2: the estimate against the writer

**The estimate now prices lookups.** `import_bound.clj` `estimate-us` adds 12 µs per entity in the read set, per live
predecessor and per command ID.

**The read set is capped:**

- With `TX2_READ_SET_BOUND=1`, every class refuses a repeated name (`ReadSetDuplicate`) or more than 4,096 entities or
  live predecessors (`ReadSetTooLarge`).
- An import frame (under `TX2_IMPORT_WHOLE_SUBJECT=1`) reads only what it writes. Otherwise it is refused
  `ImportReadSetNotWritten` or `ImportReadOnlyPredecessor`.

`s6/bound_gate.clj` (127 of 127 checks) sends each of the 4 classes:

- a warm-up frame;
- 3 honest 100-fact frames;
- the review's 3 adversarial frames (55,000 absent names, one existing subject named 18,000 times, 12,000 read-only
  live IDs);
- 3 frames at the cap.

**Every adversarial frame of the review is now refused by type, in every class.** The review's own attack
(`s5-attack/import-bound-estimate-against-apply`) now asserts that.

**Worst time in the writer over its estimate, among admitted frames.** These are memory-toy figures and diagnostic.

| Class | Worst admitted frame | transactMicros | Estimate (µs) | Ratio |
| --- | --- | ---: | ---: | ---: |
| live | 1 fact, 4,096 read-only live IDs (at the cap) | 50,638 | 61,857 | **0.82** |
| import | warm-up 20 facts | 2,219 | 9,410 | **0.24** |
| activation | 1 fact, 4,096 read-only live IDs (at the cap) | 52,015 | 61,864 | **0.84** |
| notice | 1 fact, 4,096 read-only live IDs (at the cap) | 34,052 | 61,859 | **0.55** |

Honest 100-fact frames ran at 0.07 to 0.17 of their estimate.

**Read the ratios with care:**

- A frame at the cap with 4,096 live predecessors is a legitimate shape: a 4,096-fact replacing save has that many.
  It holds the toy's writer about 50 ms, and its estimate (62 ms) is above the import bound, so an import cannot send
  it. A live save can; no live bound applies unless `TX2_WRITE_BUDGET_US` is set.
- At 1 billion records each lookup can be a cold segment read. The price is a warm figure, which is why the cap, not
  the price, is the bound.

## 3. F3: one refusal code for a save racing a removal

**The decision: `409 CasConflict` on every writer.** It becomes `ErasureFrontierChanged` only when the request itself
named the frontier (`erasureSeq`, as the importer and protected deliveries do).

**Why: the contract.** `SAVE-SHAPE.md` section 1, item 6, says that if anything in a save's conflict set changed after
its source position, the whole save is refused `CasConflict` and nothing is written.

- A removal on request, or a protection declaration, landing between a save's read and its commit is such a change.
  The save's frame is stale.
- The right action is to re-read and re-stage. The SDK does exactly that for `CasConflict`.
- After the re-read, the save cannot carry a removed value: the removal is in its new source.

**When `ErasureFrontierChanged` is kept.** A caller that stated a frontier (`erasureSeq`) asked "commit only at this
frontier". It must fetch the new frontier, which is what `ErasureFrontierChanged` tells it (IMP2's importer does this).

**How it is chosen.** In the gateway, after the refusal; no stored function changes:

- the general writer's `TRIPLEX_ERASURE_FRONTIER` maps to `CasConflict` unless the request named `erasureSeq`;
- for a request that named it, a per-subject `TRIPLEX_CONFLICT` maps to `ErasureFrontierChanged` when the scope's
  removal sequence moved (`frontier-moved?`, one sync after the refusal).

**The tests now measure the control instead of assuming it:**

- `s4/create_gate.clj` (lines 197-199) races the general writer at the same point (`race-at-submit`) and asserts
  `[409 CasConflict]`; the constant is gone.
- `s3/owners_gate.clj` has the control it lacked: `removal-on-request-between-plan-and-commit-general-control`.
- The review's `save-racing-a-removal` and `first-save-racing-protection` now pass. See section 9.

## 4. F4 and F11: a creation of a family a removal named before the entity existed

**Is the refusal right? Only for a frame from before the removal.**

- A save framed before the removal can carry the removed value: its data predates the removal. It is refused whole,
  `ErasureReplayDeclined`, as before.
- A save framed at or after the removal (its `sourceK` is at least the removal's position) writes a new value. It is
  the same as a new value written onto an existing entity after its own removal, which already commits. It now
  commits too.
- A save that states no source is treated as framed before.

**The rule's code:** `subject_create.clj` `removed-creation?` and `family-removed-at`.

**F11.** A removal entry records its selectors on every gateway, whatever its options. `family-removed-at` derives the
named families from the selectors as well as from the recorded families. A removal handled on a gateway without the
creation option therefore still refuses a creation framed before it.

**Costs and limits:**

- The check reads every removal entry of the scope for each protected value written onto a new entity. A database
  with many removals will want an index of named families by entity; not built.
- A selector without an attribute names every attribute protected now, not only those protected when the removal
  ran. This can only refuse more, never less.
- Option-off behaviour is unchanged: the rule runs only with `TX2_SUBJECT_CREATE=1`.

**Test: `s6/race_gate.clj`, 22 of 22 checks.** With the removal handled with and without the creation option:

- a creation framed before the removal: `[409 ErasureReplayDeclined]`;
- a creation framed after it: `[200]`, on the creation function, and it stores the new value, never the old one.

The review's `removed-family-after-removal` now shows `creationWithNewValueAfterRemoval [200]` with the option on.

## 5. F5: the card's identity check

`v01/adopted.ts` `checkWriterSplit` runs after every card arm:

- With the per-subject writer on, at least one eligible save (it has a save key and was not sent with the general
  identity) must take a per-subject function.
- With several owners or creations on, every tape M save (it names its owners) must either take a per-subject
  function or carry the gateway's typed reason (`subjectDeclined`).

`v01/writer-split.test.ts`: 3 of 3 pass.

- A wide-writer run in which every eligible save went to the general writer fails.
- A tape M save on the general writer without a reason fails.
- A general arm and general-identity saves are not counted.

## 6. F6: the 5 stored values that differed from the base

**Restored.** The S2 edit to `subject_save.clj`'s plan removed one term of an `and`, so the namespace generated one
name fewer. `subject_save.clj` now takes back exactly that one name (`(gensym)` right after the plan), so the
namespaces loaded after it embed the base's names again.

**Identities (`s4/idents.sh`, 11 settings, head `959634af4`):**

- **Against the base `23b7df344`:** 58 of 58 equal in all 9 shared settings, the 5 values included.
- **Against the save line's head `2d78680f7`:** 61 of 66 equal in all 11 settings. The 5 that differ are exactly the
  restored ones, now equal to the base. The several-owners and creation functions are unchanged.
- **With every option off** (setting `base`), all values equal.

**The cause, measured.** A probe printed the generated-name numbers inside the 3 affected quoted forms. Their
normalized code was equal, and the names were offset. The S2 condition is written with three terms again (`true`
added), which takes the base's count.

**Rejected:**

- Hashing the code after renaming generated symbols: every identity changes, options off included.
- Removing generated names from the two functions' quoted code: both identities change again, away from the base.

**The hazard stays.** Any future edit to a namespace loaded before the stored functions can shift them again.
`s4/idents.sh` against the base is the check; the page's identity table is its output.

## 7. F7 and F8: the excision scan at the serial point

**Counted.** The number of excision entities each per-subject commit scans is the number of `:db/excise` entities in
the database. No product path excises:

- The gateway never transacts `:db/excise` outside the `feed_live.clj` diagnostic.
- A removal on request masks an unsealed value, and a sealed scope destroys the key.
- The review measured 0 excision datoms after 2,000 removals on the memory database.

So on every product path the scan reads one empty index range per per-subject commit.

**Not removed from the serial point.** It cannot be made exact: an excision is made by an operator with Datomic's own
API, outside the gateway, so no counter or flag the gateway keeps would see it. The scan is the only check that does.
It costs one datom per excision entity.

**F8 (stated for operations).** One excision of anything other than a protected body turns every per-subject writer
off for the whole database, for good. That is the safe direction: the general writer takes every save. The rule for
operations: never excise outside the gateway. If someone does, the per-subject writers stay off until the database is
rebuilt.

## 8. F9 and F10

**F9.** `subject_owners.clj` `one-account?` now uses `group/classify`'s rule:

- an owner's account is its `acct/` prefix, or else its stored `:subject/account` on the lean layout;
- every owner must have the same one, and an owner with neither counts as no account.

`s6/race_gate.clj` `account-rule-matches-classify` tests it:

- two unprefixed owners with two stored accounts are declined `several-accounts`, and the general writer commits;
- with one stored account, the several-owners writer takes the save.

**F10.** The IMP2 page (`imp2/WHOLE-SUBJECT.md` section 2) is corrected. With `TX2_SUBJECT_CREATE=1`, an import frame
of one to four new subjects of one account, with one claim and a source, takes the creation function.

## 9. Command and operation IDs across accounts (the Publish builder's finding)

The Publish builder's search (`actv-lazy/PUBLISH-BESIDE-SAVES.md` section 0.2, `bf377c57f`) found that a save's
command ID is unique in the whole database (`schema.clj` 63-64, `commit.clj` 183, `subject_save.clj` 105). Operation
IDs and assertion IDs are unique the same way.

### 9.1 Today (`TX2_ACCOUNT_CLAIMS` off): what one account gets back from another's IDs

Test: `s6/accounts_gate.clj`, setting `accounts-off`.

| Account B does this with account A's ID | What B gets | What it gives away or denies |
| --- | --- | --- |
| Saves with A's command ID | `409 CommandConflict`. The SDK then replays, and its claim check answers `CommandAlreadyCommitted` naming A's transaction ID | Denies B the ID. B learns A's transaction ID. Worse: a B that claimed the ID first makes A's own save answer "already committed" with B's transaction, which A's resend logic takes as its original receipt |
| `transactionByCommand` (the `command` route), the `claim` route, the `begin` prefetch | A's transaction ID (`bClaimTxId` = `bCommandTxId` = A's in the gate) | `TriplesLive.transactionByCommand` then reads that transaction: A's changes, with A's entity IDs, attributes and values. The `claim` route with `receipt` also gives A's position, record time and operation ID |
| Saves with A's operation ID | `409 OperationDuplicate` | Denies the ID; the `operation` route gives A's receipt |
| Commits first under the operation ID of A's save in flight (the F1 shape) | Commits | Before S6, A's SDK looked the operation up, found it committed and settled on B's position: an unstored save reported stored. In the gate A's lookup names B's transaction (`aLookup.txId` is not `aJournal`) |
| Uses A's assertion IDs (an identity block) first | Commits | A's save is refused `IdentityConflict` (400). Assertion IDs are row identities, database-wide by design. The SDK draws them at random, so B must already know them |

**What B can learn:** whether an ID is used; the transaction, position and record time that used it; through the
transaction, the rows.

**What B can deny:** any ID it learns or guesses first. The SDK's operation IDs and identity blocks are random UUIDs,
so only command IDs are practical to deny. They are chosen by the client and are often meaningful (`joined:<id>`).

### 9.2 The fix: `TX2_ACCOUNT_CLAIMS=1` (default off) and the SDK's `claimAccount`

**Where the caller's account is known:**

- **The gateway, at a save:** the account of the entities it writes, by `group/classify`'s rule (the prefix, or the
  stored `:subject/account`). The request must name the same account, or it is refused `400 InvalidValue`.
- **The SDK:** when the store is opened for one account (`claimAccount`, an option of `makeDatomicRuntime` and of
  `DatomicClient`). Every save, and every `claim`, `command`, `begin`, `operation` and `fence` request, then names the
  account.
- **The product's API** (the entity handlers, the playground's tools): it knows the account of every request, so it
  can open one store per account.

**Where it is not known:**

- A raw `DatomicClient` without `claimAccount`.
- A save that writes several accounts, none, or only system entities.
- Removal commands (`erase`), which keep database-wide command IDs. The removal branch's own follow-up covers them.
- The group-commit scheduler (`TX2_GROUP_COMMIT=1`), whose in-memory keys use the plain operation ID. Not covered and
  not tested.

All of these keep today's IDs, for their saves and their lookups alike. A caller that names no account therefore
always finds its own saves: its unknown outcomes are never fenced under the wrong key.

**What it changes in the stored claim.** For a save that names its account, the stored values become
`acct-id/v1/<n>/<account>/<id>`, `n` being the account's length:

- `:triplex.claim/command-id` and `:triplex.tx/operation-id`;
- an import frame's predecessor command, which follows.

The journal's `:_tx/command-id` row keeps the client's ID, and both feeds decode the stored values back to the client's
IDs. No stored function changes: they compare a longer string. Identities are in section 6.

**Why this encoding.** The length prefix makes the boundary between account and ID exact, whatever either contains.

- `joined:<account>/<id>` is ambiguous once an account may contain the separator: (`a/b`, `c`) and (`a`, `b/c`) give
  the same string.
- 20,000 random (account, ID) pairs over an alphabet with `/` and digits gave 17,945 distinct pairs, 17,945 distinct
  stored values, and 17,945 round trips.
- A client ID that begins with the prefix is refused `400 InvalidValue`, so no plain ID can equal a scoped one.

**Old un-scoped claims.** A plain claim written before the option, or by a gateway without it, is still found for the
account that wrote it: its transaction's business entities, read from the log, are all that account's.

- That account cannot claim it again (`409 CommandConflict`).
- Another account does not find it, and its own claim of the same ID commits.
- A legacy plain operation ID of one account does not block another's.

**The F1 shape, fixed for every caller.** The `operation` and `fence` answers now name the committed transaction
(`txId`). The SDK settles only on its own journal's transaction. Any other means the operation ID is taken, so the
save is decided not applied and replays under a new ID (`persist`, `transactResolved`).

### 9.3 The gate (`s6/accounts_gate.clj`)

**Two accounts in one database, sharing every command ID and every operation ID.** One schedule in ten also shares an
ordered identity block. The writers covered: one-owner per-subject, several owners, creation, general, and import
frames. Each schedule:

1. runs account A's saves alone in one scope and account B's alone in another;
2. runs the same saves interleaved at random in a third scope;
3. compares each account's answers.

**With `TX2_ACCOUNT_CLAIMS=1`: 10,000 schedules, 127,848 saves, 18 of 18 checks.**

- 9,004 schedules gave each account exactly its answers alone.
- The other 996 shared an identity block. In all of them the only difference was the later account's save refused
  `IdentityConflict` (400), which is by design (assertion IDs are row identities).
- 0 other differences.
- Then 57,012 lookups (claim, command and operation, each by its account): **0 returned another account's
  transaction.**

**With it off: 1,000 schedules, 8 of 8 checks.** Every one differs from alone: the second account is refused
`OperationDuplicate` or `CommandConflict`. B's claim, command and operation lookups of a shared ID return A's
transaction (`_tx/…DW00` in the gate's line), and a lookup naming no account does too.

**Also in the gate:**

- **The F1 shape:** a lookup of an operation ID another account committed first names that account's transaction,
  which the SDK now refuses to settle on.
- **Legacy plain claims:** as described above.
- **The encoding:** no collisions.

**SDK:** `packages/datomic/test/claim-account.test.ts`, 2 of 2. With `claimAccount`, every lookup names the account;
without it, the requests are exactly as before.

## 12. After the second review: one stored form per ID, one account mechanism for both lines (design written before the tests, 2026-11-25)

The second review ([REVIEW-2](../s5/REVIEW-2.md), `9dc800e7b`) found the break of section 9.2 (R2-1). With
`TX2_ACCOUNT_CLAIMS=1`, a fence was stored under one form of an operation ID while the save it fenced was stored under
the other. This happened in a mixed fleet and in the per-subject replan retry. The late original then committed, and
the SDK's replay stored the save a second time.

The cause is that the form an ID took depended on each process's environment and on the code path. This section is
the design that replaces it. It follows the rules of the Publish builder's settings
(`actv-lazy/PUBLISH-BESIDE-SAVES.md` 0.8 at `2084d3ba7`): a setting stored in the database, one-way, and the
environment only grants permission. The Publish builder's answer (its 0.9) is that the gateway's mechanism is the one
both lines keep; section 12.4 says what the join layer changes to use it.

### 12.1 Operation IDs: one stored form in every state

An operation ID is stored as the client sent it: by the save, by its replan retry, and by the fence, on every gateway,
whatever the setting.

- Scoping operation IDs by account bought almost nothing. The SDK draws them at random (a UUID per attempt), so another
  account can only reuse one it has already seen, and the feed shows those only once they are committed.
- Reusing a committed ID refuses only the reuser. An operation ID taken by another transaction is never settled on: the
  receipt names its transaction, and the SDK checks it against its own journal (section 9.2).

**What this makes impossible:** a fence and a save of one operation stored under different forms. That is R2-1 by
both of the review's paths, and on any future gateway build too, because no code chooses a form.

### 12.2 Command IDs: the setting

**Where it lives.** `:triplex.scope/account-ids` = 1 on the database's scope entity: one setting per database. Absent
means command IDs are stored as sent (as before). A value other than 1 is one this build does not know, and it refuses
every save of that database (`409 SettingUnknown`), so the next setting a later build adds stops this build the same
way.

**Who turns it on.** Only a process started with `TX2_ACCOUNT_CLAIMS=1`, through `POST /v1/db/<db>/settings
{"accountIds": true}` or at its first save that names an account. It never turns off. `TX2_ACCOUNT_CLAIMS` no longer
changes how any request behaves; it only grants permission.

**The transition moves the writer functions.** The transaction that sets the value also, for each save-writer
function installed in the database (the general commit function and its variants, the one-owner, several-owners,
creation and covering-owner functions):

1. installs the same body under a twin ident (`<name>-ids1`);
2. replaces the body under the old ident with one that refuses (`TRIPLEX_CONFLICT`, answered `409 CasConflict`, which
   the SDK replays).

The functions every build calls inside or beside a save (row assertion, removal guards, group application, hints,
folds) are not moved. A writer function first installed after the transition is moved the first time this build
routes a save to it, by the same statements; two processes doing it at once write the same values.

**How a gateway learns it, and how stale its view may be.**

- Every gateway of this build reads the setting from the database value it prepares a save on, and the same for every
  lookup. With it on, the save calls the twins (`account_claims.clj` `route-data` and `route-plan`; the replan retry
  calls what the first attempt called).
- Its view can be stale only between that read and the commit. A save prepared with the setting absent calls the old
  idents; if the transition commits first, those refuse it, and the SDK's replay is prepared under the setting. **No
  save prepared under the old view commits after the transition.**

**One place chooses the form.** `account_claims.clj` `stored-ids` picks it once per save:

- **Scoped** (`acct-id/v1/<n>/<account>/<id>`): the save names its account, writes only that account's entities, and
  the setting is on.
- **Plain:** any other save that names an account (its entities are several accounts' or none).
- **As sent:** a request that names no account.

`apply-ids` writes the choice into the prepared data, and the replan retry re-applies the same choice from the
request's `:triplex/stored-ids` (`storage.clj`). That fixes R2-1b. The gate `s6/stored_ids_gate.clj` lists every place
in the gateway that writes or reads a stored ID, and fails if one is added or changed; the list
(`s6/stored-id-sites.txt`, 73 lines) is the answer to "every place a stored ID is computed today": the form is
computed in `stored-ids` and written in `apply-ids` only; every other listed line reads or checks an ID in the form the
request already carries.

**A save in flight across the transition.**

- Prepared before, committing after: refused by the old ident, then replayed under the setting. Nothing stored.
- Committed before: its claim is plain. A resend naming the same account after the transition is refused
  `CommandConflict` (`stored-ids` finds the account's plain claim), and the SDK's claim check finds it as the account's
  own.

**What an old build does.** A build that does not know the setting calls the writer functions by their old idents.
Once the setting is on, every save it makes, whichever writer, is refused, and so is a save it planned before the
transition and commits after it: **the window the Publish builder admits for its old builds (one write planned before
the transition) is closed here.** The test `an-older-build-is-refused-once-the-setting-is-on` runs it for the one-owner,
several-owners, creation and general writers: `409 CasConflict`, no operation and no command stored.

- Exactly which builds this covers: every build whose writer functions are this build's, which is every build since
  the base `23b7df344` run with the same writer options (their identities are equal, section 6). A build whose writer
  code differs installs its own functions under its own idents and is not stopped; two such builds already cannot share
  a database safely today.
- Removals, declarations, fences and the other non-save routes of an old build still run. None of them stores a command
  ID of an account's save.

**Ownership of plain claims (one rule for both lines).** A write's account is the account of the entities it writes:
`acct/<account>/...`, the stored `:subject/account`, the join layer's metadata `lazy/account/<kind>/<account>` (kind
`releases`, `origin`, `clock`, `erasure`, `dispatcher`; `mask` and `cursor` too), and a document namespace that names
its account in clear, `notice:v2:<n>/<account>/...` (n the account's length). System entities (`_...`) and the join
layer's present documents, `notice:v1:<hash>:...`, are journals and never decide it: their account is inside a hash.

- **Every change, not some change** (the Publish review's condition, `act10/REVIEW-3.md` U4): a write has an account
  only when every business entity it writes is that account's, and a plain claim belongs to an account only when every
  business entity its transaction wrote is that account's.
- A lookup naming an account finds its scoped claim, or else a plain claim that is its own. Any other plain claim is
  answered `taken`, and its transaction is never returned.
- A plain claim of no one account (several accounts' entities, an entity of no account, or system entities only)
  refuses every account's save of that ID (`CommandConflict`) and is answered `taken` to every account's lookup, so it
  is never committed twice.
- This changes R2-11's answer: a save across two accounts is no one account's. A resend of it naming one of them is
  refused, never stored again, and its lookup answers `taken`, never the receipt.

### 12.3 The reserved prefix, the command path and the other findings

- **R2-3:** no client-supplied ID may begin with `acct-id/v1/` on any route (save, claim, begin, command, operation,
  fence), with or without an account named, and whatever the setting.
- **R2-4:** a command lookup is made for an account when the caller names one, or when it names its own save's
  entities and they belong to one account. The SDK sends `claimAccount`, or else the frame's entities. A plain claim of
  other accounts is answered `taken`, and the SDK fails the save with `DatomicCommandIdTaken`, a decided refusal that
  is never another account's receipt. A caller that names neither, such as `TriplesLive`'s claim check run before the
  transaction reads anything, keeps the database-wide answer for plain claims and never sees a scoped one.
- **R2-2:** a replay is judged by the source of its save's first attempt.
  - The SDK sends `frameSourceK` on every replay: the source its first attempt sent (null when it sent none, an
    optimistic attempt).
  - The gateway refuses a save carrying it with `409 ErasureReplayDeclined`, never replayed, when it writes a protected
    value of an (entity, attribute) family that a removal named at a position after that source, on a new entity or an
    existing one (`storage.clj` `replay-frame-check!`, inside `tx-data`, so every writer and the replan retry).
  - A creation racing a removal is still answered `ErasureReplayDeclined` at once when the removal named its family
    (`removal-race-declined?`).
  - Both rules compare the removal's position with the frame's source, so they hold whether a removal takes effect at
    its entry's position (today) or at its Datomic commit (DX-ERA2's option): a removal not yet published refuses every
    write it can reach (503), so a replay is admitted only after it is published, and is then judged by its first
    source. Not run on DX-ERA2's code, which does not merge into this branch (five files conflict).
  - With the per-subject writers off, the save holds the scope's writer lock from its plan to its commit, so a removal
    cannot land between them: it waits, and then covers the value (the review's test now shows this on its own thread).
  - Cost: a replay whose first attempt was optimistic is judged as framed before every removal, so it is declined when
    it writes a family any removal ever named.
  - Found on the stack: the SDK's optimistic source is the last position the client saw, which can precede the removal,
    so a creation saved after the removal was declined, and so would every later one. On `ErasureReplayDeclined` the
    SDK now reads the head once; the caller's next save is framed after the removal and stored (`sdk-stack.ts`
    `REPLAY_ACROSS_REMOVAL`).
- **R2-5:** a save naming an account whose entities belong to no one account keeps the plain form; it is not refused.
  It is refused only when its entities are another single account's.
- **R2-6:** the general writer's refusals that carry no marker are decided by their exact messages (`outcome.clj`),
  answered 400 and never replayed. The stored functions are unchanged.
- **R2-7:** the fence accepts any operation ID the save accepts.
- **R2-8:** the 503 answer names the failure's class (`cause`) on every write route, the privacy-guarded ones included.
- **R2-9:** the fence route stays unbounded. Operation IDs are random per attempt, so fencing another caller's in-flight
  operation means knowing an ID the store has not published. The review's 3,000 fences per setting left saves, feed and
  positions unaffected, at about 2 datoms each.
- **Group commit:** a save under the setting is not grouped (it calls the twins, which the group path does not route).
  A group of an old build is refused at its members' functions.

### 12.4 What the join layer changes to use this mechanism

1. Drop the `joined:v2/<n>/<account>/<id>` form and the `accountKeys` setting. A Publish's client ID is
   `joined:<id>` again, looked up in the plain form for records from before as well.
2. Open each held account's client with the SDK's `claimAccount` set to that account. Its commits and every lookup
   (`claim`, `transactionByCommand`, `operation`, `fence`) then name the account; the gateway stores the claim as
   `acct-id/v1/<n>/<account>/<id>` once the database's setting is on.
3. **Move the account's documents to a namespace that names the account in clear:** `notice:v2:<n>/<account>/<hash>:`
   in place of `notice:v1:<hash>:` (n the account's length; the hash as now). This is what lets a settlement frame,
   which writes only settlement documents, have an account. Without it a frame writes only journals, has no account,
   stores a plain claim, and another account can still take its computable ID first (U3). Old `notice:v1:` documents
   must still be read.
4. Every write an account's processes make, frames and the enrolment (`join-held-enrolment:<account>`) included, names
   the account and writes only that account's names. A write that also touches another account's names, or an entity
   of no account, has no account, keeps the plain form, and stays open to U3 and U8.
5. Turn the setting on from a process with `TX2_ACCOUNT_CLAIMS=1` (`POST /v1/db/<db>/settings {"accountIds": true}`),
   after every gateway runs this build. It is the same one-way database setting for both lines; the join layer needs no
   setting of its own for IDs. Its other settings (frame guards, the cap, the ledger mode) stay in the origin fact.
6. Make `original`'s ownership check "every change in this account's names" (U4) and keep it as a second check of
   what the gateway returns.

**What this closes, once 1 to 5 are done.**

- U8: another account can neither read a Publish's record by its computed command ID (its lookup finds its own scoped
  claim or `taken`; a lookup naming no account finds no scoped claim) nor take a Publish's ID first (its own claim is
  stored under its own account).
- U3: a frame's and the enrolment's claims are stored under their account, so another account's save under the same
  ID is stored under its own and refuses nothing.

**What stays.** A write of no one account's names (system entities only, or two accounts' names) under an ID before
the account's own write refuses that write (`CommandConflict`), never a wrong acknowledgement. Whether an ordinary
client may write system entities is the API's rule, not the store's.

## 13. After the third review: the fourth pass (design written before the tests, 2026-11-25)

The third review ([REVIEW-3](../s5/REVIEW-3.md), `c85a0d0b3`) found the setting fit to merge off and broken on: a scope
open put a working general writer back under its moved ident (R3-1). This section is the fourth pass.

### 13.1 Every place a stored function is written, and the setting

A moved ident stays refused only while nothing writes a working body under it again. These are all the places any
build writes a stored function (`:db/fn`), found by searching the gateway for `d/function` and `:db/fn`:

| Where | Idents | Moved by the transition | Under the setting |
| --- | --- | --- | --- |
| `commit.clj` `install-base!` (every scope open; writes when the scope's recorded hash differs from the process's: another build's `commit.clj`, `TX2_LOAD1_PROFILE=1`, the covering-owner options) | `:triplex/commit` | yes | the body goes to the twin; the old ident keeps the refusal; the recorded hash is left as the transition found it |
| `commit.clj` `install!` (scope open; a variant when absent) | `triplex.write/v-*` | yes | a new variant is installed under its twin, with a refusal under its own ident |
| `subject_save.clj` `install!` | `triplex.subject/v-*`, `triplex.subject/prefetch-*` | the writer (`v-`) | as above |
| `subject_owners.clj` `install!` | `triplex.subject/owners-*` | yes | as above |
| `subject_create.clj` `install!` | `triplex.subject/create-*` | yes | as above |
| `owner_layout.clj` `install!` | `triplex.owner/v-*` (moved), `triplex.owner/fold-*` | the writer (`v-`) | as above |
| `general_prefetch.clj`, `subject_hints.clj` `install!` | `triplex.write/prefetch-*`, `triplex.subject/hints-*` (read-only, `d/with`) | no | unchanged (guarded) |
| `group.clj` `install!` | the group guard, the queue clock | no | unchanged (guarded) |
| `group_prepare.clj` `install!` | group application | no | unchanged |
| `erase.clj` | the removal guards | no | unchanged |
| `layout_replay.clj`, `ha_shared.clj`, `owner_layout.clj` `install-fixture!` | replay tooling, the HA lab, a test fixture | no | unchanged |
| `account_claims.clj` | the setting guard, the twins, the refusals | — | — |

**How each install respects the setting** (`account_claims.clj` `installing`, `install-sites`). Every install function
in the table's first nine rows runs under `installing`, whoever calls it (a scope open, a test, a tool). Its
transaction is rewritten:

- the setting attribute absent: unchanged (a database without the setting stores exactly what it stored before); if
  the setting appeared while the install was in flight, what it wrote is moved at once;
- the setting attribute present: the transaction carries the setting guard (`:triplex.account/setting-guard-v1`,
  installed with the attribute), refused if the setting changed since it was read, then retried;
- the setting on: a body for a moved ident is written under its twin (which also refreshes the twin with this build's
  code: R3-1b), and the old ident gets or keeps the refusal.

**What this build cannot control: another build's code.** A build that does not know the setting runs its own
`install-base!`. It writes its body under `:triplex/commit` when its hash differs from the scope's recorded hash. Two
measures bound that:

1. Under the setting this build never changes the recorded hash, so a build with the hash recorded at the transition
   (every build whose general writer is the base's, `23b7df344` and `a6d02225c` included) never rewrites the old
   ident.
2. Every save this build routes reads the body under the ident it routes away from (one datom); when it is a working
   body, the refusal goes back before that save commits; every scope open by this build does the same for all moved
   idents (`repair!`). Saves of the other build between its open and this build's next save commit: that window is
   measured (13.4), not closed. Operations rule: after the transition only builds that know the setting open the
   database.

### 13.2 The account authority: what the gateway does, and what the layer in front must guarantee

**What the gateway does now.**

- A request that names account A and writes any entity of another account is refused `400 InvalidValue`, on every
  writer: it is checked in `stored-ids`, which runs in `commit!` before any writer is chosen (one owner, several
  owners, creation, general, import frames, group commit). Before this pass it was refused only when every entity was
  another single account's.
- Under the setting, every save that names A is stored under A's scoped form, whatever else it writes (system
  entities, documents that carry no account). So after the transition a plain claim can only come from a request
  that names no account.
- The reserved prefix is refused on every route that stores or looks up a command or operation ID: save, fence, claim,
  begin, command, operation, and now removal (`erase`), which stores its command ID as a claim (R3-2 route 2). The
  removal route uses the removal branch's own call, `account-claims/check-ids!` on `commandId`, written exactly as
  `DX-ERA6` writes it in `main.clj`, so the two merge without conflict. The declaration route (`protection`) takes no
  client command ID and is left as it was. One test walks every route.

**What the gateway cannot do: tell who the caller is.** The account a request names is whatever the request says.

**What the layer in front of the gateway must guarantee:**

1. Every write and every lookup names an account (`account`, the SDK's `claimAccount`), and that account is the
   authenticated caller's, set by the layer, never taken from the client's body.
2. A caller writes only its own account's entities; the gateway enforces the half it can see (no other account's
   entities in a request naming A), the layer enforces that A is the caller.
3. Requests that name no account (the system's own writes) come only from the system. Only such a request can write
   a plain claim after the transition, and only such a claim can still refuse an account's command ID (R3-5).
4. Removal and declaration requests come only from callers allowed to remove (the gateway refuses the reserved
   prefix there; it cannot judge who may remove).
5. Reads of rows are not covered: the gateway has no read authority.

With 1 to 4, R3-2's route 1 is closed (B cannot name A), route 2 is closed in the gateway (the prefix), and R3-5 can
be reached by the system only.

### 13.3 R2-2 with the removal branch: the merged rule, this branch's half

- **Framing (rule 1).** A save is framed at the earliest of the positions it states, its first attempt's
  (`frameSourceK`) and its own (`sourceK`), and at the removal sequence it read (`removalSeen`, accepted when sent;
  the removal branch's SDK sends it). It is declined when a removal naming a protected value it writes is later than
  that frame; a save that states none is declined against any such removal (`storage.clj` `frame-of`,
  `frame-check!`, on every save, not only replays).
- **This SDK always states a frame** (rule 2): an optimistic attempt sends no source, so it sends `frameSourceK`, the
  newest position the client had seen; a replay sends its first attempt's. So a value saved after a removal the client
  had seen is not declined for having no source (R3-6, bounded). A null `frameSourceK` (an SDK from before) states
  nothing.
- **Declined commands are recorded** (rule 3): a save declined across a removal that stated its frame has its commands
  recorded (`:triplex.removal/declined-command`, `:triplex.removal/declined-by`, the removal branch's own attributes),
  and every later save under one of them is declined, whatever it states (R3-3). Under the setting the recorded form
  is the scoped one, so one account's declined command never declines another's.
- **The creation rule** (`removed-creation?`) judges the same earliest frame.
- The comparison (rule 4) is the removal's published position against a position, and its sequence against
  `removalSeen`, both from the same published record.

### 13.4 Each finding of the third review

| Finding | Fix | Test |
| --- | --- | --- |
| R3-1 (a reopen put the old general writer back) | every install respects the setting (13.1); routed saves and opens restore the refusal | `s5/attack3_gate.clj` `a-reopen-with-another-commit-hash-restores-the-old-ident`, `a-reopen-by-a-real-other-general-writer`; `s6/installs_gate.clj` (every option combination, another build's general writer, an old build's own rewrite); the review's transition stacks with real `a6d02225c` and `23b7df344` gateways, predecessor lookup on and off |
| R3-1b (the twin never refreshed) | an install under the setting writes this build's body under the twin | `s6/installs_gate.clj` `twinsWork` |
| R3-2 route 1 (naming the account) | the gateway refuses a request naming A that writes another account's entities, on every writer; the rest is the front layer's (13.2) | `s6/installs_gate.clj` `a-request-naming-one-account-cannot-write-another`; `s6/stored_ids_gate.clj` frames (mixed) |
| R3-2 route 2 (a removal under the prefix) | the prefix refused on `erase` (the removal branch's `check-ids!` call, same text) | `a-removal-takes-an-accounts-scoped-command-id`; `every-route-refuses-the-reserved-prefix` |
| R3-3 (a resend after a decline stored the value) | the merged rule's frame on every save; declined commands recorded | `r2-2-replays-across-a-removal`, `r2-2-race-on-each-writer` |
| R3-4 (an import stream stopped at the transition) | the predecessor keeps its stored form | `an-import-chain-across-the-transition` (accounts-on-import) |
| R3-5 (a write of no one account's names blocks an ID) | under the setting every save naming A is A's; only a request naming no account (the system's, 13.2) can still write a plain claim | `one-account-against-anothers-command-ids-with-the-setting-on` (measured); `stored_ids_gate` frames |
| R3-6 (an optimistic replay declined for any removal) | the SDK states its frame on an optimistic attempt | `r2-2-an-optimistic-replay-against-an-old-removal`; SDK suite |
| R3-7 (an old build's refusal named nothing) | the refusal's text names the setting; this build answers it `409 CasConflict`. **Corrected after the fourth review (R4-6):** a build that does not know the setting never shows that text: on the stack `a6d02225c` answers the refusal `503 OutcomeUnknown` (after a fence of about 400 ms a save) and `23b7df344` `400 TransactionRejected`; neither names the setting. The text is in the transactor's refusal and in the gateway's log only | `the-refusal-names-the-setting` |
| R3-8 (account names differ by form) | one rule, `[A-Za-z0-9_.-]{1,64}`, in `account_claims.clj`, `group.clj` and `subject_owners.clj`, and for a request's `account` | `a-request-naming-one-account-cannot-write-another` (`dottedAccount`) |

### 13.5 The merge with the removal branch (replaced after the fourth review)

**The removal builder writes that merge, not this branch.** The resolution this section proposed in the fourth pass
(take the removal branch's side for the replay rule and drop this branch's `frame-check!`, `declined-check!` and
`record-declined!`) was wrong: the fourth review (R4-3) found that, at the removal branch's default (its replay rule
off), the merged build then has no decline check at all, because dropping them also drops the third pass's
`replay-frame-check!`, which the branch never touched; R2-2 came back in full (the SDK's replay across a removal stored
the removed value 4 of 4, the caller's resend 4 of 4, a save racing a removal 3 of 5 writers).

**The reviewer's corrected resolution** (trial merge `9fe2e5f02`, 23 of 23 R2-2 cases declined with the rule off):

- the conflicts are as listed before: `storage.clj` 2 hunks, `DatomicStorageAdapter.ts` 2, `s5/attack3_gate.clj`
  add/add;
- take the branch's side in the SDK (`wire()`, `removalSeen`) and keep `TRIPLEX_ACCOUNT_IDS_ON` in the catch tail;
- **keep** this branch's `frame-check!`, `declined-check!` and `record-declined!`, each run only on the branch's
  replay-rule-off path (`(when (not replay-rule) ...)` around each, about 60 lines in `storage.clj`); with the rule on,
  the branch's `decline-check!` decides;
- or, instead, flip the branch's `replay-rule-default` to true in that same merge;
- either way the branch's `already-stored?` and its declined-command records stay; they use the same attributes as
  this branch's (`:triplex.removal/declined-command`, `:triplex.removal/declined-by`).

The fifth pass adds `guard!` at the top of `storage.clj` `commit!` (one line) and changes `account_claims.clj` only;
neither touches the removal branch's hunks.

### 13.6 The gates of the fourth pass (2026-11-25, diagnostic sizes on the Mac)

**Images.** Every gate ran by image ID from `s5/image3.sh`, which bakes the head under test, the old builds (`a6d02225c`,
the base `23b7df344`, `03bb49cd3`) and the bundled drivers.

- `tx2-dxs5r3:3058ecf4d…` (chain 5): the head before the `:triplex/commit` repair fix.
- `tx2-dxs5r3:c2ed38553a9b` (chain 6, `sha256:506d9ae8940c…`): the image of record. The pushed head `80b12a669`
  differs from it only in the removal route's prefix check (the same check written as the removal branch writes it)
  and a test edit; that commit was checked in development mode against the image: the installs gate 120 of 120 with
  predecessor lookup off, the removal route answering `400 InvalidValue` under the prefix.

**Chain 6, all green except the review's own known harness case:**

| Gate | Result |
| --- | --- |
| The review's `attack3_gate.clj` | 116, 116, 116, 118 and 116 of the same in the settings accounts off, accounts on, predecessor lookup off, import and group; in the 3 settings with the one-owner writer off it fails only `r2-2-race-on-each-writer`'s general-writer arm, 10 each: the test runs the removal on the saving thread, which cannot take the scope lock (`503`); the review counts that case as "the removal waited" |
| `s6/installs_gate.clj` (new) | 121 of 121 in 4 settings: 9 option combinations reopened after the transition, each against two other writers, no working body under any moved ident; an old build's rewrite put back by the next routed save; the refusal names the setting; the reserved prefix refused on 7 routes; a request naming one account cannot write another's (including a dotted account name) |
| `s6/stored_ids_gate.clj` | 109 of 109, predecessor lookup off (chain 5: 109 of 109 in 4 settings) |
| The fuzzer with transitions, removals and faults (`fuzz3`) | 18 seeds, 86,082 saves (serial, concurrent and shadow), 0 differing, 0 unjustified refusals; chain 5 added 38,304 with the setting on from the start |
| The SDK stack | fault, constraints and replay all exact |
| The owed stack cases (`s6/transition4.ts`) | A, B (killed at 0, 25 and 80 per cent), C and D all true, below |
| The review's transition stacks, predecessor lookup on and off | 45 saves each; `storedByABuildThatDoesNotKnowTheSetting: []`; the plain claims listed are the profile store's saves, which name no account, stored as sent by design |
| The mixed stack | 11 of 11 exact |

**Chain 5** (the same image line before the repair fix) passed the rest of the standing gates: the second review's
`attack2` in 6 settings; outcome 426 of 426 in 5; the account gate 10,000 schedules, 127,848 saves, 0 differences;
group 2,000 schedules; creation 145, 145 and 147; owners 262 each; the fault fuzzers 31,258 (server) and 31,228 (group
with accounts), the protected fuzzer 7,200 plus 9,426, the plain fuzzer 19,200, all 0 differences. **Option off:** the
transaction log with the setting absent is identical datom for datom to the base and to `a6d02225c` (7,600 datoms,
apart from the scope key), and the stored-function identities equal the base in 6 settings.

**The owed stack cases**, measured:

- **A: two real gateways turn the setting on at once while an old build's group commits are in flight.** The old
  build (`a6d02225c`) sent 869 saves; 479 committed, all before the transition (t 2934); 0 after it; 390 were refused
  `503 OutcomeUnknown` by the old build. Both new gateways answered the turn-on with the same transition (t 2934);
  this build's save after it is stored under the scoped form.
- **B: the transactor killed during the transition's own transaction** (the kill 0, 25 and 80 ms after the request).
  At 0 ms the kill landed before the commit: after the restart the old build still saved (the setting off, every ident
  as it was), turning on again moved everything, and the old build was then refused. At 25 and 80 ms the transition had
  committed: after the restart the old build was refused at once and turning on again answered the existing setting.
  No run left a mix, and this build's probe was stored under the scoped form each time. An earlier development run had
  B80 false from a transient `503` on the second turn-on; chain 6 and three other runs had all B cases true.
- **C: covering-owner saves under the setting**, and **D: sealed values under the setting**: stored, under the scoped
  form.
- **U1:** 0 `TRIPLEX_IDENTITY` in every stack run of this pass.

Evidence: `evidence/DX-S6-save-line/s6c-final5-3058ecf4d.tar.gz`, `s6c-final6-c2ed38553.tar.gz`, `s6c-stack-owed-dev.tar.gz` in
the project folder, with `SHA256SUMS`.

### 13.7 What the fourth pass does not test

- **A database restored from a backup taken before the transition:** not run. By reading: the restored database has
  no setting attribute and the original bodies, so it behaves as a database that never turned the setting on; a
  later turn-on moves the idents again. Saves made after the backup and before the restore are gone with the restore,
  as for any restore.
- **A build with different writer code that does not know the setting:** the gates use the real old builds, whose
  general writer is the base's. A build with another `commit.clj` rewrites `:triplex/commit` on its open; this build
  puts the refusal back on its next routed save or open. Saves by that other build in between commit: the window is
  measured in case A, not closed. The operations rule stays: after the transition only builds that know the setting
  open the database.
- **Case B's timing is probabilistic:** the kill lands where the timer puts it (in chain 6, once before the commit and
  twice after); each run checks the state it left, it does not prove every instant was hit.
- **Who the caller is:** the gateway cannot tell; that is the front layer's (13.2).
- **Times:** every time on this page is diagnostic (Mac, toy sizes); none is a latency verdict.

## 14. After the fourth review: the fifth pass (design and predictions written before the counted runs, 2026-11-25 20:40 EST)

The fourth review ([REVIEW-4](../s5/REVIEW-4.md), `9c0d7ea26`, fuzz totals `84d470328`) found `9f210018f` fit to merge
with the setting off, and two High findings with it on: an older build still writes after the transition (R4-1), and a
request naming one account can make an entity another account's (R4-2, setting on and off). R4-3 (the merge with the
removal branch) is the removal builder's: 13.5 now gives the reviewer's corrected resolution.

### 14.1 The changes

| Finding | Change | Where |
| --- | --- | --- |
| R4-2 (High) | A request naming A that asserts `:subject/account` with any value but the string A is refused `400 InvalidValue`, setting on and off, on every writer (checked in `stored-ids`, before any writer is chosen). Only the rows whose text names the field are decoded. A save that gives an entity its own account's value is stored, and the entity is then that account's (another account is refused writing it) | `account_claims.clj` `other-account-values`, `request-rows` |
| R4-1 (High), the general writer | The transition's own transaction also puts an attribute predicate on the scope's recorded general-writer hash (`:db.attr/preds clojure.core/nil?`, Datomic's own mechanism; that function is on every transactor's classpath and is false for any hash). An older build writes its general writer under `:triplex/commit` only when the recorded hash is not its own, and always with its hash in the same transaction, so the database refuses that transaction whole: the older build's open fails and its body is never written. This build never writes the hash under the setting | `account_claims.clj` `hash-bar`, `turn-on!` |
| R4-1, everything else, and the fuzz case | `guard!`, the first step of every save of this build (before any check that can refuse it): when any stored function was written since this process last looked (the newest `:db/fn` transaction moved), every moved ident and any new writer ident is checked and each working body is replaced by the refusal (a new ident is moved to its twin). So the window an older build opens under a new ident, or a body written without a hash (R4-7), closes at this build's next save of any kind, including a save refused before routing | `account_claims.clj` `guard!`; `storage.clj` `commit!` |
| R4-5 (Medium) | A plain claim committed after the setting's transaction is no account's: an account's lookup does not return it, and it never refuses an account's save of that command (stored under the scoped form) | `account_claims.clj` `after-setting?`, `find-claim`, `stored-ids` |
| R4-8 (Low) | Every scope open of this build (`installing`) and every `turn-on!` installs the setting guard when the attribute exists without it, and the hash bar when the setting is on without it | `account_claims.clj` `ensure-setting-schema!` |
| R4-7 (Low) | An install that read the database before the transition and writes a new hash after it is refused by the hash bar and retried on the new view (`changed?`); one that writes no hash is closed by `guard!` at the next save | as above |
| R4-4 (Medium) | Predecessor lookup on, on every gateway, is a condition for the setting. A process with it off neither turns the setting on nor serves a save under it: `409 AccountIdsNeedPredecessorLookup` (after `guard!`'s repair, so it still closes a window). `TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS=1` (test only) lets the gates keep exercising that path | `account_claims.clj` `pred-lookup-required!` |
| R4-6 (Low) | 13.4 corrected: older builds never show the refusal's text | page |

**What the window is now.**

```
older build opens after the transition
 ├─ its general writer differs (hash not its own) ──► install refused by the database (hash bar): no window
 ├─ its writer has an ident the database did not hold ─┐
 └─ a body written without a hash (stale install) ─────┴─► working until THIS build's next save of any kind
                                                            (guard!: one scan of the :db/fn datoms per save)
```

The remaining window has no bound in time when this build receives no save. The reviewer's lever was tried for it
too: Datomic refuses an attribute predicate on its system attributes (`s6/system_preds.clj`: `:db.error/attr-pred-on-
system-attr :db.attr/preds cannot be added to system attribute :db/fn`, the same for `:db/ident`), and an older build's
new writer writes nothing else this build could put a predicate on. So the operations rule stays for that case: after
the transition only builds of this pass or later open the database; breaking it costs saves of that build until this
build's next save, which `guard!` then refuses, and their plain claims are no account's (R4-5).

### 14.2 Predictions (written before the counted runs)

- **In process.** The reviewer's `a-request-naming-one-account`: the planted case refused, 0 of 10 stored (5 settings,
  setting on and off). `the-admitted-window-after-an-old-build-opens` errors at its first step in every setting: its
  `old-open!` transaction is refused by the hash bar (`:db.error/attr-pred … clojure.core/nil?`); this is the expected
  result and is listed as such. `an-install-read-before-the-transition-commits-after-it` passes (its install is refused
  by the bar; `oldIdentWorksAfterTheCrash` false). The other attack4 and attack3 tests pass, apart from the third
  review's general-writer harness arm (10 assertions in each setting that sends every save through the general
  writer).
- **The fuzzer, the reviewer's seeds 733 to 735 in `accounts-on-general-nopred`** (3 differences on the old head,
  reproduced here first): 0 differences; every old-build open is refused by the bar (`oldOpensBarred` equal to the
  old-reopen steps), and the body then written without a hash is closed by the step's next save of this build.
- **The guard's cost (Mac, diagnostic):** setting absent, one datom read and no transaction; setting on, one scan of
  the `:db/fn` datoms per save (11 to about 140 datoms here), under 10 µs.
- **Setting absent:** the native log identical datom for datom to the base; the 58 stored-function identities equal in
  6 settings (no stored function changed).
- **The window stack (`s5/window.ts`, predecessor lookup on):** P1, `a6d02225c` with the serial options: 10 of 10
  stored after its open (its new ident; this build has not saved since), then 0 of 10 after this build's first save
  (the review saw 10 of 10 after three routed saves), 0 while alone, 0 after a head open. P2, `a6d02225c` under the load
  profile: its open refused (logged `OPEN_REFUSED`), so no save of it at all; `23b7df344` refused after it. P3: the
  account's own client saving the command an older build stored in P1's window: stored (the review saw
  `CommandAlreadyCommittedError`). With predecessor lookup off (and the test override on the head's gateways), the
  same.
- **What would show this wrong:** any older-build save stored after a save of this build; any older-build open that
  writes a body with a hash; a plain claim returned to an account after the setting; any difference with the setting
  absent.

### 14.3 The gates of the fifth pass (2026-11-25, diagnostic sizes on the Mac)

**Image.** `tx2-dxs5r3:80cdfd858934` (`sha256:da284034c683…`), built by `s5/image3.sh` from `80cdfd858` and started by
image ID. The later commits change test files, the stored-ID list and this page only (no file under `packages/`
differs from `80cdfd858`); the in-memory runs mount the committed test files. The mixed stack's rerun used
`tx2-dxs5r3:f76454bc66a4` (`sha256:a75406481d75…`), built from `f76454bc6` for its driver's diagnostic.

**Reproduced first.** The reviewer's seeds 733, 734 and 735 in `accounts-on-general-nopred` on the fourth pass's
gateway (`c2ed38553`'s image, the review's updated fuzzer): 3 differences, all the review's case (`:old-reopen`, the
save of this build `400 ProtectedTypeUnsupported`, then the stale planner `200` on both scopes). Each seed stops at
its difference (6,746 serial saves).

| Gate | Result |
| --- | --- |
| `s6/window_gate.clj` (new) | 107 of 107 in 6 settings (accounts on, predecessor lookup off, serial, general, general with lookup off, group) |
| The review's `attack4` | 21 passed, 0 failed, 1 error in each of its 5 settings; the error is the listed one (`the-admitted-window-after-an-old-build-opens`: its old build's open is refused by the hash bar). The planted case: 0 of 10 stored (10 refused `400`). The stale install: refused by the bar, `oldIdentWorksAfterTheCrash` false, every old save after it refused |
| The review's `attack3` | 116 of 116 in accounts on, lookup off, serial and group; 118 of 118 with imports; in the 2 general settings 106 of 116, exactly the listed harness arm |
| `s6/installs_gate.clj` | 123 of 123 in 4 settings |
| `s6/stored_ids_gate.clj` | 109 of 109 in 4 settings (after the stored-ID list was reviewed for R4-5's three new lines) |
| The fuzzer with the transition, old-build opens, stale planners, removals and faults | the review's seeds 733 to 735, `accounts-on-general-nopred`: 14,388 saves (11,688 serial, 2,700 concurrent), 0 differences, 118 old-build open steps, all 236 opens (two scopes) refused by the hash bar; seeds 731 to 733, `accounts-on`: 14,420 saves, 0 differences, 113 steps, 226 refused |
| Setting absent: native log | identical datom for datom to the base `23b7df344` in 2 settings (7,598 and 7,600 datoms), apart from the scope's random key |
| Setting absent: identities | the 58 stored-function identities equal to the base's in 6 settings (the head adds the same 8 as before) |
| Datomic's own predicates on system attributes | refused (`s6/system_preds.clj`): `:db/fn` and `:db/ident` cannot take one |
| Standing gates | outcome 426 of 426 in 5 settings; race 22; bound 127; the S5 attacks 49 and 151; creation 145, 145, 147; owners 262 each; account gate 10,000 schedules (127,848 saves), 1,000 off, 2,000 group, 0 differences |
| The window stack (`s5/window.ts`, real `a6d02225c` and `23b7df344`), lookup on | P1 serial build: 10 of 10 stored after its open, **0 of 10 after this build's saves** (the review: 10 of 10), 0 of 172 alone for 60 s, 0 of 10 after a head open. P2: the profile build's open refused both times (`OPEN_REFUSED`, answered `503 OutcomeUnknown`; its gateway logs no cause; in the review's run of `9f210018f` the same open succeeded and stored 10 of 10, and in process the same transaction is refused by the hash bar), so none of its saves; `23b7df344` refused 5 of 5. P3: the account's own client saving the command the old build stored in P1's window: **stored** (the review: `CommandAlreadyCommittedError`), its claim not the old build's |
| The same, lookup off (head with the test override) | the same: 10, 0, 0 of 165, 0; P2 refused twice; P3 stored |
| The review's transition stacks (`s5/transition.ts`), lookup on and off | 45 saves each; `storedByABuildThatDoesNotKnowTheSetting: []`; every old-build save after the transition refused (26 of 26 with lookup on), after this build under the load profile opened and after a transactor restart; the 6 plain claims are the profile store's saves, which name no account (by design) |
| The owed stack cases (`s6/transition4.ts`) | A: two gateways turn it on at once with an old build's group commits in flight: 616 old saves, 304 committed, all before the transition (t 2234), 0 after, 312 refused; B: the transactor killed 0, 25 and 80 ms after the request (the kill landed before the commit at 0 and 80 ms, after it at 25 ms): never a mix, turning on again completed it; C covering-owner and D sealed saves under the setting: stored, scoped. All true |
| The second review's tests and the one-stored-form gate (after the R4-5 test update) | `attack2` 24, 68, 68, 59, 44 and 22 in 6 settings; ids 109 of 109 in 4 |
| The protected fuzzer | 7,200 saves sealed and 8,346 unsealed with accounts, 0 differences |
| The SDK stack (`s6/stack.sh`) | fault, constraints and replay all exact (12,000 saves with dropped requests and replies, 0 violations) |
| The mixed stack (`s5/mixed-fleet.ts`) | 10 of 11 exact on `80cdfd858`'s image, then 16 of 17 on `f76454bc6`'s (12 rounds). The one case each time is `uniform G_off kill`: the save reported stored with its transaction, but the log and rows read through the other gateway 1.5 s after the transactor's restart showed nothing. The rerun reads such a case again after 10 s (diagnostic added to the driver, verdict unchanged): one stored transaction, the reported one, and one live note through both gateways. So the reading gateway had not caught up after the restart; a harness limit (reads sent without a position), not a save reported stored and absent. The other two `G_off kill` cases of the rerun were exact |

Evidence (outside the repository): `evidence/DX-S6-save-line/s6d-final7-80cdfd858.tar.gz` (every counted run of this
pass, the mixed stack's rerun included) and `s6d-repro-and-dev.tar.gz` (the reproduction of the review's 3
differences, the development runs), with `SHA256SUMS`.

**The guard's cost** (`the-guard-costs-one-scan-per-save`, diagnostic, Mac, 2,000 calls each): setting absent
0.35 to 0.85 µs and no transaction; setting on with nothing written since, 3.4 to 8.2 µs, one scan of 3 to 12
`:db/fn` datoms (these toy databases), no transaction.

### 14.4 Each finding of the fourth review, and what remains

| Finding | Now | Shown by | What remains |
| --- | --- | --- | --- |
| R4-1 (High) | an older build whose general writer differs cannot open the database (hash bar); any other working body is replaced at this build's next save of any kind | `window_gate` (both cases, 3 kinds of next save each, in 6 settings); the window stack (P1 closed at the first head save; P2 open refused); the fuzzer (the review's 3 differences gone, 462 refused opens) | an older build's writer under a new ident works until this build's next save; nothing bounds that in time without traffic, and Datomic offers no predicate for it (`system_preds.clj`). Operations rule: after the transition only builds of this pass or later open the database |
| R4-2 (High) | refused `400` setting on and off, on every writer | the review's planted case 0 of 10 stored; `a-save-cannot-give-an-entity-another-account` (3 writers, both states, 6 settings) | a request naming no account (the system's) may still set any `:subject/account`: the layer in front's point 3 (13.2) |
| R4-3 (High, the merge) | not this branch's: the removal builder writes the merge the corrected way (13.5) | the review's trial merge `9fe2e5f02` | — |
| R4-4 (Medium) | a gateway with predecessor lookup off neither turns the setting on nor serves a save under it (`409 AccountIdsNeedPredecessorLookup`), after repairing | `a-gateway-with-predecessor-lookup-off-serves-no-save-under-the-setting` | condition stated: predecessor lookup on, on every gateway, before the setting is turned on. A request may still carry `predecessorLookup` false when the read-attribution diagnostic is on (`TX2_READ_ATTRIBUTION=1`); that switch stays off in production |
| R4-5 (Medium) | a plain claim after the setting is no account's; the account's own save of that command is stored | `a-plain-claim-after-the-setting-is-no-accounts` (a system request and a window save); the window stack's P3; the second review's claim test, updated | — |
| R4-6 (Low) | 13.4 corrected | page | — |
| R4-7 (Low) | an install that writes a hash is refused by the bar and retried; one that writes no hash is closed by `guard!` | the review's `an-install-read-before-the-transition-commits-after-it`; `window_gate` (`:old-ident-no-hash`) | — |
| R4-8 (Low) | opens and turn-on install the guard and the bar when missing | `a-database-turned-on-without-the-setting-guard` | — |
| R4-9, R4-10 | the removal builder's | — | — |

### 14.5 What the fifth pass does not test

- **A real build of the one branch from before this merge (`cdfc70e02` and descendants) opening a database turned on
  by this pass:** by reading, that build has no install wrap (R3-1 itself): with another hash (an option that changes
  the general body) its `install-base!` is refused by the bar and its open fails; with the recorded hash it writes
  nothing under `:triplex/commit`; a new writer ident it installs is moved at this build's next save; not run.
- **A database restored from a backup taken between the two transactions of `turn-on!`:** the setting attribute and
  guard without the setting; by reading, it behaves as a database whose transition never ran (the review's kill case
  2 shows the same state in process).
- **The hash bar under failover promotion, restore and the HA lab:** by reading they write no hash; not run.
- **Who the caller is:** the layer in front (13.2).
- **Times:** every time here is diagnostic (Mac, toy sizes).

## 15. After the fifth review: the sixth pass (design and predictions written before the counted runs, 2026-11-26 02:12 EST)

The fifth review ([REVIEW-5](../s5/REVIEW-5.md), `7d146b179`, fuzz totals `871afe05b`) found `1d9fdee6c` fit to merge
with the setting off and three new breaks with it on (R5-1 to R5-3), and R5-4 to R5-8. This pass changes no reviewer
file: where a reviewer's test no longer fits, it is copied under this branch's name (15.3).

### 15.1 The changes

| Finding | Change | Where |
| --- | --- | --- |
| R5-2 (High, setting on and off) | The account check (R4-2) runs on the rows as the save decoded them, in `storage/tx-data`, which every wire mode reaches (rows, compact map, ordered frame, fresh texts; import and settlement frames). The raw-text filter is gone | `account_claims.clj` `check-row-accounts!`; `storage.clj` `tx-data` |
| R5-3 (Medium, exactness) | A plain claim committed after the setting whose entities are all this account's (the account's own command saved through an older build) answers `taken` and refuses the account's save of that command (`409 CommandConflict`). Only a plain claim of no one account's entities (the system's) is ignored. The other order, found by this pass's fuzzer (`s6/fuzz6.clj`, seed 731): a command committed scoped by the account, then a request naming no account that writes the account's entities under the same ID, is refused too (`409 CommandConflict`) | `account_claims.clj` `find-claim`, `stored-ids`, `unnamed-check!`; `storage.clj` |
| R5-1 (High, setting on) | Under the setting, the general writer's hash goes to a second attribute without a predicate (`:triplex.scope/commit-fn-hash-ids1`), recorded with the twin's body: at the transition (the moved body's hash), by every install of this build (`rewrite-install` writes it instead of dropping it), and by every open of this build whose general writer is not the current one (`own-general!`). The four checks that need the database's general writer to be the process's own (one owner, several owners, creation, group application) read it when the setting is on (`general-hash`). The bar stays on the old attribute as the older builds' tripwire | `account_claims.clj`; `subject_save.clj`, `subject_owners.clj`, `subject_create.clj`, `group_prepare.clj` (one comparison each) |
| R5-7 (Low) | `guard!` puts a retracted bar (or a missing guard) back at the next save, not only at the next open | `account_claims.clj` `guard!` |
| R5-8 (Info) | No change: no path of this build writes the barred attribute under the setting; the second attribute is the one this build writes | — |
| R5-4 (Low) | Every POST to a database runs `guard!`'s repair first (`close-window!`): saves, fences, removals on request, protection declarations, the settings route, claim lookups, row reads and queries sent by POST, and a transact whose body fails before `commit!`. A GET does not. The operations rule is still required: an older build with a new writer ident still saves until this build's next POST to that database | `account_claims.clj` `close-window!`; `main.clj` `route-handler` |
| R5-5 (Low) | A body that is not JSON is refused `400 InvalidValue` (nothing was submitted) | `main.clj` `request-json` |
| R5-6 (Low) | `TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS=1` is logged at start and reported on `/health` (`accountIdsNopredForTests: true`); it is not refused outside in-memory databases, because the review's and this branch's stack runs with predecessor lookup off use it on PostgreSQL | `main.clj` |

### 15.2 Decisions on raw request text elsewhere in the gateway (the coordinator's instruction)

The mistake R5-2 found is a decision made on a row text before it is decoded: a row text is JSON inside JSON, so
its body may write any character as an escape and still decode to the same row. The outer request is parsed by the
JSON reader, so its own fields (operation and command IDs, accounts, entity lists) are already unescaped. A search
of every substring, prefix and pattern test in the gateway's sources (`includes?`, `.contains`, `.indexOf`,
`.startsWith`, `re-find`, `re-matches` on request or row text):

| Decision | On what | Finding | Owner |
| --- | --- | --- | --- |
| An entity's account (R4-2) | was the raw row text | fixed here (R5-2) | this line |
| Protected attributes, the protected type check, the removal frame and creation rules (`privacy/validate-write!`, `frame-check!`, `removed-creation?`) | the decoded rows | no finding | — |
| Sealing (`envelope/protect`) | the decoded rows; the sealed row's text is written again by `privacy/encode` | no finding | — |
| The reserved ID prefix and the stored-ID checks (`check-ids!`, `stored-ids`) | the outer request's IDs (already unescaped) | no finding | — |
| The save-size rule (`group/bound-frame!`) | the decoded row count, and the request's wire bytes (an escaped body is larger, so it is refused sooner, never later) | no finding | — |
| A compact row's identity (`storage/input-rows`) | the row ID in the text's prefix region (not JSON), checked equal to the decoded `:id` | no finding | — |
| **A compact row's reference region** (the reference after the 32-character position, read raw by `reach.clj` 171-185 for reach, and its length used by `storage.clj` 358 to cut a packed row) | the raw prefix region; by reading, nothing checks that it equals the decoded `value_string` of a reference row | a client that writes its own texts could make reach follow another entity than the row's value, or misalign a packed row; not run | the compact row and reach code (`[DX-T1-8]`, `[DX-R2]`, `[DX-W1]` tags; the reach and row-format lines) |
| **The HA lab's tenant check** (`ha_shared.clj` 84) | the request's ID lists (`newIds`, `live`, `entities`, the keys of `rowTexts`), not the decoded rows' entity IDs | by reading, a row may name another tenant's entity; lab-only route | the HA lab line (`[DX-HA1]`) |
| The outcome classification (`storage.clj` 794-816, `outcome.clj`) | exception messages, not request text | no finding | — |

### 15.3 The reviewer's tests that no longer fit, and the copies

- `s5/attack4_gate.clj` `the-admitted-window-after-an-old-build-opens`: still errors at its first transaction (the bar);
  listed as expected in `s6/expected.sh`, unchanged since the fifth pass.
- `s5/attack5_gate.clj` `a-database-turned-on-before-the-bar`: still fits (it passes: the second attribute is left in
  place there); its harder form, with the second attribute removed too (a database turned on before this pass has
  none), is `s6/sixth_gate.clj` `a-database-turned-on-before-the-bar-keeps-the-per-subject-writer`.
- `s5/attack5_gate.clj` `what-passes-guard`: still fits (its assertions hold); its form asserting every POST closes
  the window is `s6/sixth_gate.clj` `every-post-closes-the-window`.
- `s5/attack2_gate.clj`'s claim test (edited by the fifth pass, ruled right by the review): still fits; its system
  claim after the setting writes a system entity only.
- `s5/window.ts` P3 and `s5/window5.ts` P3: no copy needed; the expected result goes back to "committed once".

### 15.4 Predictions (before the counted runs)

- **In process**: `sixth_gate.clj` and `window_gate.clj` pass in every setting; the review's `attack5` passes in all
  its settings (its R5-2, R5-1 and R5-3 cases included); `attack4` and `attack3` fail exactly as listed.
- **The fuzzer with escaped texts and the committed-twice check** (`s6/fuzz6.clj`, the fourth review's seeds 731 to
  733, `accounts-on` and `accounts-on-general-nopred`): 0 differences, 0 commands committed twice, every compact text
  rewritten in one of three forms (two of them escaped).
- **Setting absent**: the native log identical datom for datom to the base `23b7df344` and to the one branch
  `65a851d1b`, apart from the scope key; the stored-function identities equal (58 to the base, 70 to the one branch's
  tree in the same settings where both exist). The R4-2 refusal and the non-JSON 400 leave that log unchanged.
- **The window stack of the fifth review** (`s5/window5.ts` on `s5/stack6-run.sh`, real `a6d02225c` and `23b7df344`):
  P1 the serial build stores 10 of 10 after its open and all of its saves while this build sends nothing (no request
  of this build: the window stays open, the review's 3,381 in 30 s is the baseline), then **0 of 10** after this
  build's lookup, read, fence and settings call (the review: 10 of 10), 0 after a body that is not JSON (answered
  400), 0 after the rest; P2 the profile build's open refused; P3 the command stored in the window and sent again
  through this build: **committed once** (refused; the review: twice). Predecessor lookup off (test override): the same.
- **What would show this wrong**: any entity given another account in any wire mode; any command with two committed
  transactions; a per-subject save taking the general writer after its own build's open under the setting; any
  difference with the setting absent.

### 15.5 Answer codes that change for a caller of the one branch (`65a851d1b`, the fourth pass merged)

With the setting absent (every database today):

| Request | One branch | This head |
| --- | --- | --- |
| A save naming account A that sets `:subject/account` on any entity to anything but A (any wire mode, any JSON form) | stored | `400 InvalidValue` (R4-2, R5-2) |
| A transact whose body is not JSON | `503 OutcomeUnknown` | `400 InvalidValue` (R5-5) |
| `GET /health` | — | adds `accountIdsNopredForTests: true` only when that test variable is set (R5-6) |

With the setting on (no database yet):

| Request | Before | This head |
| --- | --- | --- |
| A save, or turning the setting on, on a gateway with predecessor lookup off | stored | `409 AccountIdsNeedPredecessorLookup` (R4-4) |
| The account's save of a command an older build stored in its window (a plain claim of its own entities after the setting) | stored again (R4-5's fix) | `409 CommandConflict`; its lookup answers `taken` (R5-3) |
| A request naming no account that writes one account's entities under a command that account committed scoped | stored again | `409 CommandConflict` (R5-3, the other order) |
| A plain claim of no one account's entities after the setting (the system's) | refused the account's save of that ID (fourth pass) | ignored by the account (R4-5, kept) |
| Any POST to the database (fences, removals, protection, settings, lookups and reads by POST) under a setting value this build does not know | answered by its route | `409 SettingUnknown` (the repair runs first and reads the setting) |
| An older build's open whose general writer differs | its open succeeded | its install transaction is refused by the database (`:db.error/attr-pred`); its open fails |

### 15.6 Results (chain 9 on `ebe28aff2`, image `tx2-dxs5r3:ebe28aff2ec0`, `sha256:e86cd6e711c7…`, 2026-11-30 10:20 to 12:18 EST)

Every run below used the image built from `ebe28aff2`, started by image ID. Times are diagnostic (Mac). The only
uncommitted file when the image was built was this page, which is not in the image.

**In process, every setting** (tests / passed assertions / failed / errors):

| Gate | Settings | Result |
| --- | --- | --- |
| `s6/sixth_gate.clj` (this pass) | 6 | 8 tests in each; 112 to 132 assertions; 0 failed, 0 errors |
| `s6/window_gate.clj` | 6 | 7 / 107 / 0 / 0 in each |
| `s5/attack5_gate.clj` (the review's, unchanged) | 5 | 7 tests; 38 to 43 assertions; 0 failed, 0 errors |
| `s5/attack4_gate.clj` | 5 | 5 / 21 / 0 / 1 in each: the one listed error, `the-admitted-window-after-an-old-build-opens` |
| `s5/attack3_gate.clj` | 7 | 0 failed in 5; 10 failed in the 2 general-writer settings, all in the listed `r2-2-race-on-each-writer` |
| installs, stored IDs | 4 each | 5 / 123 / 0 / 0 and 6 / 109 / 0 / 0 |

Each run passed only because exactly the listed checks failed (`s6/expected.sh`).

**The fuzzer with escaped texts** (`s6/fuzz6.clj`, seeds 731 to 733):

| Setting | Serial | Concurrent | Differing | Committed twice | Older builds' opens barred | Texts escaped |
| --- | --- | --- | --- | --- | --- | --- |
| `accounts-on` | 11,795 | 2,700 | 0 | 0 | 262 | 349,253 of 522,985 |
| `accounts-on-general-nopred` | 11,763 | 2,700 | 0 | 0 | 238 | 341,148 of 513,756 |

**Setting absent**: the native log is identical to the base `23b7df344` and to the one branch `65a851d1b` in
`idents-base` and `idents-server` (7,598 and 7,600 datoms), 0 differing lines apart from the scope key. Stored-function
identities: 58 equal to the base in 6 settings; 66 in common with the one branch, 0 differ (the one branch has 4 of its
own). `std-review`, `std-gates`, `std-older`, `std-accounts` exit 0.

**The review's window stack** (`s5/window5.ts` on `s5/stack6-run.sh`, real `a6d02225c` and `23b7df344`):

| Step | The review on `1d9fdee6c` | This head | Predecessor lookup off |
| --- | --- | --- | --- |
| P1 serial build, after its open | — | 10 of 10 | 10 of 10 |
| P1 alone for 30 s | 3,381 stored | **0 of 47** | 0 of 49 |
| P1 after this build's lookup, read, fence, settings | 10 of 10 | **0 of 10** | 0 of 10 |
| P1 after a transact body that is not JSON (answered 400) | — | 0 of 10 | 0 of 10 |
| P1 after a save refused at the account check (400) | — | 0 of 10 | 0 of 10 |
| P1 after this build's save; after the serial build opens again | — | 0 of 10; 0 of 10 | the same |
| P2 the profile build's open | — | refused | refused |
| P2 the base build after it | — | 0 of 5 (rejected) | 0 of 5 |
| P3 a command stored in the window, sent again through this build | committed twice | **committed once** (`DatomicCommandIdTaken`) | committed once |

The 30-second step stored nothing, against the prediction (15.4) that the window stays open while this build sends
nothing: the test's own claim lookup after `m1`'s save (`window5.ts` line 90, `claimForms`) is a POST through this
build, and R5-4 closes the window there. The window is therefore measured from the serial build's open to this build's
first POST to that database: 10 of 10 saves and `m1`'s command were stored in it.

**Restart reads** (`s5/restart-read`): 6 cases, 6 stored, 0 read answers without the save.

**The other stacks of the review and of this branch:**

| Stack | Result |
| --- | --- |
| The fourth review's window stack (`s5/window.ts`) | serial build 1 of 10 stored after its open, then 0 (after this build's open, its routed saves, 108 attempts alone for 60 s); the profile build's open refused; `m1`'s own save of the command the old build tried in the window stored once (the window save was fenced, never committed) |
| The transition stack (`s5/transition.ts`) | 45 saves; `storedByABuildThatDoesNotKnowTheSetting: []`; the plain claims listed are the profile build's saves, which name no account (as in 13 and 14) |
| The mixed fleet (`s5/stack2-run.sh`, 6 rounds) | 11 cases, 11 exact |
| The owed stack (`s6/transition4.ts`) | **failed**: B25 and B80 on the settings call's client deadline; see 15.7 |
| The SDK stack (`s6/sdk-stack.ts`) | **failed** (`faultOk: false`; constraints and replay across a removal passed); see 15.7 |

**What would have shown this wrong, and did not**: no entity was given another account in any wire mode or JSON form;
no command was committed twice; no difference with the setting absent.

### 15.7 Two of this branch's checks changed after they failed (named questions for the save-line reviewer)

Both changes are to this branch's own checks (`s6/`), made after the checks failed in chain 9, so the reruns below do
not close either failure. Each is put to the reviewer as a question. No gateway file changed: `ebe28aff2` and the
head `74bd9f562` (image `tx2-dxs5r3:74bd9f562d30`, `sha256:344cf383f947…`) differ in `lab/` only.

#### Question 1: the owed stack's settings call (`s6/transition4.ts`)

**The three failing cases.** The case fails when either `POST /settings` call gets no answer before the client gives
up. The client was `new DatomicClient(url)`, whose default deadline is 5,000 ms.

| Run (image) | Case | The settings call | Its time | Load average (1, 5, 15 min) |
| --- | --- | --- | --- | --- |
| Chain 9 (`ebe28aff2ec0`), 11:51 to 11:54 | B25 | the first call (transactor killed 25 ms after it was sent), and `turnOnAgain` about 20 s after the restart | not logged; more than 5,000 ms each (the client's deadline) | not recorded during the run; 4 heavy slots were held by other agents' runs from 11:12 |
| Chain 9, the same run | B80 | the same two calls | not logged; more than 5,000 ms each | the same |
| Rerun 2 (`ebe28aff2ec0`), 12:06 to 12:10 | A | both calls at once, beside 6 old-build workers | not logged; more than 5,000 ms each | 18.70, 18.47, 19.52 at 12:10 |

Rerun 1 (`ebe28aff2ec0`, 12:00 to 12:03) passed all six cases. Times were not logged in any of these three runs.

**The state checks in the failing cases.** In B25 and B80 every state check held; only `turnOnAgain.ok` failed:

| Check | B25 | B80 |
| --- | --- | --- |
| this build's probe save after the restart | stored | stored |
| its claim | scoped, no plain claim | scoped, no plain claim |
| the old build (`23b7df344`) at the end | refused (`TransactionRejected`) | refused (`TransactionRejected`) |

In A (rerun 2) the checks that could be computed held:
- this build's save was stored, with a scoped claim and no plain claim;
- the old build committed 145 saves, and 78 were refused (each `503 OutcomeUnknown`, fenced, never committed).

**The check `oldCommittedAfterTheTransition` could not be computed in A.** It needs the transition's t, which only
the settings answer gives, and neither call answered. The 0 it printed is empty, not a pass. So A's run does not show
whether an old build's save committed after the transition.

**The change** (commit `74bd9f562`):

```diff
-  const client = new datomic.DatomicClient(url);
-  try { return { ok: true, body: await client.request("POST", `/v1/db/${db}/settings`, { accountIds: true }) }; }
-  catch (e: any) { return { ok: false, error: `${e?.status ?? ""} ${e?.code ?? String(e).slice(0, 120)}` }; }
+  const client = new datomic.DatomicClient(url, 60_000);
+  const start = performance.now();
+  const ms = () => Math.round(performance.now() - start);
+  try { const body = await client.request("POST", `/v1/db/${db}/settings`, { accountIds: true }); return { ok: true, body, ms: ms() }; }
+  catch (e: any) { return { ok: false, error: `${e?.status ?? ""} ${e?.code ?? String(e).slice(0, 120)}`, ms: ms() }; }
```

**Runs with the time logged** (`74bd9f562d30`, chain 10): both passed all six cases.

| Run | Load before, after | A: both calls | B0, B25, B80: first call | B0, B25, B80: `turnOnAgain` |
| --- | --- | --- | --- | --- |
| owed-1, 12:19 to 12:22 | 20.54 19.67 19.38; 16.49 18.31 18.88 | 2,755 and 2,662 ms, both t 1542 | 216, 129, 596 ms (`503 OutcomeUnknown`) | 253, 359, 116 ms (ok) |
| owed-2, 12:22 to 12:24 | 16.49 18.31 18.88; 13.99 16.77 18.18 | 2,600 and 2,489 ms, both t 1566 | 135, 313, 159 ms (`503 OutcomeUnknown`) | 292, 256, 88 ms (ok) |

None of these calls took longer than 5,000 ms. The three slow calls are not explained. They are not shown to be
load: no time was logged when they happened.

**What a real caller sees.**
- **No SDK method calls this route.** The settings route is an operator's call. Only lab drivers call it, through a
  bare `DatomicClient` (`lab/bench/lib/w0-replica-driver.ts` and four `s5/`/`s6/` drivers).
- **The deadline depends on how the client is built.**
  - The product runtime builds its client with 35,000 ms (`packages/datomic/src/index.ts` line 47).
  - A bare `new DatomicClient(url)` has the 5,000 ms default (`DatomicClient.ts` line 357).
- **When the gateway is this slow, a bare-client caller gets the transport error "Gateway deadline exceeded".** That
  error does not say whether the setting turned on. The gateway goes on with the request: in B25 the transition still
  committed (the old build was refused after the restart).

**Whether a retry is safe.** By the code and the runs, yes:
- **The setting is one-way.** `turn-on!` writes nothing when the setting is already on, and answers the t of the
  transaction that turned it on.
- **Calls after the transition answered the original t.** `turnOnAgain` answered 1020 or 1024 in every run where it
  answered.
- **Calls at once answered one t.** Case A, two gateways at once, answered one t on both calls in chain 9 (1487),
  owed-1 (1542) and owed-2 (1566).
- **A retry sent while the first call is still in flight** is the same race as case A.

#### Question 2: the SDK stack's unknown outcomes (`s6/sdk-stack.ts`)

**What failed** (chain 9, `ebe28aff2ec0`, finished 12:13:48; load 17.84 17.33 18.62 at 12:15, not recorded during the
run): `faultOk: false`.
- 5,744 saves were attempted; 5,734 were answered stored and 10 were refused.
- All 5,740 stored commits sit at contiguous positions.
- 0 saves were reported stored but absent, 0 receipts differ, and 0 stored commands are unknown to the driver.

The 10 refused answers:
- **8 were the SDK's unknown-outcome error**, "Transaction outcome is unknown; resolve operation … before retrying",
  each after 90,002 to 90,028 ms (the driver's `resolutionTimeoutMs`).
- **2 were `SerializationConflict`.**

**The check, not the SDK, got the 8 unknown answers wrong.** The driver's classifier looks for the class name
`TransactionOutcomeUnknown`. The serialised cause carries only the message, so the driver counted the 8 as failed.
This had two effects:
- 6 of the 10 refused saves were stored, so they showed as `reportedFailedButStored: 6`. The log lists 5 of the 6 (it
  keeps the first 5), and all 5 are unknown answers. Whether the sixth is an unknown answer or a `SerializationConflict`
  was not recorded; the database is gone with the run.
- Their subjects (`w4-0` to `w4-5`, `w6-3`, `w1-5` and its profile) were not set aside as uncertain, so they showed as
  9 read-back differences.

The caller was told "unknown" each time, which is a correct answer. In the fifth pass's run (`80cdfd858`), 12,000 of
12,000 saves were stored, with no unknown answers (p99 6,052.7 ms). In this run p99 was 22,256.6 ms.

**The change** (commit `74bd9f562`): the classifier also matches the message.

```diff
-  if (/TransactionOutcomeUnknown/.test(text)) return "TransactionOutcomeUnknown";
+  if (/TransactionOutcomeUnknown|Transaction outcome is unknown; resolve operation/.test(text)) return "TransactionOutcomeUnknown";
```

**Questions for the reviewer:**
- Is the classifier change right?
- Is an unknown answer after 90 s of resolution acceptable under this load? The SDK's resolution itself was not
  examined in this pass.

**The rerun** (`74bd9f562d30`, 12:20 to 12:32; load 18.66 19.44 19.32 before, 32.09 26.58 22.77 after) passed
(`faultOk`, `constraintsOk`, `replayOk` all true):
- 6,481 of 6,481 saves were stored, at contiguous positions;
- 0 violations, and 0 read-back differences on 1,062 subjects;
- p50 was 66.5 ms and p99 21,794.5 ms.

It had no unknown answers, so it does not exercise the classifier change.

### 15.8 What is open and what was not tested

**Open:**
- **The operations rule is still needed (R5-4).** An older build with a new writer ident still saves until this
  build's next POST to that database. In the window stacks that POST closed the window within one save
  (`window.ts`) or at the test's own claim lookup (`window5.ts`).
- **Two raw-text findings belong to other lines (15.2).** The compact row's reference region goes to the compact row
  and reach lines. The HA lab's tenant check goes to the HA lab line.
- **The two questions in 15.7.**

**Not tested:**
- The compact reference-region finding was not run.
- An older build's install racing this build's `own-general!` on a real transactor: in process only.
- The non-JSON 400 and `/health` report on the PostgreSQL stack: only the 400 was run there (`window5.ts`), not
  `/health`.
- Any run at server scale: this pass ran on the Mac only, and its times are diagnostic.

## 10. The standing gate phase and the other gates

**Every gate ran by image ID on `tx2-dxs6:959634af4f1c`, built from the head by `s6/image.sh`.**

- Image `sha256:8afa5f298ef3…`.
- Base: the pinned runtime `sha256:da58aea16b31…`.
- No source mounts: only the test files are mounted.
- The image's source label matched the head in every run.

**Runner:** `s6/final.sh` (steps `gates`, `older`, `accounts`, `fuzz`) over `s6/clj-run.sh`.

| Gate | Settings | Result |
| --- | --- | --- |
| `s6/outcome_gate.clj` (F1, every fault point) | server, general | 419 of 419 each |
| `s6/race_gate.clj` (F4, F9, F11) | server | 22 of 22 |
| `s6/bound_gate.clj` (F2) | bound | 127 of 127 |
| `s5/attack_gate.clj` (the review's attacks) | server, import | 49 of 49; 151 of 151 |
| `s6/accounts_gate.clj` | accounts-off; accounts-on | 8 of 8 (1,000 schedules); 18 of 18 (10,000 schedules) |
| `s5/fuzz.clj` with JSON, boolean, datetime and blob values | server, serial, plainowner | 6 runs: 9,000 serial and 5,400 concurrent saves, 0 differences |
| `s5/fuzz.clj` with protected values, unsealed | server | 1,500 serial and 900 concurrent, 0 differences |
| `s5/fuzz.clj` with protected values, sealed | server | 1,500 serial and 900 concurrent, 0 differences; every sealed save took the general writer (no shared authority in process) |
| `s3/owners_gate.clj` (with the new measured control) | s3, s3-serial | 262 of 262 each (the control: `[409 CasConflict]`, refused whole); run on the head image after a test-only commit (`da257db5a`; gateway sources identical) |
| `s4/create_gate.clj` (the measured control in place of the constant) | server, serial, hints | 145, 145 and 147 of each; the measured control `[409 CasConflict]`; same image and commit |
| `v01/writer-split.test.ts`, `v01/production-card.test.ts` | Node | 10 of 10 |
| SDK suite (`packages/datomic`) | vitest | 470 passed, 53 skipped |

**Why the totals differ from the review's.** The review's own tests now pass where they had asserted the findings:

- `transactor-unavailable-after-apply` is `[503 OutcomeUnknown]` on all 3 writers, and the operation is found
  committed.
- `save-racing-a-removal` is `[409 CasConflict]` on both writers for all 3 kinds.
- `first-save-racing-protection` is `[409 CasConflict]` on both writers.

**The fuzzer counts:**

- Its kill modes now answer `503 OutcomeUnknown` for a kill before or after submit, on both scopes alike.
- On the sealed scope, `ProtectedTypeUnsupported` appears when a replacement writes a non-string type onto a protected
  field; it is the same on both scopes.

## 10.1 S6b: the gates on the head image (2026-11-25)

**Image:** `tx2-dxs6:96b866c6ddf8` (`sha256:55cdd3f517fe…`), built from `96b866c6d` by `s6/image.sh` on the pinned
runtime `sha256:da58aea16b31…`; every step below ran on it by image ID (`s6/final.sh`, chain `final3-96b866c6d`). The
later head `e8f393920` changes the SDK only (the gateway sources are identical); its stack run used the review's
image built from `96b866c6d` (`s5/image2.sh`, `tx2-dxs5:96b866c6ddf8`). Mac toy, times diagnostic. Evidence: the archive
`DX-S6-save-line` (`s6b-final-e8f393920.tar.gz` sha256 `3b1e6df6…`, `s6b-earlier-runs.tar.gz` `8f14e0fa…`), kept outside
the repository.

| Gate | Settings | Result |
| --- | --- | --- |
| `s5/attack2_gate.clj` (every test of the second review) | accounts-off, accounts-on, accounts-on-serial, accounts-on-general, bound, general | 24, 64, 64, 55, 44 and 22 assertions, 0 failures |
| `s6/stored_ids_gate.clj` (sites list, every writer, the transition, an older build, a Publish-shaped write, frames and the enrolment) | accounts-on, accounts-on-serial, accounts-on-general, group-accounts | 109 of 109 each |
| `s6/outcome_gate.clj` (F1 fault points; removal and declaration with the original in flight) | server, general, accounts-on, group, group-accounts | 426 of 426 each |
| `s6/race_gate.clj`, `s6/bound_gate.clj`, `s5/attack_gate.clj` | server; bound; server, import | 22; 127; 49 and 151 |
| `s6/accounts_gate.clj` | accounts-off (control); accounts-on; group-accounts | 1,000 schedules (the control shows today's differences, 8 of 8); 10,000 schedules, 127,848 saves, 0 differences, 0 lookups not the account's own; 2,000 schedules, 25,632 saves, 0 differences |
| `s3/owners_gate.clj`, `s4/create_gate.clj` | s3, s3-serial; server, serial, hints | 262, 262; 145, 145, 147 |
| `s5/fuzz.clj` with faults (`S5_FAULTS`) and the second account (`S5_ACCOUNTS`), 10 seeds each | accounts-on, accounts-on-serial, accounts-on-general, group-accounts | 31,298, 31,072, 31,360 and 31,228 saves, 0 differences |
| The same, option off | server | 31,258 saves, 0 differences |
| Protected values with faults | server, sealed; accounts-on, unsealed, second account | 7,200 and 9,426 saves, 0 differences |
| `s5/fuzz.clj` without faults (value types, protected, sealed) | server, serial, plainowner | 19,200 saves, 0 differences |
| Identities, every writer setting, options off | head `96b866c6d` against base `23b7df344` (`s4/idents.sh`, `s3/compare-idents.py`) | equal |
| `s5/stack2.sh` (the review's mixed fleet on PostgreSQL: a gateway with the option and one without, both pairings) | — | passed (`DX-S5R2_STACK_EXIT 0`) |
| `s6/stack.sh` (the SDK end to end, faults, then the replay across a removal) | server, head `e8f393920` | passed: 12,000 saves, 0 violations; the replay declined on a new and an existing entity, the save after the removal stored |
| SDK suite (`packages/datomic`) | vitest | 470 passed, 53 skipped |

**The fuzzer with faults and the second account: 172,842 saves, 0 differences.** That is 134,384 with the setting on
(fleet states: the setting absent, turned on by the run's first save naming an account, and on; per-subject writers on,
serial options, general writer only, group commit) and 38,458 with it off. Shadows of a command first committed by a
save of no one account are refused, as the shared rule says (1,473, counted apart). Every fault mode resolved by lookup
and fence; no save stored twice.

**The stack.** At `e8f393920` (run `final4-e8f393920-stack`): 12,000 SDK saves through proxies dropping 2% of
requests and replies, with transactor and gateway faults: 12,000 stored and reported stored, 0 violations, positions
contiguous, every subject read back equal. Then the replay across a removal: on a new entity and on an existing one the
SDK's replay carried its first attempt's source (0, then 3) and was declined `ErasureReplayDeclined`; nothing of the
value framed before the removal was stored; the caller's next save was framed after the removal (source 1, then 4) and
stored. The earlier run at `96b866c6d` (11,835 stored, 165 reported not stored and not stored, 0 violations) found the
stale optimistic source that `e8f393920` fixes.

**R2-6, what the unmarked refusals are** (`s6/r26_tally.clj`, general writer, setting on, 3 seeds, 8,304 saves): every
"Missing live row datom" refusal (51) carries the generator's `wrong-owner-retire` fault: a retirement framed on another
owner's entity. They are now answered `400 TransactionRejected`, never 503, so nothing replays them. The review's 984
were these, each replayed until replays ran out.

**R2-10, the creation function's import frame, measured** (`s5/attack2_gate.clj`, bound): ten repeats of the frame
(one new subject, 20 values of 100 bytes) ran at 0.09 to 0.18 of the estimate. The first call of each stored function
in a transactor process ran at 1.62 (16 ms against 10 ms): it includes the function's compile, which no estimate
prices. The review's 1.08 was that first call. Consequence: once per function per transactor start, an import frame can
exceed the bound by the compile time; every later call is within it.

**`TRIPLEX_IDENTITY f/id` in these gates.** In the in-process fuzzer, 46 in the R2-6 tally's 8,304 saves, and 922 in
the first review's 59,000: the fuzzer's own `reuse-block` and `reuse-refused-block` modes, which send a save under an
identity block already used, refused on both scopes alike. The in-process gates do not use the SDK's ID generator, so
the Publish review's U1 (the SDK's monotonic factory handing out IDs inside a save's block) cannot occur there. On the
stack (the SDK, 12,000 saves a run, three runs at `63273b0c6`, `373c15207` and `96b866c6d`), no save was refused for
identity: every failed save was `DatomicOperationNotApplied`. U1 is not the cause of any stop in these gates, nor of the
984.

## 11. What is still not tested

**On the server**

- **Nothing ran on a server.** Every figure is the Mac toy's and diagnostic.
- **The lookup price** (12 µs) is a warm memory-toy figure. Cold reads at 1 billion records are not measured.
- **The excision scan** (F7) was not measured on PostgreSQL with real excisions; no product path makes one.

**Faults not run**

- A real network partition between the peer and the transactor. The proxies drop client connections; the transactor
  was stopped, killed and paused.
- A fault during a removal on the PostgreSQL stack. Removal and declaration faults are tested in process only.
- The group-commit scheduler (`TX2_GROUP_COMMIT=1`) under faults or with account claims: not run.

**Paths not covered**

- The covering writer (`TX2_SUBJECT_OWNER_HEAD=1`) and the general hint function: only their identities were checked.
- Sealed values on a per-subject writer: the in-process fuzzer has no shared authority, so every sealed save took the
  general writer.
- Several gateways, some with `TX2_SUBJECT_CREATE` and some without, saving at once: F11 is tested only by handling the
  removal without the option.
- Account claims on removal commands, and an import frame whose predecessor command is a legacy plain claim: not
  scoped.

**S6b: what is still not tested**

- **DX-ERA2's removal at its Datomic commit:** not run; its branch does not merge here (five files conflict). The R2-2
  rules compare positions, so they hold under it by construction, not by test.
- **A real older build in the fleet:** simulated in process (no stored-ID choice, no routing); the stack's mixed fleet
  ran this build with and without permission, not a binary from before this change.
- **A build whose writer code differs from this one's** is not refused by the transition (it installs its own
  functions); not tested, and not safe today either.
- **The transition under load on PostgreSQL:** tested in process only (one save across it, every writer).
- **The join layer on this mechanism:** not built here (section 12.4 lists its changes); `notice:v2` documents are
  tested with hand-made entity names.
- **Group commit with the setting on:** such saves are not grouped; the cost is not measured.
- **An optimistic replay** is judged as framed before every removal (its first attempt stated no source); not measured
  how often a real workload declines that way.
- **Operation IDs under a removal command** and the import predecessor of a legacy plain claim: not scoped (as in S6).

**Contract and API limits**

- **The release-between-read-and-commit attack** uses a definitions entity read inside the save (EntityState
  precondition). The product's real release path (Publish's definitions) was not driven.
- **The "stale definitions" case commits by design.** A caller that does not read the definitions in the save cannot
  be protected by the store.
- **The 147 to 148 saves per stack run that ended `DatomicOperationNotApplied`** are correct (not stored, reported not
  stored). A caller sees them as failures: the replay budget (12 attempts, 1 to 50 ms apart) runs out during a
  transactor restart. A longer replay budget while the transactor is down is not built.
