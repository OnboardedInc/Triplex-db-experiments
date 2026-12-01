# DX-ERA10R: review of the two declaration fixes (pin `670fb0bad`)

Branch under review: `origin/exp/DX-ERA10-declaration-fixes` at `670fb0bad`, five commits on `9aec768ca` (the removal
option fixes' head). This page is on `exp/DX-ERA10R-declaration-fixes-review`, branched from the pin. Mac, toy sizes,
every time diagnostic. Evidence in the lab's private evidence folder `DX-ERA10R/` (archive `DX-ERA10R.tar.gz`).

## Verdict

**Fix 1 (`d5650bdeb`): fit to merge, YES.** **Fix 2 (`baac18efe`): fit to merge with every option off, YES**; per
account it is exact in every interleaving I built, with three conditions before the per-account option is turned on.
**`37d5fa510`: right** (the same 3 checks fail on `53f131393`); the database-wide arm belongs in the standing gate.
**`6b9a7237b`: YES.**

- **Conditions for this merge:** none on the code. Before it enters the merge queue, the branch takes the one branch
  at `756bea034` (which this review's base `9aec768ca` is not part of) and the live files are run again on that merged
  head. The standing gate takes five additions (section 7.3); my adapted `era3/attack6.clj` and `era3/attack.clj` (this
  branch) go with it; the server session must set `TX2_PROTECTION_CHECK_STAGED_ROWS` for its copy.
- **Before the per-account option is turned on:** the SDK must retry 409 `ProtectedAttributePending` (F2-a); the old
  unbounded type scan must go or be bounded (F2-c); something besides a declaration should finish a pending attribute
  (F2-d).
- **Findings on the builder's evidence:** its race frame never reached the one-owner writer (F1-a); the sixth review's
  A2b passed without testing anything under fix 2 (F2-b); its gates ran no live file (its SDK suite skipped 17 files and
  53 tests because `DATOMIC_INTEGRATION` was not set), which today's rule asks of a branch that adds refusals; I ran
  them.
- **The live files (all 18, each on its own fresh stack under the test repairs' raised caps):** 16 of 18 pass plain and
  16 of 18 with save-wire; one test is skipped in each (it needs a second gateway). The two that fail,
  `history-grouping` (seed refused 400 `InvalidValue`) and `layout-differential` (900 s deadline), fail the same way on
  the base `9aec768ca` and are test faults the test repairs fix. The pass mark (every file passes) is not met until
  those repairs are in (section 4).

| Question | Answer, in one line |
| --- | --- |
| 1. Fix 1 closed on every writer and shape | yes; one place adds the guard and every writer carries it or declines the save (1.1) |
| 1. a real account taking `_triplex/policy` | no (1.2) |
| 1. the counter reset or skipped | no, within a database's history; a Datomic restore takes it back together with its policy (1.3) |
| 1. what a client sees | 409 `CasConflict`, or 503 `OutcomeUnknown` when a transaction outlives its request; both right; the SDK recovers from both for replay-safe saves (1.4) |
| 2. `37d5fa510` | the same 3 fail on `53f131393`; right; the arm goes in the standing gate (2) |
| 3. end states | declared with no clear value, or refused, in every interleaving built (3.1) |
| 3. the column-3 read | exact for plain, packed and compressed rows; legacy rows cannot reach it (3.2) |
| 3. a pending entry left | until the next declaration of that database; nothing else finishes or reports it (3.3) |
| 3. the pending refusal's reach | only saves whose new rows hold the attribute, in every account (3.4) |
| 4. every option off | the builder's list is complete; the live files: 16 of 18 pass in each mode, the 2 failures are the base's own test faults (4) |
| 5. my files | adapted; A2b also needed it (5) |
| 6. cost and design | the builder's times are a CPU floor; the read of every stored row text decides it; B' with a new attribute (6) |

## 0. What I ran

| Tool (this branch) | What it does |
| --- | --- |
| `era10/review/review10.clj`, `review10.sh` | my cases, on the base `9aec768ca` and the head, in seven settings: subject writer and general writer, each with group commit off and on; the one-owner writer with `TX2_SUBJECT_WIDE=1` (the only setting in which it takes a first write); the small-row (packed) writer and compressed rows, for the encoding cases. Per account, PostgreSQL key store. Exit 0 only when every JVM prints its summary and the head shows 0 violations |
| `era10/review/q2.sh` | question 2: the removal gate's database-wide arm alone, on `53f131393` and the head, with the gate before and after `37d5fa510`; the authority fault scenario with every option off on both. Prints `Q2_OK` and exits 0 only when all of it holds |
| `era10/review/live.sh`, `live_sum.py` | the SDK's live files (all 18 files under `packages/datomic/test` that read `DATOMIC_INTEGRATION`, the list checked against the tree), each on its own fresh dev stack of an engine image built from the pin; when a file fails it keeps the container's last log lines and state. Exit 0 only when all 18 ran and no test failed |
| `era3/attack6.clj`, `era3/attack.clj` | my sixth-review cases and `counters-agree!`, adapted (section 5) |
| the standing gate's tools | as in my review of the option fixes (`era7/REVIEW-2.md`), with my exit-status fixes (`paired7.sh`, `idents7.sh`, `idents9.sh` and their `_cmp.py`, from `0c0c81b61`) |

Every step ran under one ordinary heavy token, each after checking that no merge-agent heavy step waited for a slot and
no `-card-` step existed. My image: `tx2-dxera10r-pin` (the lab runtime image with the pin's source), by ID
`sha256:de5d83a7e34a…`; each run mounts its side's source over it.

## 1. Fix 1 (`d5650bdeb`): a per-account addition fences every write planned before it

### 1.1 Closed on every writer and every save shape, group commit on and off

**By reading.** There is one place the guard is added and every per-account write passes through it:

- `storage/tx-data` adds `removal-scope/fence-op` (now with `[:account "_triplex/policy" <expected>]`) whenever the
  request's cut is per account (`storage.clj` 320-330). Its expected value is the cut's `:policy-seq`, which
  `removal-commit/served` reads from the same database value as the policy it serves (`removal_commit.clj` 272-276).
- Every writer's transaction data starts from `tx-data`'s output:
  - the general writer submits it as it is, solo or through group commit;
  - the one-owner writer (`subject_save` `plan-with-erasure`) lets the fence op ride in its returned data
    (`without-fence-ops` only hides it from its small-operation check), so Datomic applies it at the same serial point;
  - the creation writer, the several-owners writer and the group-prepared path accept only small operations
    (`group_prepare/small-op?`), and the fence op is not one, so they decline every per-account save and the general
    writer takes it;
  - the one-owner writer's retry after a refusal at the serial point (`storage.clj` 590-607) rebuilds `tx-data` under
    the request's cut, so it carries the request's expected value, not a newer one.
- Writes that do not come from `tx-data` store no save's value: the removal's commit, the restore route, the move, the
  protection route's own compare-and-sets. Two entry points outside `serve!` do store values without any removal guard
  (`ha_shared.clj`, failover's experiment, calls `storage/tx-data` with no cut bound; and AGE1's lab loader writes rows
  directly). Neither is a gateway route; both are out of this branch's scope, and both were so before it.

**By running** (`review10.sh`, each case on the base `9aec768ca` and the head):

| Case (`review10c`, five writer settings) | Base `9aec768ca` | Head |
| --- | --- | --- |
| `f1-path`: a plain save of `:w`, held after planning, `:w` added meanwhile | 200, the late transaction committed, the value stored in clear, every setting | 409 `CasConflict`; the late transaction refused `TRIPLEX_CONFLICT removal-fence`; nothing stored |
| `f1-derived2`: the same as a derived write whose ticket names accounts `a` and `b` | the same fault | the same refusal |
| `f1-wire`: the same in the save-wire form and in the fresh-texts form | the same fault, both forms | the same refusal, both forms |
| `f1-subject`: a first write on an existing subject (the one-owner writer's shape with `TX2_SUBJECT_WIDE=1`) | the same fault; in `wide` the held transaction was the one-owner writer's (`subjectPlan true`) and committed in clear | the same refusal on the general writer; in `wide` the one-owner writer's transaction refused at the serial point too, 409 `CasConflict` (`TRIPLEX_CONFLICT removal-fence`), nothing stored, while its control (same shape, no addition) was served 200 on that writer (`review10d`, after a fix to my harness's deref) |
| `f1-unrelated`: a save of `:c`, which nobody adds, raced against an addition of `:w` | 200, stored | 409 `CasConflict` (F1-b below); sent again, 200 |
| `f1-noop`: a save of `:c` raced against a declaration that adds nothing | 200, stored | 200, stored; the counter unchanged |

Group commit on and off gave the same answers (the path records `groupScheduling`). `review10.sh` exit 0
(`REVIEW10_EXIT 0`): the head shows 0 violations in all seven settings (22 cases each in the five writer settings),
and the base shows the fault in every raced shape (5 violations a setting).

The builder's `addition.sh` raced a plain save, a derived write, an import replay, a delivery naming its own database
and a number; my cases add a derived write naming two accounts, the one-owner writer's own shape (a regular frame:
position one past the source), the two compact forms the SDK sends (save-wire `assertions-first-v1` and fresh texts),
a save of an attribute nobody adds, and a declaration that adds nothing. **Finding (F1-a, the builder's evidence):**
the builder's race never reached the one-owner writer. That writer takes a save whose new value has no predecessor
only with `TX2_SUBJECT_WIDE=1` (without it a save must replace exactly what it retires, `subject_save.clj` 336-342,
and a replacement needs a stored value, which fix 2 refuses to add over), and only on a regular frame; the builder's
settings leave `TX2_SUBJECT_WIDE` unset and its frame's position is fixed at 1. `f1-path` (the builder's frame)
records `subjectPlan false` in every setting, `wide` included; `f1-subject` (a regular frame on an existing subject)
records `subjectPlan true` in `wide`.

### 1.2 Can a real account take the key `_triplex/policy`?

No.

- `removal-scope/bucket` takes the account from `acct/<account>/...` up to the next `/`: `acct/_triplex/policy/x` is
  account `_triplex` (`f1-counter`, every setting). Every counter key a removal or the log derives comes from
  `bucket` (`entry-buckets`, `selector-buckets`, the cut's `:buckets`), and the unscoped account is `""`.
- A ticket naming it is refused: a derived save with `erasureAccounts ["_triplex/policy"]` answers 400 `InvalidValue`
  (`ticket-accounts`, `[^/\s]{1,128}`).
- Nothing else writes `:triplex.removal/account`.

### 1.3 Can the counter be reset or skipped?

No, within a database's own history.

| Step | Counter (`f1-counter`, `f1-moves`, every setting, head) |
| --- | --- |
| database moved per account | 0 |
| an addition of a clean attribute | 1 |
| an addition refused because the attribute holds a value (fix 2's first compare-and-set ran) | 2 |
| a declaration that adds nothing | 2 (unchanged) |
| the restore route (`restore-erasure`, which runs `rebuild!` and its stale-counter reset) | 2; `stale-counter-ops` lists no op for the reserved key |
| unsealed database: an addition, back to the database-wide rule, per account again, another addition | 0, 1, 1, 1, 2 |

- **Skipped:** a write planned under the database-wide rule carries no policy guard, but it fails its own fence when
  the database moves per account (the erasure sequence's compare-and-set), and no addition exists database-wide. A
  per-account cut that did not come from `served` would carry the expected value 0, which is refused after the first
  addition (safe; none exists: `request-cut`, `refuse-inconsistent!` and the delivery path all go through `served`, and
  a delivery whose cut is the log's fails the database-wide compare-and-set).
- **Reset by a Datomic restore:** data restored from a backup brings the counter back with the policy it belongs to
  (one database value). A transaction planned before the restore cannot commit after it (the restore replaces the
  storage the transactor writes to). So the counter going back with its data is consistent, not a skip.

### 1.4 What a client sees, and whether the SDK recovers

| Shape | Answer | Is it right | The SDK |
| --- | --- | --- | --- |
| plain save, derived write, compact forms | 409 `CasConflict` (refused at the serial point, nothing stored) | yes: the save's protection decision was made on an older policy | `DatomicStorageAdapter.ts` 742-764 turns it into `DatomicSerializationConflict`; a replay-safe transaction (every core write, `TriplesLive.ts` 497) is staged again from a fresh read, under the new policy (sealed). Not replay-safe: the conflict reaches the caller, as every other conflict does |
| import replay, delivery naming its own database | 503 `OutcomeUnknown`, only when the transaction outlives its request (the 5 s wait) | yes: the request cannot know whether its transaction will land. In normal running these shapes hold the database's lock, which the addition also takes, so they never race it | 5xx: the adapter polls the operation, then calls the fence, which stores the operation ID so the late transaction can never commit; the answer is then `DatomicOperationNotApplied` (a serialization conflict), retried when replay-safe |

**Finding (F1-b, cost, not a fault):** the counter is one per database, so every per-account save in flight when an
attribute is added is refused once, in every account, whatever it writes (`f1-unrelated`: a save of `:c` raced
against an addition of `:w` answers 409 `CasConflict`; sent again it is stored). With fix 2 an addition refused
because the attribute holds a value moves the counter too (its first compare-and-set ran), so it costs the same
conflicts while adding nothing. A declaration that adds nothing moves nothing (`f1-noop`: the raced save is stored).
Additions are rare (a service declares at start), so this is acceptable; it belongs in the option's notes.

## 2. The gate expectation change (`37d5fa510`)

`era10/review/q2.sh` (exit 0, `Q2_OK`):

| Gateway source | Gate test | Database-wide arm |
| --- | --- | --- |
| `53f131393` (the merged line's head) | before `37d5fa510` | `{:checks 864, :failed 3}`: `authority-fault-steps/database-wide/intent`, `/committed`, `/published`, each "outcome [503 ErasureFrontierUnavailable]" got `[503 "OutcomeUnknown"]` |
| `53f131393` | `37d5fa510`'s | `{:checks 864, :failed 0}` |
| `670fb0bad` | before | the same 3 of 864 |
| `670fb0bad` | its own | 864 of 864 |
| both, every option off (the arm's `off`), the scenario alone | before | the same three answers, and every step's whole observation equal between the two sources |

- **The same 3 fail on `53f131393`:** yes. The expectation has been stale since `8a7d74402` (in `53f131393`): that
  commit made `authority-fault?` hold only with the per-account option, so with it off a SQL failure is answered as
  before the removal option, 503 `OutcomeUnknown`. Nothing in this branch changed it.
- **The change is right.** It expects 503 `OutcomeUnknown` exactly when `per-account?` is false, which is what
  `authority-fault?` decides (`main.clj` 312-320).
- **One correction to the wording:** this arm is not "rule off". `gate.sh` runs `gate-off` as `offrule`: the
  per-account option off and the replay rule on (`TX2_REMOVAL_REPLAY_RULE=1`). The answer depends on the per-account
  option only, so the change holds in both; the every-option-off run above confirms it.
- **Does the arm belong in the standing gate:** yes. It takes about 30 s here, it is the only arm that runs the
  database-wide removal under an authority fault at each step, and it is the arm that found this. Its pass mark:
  `ERA2_GATE database-wide {:checks 864, :failed 0}`. The merged line's own gate should take `37d5fa510` with it.

## 3. Fix 2 (`baac18efe`): a declaration over an attribute that already holds values

### 3.1 Is the only end state "declared with no clear value in history" or "refused", under every interleaving?

Yes, on both routes, in every case I could build. The argument, then the runs.

**Per account (`check-and-add!`).** Call the first compare-and-set T1 (pending, counter moved) and the second T2.

- A value stored by a transaction at or before T1 is in the history the check reads (`holding-values` on T1's
  database value): the addition is refused, or the stale attribute dropped.
- A transaction after T1 was planned either before T1 (its cut's policy counter is older: refused at the serial point
  by fix 1) or after T1 (its cut lists the attribute as pending: `check-writes!` refuses it before planning, 409
  `ProtectedAttributePending`). So no value of a pending attribute lands between T1 and T2.
- After T2 the attribute is listed, and every save planned after T2 seals it. A save planned between T1 and T2 that
  commits after T2 was already refused if it wrote the attribute.
- Each compare-and-set compares the whole policy text, so a concurrent writer of the policy (a second declaration
  whose lock was lost, the restore route) makes the other one fail (503 `ErasureFrontierUnavailable`); it never
  overwrites a check it did not make. Every attribute that reaches "attributes" got there through a T2 whose own T1
  and check covered it, or through the restore route re-adding an attribute a verified log already listed.

**Staging route (`staged-check!`).** The check reads the database value whose head position `declare!` compared with
the staged position, before anything is written. A save after that value moves the head position, and the installed
declaration refuses at Datomic's serial point (409 `ProtectedScopeNeedsMigration`); a save planned before the
declaration and committed after it carries no removal guard and is refused by its own writer
(`TRIPLEX_ERASURE_FRONTIER`). Both are the builder's cases (`staged-race-during`, `staged-race-after`); I read the
serial-point check (`erase/declare-code`: `position` from the newest `:triplex.tx/position`, which every save writes).

| Interleaving (head, four settings) | Case | End state |
| --- | --- | --- |
| a save of the attribute between the two compare-and-sets, every shape | builder `pending`; mine `f2-scope` (plain in two accounts and unscoped, the one-owner writer's shape, save-wire, fresh texts) | refused 409 `ProtectedAttributePending`, `Retry-After: 1`; replay and delivery wait for the lock; added, no clear value |
| a save of another attribute planned before T1, sent after it | `f2-inflight` | 409 `CasConflict` once (fix 1's counter); nothing stored |
| a stop after T1 | builder `crash`, `crash-holds` | pending; the next declaration adds it (clean) or drops it (holds a value) |
| a stop inside the check | `f2-stale-modes` | 503 `OutcomeUnknown`; pending (see 3.3) |
| a stop after T2, before the log's copy follows | `f2-crash-copy` | 503 `OutcomeUnknown`; the stored policy lists `:k`, the copy does not; saves of `:k` sealed; the next declaration (`rebuild-locked!` runs first) brings the copy up |
| two declarations on one gateway | builder `concurrent`, `concurrent-holds` | serialized by the lock |
| two declarations with the lock bypassed (two gateways, the lock lost), both release orders | `f2-nolock` | the second's T1 takes the first's attribute as stale; the first's T2 fails (503 `ErasureFrontierUnavailable`); the second adds both after its own check; the next declaration finds nothing pending |
| a restore from inside the pending window (stored policy put back: `:x` pending, not listed; the log's copy lists it) | `f2-restore` | a save of `:x` 503 `RemovalPolicyBehind`; the restore route re-adds `:x` (still pending); a save 409 pending; the next declaration finishes it; the save after is sealed; no clear value of `:x` |
| two staged declarations of different attributes at once | `f2-staged-two` | the second declares; the first answers 409 `ProtectionPolicyMismatch`; its attribute stays ordinary |
| the bound | `f2-bound` | 36 row datoms read with the bound at 36: not too large; at 35: too large (also when one attribute was found and another not); at 37: not |

### 3.2 Is the column-3 read exact for every row encoding?

Yes, for every encoding the gateway writes, checked three ways:

| Check | Plain | Packed (`!1`) | Compressed (`Z1`) | Disagreements |
| --- | --- | --- | --- | --- |
| `f2-enc-pure`: generated rows (180 tricky attribute and value pairs, then 6,000 random attributes of up to 40 characters from a pool with `"`, `\`, `/`, `,`, `[`, `]`, `!1`, control characters, a line separator, a non-character and a 4-byte character), each in every form it can take; `row-attribute` against `row-columns` and against the attribute written | 6,180 | 6,180 | 27 (only rows that compress shorter are stored compressed) | 0 |
| `f2-enc-db`: every assertion in a database's history, 18 tricky attributes saved through the gateway, general writer | 114 | | | 0 |
| the same, small-row writer (`TX2_SMALL_ROWS=1`) | | 114 | | 0 |
| the same, compressed rows (`TX2_SLIM_ROWS=1`) | 108 | | 6 | 0 |
| then, each attribute alone: staged check, and a per-account addition | all 18 refused 409 `ProtectedAttributeHoldsValues` on both routes, in every setting; the history check found 18 of 18 | | | |

- **Plain rows:** the fast path reads the first four JSON strings of the body and decodes column 3 with
  `json/read-str` when it holds a backslash; anything else (not a string, whitespace, a packed marker) falls back to
  `slim/row-columns`, the reads' own decoder. On every row `row-columns` can read, it returns the same attribute (it
  checks the same `!1` position `row-columns` does); on a row whose body is broken after column 3 it still returns
  column 3 where `row-columns` throws, which no read could have answered anyway.
- **Packed rows (the small-row writer, `!1` at body+19)** and **compressed rows (`Z1`)** always take the fallback.
- **Legacy rows:** a legacy (`rows-version` 2) database holds its values in `:f/` fact entities and, past 8,000
  characters, no row text at all (`row-overflow`). The check would miss those, but no route can declare such a
  database: `erase/declare!` requires a lean scope, and `rows-version` is set only when a scope is created
  (`main.clj` 74), so a lean database never holds legacy rows.
- **The old fixture's aged rows:** AGE1's loader (`age1/src/triplex/age/native.clj` `stored-text`) writes rows
  directly in the same packed form (`small-row/prepare` plus the clock) and plain rows for `A` identifiers;
  `packed-text` in my case builds rows by the same recipe. Its successor step excises rows, which leaves nothing in the
  history to read. I did not run the check on the SCALE1 archive itself (not on the Mac).
- **Retractions:** the assertion of a retracted value stays in the history and is read (`staged-history`,
  `addition-history`; a value retracted and asserted in one transaction is kept as a retirement marker beside its
  asserted row, `storage.clj` 384-391).

### 3.3 Can a pending entry be left for good?

Not for good, but for as long as nobody declares on that database, and nothing tells anyone.

- Only a declaration finishes it: the next `POST /v2/db/{db}/protection` of that database, whatever list it sends.
  No worker or start check looks at `"pending"`.
- Meanwhile every save of that attribute, in every account, answers 409 `ProtectedAttributePending` with
  `Retry-After: 1`. The caller who started the addition got 503 `OutcomeUnknown`.
- It survives a move back to the database-wide rule and per account again (`f2-stale-modes`: while database-wide the
  attribute is ordinary and a save of it is stored in clear, as it should be; per account again it is pending again;
  the next declaration then drops it because it now holds a value) and a restore (`f2-restore`).
- A service declares its policy at every start, so in practice it ends at the next start.

**Finding (F2-a, the SDK does not retry it):** the SDK treats 409 `ProtectedAttributePending` as final.
`DatomicStorageAdapter.ts` 742-772: a 4xx other than `CasConflict`, `CommandConflict` and `ClockConflict` becomes a
`WriteError` ("Datomic transaction was rejected (ProtectedAttributePending, 409)"); the replay loop retries only
serialization conflicts. The SDK never reads a `Retry-After` header; the gateway's existing "try again shortly"
answers are 503 with `retryAfterMs` in the body (`ReadBusy`, `IndexBusy`), which the SDK retries for reads only. So
every application save of an attribute being added fails to its caller for the length of the check (0.65 to 1.5 s at
the default bound, by the builder's toy rates), and for as long as a stopped addition leaves it pending.

### 3.4 Does the pending refusal hit saves that do not touch the attribute?

No (`f2-scope`, five writer settings): served while `:y` is pending: a save of another attribute on the same subject, a save
whose value is the text `:y`, a save of `:y2`, a retraction of another value, save-wire and fresh-texts saves of another
attribute, a read. Refused: saves of `:y` in another account, in the unscoped account, in the one-owner
writer's shape, in save-wire and in fresh texts. The check reads only the save's new rows (`written-protected`, after
the compact forms are expanded).

The one thing that does reach other saves is fix 1's counter at T1 (section 1.4, F1-b): a save of anything, planned
before T1 and committed after it, is refused once.

## 4. Every option off

**The builder's list is complete**, with one addition that changes nothing observable:

| With every option and switch off | Shown by |
| --- | --- |
| staging route: a declaration over an attribute the copy's history holds: 409 `ProtectedAttributeHoldsValues`, nothing declared | builder `staged-holds`, `staged-history`; mine `f2-enc-db` (18 attributes with quotes, backslashes, escapes, a line separator, a 4-byte character, control characters, `!1` and `","` in the name; plain, packed and compressed rows) |
| staging route: a copy past `TX2_PROTECTION_CHECK_STAGED_ROWS`: 409 `ProtectionCheckTooLarge` | builder `staged-bound`; mine `f2-bound` (the bound's edge) |
| staging route: every staged declaration reads the copy's history and prints one `triplex.protection-check.v1` line | read (`staged-check!`); its time is section 6 |
| a setting that is not a positive whole number stops the gateway at start, naming it | `TX2_PROTECTION_CHECK_ROWS` = `abc`, `0`, `-5`; `TX2_PROTECTION_CHECK_STAGED_ROWS` = `abc`, `1e6`: each "the gateway stopped before answering /health", its log "`<setting>` must be a positive whole number of row records; it is "`<value>`""; the base `9aec768ca` with `TX2_PROTECTION_CHECK_ROWS=abc` starts and serves |
| lab only: the gate's database-wide expectation (`37d5fa510`) | section 2 |
| **added:** `removal-commit` now requires `slim` when it loads, so `slim` loads earlier | no stored function moved (identities below) |

Nothing else reaches a request with every option off: `served`, `check-writes!`, the pending list, the counter and
`check-and-add!` are reached only per account; the public declaration route only skips the new call
(`(when staged-position ...)`); the only other caller of `erase/declare!` with a staged position is the lab's `erase1`.
The SDK is unchanged (`packages/datomic/src` identical on `9aec768ca` and the pin).

**My paired runs against `9aec768ca`** (the race control `060ad0fdd`, the r9one control `f3d229a76`):

| Gate (2026-12-01, 04:13 to 05:50 EST) | Pass mark | Result |
| --- | --- | --- |
| `era3/sdkdiff.sh` (the base's SDK and the head's, against each gateway, plain and save-wire) | exit status; `EQUAL` lines | exit 0; 26 lines `EQUAL` (152 requests each); "datomic.api calls that differ in total (one branch, head): {}" four times |
| `era3/paired7.sh` (fixed) | exit status, `PAIRED7_VERDICT OK` | exit 0, OK |
| the key gate's paired phase (`b2-keys/gate.sh`, from the pin) | exit status; `B2_PAIRED_COMPARE` | exit 0; "native log identical \| replies identical \| key store after a shred pass identical", with removals and with none |
| `era3/idents7.sh` (fixed) | exit status, `IDENTS7_VERDICT OK` | exit 0; "72 before, 72 after; equal 72; differ 0; missing 0; new keys 0" in all 11 settings |
| `era3/idents9.sh` (fixed) | exit status, `IDENTS9_VERDICT OK` | exit 0; "one 81 head 81, common 81 equal 81, moved [], missing [], new []", installed lean and legacy equal, replies equal; 0 of 12 settings moved |
| the load fix's race at `060ad0fdd` (from the pin) | exit status | exit 0; at `060ad0fdd` the planted faults show (`loop` 3 wrong answers, `lost-always` escaped, `lost-once` 500), with the hook every case `:ok true` (`loop` 1,600 answers all 409 `ProtectionPolicyMismatch`, 0 wrong) |
| the load fix's other steps at `9aec768ca` (from the pin) | exit status; `LR2C_INVENTORY`, `LR1R_COMPARE OK` | exit 0; "lazy lookups: 189 sites, 105 symbols; review's list 105; new []; no longer resolved []", `LR2C_INVENTORY OK`, `LR2C_PLANT OK` (every plant caught), every entry point `:ok true`, identities 81 equal in every setting, `LR1R_COMPARE OK` |
| `r9one` (1): `r9one_cmp.py` from `f3d229a76` against the head | exit status, `ERA3_R9ONE_CMP OK` | exit 0, OK file; exit 0, OK pg (row 3: the control 503 `OutcomeUnknown`, the head 409 `ErasureFrontierChanged`, nothing stored) |
| `r9one` (2): the merge agent's `r9one_eq.py`, `9aec768ca` against the head | exit status, `INT11_R9ONE_EQ OK` | exit 0; file 6 cases, PostgreSQL 4 cases, every case equal; 35 oracles (file) and 9 (PostgreSQL), 0 violations, on every source |
| `era2/gate.sh` suites (from the pin) | exit status; the base's counts | exit 0; `{:test 76, :pass 71174, :fail 0, :error 1}` on the base and in every arm (the error is the base's own) |
| `era2/gate.sh` `plainonly` | exit status; `{... :failed 0}` | exit 0; `ERA2_GATE database-wide {:checks 280, :failed 0}` |
| the database-wide arm (`q2.sh`) | exit status, `Q2_OK` | section 2 |
| the R2-2 group (`run.sh` `s5a3` `r22`: server writer and general writer, replay rule off and on) | exit status; `EXPECTED_FAILURES OK` | each exit 0, `EXPECTED_FAILURES OK` in all four, only the listed known failures (server, rule off: 0; server, rule on: 1, `s5a3-r22-null-frame-rule-on`; general, rule off: 10, `s5a3-r22-race-general-writer`; general, rule on: 11, both), 12 tests, 23 assertions each |
| the SDK unit suite and type check (`era3/sdk-suite.sh`) | printed `vitest exit 0`, `tsc exit 0` | exit 0; build 0, vitest 0, tsc 0; 96 files: 79 passed, 17 skipped; 562 tests: 509 passed, 53 skipped. The skipped are the live files, which skip without `DATOMIC_INTEGRATION` (17 of the 18 wholly); they ran in the live runs below |
| the builder's `era10/addition.sh`, run by me | exit status, `ERA10_ADD_CMP OK` | exit 0, OK; the base 5 violations in each of the 4 settings, the head 0 |
| the builder's `era10/declaration.sh`, run by me | exit status, `ERA10_DECL_CMP OK` | exit 0, OK; the base 6 violations in each of the 4 settings, the head 0 |
| the removal gate's `policy-sixth` scenario alone in every arm (diagnostic, `ERA2_ONLY`) | each arm `{... :failed 0}` | exit 0; per account, subject check and commit boundary 84 checks each, 0 failed; the addition over `:qh` answered 409 `ProtectedAttributeHoldsValues` in all six runs |

**The SDK's live files** (the rule for anything that can refuse a save). The set I ran is all 18 files under
`packages/datomic/test` that read `DATOMIC_INTEGRATION` (`live.sh` checks its list against the tree), not the merge
agent's 13 (which leave out `reach` among others). Engine image built from the pin (`engine.mjs build --lane datomic
--holder DX-THIN1`, `sha256:49fe5dc83ec0…`, tag `tx2-dxthin-jre21:30a1134f45a56698`).

**Earlier attempts, none usable as a verdict:**

| Attempt (EST) | How | What happened |
| --- | --- | --- |
| `live-plain`, 05:13 to 05:24 | all 18 in one vitest run, one stack, the dev slot's default caps | 44 passed, 19 failed, 1 skipped. `history-grouping`'s seed refused 400 `InvalidValue` eight times; during `layout-differential` the gateway stopped answering and every file after it failed in milliseconds (`ECONNREFUSED`). Its container log was not kept |
| `live-fresh`, 05:37 to 05:47 | the same with `save-wire,fresh-texts` | the gateway stopped answering during `reach` ("datomic-baseline: Cannot initialize Datomic scope", then `ECONNREFUSED`), every later file failed in milliseconds |
| `live2-plain`, 05:51 to 06:09 | 15 files on one stack, then `history-grouping`, `reach`, `layout-differential` each on its own | **void from 05:51 to 06:02**: another agent's live step ran `engine.mjs up --slot dev --fresh` while I held the slot, at 05:57:04 and 06:01:07 (the engine's event log), which replaced my running container; my script's `down` 11 s and 0.4 s later then removed that agent's container in turn. The 15-file run (its `concurrent-commits` hung up at 05:57:04 and 35 tests failed after it), `history-grouping` and `reach` (hung up at 06:01:07) fell in that window and I do not read them |
| `live2-plain`'s `layout-differential`, 06:01:08 to 06:08:49 | its own fresh stack, started after the last replacement, no other start on the slot until its end | the gateway ended with `Terminating due to java.lang.OutOfMemoryError: Metaspace` (its container's own log, copied every 5 s while it ran by `logwatch.sh` in the evidence folder), under the dev slot's default `MaxMetaspaceSize=160m`; the test failed with `ECONNREFUSED` after 437 s. This is the lab's known fault (every branch), fixed by the test repairs branch's caps |

A fault of mine in those attempts: `live.sh`'s own check of the dev slot's lock read `lab/locks` in my worktree, where
there is none (the lab keeps it in the main checkout), so it never refused; my chains checked the right file before
each run, and by the engine's event log my starts never replaced another holder's stack. Fixed below.

**The run that counts** (`live3-*`): `live.sh` now runs every file on its own fresh stack, refuses to start while
another holder has the dev slot (the main checkout's lock) or two live stacks are up, keeps the container's log when a file fails, and every stack
starts with the test repairs branch's slot file (`TX2_SLOTS_FILE` = `lab/config/slots.json` of
`origin/exp/DX-TH1-test-hygiene` `14def2828`: dev container 5 GiB, `MaxMetaspaceSize` 512m on the transactor and 768m on
the gateway; each container's caps are in the run's log). At 06:24 I gave the dev slot to the merge agent at the end of
the file then running (`live3-fresh` had finished 5 files on it). Every later file ran on slot `s3` with my slot file:
the dev slot's settings and the raised caps on `s3` (5 GiB, two CPUs, the same JVM options). One difference the lab
imposes: its entrypoint gives every slot but `dev` a larger transactor memory index and object cache (256m and 192m
instead of 192m and 96m).

**Results** (tests passed / failed / skipped per file; every file on its own fresh stack under the raised caps; the
base's runs (`9aec768ca`) use the same SDK and test files, which are identical on `9aec768ca` and the pin; paths below are in
the evidence folder):

| File | head, plain | head, save-wire | base 9aec768ca, plain | base 9aec768ca, save-wire | head, save-wire,fresh-texts |
| --- | --- | --- | --- | --- | --- |
| adapter | 11 / 0 / 0 | 11 / 0 / 0 | - | - | 11 / 0 / 0 |
| cache-budget | 1 / 0 / 0 | 1 / 0 / 0 | - | - | 1 / 0 / 0 |
| clock-order | 1 / 0 / 0 | 1 / 0 / 0 | - | - | 1 / 0 / 0 |
| commit-fast | 3 / 0 / 0 | 3 / 0 / 0 | - | - | 3 / 0 / 0 |
| concurrent-commits | 4 / 0 / 0 | 4 / 0 / 0 | - | - | 4 / 0 / 0 |
| head-version | 1 / 0 / 0 | 1 / 0 / 0 | - | - | 1 / 0 / 0 |
| history-grouping | 0 / 1 / 0 **failed** | 0 / 1 / 0 **failed** | 0 / 1 / 0 **failed** | 0 / 1 / 0 **failed** | 0 / 1 / 0 **failed** |
| journal-fast | 9 / 0 / 0 | 9 / 0 / 0 | - | - | 9 / 0 / 0 |
| layout-differential | 1 / 1 / 0 **failed** | 0 / 2 / 0 **failed** | 1 / 1 / 0 **failed** | 1 / 1 / 0 **failed** | not run in this pass |
| layout-unsupported | 1 / 0 / 0 | 1 / 0 / 0 | - | - | not run in this pass |
| position-regularity | 2 / 0 / 0 | 2 / 0 / 0 | - | - | not run in this pass |
| predecessor | 13 / 0 / 0 | 13 / 0 / 0 | - | - | not run in this pass |
| reach | 3 / 0 / 0 | 3 / 0 / 0 | 3 / 0 / 0 | - | not run in this pass |
| read-pins | 4 / 0 / 0 | 4 / 0 / 0 | - | - | not run in this pass |
| record-time-peer | 0 / 0 / 1 | 0 / 0 / 1 | - | - | not run in this pass |
| route-equivalence | 1 / 0 / 0 | 1 / 0 / 0 | - | - | not run in this pass |
| strict-order | 4 / 0 / 0 | 4 / 0 / 0 | - | - | not run in this pass |
| w0-page | 2 / 0 / 0 | 2 / 0 / 0 | - | - | not run in this pass |
| files | 18 files: 16 passed, 2 failed | 18 files: 16 passed, 2 failed | 3 files: 1 passed, 2 failed | 2 files: 0 passed, 2 failed | 8 files: 7 passed, 1 failed |
| total | 61 / 2 / 1 of 64 | 60 / 3 / 1 of 64 | 4 / 2 / 0 of 6 | 1 / 2 / 0 of 3 | 30 / 1 / 0 of 31 |

Runs: `live3-plain` and `live3-save-wire` (head `670fb0bad`, slot `s3` with the dev settings, 06:53 to 08:14 EST);
`live3-one-plain`, `live3-one-reach`, `live3-one-save-wire` (base `9aec768ca`, the same slot file, 09:19 to 10:08): the
base ran the files that fail on the head, and `reach`; `-` is a file the base did not run because it passes on the head.
`save-wire,fresh-texts` (my addition; the rule asks plain and save-wire): `live3-fresh` (5 files on the dev slot with
the raised caps, 06:14 to 06:24) and `live3-fresh2` (3 files on `s3`, 10:26 to 10:31). **Not run in this pass** (the
owner moved the work to other agents at 10:34): with `save-wire,fresh-texts`, `layout-differential`,
`layout-unsupported`, `position-regularity`, `predecessor`, `reach`, `read-pins`, `record-time-peer`,
`route-equivalence`, `strict-order`, `w0-page`. To run them, from a checkout of the head with `era10/review/live.sh`, one
heavy token:

```
DOCKER_HOST=unix://<lab VM socket> TX2_SLOTS_FILE=<a slot file with the raised caps> LIVE_SLOT=<dev, or s3 with the dev settings> \
  node lab/bin/heavy.mjs --label <holder>-live -- bash lab/experiments/EXP-DX1/era10/review/live.sh <new dir> \
  <receipt of an engine image built from the head> save-wire,fresh-texts test/layout-differential.test.ts \
  test/layout-unsupported.test.ts test/position-regularity.test.ts test/predecessor.test.ts test/reach.test.ts \
  test/read-pins.test.ts test/record-time-peer.test.ts test/route-equivalence.test.ts test/strict-order.test.ts \
  test/w0-page.test.ts
```

- **Pass mark: not met.** `live.sh` exits 1 in both required modes (`LIVE_SUM NOT OK files 18 expected 18`): 2 of 18
  files fail in each. Both are test faults the test repairs branch fixes, and the base `9aec768ca` fails them with the same
  messages under the same caps:
  - `history-grouping`. Pin, plain (`live3-plain/vitest-history-grouping.out`): "seed command
    dxt1-history-94ed7430-…-4:seed:s0-53 failed 8 times: WriteError Datomic transaction was rejected (InvalidValue,
    400)". Base `9aec768ca`, plain (`live3-one-plain/vitest-history-grouping.out`): "seed command
    dxt1-history-7516f205-…-4:seed:s0-53 failed 8 times: WriteError Datomic transaction was rejected (InvalidValue,
    400)". The scope's random name differs, nothing else. The test repairs' item 3 (a first seed frame of 2,000 facts).
  - `layout-differential`. Pin, plain (`live3-plain/vitest-layout-differential.out`): "compares 300 deterministic
    scenarios across every storage read and public journal/reach … Test timed out in 900000ms." Base `9aec768ca`, plain
    (`live3-one-plain/vitest-layout-differential.out`): the same line. The test repairs' item 6. With save-wire its
    first test also ran out of vitest's 5 s default on the pin ("filters untyped journal neighbors before branded
    decoding on both layouts … Test timed out in 5000ms", 5,006 ms; 2.4 to 3.0 s in the other runs): a cold first
    scope, which the test repairs give 30 s (`4066feaf0`). Base `9aec768ca`, save-wire
    (`live3-one-save-wire/vitest-layout-differential.out`): the 300-scenario test "Test timed out in 900000ms." the
    same way, and `history-grouping` the same seed refusal; but the first test passed there, in 4,456 ms. So by the
    rule (the base must show it) that first-test failure is not shown to be known. I did not rerun it to
    settle the timing: it is not needed for the verdict. With every option off the test runs the same code on both
    sources (identical SDK and tests; the gateway's only new load-time requirement, `slim` in `removal-commit`, is
    already loaded at start through `lean`, `commit`, `journal`, `feed` and `reach` on both), so 5,006 against 4,456 ms
    is a cold first scope near vitest's 5 s default, not a wrong answer; the test repairs raise that deadline to 30 s.
- **Skipped:** one test in every run, `record-time-peer`'s "immediately sees 5000 commits at distinct receipt times on
  the other gateway": it runs only with `DATOMIC_READ_URLS`, a second gateway, which a single stack does not have.
- **`reach` passes** under the raised caps (3 of 3, plain and save-wire), so the gateway it lost before was the class
  memory cap.
- No other test failed in any mode: none of this branch's refusals fires with every option off, as the reading says.

**The ways the SDK builds a save, and what covers each** (`DatomicStorageAdapter.ts` `wire`, `DatomicClient.ts`
`transact`):

| How the SDK builds it | With every option off (no new refusal can fire) | Per account (the two new refusals) |
| --- | --- | --- |
| legacy rows (`rows`, `rowTexts`) | live files plain; request differential | every race and pending case |
| save-wire (`assertions-first-v1`) | live files save-wire; request differential | `f1-wire`, `f2-scope` |
| fresh texts (32 or more new rows; the `fresh-texts` fast path, off unless named) | a third live run with `save-wire,fresh-texts`, 8 of 18 files (7 passed, `history-grouping` failed as in the other modes; the rest not run in this pass); the unit suite's `identity-range.test.ts` (the request's shape) | `f1-wire`, `f2-scope` (the gateway's expansion does not count rows) |
| pessimistic, optimistic (`frameSourceK`, `removalSeen`), ordered (`clientId`, `sendSequence`), server record time | live files, request differential | by reading: the fence is added and the pending check made from the cut and the rows only, whatever the framing |
| with a ticket (`erasureSeq`, `erasureReplay`, `erasureSourceDatabase`, `erasureAccounts`) | request differential (derived writes, refused and served) | builder's derived, replay, delivery; mine `f1-derived2` |
| the one-owner writer's shapes (first write with `TX2_SUBJECT_WIDE=1`, replacement) | live files | `f1-subject` |
| a replay-safe retry after a conflict or a fenced unknown outcome | live files | the answers it retries are section 1.4's |


## 5. My files, adapted

**`era3/attack6.clj` A1** tests that a save planned before an attribute's addition and committed after it is never
left as an ordinary value of a protected attribute: it is refused, or stored protected (sealed on a sealed database,
removed by a removal of its subject). Its setup also stored a value of `:q` before the addition; fix 2 now refuses that
addition, so `:q` was never protected and its oracles failed for that reason alone. Adapted: no value of `:q` before
the addition; a new oracle that the addition is accepted (so the case tests what it says); and a new oracle that the
late value has no native copy in clear on a sealed database. That last one is what A1 missed in the sixth review: it
read only the answers, and a removal masks a clear value from every answer, so the lock design review's finding 5 went
past it. One more change the fix needs: on a sealed database with the file key store (the setting `run.sh` and
`gate.sh` use), the held save is on the locked path and holds the database's lock, so the addition waits and the save
lands first; `:q` then holds a value and the addition is refused, which is the right end state there. The oracle now
expects acceptance only when the addition ran while the save was held (the case's own `interleaved?`), refusal
otherwise, and the other oracles apply only to an addition that was made. So A1 tests fix 1's race only in its
unsealed arms there; `review10.sh` and `addition.sh` test it sealed, with the shared key store.

**New, A1h:** A1's former setup under fix 2: `:q` holds a value when it is added. The addition answers 409
`ProtectedAttributeHoldsValues`, the stored policy is as it was with nothing pending, and the value stays as stored
and answered.

**A2** tests that data restored from before an addition (stored policy without `:q`, the log's copy with it) is made
whole by the restore route, and that an acknowledged removal of the subject then leaves none of its protected values
answered. Adapted: no value of `:q` before the addition (it was only there to be removed later), and an oracle that the
addition is accepted.

**A2b had the same setup, and the builder's page says it passes** (section 2.8). It does, but without testing
anything: with the addition refused, the log's copy never lists `:q`, the simulated restore writes back the same policy
and the window the case is about never opens. **Finding (F2-b):** a case can pass vacuously under fix 2. Adapted the
same way, with the same oracle that the addition is accepted.

**`era3/attack.clj` `counters-agree!`** tests that every native removal counter equals the one the published log
derives (a counter that disagrees refuses that subject's or account's saves for good). The policy's counter is not
derived from the log, so it would be listed after any addition (fuzz7 adds an attribute after its schedules).
Adapted: the reserved key is left out of that comparison, and a new oracle checks what its fence needs instead: within
a database it never goes back.

**Runs** (`era3/run.sh` `ERA3_MAIN=6`, phases `a1 a1h a2 a2b`, the adapted files, each source mounted):

| Source | Per account | Subject check |
| --- | --- | --- |
| head `670fb0bad` | 92 oracles, 0 violations | 92 oracles, 0 violations |
| base `9aec768ca` | 104 oracles, 16 violations: A1 sealed (the save landed first and the addition was still accepted, its value left in clear: 4 + 4), A1h (the addition over a stored value accepted: 4 + 4) | the same 16 |

So the adapted cases pass on the fix and still catch fix 2's fault where it shows. In the head's tally, A1's unsealed
variants interleave and the late save is refused 409 `CasConflict` (or 409 `ErasureReplayDeclined` when a removal of
its subject came between), which is fix 1; A2 and A2b's restore route re-adds `:q` in every step variant.

`ERA2_GATE_PHASES=a6only` from the pin with the adapted files and `ERA3F_PHASES="a1 a1h a2 a2b a3 b1 b2 c d g1 g2 f h"`:
exit 0; `era3f-on` and `era3f-subject` each 148 oracles, 0 violations, 201 builder checks, 0 failed (the builder's run of
the unadapted files: 112 oracles, 52 violations). So `a6only` can return to the standing gate.

fuzz7 (`ERA3_MAIN=7`, 100 schedules, per account, the head, the adapted `attack.clj`): exit 0, 1,592 oracles,
0 violations. It made 40 additions and 6 data restores; `counters-agree!` ran at the block's end. Unadapted, that
call compares the reserved key's native counter (moved by every addition) with the log's derived value (0, the log
never names it), so it would have reported it.

## 6. Cost, and the open design

### 6.1 The builder's numbers

- **What they are:** decoding rates on an in-memory Datomic with every segment in the peer's memory (2.0 to 3.1
  million row datoms a second warm). They bound the CPU part only.
- **What they leave out, and it is likely the larger part:** the check reads every row text the database ever stored,
  value included, because the attribute is inside the text. `f2-row-size` measured the stored row
  texts of ordinary saves (36-character IDs, a 21-character attribute, a 23-character value) at 394 characters on
  average, journal rows included. At the server session's 1.6 row texts a record, the 1 billion copy holds about 1.6
  billion such texts, about 630 GB of row text before storage compression, all of which one check reads through one
  peer. At 100 MB/s from PostgreSQL that is about 1 h 45 min; at 500 MB/s about 21 minutes; the toy's decode rate
  (9 to 13 minutes) is the floor under both. Only a server run can say which. The read also passes the whole copy
  through that peer's object cache, so it belongs on the staging gateway, never one serving reads.
- **The non-string-value scan (the eighth pass's type check, moved before the lock by L1):** unbounded, per account
  only. The staging route does not run it (`erase/declare!` calls `staged-check!` only). It runs before the bounded
  check, so on a large database a per-account addition spends the whole live-row scan (the builder's at least 45 to 54
  minutes at 1 billion records, before storage reads) and is then refused 409 `ProtectionCheckTooLarge` by the
  2,000,000 bound. With fix 2 it is redundant: any stored value of the attribute, of any type, live or retracted, is
  already refused. **Condition for turning the per-account option on (F2-c):** remove it, or bound it by
  `TX2_PROTECTION_CHECK_ROWS` and run it after the history check.
- **What the default bound means:** 2,000,000 row datoms is about 1.25 million facts at the toy's 1.6 row texts a
  fact, or about 7,800 subjects of 160 facts. A per-account addition
  on any real database is refused 409 `ProtectionCheckTooLarge` until a catalog exists. Exact, but it means adding an
  attribute per account is a toy-size feature until then.

### 6.2 B (a worker reading the log) or B' (each save records an attribute the first time)

My view: **B', with a new attribute of its own**, for the per-account rule.

- B' is exact at every commit with nothing behind it: the check becomes one lookup per attribute. B is exact only
  together with a read of the log from its basis, whose length is the worker's lag; a stopped or slow worker on every
  gateway makes the check slow again, and several gateways repeat the same reading unless one is chosen.
- B' costs on the save path: one peer lookup per distinct attribute of the save (the builder's 0.35 to 0.55
  microseconds each on the toy, 56 to 88 microseconds for a 160-attribute save) and one datom the first time an
  attribute appears. That is small beside a save's own cost.
- What B' needs that the builder's table lists, and two more:
  1. every per-account writer adds the upsert (from `tx-data`, so the same one place as fix 1's fence);
  2. the one-owner writer's small-operation check must accept it, or the first save of an attribute takes the general
     writer once;
  3. the backfill marker must be cleared by anything that writes rows without the upsert: the move back to the
     database-wide rule, a restore of data from before the backfill, AGE1's loader, and `ha_shared`;
  4. the catalog itself must never lose an entry: a removal never touches it (an attribute name is not a protected
     value).
- **On reusing `:triplex.attr/key`:** the caution reads right. `lean_query.clj` treats it as an identifier it answers
  from row texts (`identifiers`, line 7; the synthesized `[attr :triplex.attr/key attribute]` facts, 145-151), and it is
  `:db.unique/identity`, so real entities of it in a lean database could change what a lean query joins. I did not
  test it; a new attribute, installed only where the option is on, avoids the question for one schema transaction.
- **Neither helps the staging route.** B and B' both ride in the per-account branch (with every option off the stored
  log must not change), and a staged copy is written database-wide (the server session's copy by AGE1's loader). For
  the session's plan the only cheap way is for the loader to write the catalog as it loads, which is lab code; otherwise
  the staged declaration pays one full read of the copy, set by `TX2_PROTECTION_CHECK_STAGED_ROWS`, with the caller's
  timeout above it.

### 6.3 What I did not check

- **The live files with `save-wire,fresh-texts`:** 10 of 18 not run (section 4), and the live files on the base
  `9aec768ca` beyond the three that fail or once failed on the head.
- **The live files on a head that has the one branch at `756bea034` in it:** this branch does not have it yet; that
  run is a condition (7.2).
- **Whether the first `layout-differential` test is slower on the head on a cold first scope:** not rerun (section 4
  says why it does not bear on the verdict).
- **Reusing `:triplex.attr/key` for a catalog:** read, not tested (6.2).
- **Sizes beyond the toy:** every time on this page is a Mac diagnostic; the cost of the staged check at 1 billion
  records is an estimate from row sizes (6.1), for a server run to measure.
- **Writers outside the gateway's routes** (`ha_shared.clj`, AGE1's loader): read only, out of this branch's scope
  (1.1).

## 7. Verdict per fix, conditions, the standing gate, the merge recheck

### 7.1 Verdict per fix

| Commit | Fit to merge | Why |
| --- | --- | --- |
| `d5650bdeb` fix 1 | **YES** | closed on every writer (one place adds the guard; every writer's data comes from it or declines it), every save shape I could build, group commit on and off; the key cannot be an account's; the counter never goes back within a database; the answers are the existing conflict and unknown-outcome answers, which the SDK already recovers from. With every option off nothing changes |
| `37d5fa510` the gate expectation | **YES** | the same 3 fail on `53f131393`; the new expectation is what `authority-fault?` decides |
| `baac18efe` fix 2 | **YES** with every option off; per account exact, with conditions before the option is turned on | with every option off only the trusted staging route changes, and it changes as listed; per account every interleaving I built ends declared with no clear value or refused |
| `6b9a7237b` the inventory line | **YES** | the static inventory finds 105 symbols, the list holds 105, nothing new; every plant is still caught |

### 7.2 Conditions

**For this merge (every option off): none on the code.** For the lab:

1. Merge the one branch at `756bea034` into this branch (my base was `9aec768ca`, which is not part of it) and run the
   live files again on that merged head, plain and save-wire (section 7.4), before it enters the merge queue.
2. The standing gate below, with its five additions.
3. My adapted `era3/attack6.clj` and `era3/attack.clj` (this branch) go in with it, so `a6only` returns to the gate.
4. The server session's protection block must pass `TX2_PROTECTION_CHECK_STAGED_ROWS` above its copy's row datoms and
   allow its declaration request the whole read (section 6.1); unset, its staged declaration over the 1 billion copy is
   refused 409 `ProtectionCheckTooLarge`. `erase1/measure-server.ts` the same.

**Before the per-account option is turned on (not this merge):**

1. **F2-a:** the SDK must retry 409 `ProtectedAttributePending` for a replay-safe transaction, waiting what the answer
   says; or the gateway answers it in a form the SDK already retries. Today it reaches the application as a rejected
   write.
2. **F2-c:** remove the non-string-value scan from the protection route (fix 2's check covers it), or bound it by the
   same setting and run it after the history check.
3. **F2-d:** something besides a declaration should finish a pending attribute (the key-shred worker already visits
   every database each pass in `complete-stale!`), or at least count and report one, so a stopped addition does not
   refuse saves of that attribute until the next service start.
4. A catalog (section 6.2) before per-account additions are expected to work on a real database.

### 7.3 The standing gate (against the base `ONE`, `9aec768ca` here, the race control `PRE`, the head `H`)

Each step under one ordinary heavy token; every pass mark is an exit status.

| # | Command | Pass mark |
| --- | --- | --- |
| 1 | `era3/sdkdiff.sh OUT $ONE $H <the base's SDK>` | exit 0; 26 lines `EQUAL`; "datomic.api calls that differ in total (one branch, head): {}" four times |
| 2 | `era3/paired7.sh OUT $ONE $H $H $H` (with `paired7_cmp.py`) | exit 0, `PAIRED7_VERDICT OK` |
| 3 | `B2_GATE_PHASES=paired b2-keys/gate.sh OUT $ONE`, from a checkout of `H` | exit 0; both `B2_PAIRED_COMPARE` lines identical |
| 4 | `era3/idents7.sh OUT $ONE $H`; `era3/idents9.sh OUT $ONE $H origin/exp/DX-LR1R-answer-path-review` | exit 0; `IDENTS7_VERDICT OK`, `IDENTS9_VERDICT OK` |
| 5 | the load fix's two commands from a checkout of `H`: `LR1_STEPS=race` at `$PRE`; `LR1_STEPS="static inventory served entries hook2 throws idents"` at `$ONE` | both exit 0; the inventory lists `removal-commit/staged-check!` |
| 6 | `r9one` in two commands: `r9one_cmp.py` from `f3d229a76` against `H`, file and PostgreSQL; `r9one_eq.py` `$ONE` against `H` | all exit 0 |
| 7 | `ERA2_GATE_PHASES=suites` and `plainonly` (`ONE_COMMIT=$ONE`) `era2/gate.sh`, from a checkout of `H` | exit 0; the suites' counts as the base's |
| 8 | **new:** the database-wide arm, `era10/review/q2.sh OUT $H` (or `gate.sh`'s `gate-off`) | exit 0, `Q2_OK` (or `ERA2_GATE database-wide {:checks 864, :failed 0}`) |
| 9 | `era3/run.sh` `s5a3` `r22` in its four settings (server and general writer, replay rule off and on) | each exit 0 |
| 10 | **new:** the SDK's live files, `era10/review/live.sh OUT <receipt of an engine image built from H> plain`, then `save-wire` (each file on its own fresh stack; until the test repairs are on the line, `TX2_SLOTS_FILE` = their `lab/config/slots.json`; `LIVE_SLOT=s3` with a slot file giving `s3` the dev settings when the dev slot is taken) | each exit 0 (`LIVE_SUM OK files 18`), skipped tests named; a file that fails on `H` is run on `$ONE` too (section 4) |
| 11 | **new:** `era10/addition.sh OUT $ONE $H`; `era10/declaration.sh OUT $ONE $H` | exit 0; `ERA10_ADD_CMP OK`, `ERA10_DECL_CMP OK` |
| 12 | **new:** `era10/review/review10.sh OUT $ONE $H` | exit 0, `REVIEW10_EXIT 0` |
| 13 | **new, back in:** `ERA2_GATE_PHASES=a6only ERA3F_PHASES="a1 a1h a2 a2b a3 b1 b2 c d g1 g2 f h" era2/gate.sh OUT $ONE`, from a checkout of `H` with my adapted `attack6.clj` | exit 0; `ERA3_SUMMARY ... :violations 0` in both arms |
| 14 | the two new settings at start: `era3/gwdrive.sh OUT $H main "TX2_PROTECTION_CHECK_ROWS=abc" era3/fleet.ts 1000` (and the staged one) | exit 1, the gateway's log names the setting |

### 7.4 What a merge after the transport check and the removal option fixes must recheck

This branch sits on `9aec768ca`, which already carries both, so a merge in that order adds only these five commits.
The one branch has since moved to `756bea034` (the test repairs merged, among 49 commits `9aec768ca` lacks); this branch
must take it in first, and the live files must run again on that merged head. After the merge, against the merged
line's previous head:

1. **The load fix's inventory** (step 5): `removal-commit/staged-check!` listed once, and no new lazily resolved symbol
   from the merge itself.
2. **Identities** (step 4): `removal-commit` now loads `slim` with it; no stored function may move.
3. **The request differential and the paired runs** (steps 1 to 3): every option off, the merged head against the
   previous one.
4. **The database-wide arm** (step 8) with `37d5fa510`'s expectation, and the removal gate's suites.
5. **The live files** (step 10), plain and save-wire, on a stack built from the merged head (this branch's rule:
   it adds refusals).
6. **With the transport check required** (`TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY` set, per account): a save of a pending
   attribute sent without the protected transport is answered by whichever check runs first; read the order on the
   merged head (`check-writes!` runs in `request-cut`'s branch before the transport check on the locked path) and run
   `review10.sh`'s `f2-scope` once with the transport required, so the answer a client sees is stated.
7. **With the option fixes' switches on** (`TX2_REMOVAL_REPLAY_RULE=1`, `TX2_REMOVAL_STAMP_REQUIRED=1`): `review10.sh`
   and `addition.sh` once each, since the replay rule's decline check runs before the writers and fix 1's guard rides
   in every write after it.

## Cleanup

At 10:36 EST (2026-12-01): no process, stack, slot lock or heavy token of mine is left. My stacks went down with
`engine.mjs down` after each file; the dev slot was handed to the merge agent at 06:24:02; `s3` is free. My images are
removed by ID: the review image `sha256:de5d83a7e34a…` (`docker rmi` by ID, 06:14), the pin's engine image
`sha256:49fe5dc83ec0…` and the base's `sha256:a99c0d0946b7…` (`engine.mjs image-remove` with their receipts). The `s3`
data volume my last run left is removed (no container used it). Not committed here: `packages/datomic/era3-sdk-one/`
(the base's SDK build for `sdkdiff.sh`, in my worktree only). Evidence is in the lab's private evidence folder
`DX-ERA10R/` and its archive `DX-ERA10R.tar.gz`; `HANDOFF.md` there lists what a later reviewer needs to rerun these
checks.
