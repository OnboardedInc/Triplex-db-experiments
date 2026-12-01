# The save line's seventh pass: review 1 (DX-S7R), work in progress

**Status: stopped at 10:35 EST on 2026-12-01, when the owner moved the work to Codex agents.** This page holds what
was found and measured before that. Questions 3 to 5 are not finished. A Codex reviewer continues from this page and
the handoff file in the review's private evidence folder (`DX-S7R/HANDOFF.md`).

Under review: `origin/exp/DX-S7-save-line-fixes` at `749785476`. It contains the one branch `origin/exp/DX-INT1` at
`756bea034`. The page under review is `s7/SAVE-LINE-FIXES.md`. The product change against `756bea034`:
- `account_claims.clj` and `storage.clj`: R6-2's claim guard;
- `main.clj` `connection-view`: R6-5.

## Verdict so far: not fit as pinned; fit once R7-1 is fixed and rechecked

**R7-1 blocks the merge.** One command is committed twice when a per-subject save's transaction is replanned. The fix
is about five lines; I applied it to a review copy of the gateway, and it closes every case below.

**The rest of the verdict was not reached.** What remains open:
- the live files;
- the every-option-off gates;
- R6-5 on a stack.

## Findings

### R7-1 (High; blocks the merge): R6-2 is not closed when a per-subject transaction is replanned

**What happens.** A save naming account A and a request naming no account, for A's entities and one command C, are
both planned before either commits. The second commits inside the first's plan-to-commit gap. The first is planned by
a per-subject writer (one owner, several owners or creation).

If, inside the same gap, one of the per-subject writers' mutable scope flags changes, the first save is committed too.
The command is then stored in both forms. Those flags are `feed-irregular`, `irregular`, `position-regular` and
`packed-journals` (`subject_save.clj` line 30).

**Why.**
1. The per-subject function runs before the claim guard in the same transaction. It refuses with
   `TRIPLEX_SUBJECT_REPLAN` when a mutable flag changed (`subject_save.clj` line 119).
2. The gateway then retries from a fresh database through the general writer (`storage.clj` lines 607 to 625).
3. The retry calls `route-data` again on that fresh database. `other-forms` there keeps only forms absent *now*.
4. The competing request's claim is present now, so the retry carries no guard, and the save commits.

**Where:**
- `account_claims.clj` lines 453 to 465 (`route-data`, `other-forms`);
- `storage.clj` line 623 (the retry's `route-data` call).

**How to reproduce.** Run `s7r/attack7.clj`, test `r6-2-a-replanned-save-keeps-its-guard`, through `s7r/clj7r.sh`
mode `attack7`.

In the case, the flag is changed either by the competing request itself or by a third save with no command. Either one
carries a journal row naming a command it does not claim. The gateway stores such a save and marks the feed irregular
(`storage.clj` lines 340 to 367).

**Results on the head (`749785476`):**

| Settings | Writers × orders × flag changes | Committed twice | The control (no flag change) |
| --- | --- | --- | --- |
| `accounts-on`, `accounts-on-serial`, `accounts-on-import`, `group-accounts` | 3 × 2 × 2 = 12 | **12 of 12**, each answered `200` with `subjectReplan: true` | 6 of 6 refused `409 CommandConflict`, committed once |
| `accounts-on-general`, `group-accounts-general` | (general writer, no replan) | 0 | 0 |

**How likely it is.** Each mutable flag changes at most once in a scope's life, so this needs a rare coincidence. But
the page claims "one command commits at most once, in every order", and this is an order where it does not hold.

**The smallest change I would accept: the replan retry keeps the first attempt's claim guard** (`s7r/r7-1-fix.diff`; also in the
evidence folder):

```diff
--- a/packages/datomic/gateway/src/triplex/gateway/account_claims.clj
 (defn route-data
-  "The general writer's prepared data, calling the twin of its function (setting on)."
-  [conn db data]
+  "The general writer's prepared data, calling the twin of its function (setting on). `first-guard`: the claim guard
+  the save's first attempt carried (its replan retry), whose forms are kept."
+  ([conn db data] (route-data conn db data nil))
+  ([conn db data first-guard]
   (let [[[ident p] & more] data
 ...
-        forms (other-forms db p)]
+        forms (if (and (vector? first-guard) (= claim-guard (first first-guard))) (second first-guard) (other-forms db p))]
 ...
-          (conj routed [claim-guard forms])))))
+          (conj routed [claim-guard forms]))))))
--- a/packages/datomic/gateway/src/triplex/gateway/storage.clj
-                               data (if (:triplex/routed (meta input)) ((requiring-resolve 'triplex.gateway.account-claims/route-data) conn db data) data)
+                               data (if (:triplex/routed (meta input)) ((requiring-resolve 'triplex.gateway.account-claims/route-data) conn db data claim-guard-op) data)
```

**Why it is enough.** Claims are never retracted. So the forms absent at the first plan include every form absent at
the retry. Forms present at the first plan were judged by the plan-time rules, as the page says.

**The fix adds no function literal to `storage.clj`.** `claim-guard-op` is already bound in that branch. That still
has to be confirmed by the identity gates.

**The fix on the review copy** (`trees/fix7`): every replan case is refused `409 CommandConflict` and committed once,
in every setting run. That covers 18 of 18 per setting: 6 control, 6 competing request, 6 third save. The only failures
left in `attack7` are the 4 lookup assertions of finding R7-2.

### R7-2 (High under the account setting; on the one branch already, not opened by this pass): a client without `claimAccount` is told its own stored command is taken

This is the page's own section 7 finding, measured on every lookup route (`attack7`,
`a-client-without-an-account-looks-up-its-own-command`). The setup: under the setting, a save naming no account for
account a's entities, stored plain.

**What each route answers to a lookup that sends the save's entities** (the SDK's form without `claimAccount`):

| Route | Answer |
| --- | --- |
| `claim` | `{"txId": null, "taken": true}` |
| `begin` | `claimTaken: true` |
| `command` (`/v2/.../command`) | `txId: null` |

**Without entities**, every route finds it (database-wide lookup). **Naming the account**, `taken` too.

**The same on the base `756bea034`.** `find-claim` is unchanged by this pass. That is to be confirmed by the base run
of `attack7`, which was not run before the stop.

**SDK callers that hit it**, from the source:
1. **`DatomicClient.transactCommand`** (`DatomicClient.ts` lines 1805 to 1900). After `OutcomeUnknown`, a transport
   failure, `OperationDuplicate`, `CommandConflict` or `CasConflict`, it asks `/claim` with the rows' entities (lines
   1866 to 1876). It then throws `DatomicCommandIdTaken` (line 1879) for a save that was stored, for example after a
   lost reply.
2. **`DatomicClient.claim`** (lines 1944 to 1951). Its caller is `DatomicStorageAdapter.claimCommand` (line 1536,
   `[...state.entities]`), which core's `TriplesLive` (line 284) runs for every `transact` with a `commandId` and no
   prefetched claim. When the transaction has read entities before the claim, its own earlier commit of the command
   comes back as `WriteError("Cannot read command claim")` (cause `DatomicCommandIdTaken`). It should come back as
   `CommandAlreadyCommittedError`.

`beginCommand` sends no entities, so the hinted path is not affected.

**The builder's proposed rule is right**, with one precision. A lookup that names no account but sends entities all of
one account a should get a plain claim committed after the setting **only when that claim's owner is a**. It should
keep `taken` for a plain claim of another account. That is R2-4: never another account's receipt.

**It does not widen what a caller can learn.** A lookup naming no account and no entities already gets every plain
claim database-wide. A lookup naming a's entities already gets a's scoped claims.

**The named lookup's `taken` is misleading (Low).** For a plain claim whose entities are all a's, it makes the SDK say
"held by another account's save". The command is a's own, stored once.

**Severity.** It breaks "never refused when it was stored" under the setting, so it must be fixed before the setting
is turned on for any database with clients without `claimAccount`. It is not opened by this pass, so it is not a
condition of this merge.

### Held (from `attack7` on the head, every setting with the account setting)

- **The guard is in the transaction.**
  - Setup: the first request's transaction was held past its answer (`503 OutcomeUnknown`, as when its gateway stops
    after submitting); the other request was then stored; the held transaction was let through.
  - Result: refused `TRIPLEX_COMMAND_DUPLICATE` in every writer and both orders. Committed once.
- **A replay after a lost reply, each form:**
  - the same operation again: `409 OperationDuplicate`;
  - a new operation: `409 CommandConflict`;
  - the other form: `409 CommandConflict`.
  - Committed once.
- **The page's trade-off is exact.**
  - Setup: the system, or another account's client, takes the account's command ID inside its gap.
  - The account's save is refused `409 CommandConflict` and stores nothing under its operation ID.
  - **The system case:** the account's lookups answer no claim and `claimTaken: false`, so the SDK sends the save
    again, and it is stored (`200`).
  - **The other-account case:** the lookups answer `taken`, so the SDK stops with `DatomicCommandIdTaken`, as in the
    order where the other account came first. A save sent anyway would be stored. That gateway-versus-lookup
    difference is older than this pass.
  - **No starvation:** a claim is taken once, so the account's save sent again is stored.
- **Import frames** (`accounts-on-import`, both gap orders): the second is refused 409. The stored frame sent again
  answers `409 OperationDuplicate`, or `409 CommandConflict` under a new operation. Committed once.
- **R6-5 in process** (`first-opens`, head):
  - A failed first open is not cached and not left in the opener table; the next call opens it.
  - A subscription failing after a successful connect is not cached.
  - Another database's first open finished at 338 ms while a failing slow open (2 s, then 2 s more) was waited on by
    four threads; one threw and four opened.
  - `delete-scope!` during a first open leaves no view.

### R6-5: what the builder's thread dumps show (read, not rerun)

The S4-80 first call, the 10,127 ms one, waits inside its own `d/connect`:
- the chain is `create_connection`, then `start_updater`, then Artemis `createSession`, then `lockFailover`;
- it holds the Artemis session factory's monitor;
- three Datomic reconnector threads wait on that monitor;
- no thread holds or waits on the gateway's lock.

The before run's 117 ms call took no dump, so it never entered session creation during the kill.

Reading the code: after the change, a first open of another database runs its own `d/connect` concurrently instead of
waiting for the gateway-wide lock. Inside Datomic it can wait on the same Artemis failover. That is no longer than
before, when it waited for the whole first connect and then made its own.

**Not shown on a stack.** A two-database first open with the transactor paused, before against after, was planned for
`s7r/stack7r-run.sh` and not run.

## Not done before the stop (for the successor)

1. **`attack7` on the base `756bea034`.** Expected: every gap order committed twice (R6-2 open), and the 4 lookup
   failures (R7-2 on the one branch).
2. **The 18 live files**, plain and `save-wire`, on the head image and on `756bea034`'s, and once with the account
   setting on. The tools are `live7r.sh` in the evidence folder, `s7r/stack7r-run.sh` and `s7r/rec7r-proxy.mjs`
   (`TURN_ON=1` turns the setting on in every database a test creates).
3. **Every option off against `756bea034`:**
   - identities: `rt1/idents14.sh` on both trees, then `s3/compare-idents.py`. Expected: the two new keys
     `account-claims/claim-guard` and `claim-guard-code` present in every setting, the account setting off included,
     because the namespace loads at a served start. By reading, nothing calls them with the setting attribute absent:
     `route-data` runs only for a routed save, `ensure-setting-schema!` and `turn-on!` write nothing then, and `guard!`
     needs the setting on;
   - the key gate's paired and lr1 phases, the race step against `060ad0fdd`, `era3/paired7.sh`, `era3/sdkdiff.sh`,
     and `r9one`.
4. **The builder's `s7/seventh_gate.clj` on the fix tree** (`clj7r.sh` mode `seventh`), so that R7-1's fix keeps the
   builder's gate.
5. **R6-2 on two gateways and R6-5 on a stack** (`s7r/stack7r-run.sh` takes `GW_PORTS` for two gateways).

## Tools (in `s7r/`, beside this folder)

- `attack7.clj`: my cases, seven tests.
- `clj7r.sh`: the in-process runner (pinned runtime by ID; containers `tx2-dxs7r-clj-*`).
- `stack7r-run.sh`: a private stack inside an engine image.
- `rec7r-proxy.mjs`: the recording proxy (`TURN_ON=1` turns the account setting on).
