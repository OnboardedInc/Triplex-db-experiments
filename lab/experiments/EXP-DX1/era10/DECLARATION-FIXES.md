# DX-ERA10: two declaration fixes (the lock design review's finding 5; the server session's fault 26)

Branch `exp/DX-ERA10-declaration-fixes`, from `9aec768ca` (the head of `exp/DX-ERA7-removal-option-fixes`, which
carries `exp/DX-ERA7-transport-check`'s context and merges after both). Mac, toy sizes, every time diagnostic.

| Commit | What |
| --- | --- |
| `d5650bdeb` | fix 1: a per-account policy addition moves a reserved counter that every per-account write's fence checks; its race test (`era10/addition.clj`, `addition.sh`, `addition_cmp.py`) |
| `37d5fa510` | the removal gate's database-wide authority-fault scenario expects 503 `OutcomeUnknown` with every option off (a stale expectation since `8a7d74402`, found by fix 1's gates) |
| `baac18efe` | fix 2: a declaration or an addition over an attribute that already holds values is refused (409 `ProtectedAttributeHoldsValues`); its test (`era10/declaration.clj`, `declaration.sh`, `declaration_cmp.py`); the removal gate's `policy-sixth` scenario follows; `stack/up.sh` passes the staged bound |
| `6b9a7237b` | the load fix's inventory lists fix 2's one lazily resolved symbol, `removal-commit/staged-check!` |
| the last commit | this page |

The findings are the reviewer's: finding 5 of `lk2/REVIEW-1.md` (`origin/exp/DX-LK2-lock-design-review`, `0db08dba0`)
and row 26 of `srv4/PREP-2.md` (`origin/exp/DX-SRV4-session-prep`, `ac8243da9`) with the coordinator's ruling on it.

## 0. With every option and switch off (read this first)

**What changes with every option and switch off, all of it:**
1. **Fix 1: nothing.** The policy counter, its guard and its expected value exist only per account: `fence-op` is
   called only in the writers' per-account branch, `served` serves only per-account requests, and an addition exists
   only per account.
2. **Fix 2, on the trusted staging route only** (the lab gateway `erase1`'s `server-protection`, reached through
   `stack/up.sh --pg-data` with its token, which calls `erase/declare!` with a staged position):
   1. a declaration over an attribute that any row of the copy's history holds (live or retracted): **409
      `ProtectedAttributeHoldsValues`**, nothing declared. Before: 200, then every read of those rows 503
      `ErasureFrontierUnavailable` (the server session's fault 26).
   2. a declaration over a copy whose history holds more than `TX2_PROTECTION_CHECK_STAGED_ROWS` row datoms (default
      2,000,000): **409 `ProtectionCheckTooLarge`**, nothing declared. Before: 200.
   3. every staged declaration first reads the copy's history (its time: section 2.4) and prints one
      `triplex.protection-check.v1` line.
3. **A setting that does not hold a positive whole number** (`TX2_PROTECTION_CHECK_ROWS`,
   `TX2_PROTECTION_CHECK_STAGED_ROWS`) stops the gateway at start, naming it. Unset, nothing happens.
4. **Lab only:** the removal gate's database-wide authority-fault scenario now expects 503 `OutcomeUnknown` with every
   option off (commit `37d5fa510`; the gateway has answered so since `8a7d74402`, and the gate still expected the
   typed 503: 3 of the database-wide arm's 864 checks failed on `9aec768ca` and on fix 1's head alike).

**Nothing else changes with every option off.** The public declaration route is unchanged (it already declares only
a scope that never held a save). No save, read or removal path reads the new pending list, the counter or the
settings unless the database is guarded per account. The gates of section 4 show it: the request differential, the
paired runs, the identities, the load fix's two commands, `r9one` in its two commands, the removal gate's suites and
every-option-off arm.

## 1. Fix 1: a per-account policy addition fences every write planned before it

### 1.1 The fault, reproduced

On a database guarded per account, `protect!` added attributes with one compare-and-set of the stored policy. No
write's fence read the policy, so a save planned before an addition and committed after it stored the added
attribute's value in clear. `era10/addition.clj` holds each shape's transaction after it is planned
(`storage/submit!`), adds its attribute meanwhile (`POST /v2/db/{db}/protection`), then submits it. On `9aec768ca`,
in each of the four settings (subject writer and general writer, group commit off and on), 5 violations:

| Shape | One branch (`9aec768ca`) | Head |
| --- | --- | --- |
| plain save | 200, the late transaction committed, the value stored in clear | 409 `CasConflict`; the late transaction refused `TRIPLEX_CONFLICT removal-fence`; nothing stored |
| derived write (ticket naming its account) | 200, committed, clear | 409 `CasConflict`; refused at the fence; nothing stored |
| import replay | 503 `OutcomeUnknown` (its request gave up on the database lock's 5 s wait), then committed, clear | 503 `OutcomeUnknown`; refused at the fence; nothing stored |
| delivery naming its own database | 503 `OutcomeUnknown`, then committed, clear | 503 `OutcomeUnknown`; refused at the fence; nothing stored |
| a number in the added attribute | 200, committed: `7.0` stored | 409 `CasConflict`; refused at the fence; nothing stored |

Every control (the same shape alone, writing an attribute nobody adds) was stored on both sources, and every addition
answered 200. `ERA10_ADD_CMP OK` (exit status 0).

**What did not reproduce.** The review says that after such a save "every save of the attribute in every account is
refused 400 `ProtectedTypeUnsupported`" (citing `privacy.clj` 317-319). On the one branch, after the number was
stored, a string save of the attribute by the same account and by another account both answered 200. That check
reads the save's own new rows (`validate-write!`: a new row of a protected attribute whose value type is not string),
not the stored values, so only a later save of a number is refused, as it always is. The stored number itself is the
fault, and the fence closes it.

### 1.2 The counter: which, where it moves, where it is read, where it is checked

- **Which:** the removal counter of a reserved account, `"_triplex/policy"` (`removal-scope/policy-account`): the
  datom `[:triplex.removal/account "_triplex/policy"]` with its `:triplex.removal/seq`, the same kind of counter the
  removals keep per account. No real account can have that key: `removal-scope/bucket` takes the account from
  `acct/<account>/...` up to the next `/`, so it never contains `/`, and a ticket's `erasureAccounts` must match
  `[^/\s]{1,128}`. The review proposed a reserved entity; an account counter is read by the same installed function
  the same way, and its key cannot collide with any entity's.
- **Where it moves:** in the addition's own compare-and-set transaction (`removal-commit/add-attributes!`, and with
  fix 2 the first compare-and-set, `pending-add!`): the policy's new text and the counter's next value, one
  transaction.
- **Where it is read:** `removal-commit/served`, from the same database value as the stored policy it serves
  (`:policy-seq`, beside `:attrs`, `:sealed`, `:added`). Every per-account request's cut comes from `served`
  (`removal-scope/request-cut`). The writers plan on a database value newer than the cut's (`route-handler-base`
  takes `(d/db conn)` itself), so the expected value must come from the cut, the value the write's protection
  decision was made on.
- **Where it is checked:** at Datomic's serial point, by the installed fence function (`:triplex.removal/fence-v1`,
  `fence-code`, unchanged). `removal-scope/fence-op` adds `[:account "_triplex/policy" <expected>]` to the guards
  of every per-account write. Those guards go into every per-account transaction: `storage/tx-data` (both writers,
  group commit on and off, plain saves, ticketed derived writes, import replays, deliveries naming their own
  database) and the per-subject writer, which carries the same fence op beside its own.
- **No stored function changed.** `fence-code` already checks every `[kind key expected]` guard it is given. The
  identity gates confirm it (section 4: idents7 72 of 72, idents9 81 of 81, 0 moved).
- **The counter never goes back.** `stale-counter-ops` (the restore route's reset of counters the log does not
  derive) skips it. The removal gate's `native-counters-agree!` leaves it out of the comparison with the log's
  derived counters (`era2/gate.clj`). The reviewer's `era3/attack.clj` `counters-agree!` will list it in a scenario
  that adds an attribute: their file, not changed here; flagged for them.

## 2. Fix 2: a declaration over an attribute that already holds values is refused

### 2.1 The fault, reproduced

The server session's preparation declared protection through the trusted staging route over `:task/field-0` and
`:task/field-1`, which the copy already held in clear; every read of a row holding one then answered 503
`ErasureFrontierUnavailable` (`envelope/decode!` refuses a stored value of a sealed protected attribute that is not a
sealed token). The coordinator's ruling: a declaration (and a per-account addition) over an attribute that already
holds values is refused with a typed 409 naming the attribute and the supported way, on every route that can
declare, and never leaves a database whose reads answer 503.

`era10/declaration.clj` calls the staging route as the lab route calls it (`erase/declare!` with the copy's head as
the staged position). On `9aec768ca`, in every setting:

| Case | One branch (`9aec768ca`) | Head |
| --- | --- | --- |
| `staged-holds`: the copy's `:f` holds a clear value; staged declaration over `:f` | 200, declared; then a read of the row 503 `ErasureFrontierUnavailable`, a history read 503 | 409 `ProtectedAttributeHoldsValues`; nothing declared; both reads 200 with the value |
| `staged-history`: `:h`'s only value retracted; staged declaration over `:h` | 200; a history read 503 | 409 `ProtectedAttributeHoldsValues`; the history read 200 |
| `addition-holds`: per account, `:x` holds a clear string; addition of `:x` | 200, added; the value stays in clear; a later save of `:x` sealed | 409 `ProtectedAttributeHoldsValues`; policy unchanged, nothing pending; the value reads as stored; a later save of `:x` stored as an ordinary value |
| `addition-history`: per account, `:xh`'s only value retracted | 200, added | 409 `ProtectedAttributeHoldsValues` |
| `addition-number`: per account, `:xn` holds a number | 409 `ProtectedTypeUnsupported` | the same (the type check runs first) |
| `staged-clean`: staged declaration over `:g`, which no row holds | 200; a save of `:g` stored sealed; reads 200 | the same |
| `staged-race-after`: a save of `:g` planned before the staged declaration, submitted after it | the declaration 200; the save 409 `CasConflict`, its transaction refused `TRIPLEX_ERASURE_FRONTIER`, nothing stored | the same |

`ERA10_DECL_CMP` requires the one branch to carry the two violations "a declaration over an attribute that holds
values is refused" and "no read answers 503 after a declaration" in `staged-holds`, and the first in `addition-holds`,
in every setting; the head to carry none.

### 2.2 What "already holds values" means, and what the check reads

- **The rule:** an attribute holds values when any row the database ever stored has that attribute: live or
  retracted, in clear or sealed, any type. A retracted value counts because the database-wide rule's history reads
  decode it too (`staged-history`, `addition-history`).
- **Scope: the whole database, for a per-account addition too.** The stored policy is one per database: the string
  `:triplex.scope/protection-policy` on the scope entity, read by every account's requests (`served`). An addition
  protects the attribute in every account at once, so a value stored by any account would be left in clear. Reading
  one account's subjects would not be exact.
- **Why a pass over every row, not a lookup.** Lean rows keep the attribute only as column 3 inside each row text.
  Row texts are indexed by their assertion ID (`lean/by-id`: the prefix `2` + length + ID), so no index seeks by
  attribute. `:triplex.attr/key`, the schema's attribute catalog, is written only for legacy rows
  (`storage/upserts`), and a protected scope is always lean (`erase/declare!` requires it). The cross index is
  opt-in and covers declared attributes only.
- **What it reads (`removal-commit/holding-values`):** every datom of `:triplex.entity/row` in the AEVT index of the
  history view, in index order. An assertion is read for its attribute (column 3: `row-attribute`, which reads it
  from the start of a plain row's JSON body and decodes any other row whole); a retraction is counted and skipped. It stops when every attribute asked about is found, or when it has read the
  bound and more is left. Each check prints one `triplex.protection-check.v1` line (route, attributes, rows read,
  milliseconds, how many found, whether it stopped at the bound).
- **The public declaration route needs no check, and is unchanged.** It declares only a scope that never held a
  save: the gateway checks the head position is 0, and the installed declaration (`:triplex.privacy/declare-v2`)
  checks the same at Datomic's serial point (409 `ProtectedScopeNeedsMigration`). A scope with no save holds no row.

### 2.3 The bound, the two settings, and the refusals

- **`TX2_PROTECTION_CHECK_ROWS`** bounds a per-account addition's check: the row datoms one check may read.
  **`TX2_PROTECTION_CHECK_STAGED_ROWS`** bounds the staging route's, separately: that route is the operator's and its
  copy is closed, so the operator sets it to the copy's size to check a large copy. Both default to
  **2,000,000** (`check-rows-default`): about one second of reading at the toy's rate (section 2.4). A per-account
  addition holds the database's removal lock while it checks, so that database's removals, import replays and
  deliveries wait at most about that long. A value that is not a positive whole number stops the gateway at
  start with a message naming the setting.
- **Past the bound:** 409 `ProtectionCheckTooLarge`, naming the attributes and the setting, "too many to check in a
  request. Nothing was declared". Not a 503, not a timeout. Per account the pending entry is dropped by the second
  compare-and-set; on the staging route nothing was written yet.
- **An attribute that holds values:** 409 `ProtectedAttributeHoldsValues`: "`<attribute>` already holds stored values,
  which a declaration cannot seal: protecting it would leave them stored in clear. Protect a new attribute instead
  and move the values to it (save each value under the new attribute, then retract it from this one). Nothing was
  declared".
- **Order of refusals per account, unchanged before them:** seal mismatch (`ProtectionPolicyMismatch`), the unsealed
  rule (`ProtectionNeedsSeal`), the existing type check (`ProtectedTypeUnsupported`, for a number), then this check.
- **The stack:** `stack/up.sh` passes `TX2_PROTECTION_CHECK_STAGED_ROWS` to the staging gateways when the caller sets
  it. `era2/server.sh` (the removal line's server run, which declares a fresh field over a large copy) sets 4,000,000,000.
  Two other callers of the staging route need it set for a large copy: the server session's protection block, and
  `erase1/measure-server.ts` (not changed here).

### 2.4 The cost: measured on the toy, and predicted

**Measured** (`era10/declaration.sh` with `MEASURE=1`, the head, each of the four settings; Mac, in-memory Datomic,
a warm peer; diagnostic times, not a scale claim). The toy: 2,000 subjects of 40 facts, one save each, plus one
attribute whose text needs JSON escapes (a quote, a non-ASCII letter, a backslash): **168,008 row datoms** in the
history. The check over an attribute no row holds, so it reads every one, five times per setting:

| What is timed | Rate (row datoms a second) |
| --- | --- |
| the check (`holding-values`), first run | 1.35 to 1.93 million |
| the check, runs 2 to 5 | 1.97 to 3.07 million |
| walking the datoms only | 8 to 26 million |
| reading column 3 as the check does (`row-attribute`) | 2.0 to 3.2 million |
| decoding every row whole (`slim/row-columns`, what the L1 scan does per live row) | 0.49 to 0.59 million |

- **Reading column 3 alone.** `row-attribute` reads a plain row's attribute from the start of its JSON body without
  decoding the rest; a packed, compressed or otherwise shaped row is decoded whole. It is about five times faster
  than the whole decode and agreed with it on every assertion of every run (`disagree: 0`, 12 runs of 168,008).
- **The catalog lookup (for section 3):** 160,000 lookups of an absent `:triplex.attr/key` in 56 to 88 ms, so 0.35 to
  0.55 microseconds each.

**Predicted**, as row datoms divided by the toy's rates (2.0 to 3.1 million a second warm, 1.35 million cold). A large
database is read from storage, not from memory, so these are lower bounds; they are wrong if reading the history's
segments from PostgreSQL is slower than decoding them, which only a server run can show.

| Database | Row datoms read | Time |
| --- | --- | --- |
| the server session's 1 billion record copy, staging route | about 1.6 billion row texts, plus their retractions (counted, not decoded) | at least 9 to 13 minutes warm, about 20 minutes at the cold rate |
| a database holding one deep account (1 million subjects x 160 facts = 160 million facts) | at the copy's 1.6 row texts per record, about 256 million | at least 1.4 to 2.1 minutes, about 3.2 minutes cold |
| the default bound | 2,000,000 | 0.65 to 1.0 seconds warm, 1.5 seconds cold |

**For the server session's plan:** the bound applies on the staging route as its own setting. With it unset, the
staged declaration over the 1 billion copy reads 2,000,000 row datoms (about a second) and answers 409
`ProtectionCheckTooLarge`, nothing declared. Set
`TX2_PROTECTION_CHECK_STAGED_ROWS` above the copy's row datoms (4,000,000,000 covers 1.6 billion row texts and their
retractions) and pass it to the staging gateways (`stack/up.sh` passes it when set). The declaration then holds its
HTTP request for the whole pass, at least 9 to 20 minutes by the toy's rates, so the caller's timeout must allow it.
Because the protection block declares attributes the copy never held, the pass reads every row and finds none.

### 2.5 Per account: the pending protocol

Under the database's removal lock (as additions were before), after the existing checks:

1. **First compare-and-set (`pending-add!`):** the attributes to check join the stored policy's `"pending"` list, and
   the policy counter of fix 1 moves, in one transaction. From this transaction on:
   - every save planned before it fails its fence at the serial point (fix 1);
   - every save planned after it that writes a pending attribute is refused before it is planned, 409
     `ProtectedAttributePending` with the header `Retry-After: 1` (`check-writes!`, from the request's cut; every shape:
     plain saves and ticketed derived writes at once, import replays and deliveries, which take the database's lock,
     after the declaration releases it).
   So every value of a pending attribute that will ever be stored before the attribute is added is in the database
   value this transaction returns.
2. **The check (`holding-values`)** reads that value's history, bounded by `TX2_PROTECTION_CHECK_ROWS`.
3. **Second compare-and-set (`pending-finish!`):** the checked attributes leave the pending list; the clean ones join
   the attributes (and the added list), and the log's copy follows. The request's own attributes are added all or
   none: when one holds a value, or the check stopped at its bound, none is added and the request is refused after
   this transaction. The counter does not move here: a save planned while an attribute was pending that writes it
   was refused, so no save planned since the first compare-and-set can store an added attribute's value in clear.
4. **A stop between the two** (the gateway dies, the second transaction is refused) leaves the attributes pending:
   their saves answer 409 `ProtectedAttributePending`, every other save and every read is served. The next
   declaration of the database, whatever list it sends, finishes them (they are checked with its own): a clean one is
   added, one holding a value is dropped (it was never protected), and dropping one never refuses that request.
   One `triplex.protection-pending-finished.v1` line says how many it finished and added.
5. **Two declarations at once** are serialised by the removal lock: the second waits for the first's second
   compare-and-set, then finds the attribute added (200, `added: []`) or, if the first was refused, checks it itself
   and is refused the same way.

What `era10/declaration.clj` observed on the head, the same in each of the four settings (subject writer and general
writer, group commit off and on):

| Case | Observed |
| --- | --- |
| `pending`: the addition of `:y` held inside its check | the stored policy lists `:y` as pending; a plain save and a derived save of `:y`: 409 `ProtectedAttributePending` with `Retry-After: 1`; an import replay and a delivery of `:y` still waiting after 500 ms (the database's lock), then 200, stored sealed; a save of another attribute 200; a read 200. Released: the declaration 200, `added: [":y"]`; a later save of `:y` sealed; no value of `:y` stored in clear |
| `race-before`: a save of `:z` lands just before the first compare-and-set | the save 200; the declaration 409 `ProtectedAttributeHoldsValues`; the policy unchanged, nothing pending; the value reads as stored |
| `crash`: the addition of `:k` stops after the first compare-and-set | the stopped request 503 `OutcomeUnknown`; `:k` left pending; a save of `:k` 409 `ProtectedAttributePending`; another save 200; the next declaration (`[":v"]`, without `:k`) 200, `added: [":k"]`; nothing pending; a save of `:k` sealed |
| `crash-holds`: the same with `:k2` holding a value | the stopped request 503; `:k2` pending; its save 409; the next declaration 200, `added: []`; `:k2` dropped (not listed, not pending); a save of `:k2` stored as an ordinary value |
| `concurrent`: two declarations of `:w` at once | the second still waiting after 1 s; the first 200 `added: [":w"]`, the second 200 `added: []`; `:w` listed once, nothing pending |
| `concurrent-holds`: the same with `:w2` holding a value | both 409 `ProtectedAttributeHoldsValues`; `:w2` not listed, nothing pending |
| `addition-bound`: the bound lowered to 3 | 409 `ProtectionCheckTooLarge`; nothing added, nothing pending; a later save of `:b` 200, an ordinary value |
| `staged-bound`: the staged bound lowered to 3 | 409 `ProtectionCheckTooLarge`, nothing declared; with the default, 200 |
| `staged-race-during`: a save of `:g` lands while the staged check reads | the save 200; the declaration 409 `ProtectedScopeNeedsMigration` (the serial point saw the head move); nothing declared; the value reads 200 |

### 2.6 A save that lands while a declaration is being made: the two end states

| Route | The save lands... | End state |
| --- | --- | --- |
| per account | before the first compare-and-set | the check reads it: refused (409 `ProtectedAttributeHoldsValues`), nothing added, nothing pending (`race-before`) |
| per account | planned before the first compare-and-set, committed after | refused at the serial point by fix 1's counter; declared, no clear value (fix 1's test) |
| per account | planned after the first compare-and-set | refused before it is planned (409 `ProtectedAttributePending`); declared, no clear value (`pending`) |
| staging | after the database value the check read, before the declaration's transaction | the installed declaration sees the head position moved: refused (409 `ProtectedScopeNeedsMigration`), nothing declared, the value readable (`staged-race-during`) |
| staging | planned before the declaration, committed after it | refused at the serial point by its own writer (`TRIPLEX_ERASURE_FRONTIER`: a save planned before protection carries no removal fence); declared, no clear value (`staged-race-after`) |
| public | any | the scope held no save at the serial point, or the declaration is refused (unchanged) |

### 2.7 Finding: the existing L1 scan has no bound

`non-string-value` (the eighth pass's R2 type check, moved before the lock by the ninth pass's L1) reads every
subject's live rows for every attribute being added, with no bound in rows or time. It runs before the new check, so
at full size a per-account addition spends the L1 scan's time before it reaches the bounded check and its
`ProtectionCheckTooLarge`. At the rate measured here for decoding a row's attribute (the L1 scan decodes column 3 of
every live row, decoding each whole at 0.49 to 0.59 million rows a second), it reads about 1.6 billion live row
texts at 1 billion records in at least 45 to 54 minutes, and a deep account's database in at least 7 to 9 minutes,
before the bounded check runs. Not changed in this commit, per the ruling; with fix 2 in place it could be
removed (the history check refuses every value the type check refuses, as `ProtectedAttributeHoldsValues` instead of
`ProtectedTypeUnsupported`), or bounded by the same setting.

### 2.8 What changes with the per-account option on

Every answer below is on a database guarded per account (`TX2_REMOVAL_PER_ACCOUNT=1`, moved); none of it is reached
with every option off.

| Request | Before (`9aec768ca`) | Now |
| --- | --- | --- |
| an addition of an attribute that holds a string value (live or retracted) | 200, added; the values stay in clear, masked by a removal with no key to delete | 409 `ProtectedAttributeHoldsValues`, nothing added, nothing pending |
| an addition of an attribute that holds a number | 409 `ProtectedTypeUnsupported` | the same (the type check runs first) |
| an addition on a database whose history holds more than `TX2_PROTECTION_CHECK_ROWS` row datoms | 200 | 409 `ProtectionCheckTooLarge`, nothing added |
| a save of an attribute a declaration is checking | (no such state) | 409 `ProtectedAttributePending`, header `Retry-After: 1`; import replays and deliveries naming their own database wait for the database's lock instead, as they waited for an addition before |
| a declaration while an earlier one's attributes are left pending | (no such state) | served; it finishes them (`added` lists the ones it added) |
| how long an addition holds the database's removal lock | its type check of the subjects written since the scan, and one compare-and-set | the same, plus the history check (at most the bound's reading: section 2.4) and a second compare-and-set |

**In the reviewer's files (not changed here).** The sixth review's cases A1, A2 and A2b (`era3/attack6.clj`) store a
value of `:q` and then add `:q`; that addition is now refused (64 such answers per arm), so `:q` is never protected
there. A1's and A2's oracles that expect `:q` protected then report violations (52 per arm, section 4.2); A2b's pass.
They need the reviewer's adaptation: with the addition refused, `:q` is an ordinary attribute and a removal of the
subject does not remove it.
The removal gate's own `policy-sixth` scenario (`era2/gate.clj`, this line's) is adapted: its value stored before the
addition is now of `:qh`, whose addition is checked to be refused and its value to read as stored; `:q` is added with
no value stored before.

## 3. The follow-up: B, and a catalog written by the save itself (B')

Fix 2 is exact and complete at toy and session-seed sizes; at full size an addition is refused cleanly
(`ProtectionCheckTooLarge`) until one of these exists. Neither is built. Both keep a catalog of the attributes a
database has ever stored, so the check becomes one lookup per attribute; they differ in who writes it.

| | B: a background catalog | B': the save writes the catalog |
| --- | --- | --- |
| **What it stores** | one catalog entity per attribute the database ever stored (one datom the first time an attribute appears), and the catalog's basis (the log position it is complete up to) | the same catalog entities; no basis (it is complete at every commit) |
| **Who writes it** | the key-shred worker, already started by every gateway through `serve!`: each pass reads the transactions after the basis from the Datomic log once and records new attributes | every per-account write, in its own transaction: for each attribute of its new rows that the planning database value has no catalog entity for, one upsert of the catalog's unique identity. No extra transaction. Two saves introducing the same attribute resolve to one entity |
| **The check** | one lookup per attribute, plus the log's transactions after the basis (the worker's lag: seconds) | one lookup per attribute (microseconds); no log, no bound |
| **Cost per save** | none on the save path; every transaction read once more by the worker, in the background | one catalog lookup per distinct attribute of the save, on the planning peer: 0.35 to 0.55 microseconds per lookup on the toy (section 2.4): 56 to 88 microseconds for a 160-attribute save; one more datom the first time an attribute appears in the database, nothing after |
| **First run** | one pass over every row of the database, in the background, once per database (the same reading as fix 2's check: section 2.4's time) | the same pass, once per database, as a backfill before the catalog is trusted |
| **Exactness** | complete up to its basis; the check reads the rest of the log | a value of an attribute is stored only in a transaction that created its catalog entity or after it; exact from the backfill on, provided every writer adds the upsert and the database was never written without it (a marker set by the backfill, cleared by a move back to the database-wide rule) |
| **Limited to** | databases guarded per account: with every option off, no catalog datoms and no reading | the same: the upserts ride only in the per-account branch of the writers, so with every option off the stored log is unchanged |
| **Stored functions** | unchanged | unchanged, if the upserts are plain transaction data added on the peer in the per-account branch, reached from `storage.clj` and `subject_save.clj` (early files) through `requiring-resolve` into a late namespace with no generated names in the early files, as fix 1's fence op is. The per-subject writer qualifies a save only when every op is one of its small ops (`subject_save` `small-op`), so a save that introduces an attribute would take the general writer that once, unless `small-op` learns the upsert (a change in an early file, to be made without generated names) |

**On reusing `:triplex.attr/key` for lean rows (the question asked).** It is written today only by the legacy
layout's `storage/upserts`, as the identity `:f/attr` points to. Writing it for lean rows the first time an attribute
appears costs what B' says: one lookup per distinct attribute per save and one datom per new attribute per database,
no extra transaction, no stored function's identity moved (as built above). One caution found by reading: the lean
query path (`lean_query.clj`) treats `:triplex.attr/key` as a virtual identifier it answers from row texts
(`identifiers`, and lines 32, 90, 127, 145), so real `:triplex.attr/key` entities in a lean database could change what
a lean query answers. A new attribute of its own (installed only where the option is on) avoids that, at the cost of
one schema transaction per database.

**For the owner's choice:** B leaves the save path alone and adds a reader whose lag the check covers; B' adds a few
microseconds of lookups to each per-account save and needs no reader, no lag and no bound. Both need the same one-time
pass per existing database, and neither helps the staging route's first declaration over a copy written without a
catalog: that copy is checked by fix 2's pass (section 2.4).

## 4. Gates

Against `9aec768ca` (the race control at `060ad0fdd`), one ordinary heavy token per step, each step after checking
that no merge agent's heavy job was waiting for a slot and no `-card-` step existed (`ps` and the four owner files).
The reviewer's fixed scripts from `380d33c21` (`era3/paired7.sh`, `idents7.sh`, `idents9.sh` and their `_cmp.py`) were
placed in the worktree uncommitted. The `r9one` runs of `f3d229a76` and `9aec768ca` are DX-ERA7's (`gates-2db38e1d5`):
`2db38e1d5..9aec768ca` changes no file under `packages/` or `era3/`. Evidence in the lab's private evidence folder
`DX-ERA10/`. For each gate, its pass mark: an exit status, or printed lines (quoted).

### 4.1 Fix 1, on `d5650bdeb` (2026-12-01, 02:35 to 03:04 EST)

| Gate | Pass mark | Result |
| --- | --- | --- |
| `era10/addition.sh` (the race, 4 settings) | exit status; prints `ERA10_ADD_CMP OK` | exit 0; the one branch 5 violations per setting, the head 0 (section 1.1) |
| `era3/sdkdiff.sh` | exit status (its comparison's status folded in); lines `... EQUAL` | exit 0; all 26 requests, answers and step-outcome lines `EQUAL`; "datomic.api calls that differ in total (one branch, head): {}" for all four |
| `era3/sdk-suite.sh` | printed lines: `vitest exit 0`, `tsc exit 0` | both 0; 509 passed, 53 skipped |
| `era3/paired7.sh` (fixed) | exit status; `PAIRED7_VERDICT OK` | exit 0, `PAIRED7_VERDICT OK` |
| the key gate's paired phase | exit status; `B2_PAIRED_COMPARE ... identical` | exit 0; "removals native log identical \| replies identical \| key store after a shred pass identical", and the same for "none" |
| `era3/idents7.sh` (fixed) | exit status; `IDENTS7_VERDICT OK` | exit 0; "72 before, 72 after; equal 72; differ 0; missing 0; new keys 0" in every setting |
| `era3/idents9.sh` (fixed) | exit status; `IDENTS9_VERDICT OK` | exit 0; "import variables one 81 head 81, common 81 equal 81, moved [], missing [], new []", 0 of 12 settings with a moved identity |
| the load fix's race at `060ad0fdd` | exit status | exit 0 |
| the load fix's other steps | exit status; `LR1R_COMPARE OK` | exit 0, OK |
| `era3/r9one_cmp.py` from `f3d229a76` | exit status; `ERA3_R9ONE_CMP OK file`, `... OK pg` | both exit 0, OK |
| `r9same.py` against `9aec768ca` | exit status; `R9SAME cases N and N: identical` | exit 0; file 6 and 6, PostgreSQL 4 and 4, identical |
| `era2/gate.sh` suites, gate, lines | exit status; each arm `{... :failed 0}`; suites the base's counts | **exit 1**: every arm `:failed 0` (every option off 280, per account 2936, subject 11210, commit 11184, journals, lines 10, replies) except `gate-off` (database-wide, rule off) 3 of 864; the suites `{:test 76, :pass 71174, :fail 0, :error 1}` on the base and every arm. The 3: section 0 item 4, corrected in `37d5fa510` and run again in 4.2 |

### 4.2 Fix 2, on `baac18efe`

2026-12-01, 03:12 to 03:52 EST; the load fix's steps again with the new symbol listed (below).

| Gate | Pass mark | Result |
| --- | --- | --- |
| `era10/declaration.sh` (4 settings) | exit status; prints `ERA10_DECL_CMP OK` | exit 0; the one branch 6 violations per setting (the faults of 2.1), the head 0; every protocol case as 2.5 says |
| `era10/addition.sh` (fix 1 again on this head) | exit status; prints `ERA10_ADD_CMP OK` | exit 0; the one branch 5 violations per setting, the head 0: the first compare-and-set moves the counter, so every raced shape is still refused |
| `era3/sdkdiff.sh` | exit status; lines `... EQUAL` | exit 0; all 26 lines `EQUAL`; "datomic.api calls that differ in total (one branch, head): {}" for all four |
| `era3/sdk-suite.sh` | printed lines: `vitest exit 0`, `tsc exit 0` | both 0; 509 passed, 53 skipped |
| `era3/paired7.sh` (fixed) | exit status; `PAIRED7_VERDICT OK` | exit 0, OK |
| the key gate's paired phase | exit status; `B2_PAIRED_COMPARE ... identical` | exit 0; "native log identical \| replies identical \| key store after a shred pass identical", with removals and with none |
| `era3/idents7.sh` (fixed) | exit status; `IDENTS7_VERDICT OK` | exit 0; "72 before, 72 after; equal 72; differ 0; missing 0; new keys 0" in all 11 settings |
| `era3/idents9.sh` (fixed) | exit status; `IDENTS9_VERDICT OK` | exit 0; "import variables one 81 head 81, common 81 equal 81, moved [], missing [], new []", 0 of 12 settings moved |
| the load fix's race at `060ad0fdd` | exit status | exit 0 |
| the load fix's other steps, on `baac18efe` | exit status; `LR2C_INVENTORY` lines, `LR1R_COMPARE OK` | **exit 1**: "lazy lookups: 189 sites, 105 symbols; review's list 104; new ['triplex.gateway.removal-commit/staged-check!']" (erase/declare!'s call into the late namespace); the plants' baseline fails with it; `LR1R_COMPARE OK` and every identity equal. Listed in `lr1/review1/common.clj` by `6b9a7237b`, as each line that adds a lazily resolved symbol does |
| the load fix's race and other steps again, with the symbol listed | exit status; `LR2C_INVENTORY OK`, `LR2C_PLANT OK`, `LR1R_COMPARE OK` | both exit 0 (on `3a90006b2`, 03:52 to 03:58); "105 symbols; review's list 105; new []" (the static inventory on the host, on `6b9a7237b`, whose list's docstring no longer names symbols: the first wording counted two of its words as entries); every plant caught |
| `era3/r9one_cmp.py` from `f3d229a76` | exit status; `ERA3_R9ONE_CMP OK file`, `... OK pg` | both exit 0, OK |
| `r9same.py` against `9aec768ca` | exit status; `R9SAME cases N and N: identical` | exit 0; file 6 and 6, PostgreSQL 4 and 4, identical |
| `era2/gate.sh` suites, gate, lines | exit status; each arm `{... :failed 0}`; suites the base's counts | exit 0; every option off 280 of 280; database-wide (rule off) 864 of 864 (with `37d5fa510`); per account 2940, subject 11214, commit 11188, all 0 failed; journals, lines 10, replies 0 failed; suites `{:test 76, :pass 71174, :fail 0, :error 1}` on the base and every arm. `policy-sixth`: adding `:qh` over its value 409 `ProtectedAttributeHoldsValues`, the stored policy as it was, on all six of its runs |
| `era2/gate.sh` `a6only` (the sixth review's cases, per account and subject check; option on) | exit status; `ERA3_SUMMARY ... :violations 0` | **exit 1, by design (section 2.8):** 52 violations in each arm, all in A1 (12) and A2 (40), every one in a case whose addition of `:q` over a stored value now answers 409 `ProtectedAttributeHoldsValues` (64 such answers). Its oracles: "no read route answers a value its subject's acknowledged removal removed" (8), "a value of :q saved after the addition is not stored in clear (sealed)" (4), "after the restore route the policy holds every attribute added before the data restore" (20), "an acknowledged removal of a1 leaves none of a1's protected values answered" (20). Every other case and oracle passes; builder checks 193, 0 failed |

## 5. The proposed standing gate

Against the one branch's head `ONE` (here `9aec768ca`), the race control at `PRE` (`060ad0fdd`), the head `H`; each
step with one ordinary heavy token. The reviewer's standing gate as it stands (its fixed scripts from
`origin/exp/DX-ERA7R-transport-check-review` `380d33c21`: `era3/paired7.sh`, `idents7.sh`, `idents9.sh` exit on their
verdicts), `r9one` in its two commands, and:

```
export DOCKER_HOST=unix://<the lab VM socket>
x=lab/experiments/EXP-DX1; heavy="node lab/bin/heavy.mjs --label DX-ERA10-<step> --"
# fix 1: each write shape raced against an addition, on both sources, four settings
$heavy bash $x/era10/addition.sh OUT $ONE $H
# fix 2: declarations and additions over held values, the pending protocol, the bounds, on both sources
$heavy bash $x/era10/declaration.sh OUT $ONE $H
# the removal gate: suites, every arm (the every-option-off arm included), the failure lines
ERA2_GATE_PHASES="suites gate lines" ONE_COMMIT=$ONE $heavy bash $x/era2/gate.sh OUT $ONE
```

**Pass marks, all exit statuses:** `addition.sh` exits 0 and prints `ERA10_ADD_CMP OK`; `declaration.sh` exits 0
and prints `ERA10_DECL_CMP OK` (it fails if the head shows any violation, or if the one branch stops reproducing
either fault); `gate.sh` exits 0, every arm printing `{... :failed 0}` and the suites the base's counts. The sixth
review's cases (`ERA2_GATE_PHASES=a6only`) are not in it until the reviewer adapts the three cases that add an
attribute holding values (section 2.8).
