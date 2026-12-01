# The save line, seventh pass: the sixth review's open findings on the one branch (DX-S7)

Branch `exp/DX-S7-save-line-fixes`, from the one branch `origin/exp/DX-INT1` at `53f131393`. The findings are the
sixth review's (`s5/REVIEW-6.md` on `exp/DX-S5-save-line-review` `28bfa1dea`; copied unchanged onto this branch with
its tests). R6-1 and R6-3 belong to the row-text fix (`exp/DX-RT1-row-text-equals-row`) and are not changed here.

## 0. What changes for a caller of the one branch

**With every option off (every database today):**

| Request | One branch `53f131393` | This branch |
| --- | --- | --- |
| `POST .../transact`, `.../fence` or `.../settings` whose body is a JSON number, string, `true` or `false` | `503 OutcomeUnknown` (nothing was submitted) | `400 InvalidValue` "The request body is not a JSON object" |
| Every other request, every other body (arrays, `null`, objects of any shape, bodies that are not JSON) | — | unchanged (the answer table in 2) |
| The first request to a database this gateway has not opened, while another database's first open waits on the transactor | waits behind that open (the gateway-wide lock) | does not wait for it; its own open still waits for the transactor as before |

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

## 4. R6-6: the identity script sees account-claims (`ee8d08ff7`, lab only)

`s3/idents.clj` now loads `triplex.gateway.account-claims` after `triplex.gateway.main`, as the load hook does at a
served start. The keys it then sees are listed in 5.

## 5. The gates

## 6. The proposed standing gate

## 7. Open, not tested, cleanup
