# The save line, seventh pass: the sixth review's open findings on the one branch (DX-S7)

Branch `exp/DX-S7-save-line-fixes`. It started from the one branch `origin/exp/DX-INT1` at `53f131393` and has since
merged two of its later heads:
- `0a14aa4ca`: the row-text fix, its lab repairs and the `fuzz6` commit (merge `8ef0a07d9`);
- `96ff4eaf9`: the transport check and the fixed `era3/` gate scripts (merge `2bbd081ec`, no conflict);
- `756bea034`: the test repairs, test and lab files only (merge `5db7a0843`, no conflict).

The final gates (5.5) run on the head merged with `96ff4eaf9` and compare against `96ff4eaf9`. After `756bea034`
(its gateway sources equal `96ff4eaf9`'s), what that merge touches is run again against it (5.6): the SDK suite, the
SDK differential and the 13 live files. Sections 5.1 to 5.4
are earlier runs, kept with the base each names.

The findings are the sixth review's: `s5/REVIEW-6.md` on `exp/DX-S5-save-line-review` `28bfa1dea`, copied unchanged
onto this branch with its tests. R6-1 and R6-3 belong to the row-text fix (`exp/DX-RT1-row-text-equals-row`, now on
the one branch) and are not changed here.

**The commits, each on its own, so each can be reviewed or dropped alone:**

| Finding | Commit | What it changes |
| --- | --- | --- |
| R6-2 | `8009ab449` | `account_claims.clj`, `storage.clj` (setting on only) |
| R6-4 | `7bc33ca61` | `main.clj` `write-body`; **superseded at the merge**: the one branch's row-text fix refuses a JSON value that is not an object on every route, and the merge keeps that form and removes `write-body` (2) |
| R6-5 | `d09c6e5b6` | `main.clj` `connection-view` |
| R6-6 | `ee8d08ff7` | `s3/idents.clj` (lab) |

On the merged head, the gateway differs from `756bea034` (and `96ff4eaf9`, whose gateway is the same) by R6-2 and R6-5 only (`account_claims.clj`, `main.clj`
`connection-view`, `storage.clj` `submit!`). The transport check's five lines in `main.clj` merged unchanged; they sit
in the save route, apart from `connection-view` and from the routing R6-2 adds to.

## 0. What changes for a caller of the one branch

**With every option off (every database today), against `756bea034`:**

| Request | One branch `756bea034` | This branch |
| --- | --- | --- |
| Any request, any body | — | the same answer (the answer table in 5.5) |
| The first request to a database this gateway has not opened, while another database's first open waits on the transactor | waits behind that open (the gateway-wide lock) | does not wait for it; its own open still waits for the transactor as before |

**Against `53f131393`** (before the row-text fix), the R6-4 commit alone changed one answer: a transact, fence or
settings body that is a JSON number, string, `true` or `false` was answered `400 InvalidValue` instead of
`503 OutcomeUnknown`. The answer table found 198 changed cases, all of that kind, and 0 others (5.1). On the one branch
the row-text fix now makes that change, and more broadly.

**With the account setting on (no database yet):**

| Request | Before | This branch |
| --- | --- | --- |
| A request naming account A and a request naming none for A's entities, one command, both planned before either commits | both stored: the command committed twice (the review: 60 of 60) | the first to commit is stored, the other `409 CommandConflict` |
| A save naming A whose command ID a request naming none (for entities of no account, or of another account) took after this save was planned | stored (the plain-claim rules of R4-5) | `409 CommandConflict` (the guard sees only the other form, not whose it is; see 1.2) |

## 1. R6-2: one command commits at most once, in every order

### 1.1 The change (`8009ab449`)

**The fault (the review's R6-2).** A command can be stored in two forms under the setting:
- **scoped**, `acct-id/v1/<n>/<A>/<C>`, for a request naming account A;
- **plain**, `C`, for a request naming none.

Each request checked for the other form on the database it was planned on (`stored-ids`, `unnamed-check!`). Two
requests planned before either committed therefore both passed. Their claims have different values, so the claim's
unique attribute never met them.

**The fix: the check moves inside the transaction.** Under the setting, every save carries one more statement: a call
of a stored function, `:triplex.account/claim-guard-v1`, with the other form of each of its command IDs. The function
refuses the save (`TRIPLEX_COMMAND_DUPLICATE`, answered `409 CommandConflict`) when any of those forms exists in the
transaction's own database.

**Which forms the guard is given** (`other-forms`, at the point `route-data` routes the save to the twins):
- a scoped ID gives its plain ID;
- a plain ID, in a request whose business entities are all one account's, gives that account's scoped ID;
- a request naming none whose entities are no one account's is given nothing (the guard is not added).

Only forms **absent when the save was planned** are given. A form present at planning was already judged by the
plan-time rules, and those rules stay:
- a plain claim of no one account's entities, or of one other account, does not refuse a save naming an account
  (R4-5);
- the plan-time checks still refuse the orders the fifth and sixth passes closed.

**Where the guard rides:**
- the general writer's data (`route-data` appends it, also on the replan retry, which calls `route-data` again);
- a per-subject transaction (`storage/submit!` takes it from the data and appends it after the per-subject
  function's call).
- **Group commit:** a save under the setting is not grouped (`:eligible` is false when routed). With group commit on,
  it goes through the group's solo path, which transacts the same data. The lane's ordering key `[:command C]` (the
  caller's ID) still serialises two saves of one command in one gateway.

**With the setting absent, nothing changes.**
- The function is installed only by `turn-on!` and `ensure-setting-schema!`, which write nothing while the setting
  attribute is absent.
- `route-data` runs only for a routed save.
- `submit!`'s per-subject branch builds the same one-statement vector. It is written without a new function literal,
  so no generated name compiled after it is renumbered.
- The function's code is a quoted form in `account_claims.clj` (loaded last, by the load hook), so no stored function
  of the setting-off path moves (the identities in 5).

### 1.2 What a mixed fleet sees during rollout

A client of account A that does not set `claimAccount` sends requests naming no account. Its claim lookups send its
own save's entities (`DatomicClient.ts` 1866-1876 and `claim`), and the gateway takes their one account as the
caller's (`account-for`).

| Case | Answer |
| --- | --- |
| It saves command C alone | stored (plain claim) |
| Its save of C after the account's own client stored C | `409 CommandConflict`, in every order (the five orders in 5) |
| Its lookup of C after the account's client stored C | the scoped claim's transaction: it reads its command as stored |
| **Its lookup of its own C, stored plain under the setting** | **`taken: true`, no transaction**: the SDK throws `DatomicCommandIdTaken` |

**The last row is a new finding (not caused by this pass).** It is the sixth pass's R5-3 rule: a plain claim committed
after the setting whose entities are all A's answers `taken` to a lookup for A. That rule is right for the account's
own client (naming A). But such a client, resolving an unknown outcome of a save that did commit, is told its command
ID was taken by another save.

**Proposed rule:**
- a lookup that names no account (only entities) gets that plain claim;
- a lookup naming the account keeps `taken`.

**Not changed here.** It is a change of the claim route's answers under the setting, for the review to rule on.

A request naming none for entities of **no** account (the system), or of **another** account, that takes command C
after the account's save of C was planned, makes that save `409`. The plan-time rules would have stored it beside
that claim. This is the price of a guard that sees only the other form, not its owner. Only two parties using one
command ID inside one plan-to-commit gap meet it, and the answer is true: the ID was used by another save.

## 2. R6-4: a body that is JSON but not an object (`7bc33ca61`)

**The fault.** R5-5 made a transact body that is not JSON a `400`. A body that is valid JSON but not an object (a
number or a string) still failed inside the route. It was then answered `503 OutcomeUnknown` on transact, fence and
settings, though nothing was submitted.

**The fix.** `main.clj` `write-body`, applied where those three routes parse their body (the transact route, the
`s2-` transact before `write-wire/open`, and the route serving fence and settings). It refuses a JSON number, string,
`true` or `false` with `400 InvalidValue`.
- **Arrays and `null`** are left as they are: they were already `400` on these routes.
- **Every other route** is left as it is.
- **`true` and `false`** are included; the review counted numbers and strings only. They are JSON but not an object,
  and they answered `503` too (the table in 5).

**At the merge of `0a14aa4ca`.** The row-text fix's `request-json` refuses any JSON value that is not an object on
every route. That is a superset of this commit, so the merge keeps the one branch's form and removes `write-body` and
its three call sites. This commit therefore has no effect on the merged head; it stays in the history as the measured
fix on `53f131393`.

## 3. R6-5: the gateway-wide lock around a first connect (`d09c6e5b6`)

**The fault.** `connection-view` held the gateway-wide `connections` lock while `d/connect` waited on the transactor.
After a transactor restart, every first contact with another database on that gateway waited behind the first: a
settings call took 8,305 ms in the review.

**The fix.** The lock now only decides who opens a database.
- **One thread per URI opens it.** It runs `d/connect` and the feed subscription outside the lock, publishes the view,
  and delivers it to the threads waiting on its promise.
- **A failed first open** is thrown to the opening thread, as before. The waiting threads open the database again
  themselves, as they did when each took the lock in turn.
- **What stays the same:**
  - one connect and one subscription per database;
  - one view per database, with one `generation`;
  - nothing else ran at first open under the lock. The scope's installs run on the create route and at a save's
    first use, not in `connection-view`.

**The review's S3 and S4 on a stack, before and after** (2026-12-01 05:37 to 05:45 EST). `s5/q3.ts` through
`s7/stack7.sh`, on `s7/image7.sh` images of `7bc33ca61` (before: R6-2 and R6-4, without R6-5) and of the merged head
`867efc702` (after). Each image was started by ID and removed after. The driver dumps a gateway's threads when a call
has been waiting 2 s.

| Case | Before (`7bc33ca61`) | After (`867efc702`) |
| --- | --- | --- |
| Verdicts (S1, S2, S3 ×2, S4 ×3, U) | all true | all true |
| S3 Y, the first caller to G2 while the transactor is paused | 2,839 and 2,753 ms; 1 dump each | 2,643 and 2,720 ms; 1 dump each |
| Where S3's Y waits | in `d/connect`, inside `connection-view`, **holding the `connections` lock** (`- locked … (a clojure.lang.Atom)`) | in `d/connect`, inside `connection-view`, **holding no lock of the gateway's**: no thread holds or waits on `connections` |
| S4 first call, killed 0, 25, 80 ms in | `503 OutcomeUnknown` in 58, 68, 117 ms; no dump | `503 OutcomeUnknown` in 48, 68 and **10,127** ms; 3 dumps for S4-80 |
| Where S4-80's first call waits | (under 2 s, no dump) | in `d/connect` for its own new database, inside the Datomic peer's session creation (`lockFailover`), while the transactor is dead; three Datomic pool threads wait on the same Datomic lock; no thread is in the gateway's lock |
| S4 again, about 20 s after the restart | 268, 172, 7 ms | 803, 897, 227 ms; no dump |

**Reading the two runs:**
- **The lock is gone from every wait.** In S3 the waiting thread is the database's own first opener, so its time is
  the transactor's pause in both runs. Before, it held the gateway-wide lock while it waited; after, it holds none.
- **No call of S3 or S4 waits behind another database's first open** in the after run.
- **S4-80's 10 s is Datomic's own wait, not this change's.** Each S4 case uses a new database, so the first call is a
  first open. When the kill lands while `d/connect` is still creating its session, the peer waits on the dead
  transactor until it gives up; when it lands after, the call is answered at once. One sample per delay cannot say
  which phase a kill hits. The answer is the same (`503 OutcomeUnknown`), and the call again is ok in both runs.
- **These are single Mac samples.** S3's and S4's times are diagnostic; the in-process case in 5.1 (B opened at
  3,001 ms before, 503 ms after) is the measure of the fix.

## 4. R6-6: the identity script sees account-claims (`ee8d08ff7`, lab only)

`s3/idents.clj` now loads `triplex.gateway.account-claims` after `triplex.gateway.main`, as the load hook does at a
served start. The keys it then sees are listed in 5.

## 5. The gates

Mac, toy sizes, times diagnostic. The base is the one branch `53f131393`.

### 5.1 In process: this pass's gate, the review's tests, the identity keys (2026-12-01 03:45 to 03:54 EST)

These runs use `s7/clj-tree.sh`: the pinned runtime (`tx2-datomic:dx-s4-runtime`, by ID) with each tree's gateway
mounted. The tests are this branch's at `23a39bdd3` on both trees. The head's gateway is `d09c6e5b6`'s (every later
commit is lab only).

**`s7/seventh_gate.clj`, 7 settings each:** `server`, `general`, `alloff` (no `TX2_` variable), and four with the
account setting: `accounts-on`, `accounts-on-general`, `group-accounts`, `group-accounts-general`.

| Tree | Without the setting (3 settings) | With it (4 settings) |
| --- | --- | --- |
| Base | 4 passed, 19 failed in each: the 18 scalar bodies and the slow-connect case | 17 passed, 43 failed in each |
| Head | **23 passed, 0 failed** in each | **60 passed, 0 failed** in each |

**R6-2 on the head, in every one of the 4 settings with the setting:**
- **The five orders.** In all four single orders, the first is stored and the second answers
  `409 CommandConflict`, committed once:
  - named committed, then unnamed;
  - unnamed committed, then named;
  - named planned first, with unnamed inside its gap;
  - unnamed planned first, with named inside its gap.

  In 10 pairs on two threads, exactly one of each pair is stored, and none is committed twice.
- **A system save, then the account's save of the same command ID:** both stored, as before.

**R6-5:** a first open of database B started 0.5 s after A's 3-second connect:

| | Base | Head |
| --- | --- | --- |
| B opened at | 3,001 ms | **503 ms** |
| Eight threads opening one database | 1 connect, 1 subscription, 1 view | the same |
| A failing first open (4 threads) | 1 threw, 3 opened, 2 connects | the same |

**R6-4, the full answer table** (`s7/answers.py`):
- **What was compared:** 2,310 cases on each tree, the same keys: 15 POST routes × 14 bodies, setting off in 7
  settings and on in 4.
- **198 cases changed, all R6-4:** transact, fence and settings × 6 scalar bodies (a number, a negative decimal, a
  string, an empty string, `true`, `false`) × 11 setting runs. Each changed from `503 OutcomeUnknown` to
  `400 InvalidValue`.
- **0 other changes.**

**The review's `s5/attack6_gate.clj` on the head, 6 settings** (`accounts-on`, `-nopred`, `-general`, `-serial`,
`group-accounts`, `group-accounts-general`):
- 35 passed and 4 failed in each. The 4 failures are R6-1's rows-mode case (`r5-2-rows-mode-with-a-text-that-differs`),
  which belongs to the row-text fix.
- R6-2: **0 of 72** committed twice (the review: 60 of 60 on its head). The same test on the base reproduced it: 55 of
  60 committed twice, in 5 settings.

**The review's `s5/rawtext6.clj`** (`alloff`, `server`):
- **Base:** 11 failed in each: R6-1 3, R6-3 2, and the 6 bodies.
- **Head:** 5 failed in each: R6-1 3 and R6-3 2, the row-text fix's. The bodies pass.

**R6-6, the identity script with account-claims loaded (`s3/idents.clj`, settings `general`, `server`,
`accounts-on`):**
- The base (`53f131393`, the same script) shows 77 keys; the head shows 79.
- The two new keys are `account-claims/claim-guard` and `account-claims/claim-guard-code`. No key is gone and none
  differs.
- The account-claims keys it now sees are, on the head, `claim-guard`, `claim-guard-code`, `hash-attr`, `hash2-attr`,
  `setting-attr`, `setting-guard` and `setting-guard-code` (the base has the same five without the claim guard's two).

### 5.2 Every option off, the head against `53f131393` (2026-12-01 03:54 to 04:13 EST)

These are the one branch's commands, run on the pinned runtime `tx2-datomic:1.0.7745-da00` by ID
(`sha256:21a67288…`), each with the trees' sources mounted. The head is `23a39bdd3`, whose gateway equals
`d09c6e5b6`'s.

| Gate | Command | Result |
| --- | --- | --- |
| Stored log and replies | `era3/paired7.sh OUT 53f131393 H H H` | **every datom identical, replies identical**: one branch against itself twice; head arms off, subject and commit; without the decline datoms (0 on each side); the source-less case (both 409 `ErasureReplayDeclined` twice) |
| Native log, replies, key store after a served start | `B2_GATE_PHASES=paired b2-keys/gate.sh OUT 53f131393` | **identical**, with removals and without (647 and 697 datoms, unsealed and sealed; key stores equal after a shred pass) |
| The 72-key identities, 13 settings with import | the merge's `int5/idents.sh` form, on both trees | **72 of 72 equal in every setting, 0 differ, 0 missing, 0 new** |
| Identities after a served start | `era3/idents9.sh OUT 53f131393 H origin/exp/DX-LR1R-answer-path-review` | **81 of 81 equal in all 12 settings, 0 moved, 0 missing, 2 new** (`account-claims/claim-guard`, `claim-guard-code`); installed functions equal |
| The load fix's race step | `B2_GATE_PHASES=lr1 LR1_STEPS=race b2-keys/gate.sh OUT 060ad0fdd` | **exit 0**: the control broken; the head every case the typed 409, `loop` 1,600 of 1,600 |
| The load fix's other steps | `B2_GATE_PHASES=lr1 LR1_STEPS="static inventory served entries hook2 throws idents" b2-keys/gate.sh OUT 53f131393` | **exit 0**: static 186 sites, 104 symbols, the list 104, nothing new; plants caught; served 0 unbound at the first accept, 64 of 64 twice; entries 7 of 7, 104 tracked, 0 unbound; throws 8 JSON, `:leaking []`; idents 81 equal, 2 new |
| `r9one`, case by case against the previous head | `era3/run.sh` with `ERA3_MAIN=r9one`, file and PostgreSQL authorities, on `53f131393` and the head; the merge's `r9one_eq.py` | **equal**: file 6 cases, PostgreSQL 4 cases, 0 violations on each side |

**This pass adds no lazily resolved site.** Its only new `requiring-resolve` symbol would have had to be listed; there
is none, and the static step found nothing new.

### 5.3 The save line's standing gate on the merged head (`09a28a37e`, 2026-12-01 04:27 to 05:30 EST)

Run as the merge runs it: `s6/image.sh`'s image of the head (`sha256:5100b4860ce2…`, by ID, removed after), the
`s6/final.sh` steps, then the s6 modes, each with `s6/expected.sh`. Every step exited 0, and every expected-failures
check passed.

| Step | Tests / passed assertions / failed / errors, per setting |
| --- | --- |
| `review` | the second review's tests in 6 settings (12 tests each, 22 to 68 assertions), the stored-ID gate in 4 (6 / 109): 0 failed |
| `review3` | attack3 in 9 settings: 116 or 118 in 6; 106 passed and 10 failed in the 3 general-writer settings, the listed `r2-2-race-on-each-writer` only; installs 5 / 123 and stored IDs 6 / 109: 0 failed |
| `review4` | attack4 in 5 settings, 5 / 21 / 0 / 1 each: the one listed error |
| `gates` | outcome 5 / 426 in 5 settings, race, bound and attack: 0 failed |
| `older` | owners and creation, 5 / 145 to 262: 0 failed |
| `accounts` | 5 / 8 to 20: 0 failed |
| `fuzz-protected` | 4,500 + 2,700 and 5,598 + 2,700 saves (1,006 shadow saves), 0 differing, 0 unjustified refusals |
| `fuzz-faults-4` | 18,629 + 9,000 saves, 2,113 fault steps, 0 differing, 0 unjustified refusals |
| `sixth`, 6 settings | 8 tests, 112 to 132 assertions, 0 failed |
| `window`, 6 settings | 7 / 107 / 0 / 0 each |
| `attack5`, 5 settings | 7 tests, 38 to 43 assertions, 0 failed |
| `fuzz6`, the merge's form | `accounts-on` 125,528 texts, 1,803 double-escaped copies all `400`, 0 stored; `accounts-on-general-nopred` 122,814 texts, 1,830 copies all `400`, 0 stored; 0 differing, committedTwice 0 |

Every count equals the one branch's own run of these steps (the readiness page's tables) where both exist.

### 5.4 The merged head (`867efc702`) against the one branch's new head `0a14aa4ca`

**The 13 live files** (2026-12-01 05:44 to 06:13 EST).
- **Where they ran:** on no shared slot. Not through `engine.mjs`, and never on the dev slot. Each file had its own
  private container (`tx2-dxs7-live-<pid>-<file>`, `--memory 3g`), started by ID from `s7/image7.sh`'s image of the
  merged head (`sha256:89feed779e9f…`, removed after). Each container held PostgreSQL, a transactor and one gateway
  (`s5/live-run.sh`) and was stopped after its file. One container was up at a time.
- **Memory:** `live-run.sh` sets no class-memory cap (transactor `-Xmx368m`, gateway `-Xmx400m`, metaspace unbounded).
  No stack or test log shows an `OutOfMemoryError`.
- **No overlap with the 05:51 to 06:02 incident:** these runs never touched the dev slot or another holder's stack.
- **The driver:** vitest on the Mac, from the merged head's `packages/datomic`, every option off.

| Run | Gateway | Files passed | Tests |
| --- | --- | --- | --- |
| Plain, every request recorded | the one branch's (`0a14aa4ca`) | 11 of 13 ran and passed; `w0-page` and `route-equivalence` did not load (the worktree had not built `packages/w0` and `packages/testkit`; built at 05:56) | 50 of 50 |
| Plain, every request recorded | the head's | **13 of 13** | 53 of 53 |
| `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` | the head's | **13 of 13** | 53 of 53 |

**The requests, one branch against head** (`compare-masked.py`, test by test as multisets of method, path and body):
- **11 files compared:** every test in both, none only in one, **statuses equal in every test**.
- **Equal under m0** (run-to-run names only) in 24 of the 31 tests.
- **Equal under m1** in 2 tests (`read-pins`, `layout-unsupported`): the only differing digits are `timeoutMs`, the
  remaining time the SDK sends.
- **Equal under m3** in 5 tests (`clock-order`, `commit-fast` ×2, `head-version`, `predecessor`): the only differences
  are tokens of 12 or more letters and digits inside row texts. In `commit-fast`'s, read by hand, they are ULIDs the
  client makes.
- **`da01`:** both recordings sent `b` first and stored `b` first; equal as recorded, no swap needed (statuses 55 × 200
  and 2 × 409 on each side).
- **`w0-page` and `route-equivalence`:** not compared here; all 13 files are recorded again against `96ff4eaf9` in 5.5.

### 5.5 The final gates: the head merged with `96ff4eaf9` (`2bbd081ec`), against `96ff4eaf9`

Every step under one ordinary heavy token, in one sequence (2026-12-01 06:16 EST onward). The gateway under test is
`2bbd081ec`'s; the later commits on this branch change only this page.

**The save line's standing gate (lane S, 06:16 to 07:14 EST).** `s6/image.sh`'s image of `2bbd081ec`
(`sha256:31bba410e10b…`, by ID, removed after), then the same steps as 5.3. Every step exited 0 and every
expected-failures check passed. Every result line's counts equal 5.3's run on `09a28a37e`, step by step:

| Step | Result |
| --- | --- |
| `review` | stored IDs 6 / 109 / 0 / 0 in 4 settings; the second review's tests 0 failed |
| `review3` | attack3, 12 tests in 9 settings: 116 passed in 5, 118 with import; 106 passed and 10 failed in the general-writer settings, the listed `r2-2-race-on-each-writer` only; installs 5 / 123 |
| `review4` | 5 / 21 / 0 / 1 in each of 5 settings: the one listed error (`the-admitted-window-after-an-old-build-opens`) |
| `gates` | outcome 5 / 426 in each setting, 0 failed |
| `older` | 5 / 145 to 262, 0 failed |
| `accounts` | 5 / 8 to 20, 0 failed |
| `fuzz-protected` | 4,500 + 2,700 and 5,598 + 2,700 saves (1,006 shadow saves), 0 differing, 0 unjustified refusals |
| `fuzz-faults-4` | 18,629 + 9,000 saves, 2,113 fault steps, 0 differing, 0 unjustified refusals |
| `sixth`, 6 settings | 8 tests, 112 to 132 assertions, 0 failed |
| `window`, 6 settings | 7 / 107 / 0 / 0 each |
| `attack5`, 5 settings | 7 tests, 38 to 43 assertions, 0 failed |
| `fuzz6`, the merge's form | `accounts-on` 124,026 texts, 1,806 double-escaped copies all `400`, 0 stored; `accounts-on-general-nopred` 125,993 texts, 1,768 copies all `400`, 0 stored; 0 differing, 0 slash violations, committedTwice 0 |

**Every option off, against `96ff4eaf9` (lane B, 07:14 to 07:46 EST).** The one branch's commands (its own `era3/`
scripts, now equal to this branch's), on the pinned runtime `tx2-datomic:1.0.7745-da00` by ID (`sha256:21a67288…`),
each tree's sources mounted.

| Gate | Command | Result |
| --- | --- | --- |
| Stored log and replies | `era3/paired7.sh OUT 96ff4eaf9 H H H` | **`PAIRED7_VERDICT OK`**: every datom identical, replies identical; head arms off, subject and commit; without the decline datoms (0 on each side); the source-less case (both 409 `ErasureReplayDeclined` twice) |
| Native log, replies, key store | `B2_GATE_PHASES=paired b2-keys/gate.sh OUT 96ff4eaf9` | **identical**, with removals and without (647 and 697 datoms, unsealed and sealed; key stores equal after a shred pass) |
| The 72-key identities, 13 settings with import | `int5/idents.sh`'s form on both trees | **72 of 72 equal in all 13 settings, 0 differ, 0 missing, 0 new** |
| Identities after a served start | `era3/idents9.sh OUT 96ff4eaf9 H origin/exp/DX-LR1R-answer-path-review` | **`IDENTS9_VERDICT OK`**: 81 of 81 equal in all 12 settings, 0 moved, 0 missing, 2 new (`account-claims/claim-guard`, `claim-guard-code`); installed functions equal |
| The load fix's race step | `B2_GATE_PHASES=lr1 LR1_STEPS=race b2-keys/gate.sh OUT 060ad0fdd` | **exit 0**: the control broken (planted escapes); the head every case the typed 409, `loop` 1,600 of 1,600 |
| The load fix's other steps | `B2_GATE_PHASES=lr1 LR1_STEPS="static inventory served entries hook2 throws idents" b2-keys/gate.sh OUT 96ff4eaf9` | **exit 0**: 186 sites, 104 symbols, the list 104, nothing new; every plant caught; served 0 unbound at the first accept, 64 of 64 twice; entries 104 tracked, 0 unbound; throws 8 JSON, `:leaking []` |
| `r9one`, case by case against the one branch | `era3/run.sh` with `ERA3_MAIN=r9one` on `96ff4eaf9` and the head, both authorities; `r9one_eq.py` | **equal**: file 6 cases, PostgreSQL 4 cases, 0 violations on each side |
| `r9one`, the control | `f3d229a76` (before the removal line) against the head, `era3/r9one_cmp.py` | **OK**: rows 3 and 4 differ exactly as the removal review states (F3 row 4 refused `ErasureFrontierUnavailable`; PostgreSQL SRC row 3 `409 ErasureFrontierChanged` where the control answers `503`, nothing stored); every other case identical |
| The SDK suite | `era3/sdk-suite.sh` on the head | **79 files passed, 17 skipped; 509 tests passed, 53 skipped, 0 failed**; `tsc` exit 0 |
| The SDK differential | `ONE_GW_REF=96ff4eaf9 era3/sdkdiff.sh OUT 96ff4eaf9 H <96ff4eaf9's SDK>` | **every comparison EQUAL**: on each gateway, plain and save-wire, 152 requests, the one branch's SDK twice (stability) and the head's (differential), requests, answers and step outcomes; what a caller sees (each SDK on its own gateway) equal; `datomic.api` calls per request equal (148 requests each, no total differs) |

**In process, both trees (lane A3, from 07:47 EST).** `s7/clj-tree.sh` on the pinned runtime, the tests of this branch
on both trees.

| Check | `96ff4eaf9` | Head `2bbd081ec` |
| --- | --- | --- |
| `s7/seventh_gate.clj`, 3 settings without the account setting | 22 passed, 1 failed in each: the slow-connect case (R6-5) | **23 passed, 0 failed** in each |
| The same, 4 settings with it | 53 passed, 7 failed in each: R6-2's two orders planned inside each other's gap and the 10 pairs on two threads (6), and the slow-connect case | **60 passed, 0 failed** in each |
| The answer table (`s7/answers.py`), 2,310 cases each | — | **0 changed**: the one branch now answers the R6-4 bodies `400` itself |
| The review's `s5/attack6_gate.clj`, 6 settings | — | **39 passed, 0 failed** in each (R6-1's rows-mode case now passes with the row-text fix); R6-2 **0 of 72** committed twice |
| The review's `s5/rawtext6.clj` (`alloff`, `server`) | — | **21 passed, 0 failed** in each |
| `s3/idents.clj` with account-claims loaded (`general`, `server`, `accounts-on`) | 77 keys | **79 keys**: 77 equal, 0 differ, 0 missing, 2 new (`account-claims/claim-guard`, `claim-guard-code`) in each |

**The 13 live files (lane F, 08:15 EST onward).**
- **Where they ran:** as in 5.4. On no shared slot and never through `engine.mjs`. One private container per file
  (`tx2-dxs7-live-<pid>-<file>`, `--memory 3g`), from `s7/image7.sh`'s image of this branch (`sha256:3421fca73a92…`,
  gateways `one` = `96ff4eaf9` and `head`, removed after). Before each container, the run waited while two live stacks
  were up (`tx2-datomic-dev`, `tx2-datomic-s3` or another `-live-` container). No stack or test log shows an
  `OutOfMemoryError`.
- **The driver:** vitest on the Mac from this branch's `packages/datomic`, every option off, `w0`, `testkit` and
  `qualification` built.

| Run | Gateway | Files | Tests |
| --- | --- | --- | --- |
| Plain, every request recorded | `96ff4eaf9` | **13 of 13** | **53 of 53** |
| Plain, every request recorded | the head's | **13 of 13** | **53 of 53** |
| `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` | the head's | stopped at its first file at 08:49, when the one branch moved to `756bea034`; run in 5.6 | — |

**The requests, `96ff4eaf9` against the head** (`compare-masked.py`, test by test as multisets of method, path and body):
- **26,699 requests on each side**, every test in both, none only in one; **statuses equal in every test**.
- **Journal page requests:** 405 on each side, all `200`, equal under m0; no `413` anywhere.
- **Equal under m0** (names only) in 26 of the 35 test groups.
- **Equal under m1** in 3: `read-pins` and `layout-unsupported` differ only in `timeoutMs`; `route-equivalence` in
  196 of 3,743 requests, in `timeoutMs`, `recordedPosition`, `validAt`, `basisT` and the numbers of the visibility
  rules built from them. Two runs of this branch's own gateway (the head at `867efc702` and at `ab7638867`) differ in
  the same keys (181 requests), so these are run-to-run clock values, not this branch's change.
- **Equal under m3** in 5 (`clock-order`, `commit-fast` ×2, `head-version`, `predecessor`): tokens of 12 or more
  letters and digits inside row texts, the client's IDs.
- **`da01`:** the order flipped (the one branch `a` first, the head `b` first). By the readiness page's rule, with the
  writers' names exchanged the bodies are equal under m0; statuses 55 × 200 and 2 × 409 on each side.

### 5.6 After the merge of `756bea034` (`5db7a0843`), against `756bea034`

`756bea034` changes test and lab files only (`commit-fast`, `history-grouping`, `layout-differential` and
`writer-heap` tests, `feed_test.clj`, the live gate script, the dev slot's caps). Its gateway sources equal
`96ff4eaf9`'s, so 5.5's gateway gates stand. What the merge touches was run again (2026-12-01 08:50 to 09:19 EST). The paired runs and the identities of 5.5 ran
on `96ff4eaf9`, whose gateway sources these are; they were not repeated:

| Gate | Result |
| --- | --- |
| The SDK suite (`era3/sdk-suite.sh`) | **79 files passed, 17 skipped; 509 tests passed, 55 skipped, 0 failed**; `tsc` exit 0 |
| The SDK differential (`ONE_GW_REF=756bea034 era3/sdkdiff.sh OUT 756bea034 H <756bea034's SDK>`) | **every comparison EQUAL**, as in 5.5: 152 requests per run, plain and save-wire, stability and differential, what a caller sees, and `datomic.api` calls per request (148 requests each, no total differs) |
| The 13 live files, `756bea034`'s gateway, plain, recorded | **13 of 13, 53 of 53** |
| The 13 live files, the head's gateway, plain, recorded | **13 of 13, 53 of 53** |
| The 13 live files, the head's gateway, save-wire | **13 of 13, 53 of 53** |

The live files ran as in 5.5 (private containers, no shared slot), on `s7/image7.sh`'s image of `5db7a0843`
(`sha256:02433c45b5bb…`, gateways `one` = `756bea034` and `head`, removed after).

**The requests, `756bea034` against the head:**
- **26,699 requests on each side**, every test in both, none only in one; **statuses equal in every test**.
- **Journal page requests:** 405 on each side, all `200`, equal under m0; no `413` anywhere.
- **`da01`, by the amended rule:** the order did not flip (`a` sent and stored first on both sides). Its 57 requests
  are equal under names-only masking plus the `timeoutMs` number (1 request differs, in `timeoutMs` only); statuses
  55 × 200 and 2 × 409 on each side.
- **Every other test:** equal under m0 in 26 of the other 34 groups. `read-pins` and `layout-unsupported` differ only in
  `timeoutMs`. `route-equivalence` differs in 211 of 3,743 requests, in the clock values listed in 5.5 (`timeoutMs`,
  `recordedPosition`, `validAt`, `basisT` and the visibility rules' numbers), as between two runs of one gateway.
  `clock-order`, `commit-fast` ×2, `head-version` and `predecessor` differ only in the client's IDs inside row texts.
- **Under the strictest reading of the amended rule** (names-only plus `timeoutMs` for every test, not only `da01`),
  `route-equivalence` and the five row-text tests would fail between any two runs, the one branch against itself
  included. They need the masks named here.

## 6. The proposed standing gate

To be run on every later head of this line, with `ONE` the one branch's head and `H` this line's. Every command runs
under one ordinary heavy token. A run passes only when each listed check passes, with exactly the listed failures.

1. **This pass's gate, every setting:** `s7/clj-tree.sh OUT <tree> seventh "server general alloff accounts-on
   accounts-on-general group-accounts group-accounts-general"` on `ONE` and on `H`, then `s7/answers.py`.
   - 0 failures on `H`.
   - The answer table equal, case for case (on `96ff4eaf9`, 0 changes).
2. **The review's tests:**
   - `s7/clj-tree.sh OUT H attack6 "accounts-on accounts-on-nopred accounts-on-general accounts-on-serial
     group-accounts group-accounts-general"`: 0 committed twice, 0 failed;
   - `s5/rawtext6-run.sh OUT H "alloff server"`: 0 failed;
   - `s7/clj-tree.sh OUT <tree> idents "general server accounts-on"` on `ONE` and `H`: no key differs or is missing.
3. **The save line's standing gate** (the merge's lane C):
   - `s6/final.sh` steps `review`, `review3`, `review4`, `gates`, `older`, `accounts`, `fuzz-protected` and
     `fuzz-faults-4`;
   - the `sixth`, `window` and `attack5` modes, then `s6/expected.sh`;
   - `fuzz6` in `accounts-on` and in `accounts-on-general-nopred`, each followed by `s6/expected.sh`, which fails a
     run on any difference, any unjustified refusal or any slash violation.
4. **Every option off, against `ONE`:**
   - `era3/paired7.sh`;
   - `B2_GATE_PHASES=paired b2-keys/gate.sh`;
   - the 13-setting identities (72 keys) and `era3/idents9.sh` (81, the claim guard's 2 new);
   - the load fix's two commands (race control `060ad0fdd`);
   - `r9one` as two commands: the control `r9one_cmp.py` against `f3d229a76`, and `r9one_eq.py` against `ONE`;
   - the SDK suite and `era3/sdkdiff.sh`;
   - the 13 live files on `s7/image7.sh`'s image (`s5/live6.sh` with `LIVE_FILES` naming them, `LIVE_GW` `one` and
     `head`), one private container per file and no shared slot: `ONE`'s gateway and `H`'s plain, every request
     recorded through the review's `rec-proxy.mjs`, and `H`'s with save-wire. Every file passes; the recordings are
     compared test by test with the review's `compare-masked.py`: statuses equal in every test, and every test equal
     under m0, or under m1 or m3 only where the differences are `timeoutMs`, run-to-run clock values (5.5) or
     client-made IDs in row texts. `da01` by the amended rule (08:49): when the order flips, compared with the writers'
     names exchanged, under names-only masking plus the `timeoutMs` number; any other difference in it fails.
5. **R6-5 on a stack:** the review's `s5/q3.ts` (`s5/stack8-run.sh`) through `s7/stack7.sh` on `s7/image7.sh`'s image.
   No call of S3 or S4 may wait in `d/connect` behind another database's first open.

## 7. Open, not tested, cleanup

**Open:**
- **New finding: a client without `claimAccount` is told its own command is taken** (1.2).
  - What happens: under the setting, such a client looks up its own plain-stored command by its entities. The
    gateway answers `taken`, and the SDK throws `DatomicCommandIdTaken`.
  - Proposed rule: a lookup that names no account gets the plain claim of its entities' account; a lookup naming the
    account keeps `taken`.
  - Not changed here.
- **A concurrent save of another party under the same command ID** (1.2). A save naming A is now refused `409` when a
  request naming none takes A's command ID, for entities of no account or of another account, after this save was
  planned. The plan-time rules would have stored it beside that claim.
- **Unchanged from the sixth review:**
  - R5-4's operations rule: an older build's window lasts until this build's next POST;
  - the review's proposal to pre-install refusals under every earlier writer ident;
  - R5-6's refusal of the test override outside `datomic:mem`.

**Not tested:**
- R6-2 against a real older build in its window: in process only, as in the review. An older build runs neither
  check, and its claims carry no guard.
- R6-2 on a PostgreSQL stack: in process only. Two gateways racing one command are not run, and neither is the HA lab
  server.
- Anything at server scale. Times are diagnostic Mac times.
- The paired runs and the identities after the merge of `756bea034`: they ran on `96ff4eaf9` (5.5), whose gateway
  sources `756bea034` keeps.

**Cleanup:** every image this pass built was removed by ID after its run (`tx2-dxs7:*`, `tx2-dxs6:*`), and no container
of this pass is left. The evidence is kept outside the repository as compressed archives with checksums.

## 8. `fuzz6` and the row-text rule (2026-12-01, pushed to `exp/DX-RT1-row-text-equals-row` as `54fda3ac2`)

**What failed.** On the row-text fix's merged head (`38d09fe31`), `fuzz6` exited 1 in both settings within 8 seconds.
Its seed saves were answered `400 TransactionRejected`, "A row text must decode to the row sent beside it".

**The cause: `fuzz6`'s second form wrote another value, not another spelling.** The gateway's decoder reads `\/` as
`/`. It was measured on this branch with `selftest/row-text` (the lab's fixture encoder) and the fixture's own input,
using `row-text/same-row?` and `lean/decode` (the probe is in the private evidence, `DX-S7/escape/probe2.clj`).

- **The fixture already writes `\/`.** It builds the body with clojure.data.json's `write-str`, whose default writes
  every `/` as `\/`. So its texts already carry `\/`, and they are read as their rows.
- **`fuzz6`'s second form doubled the escape.** It replaced every `/` of that text by `\/`, so `\/` became `\\/`. That
  is a backslash, then `/`: a different value. Before the rule, both scopes stored the same wrong text and compared
  equal. The rule now refuses it, rightly.

Every spelling, on the fixture's input (5 rows):

| Spelling of `/` in the body | Read as the row (`same-row?`, `lean/decode`) |
| --- | --- |
| As the fixture writes it (`\/`) | yes, 5 of 5 |
| Every `\/` written as a plain `/` | yes, 5 of 5 |
| Every `/` escaped once (unescape, then escape) | yes, 5 of 5 (equal to the fixture's text) |
| `fuzz6`'s old replacement (`\/` becomes `\\/`) | **no**, 0 of 5: a different value |

**So there is no open item for the gateway's decoder.** The merge's probe applied the same replacement to the fixture's
already escaped text, so it measured the double escape.

**The aged databases.** The old fixture encoder wrote `\/` too: the row-text fix changed only the position row's marker
and payload, not the `write-str` call. So AGE1's loader (which used this fixture) wrote `\/` in every save. The gateway
reads those texts as their rows, and the SDK's reader (`JSON.parse`) reads `\/` as `/` too. No reader meets a double
escape unless a client wrote one, and the rule now refuses it on a new save.

**The change (lab only, `s6/fuzz6.clj` and `s6/expected.sh`).**
- **Three true spellings are stored.** Each save takes one form, chosen by its operation ID:
  - as written (`\/`);
  - every `\/` written as a plain `/`;
  - the field names' colon written as `:`.
- **The old double escape is now a case that must be refused.** For every save that takes the plain-slash form, a
  double-escaped copy is sent first to the same scope, with its own operation ID and no client ordering fields. It
  must be answered `400` and store nothing:
  - no transaction with its operation ID, so no journal record and no claim;
  - no new row with its row IDs on their entities.
- **Changes in the scope's removal directory are counted, not judged.** They appear as `keyDirChanged`. In the
  concurrent phase another save or removal of the same scope can write that directory while the copy is answered.
- **No copy is sent inside the fuzzer's fault steps.** Those steps redefine `d/transact-async` to fail the first
  transaction sent inside them, and a copy sent there could take that fault in the save's place. Such copies are
  counted as `skippedInFaultStep`.
- **No copy is sent from inside another request.** The fuzzer's races send a competing save from inside the first
  save's request (its submit hook), while that request holds the scope's removal-directory lock. In this setting's
  counted form, on an earlier run of this change, 548 copies sent there were answered `503 OutcomeUnknown`, with none
  stored. Before them the gateway logged `OverlappingFileLockException` (the same JVM locking the file again), so the
  lock answered before the text was judged. Such copies are counted as `skippedInsideAnotherRequest`.
- **Then the save itself is sent** in the plain-slash form and must be stored as before.
- **`expected.sh` fails a run** on any `slashViolations` (a copy stored, or answered anything but `400`).

**Runs** (image of this commit's tests, `s6/image.sh`, by ID; times diagnostic):

Image: `s6/image.sh` of `54fda3ac2`, `sha256:6e40a1cbee87…`, run by ID and removed after. 2026-12-01, 03:10 to 03:44 EST.
Every run's expected-failures check passed.

| Form, setting | Serial + concurrent | Differing | Committed twice | Texts (rewritten) | Copies refused `400` / stored / other answer | Not sent: fault step, inside another request |
| --- | --- | --- | --- | --- | --- | --- |
| The merge's (no `S5_` variable), `accounts-on` | 2,000 + 900 | 0 | 0 | 125,884 (82,276) | 1,774 / 0 / 0 | 27, 124 |
| The merge's, `accounts-on-general-nopred` | 2,000 + 900 | 0 | 0 | 123,577 (79,484) | 1,754 / 0 / 0 | 27, 124 |
| Counted (seeds 731 to 733, faults, accounts, transition, older opens, unsealed protection, removals), `accounts-on` | 11,725 + 2,700 | 0 | 0 | 531,677 (358,752) | 8,421 / 0 / 0 | 955, 524 |
| Counted, `accounts-on-general-nopred` | 11,723 + 2,700 | 0 | 0 | 537,451 (363,398) | 8,382 / 0 / 0 | 1,033, 548 |

The sixth pass's last counted run, on the one branch's save line, for comparison: 11,795 + 2,700 and 11,763 + 2,700
saves; 522,985 and 513,756 texts; 0 differing and 0 committed twice. The counts move with the tree (this one carries
the Publish, removal and row-text lines).

**Other save-line files that write a non-SDK spelling into a row text:**

| File | Cases | Effect of the rule |
| --- | --- | --- |
| `s5/attack5_gate.clj` `r4-2-*` | Rows texts, fresh texts, the compact map and the ordered frame, written with `\/` (`write-str`'s default), without it, with the colon as `:`, or compressed (`Z1`) | **Unaffected.** Each spelling is written once, through `write-str` (a true spelling, read as the row). Every case is expected refused, and the account check or the rule refuses it. The merge's run passed |
| `s5/attack6_gate.clj` `r5-2-rows-mode-with-a-text-that-differs` | A text written with and without `\/` whose body differs from its row | **Unaffected.** The text is meant to differ from the row. The test asserts the entity is not made B's; the rule refuses the save |
| `s5/rawtext6.clj` | The review's R6-1 and R6-3 cases, `\/` on in one, off in two | **Unaffected.** Those texts are meant to differ from their rows (expected refused after the fix) |
| `s6/window_gate.clj`, `s6/sixth_gate.clj`, `s6/accounts_gate.clj`, `s5/fuzz.clj` (`fuzz-protected`, `fuzz-faults-*`) | Texts only from the fixture encoder | **Unaffected.** The fixture's `\/` is read as the row |
| `s6/fuzz6.clj` | The three forms above | **Changed** (above) |

