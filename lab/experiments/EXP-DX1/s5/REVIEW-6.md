# S5 sixth review: the save line's answer to the fifth review (S6d and S6e, sixth pass)

Reviewer's branch `exp/DX-S5-save-line-review`. It holds the head under review, `d4b1c19cc` (a fast-forward), plus the
reviewer's tests; nothing under `packages/` differs from `d4b1c19cc`. The gateway code is `ebe28aff2`; the two commits
after it change only `lab/` (checked: `git diff --stat ebe28aff2 d4b1c19cc` lists no path outside `lab/`). Base: the
one branch `origin/exp/DX-INT1` at `65a851d1b`. Started 2026-11-30 12:34 EST, written 14:50 EST. Mac figures are
toy-size and diagnostic; the load average was 16 to 43 during the runs. At most two heavy jobs of this review ran at a
time. [Fifth review](REVIEW-5.md) · [The fixes](../s6/SAVE-LINE-FIXES.md) (section 15)

**How it ran.**
- **One image, reused:** `tx2-dxs5r3:310a72aa0fa1` (`sha256:ec33a0e61ff1…`, source `310a72aa0`), built by `s5/image3.sh`
  from this branch's committed head. It holds the head's gateway (`d4b1c19cc`'s); the gateways of the one branch
  `65a851d1b`, of the trial merge `c35b10b8b`, of `a6d02225c` and of `23b7df344`; the test files; the bundled drivers.
  Runs start it by image ID with nothing mounted but an output directory. A first image (`fc2172251764`) served the
  development runs only and was removed.
- **The trial merge** `c35b10b8b` is `d4b1c19cc` merged onto `65a851d1b` (local branch `local/dx-s5-merge6`, never
  pushed). Under `packages/` it merges without a conflict: seven gateway files change (`account_claims.clj`,
  `storage.clj`, `main.clj`, `subject_save.clj`, `subject_owners.clj`, `subject_create.clj`, `group_prepare.clj`), and no
  SDK or test file (`git diff 65a851d1b c35b10b8b -- packages/datomic/src packages/core packages/datomic/test` is
  empty). Six lab files conflict and were taken from `d4b1c19cc`.
- **The one branch's own gates** ran from the trial merge's tree: the key gate's paired and suites phases
  (`b2-keys/gate.sh` against `65a851d1b`), and the SDK suite (vitest in `packages/datomic`).
- `s5/review6-runs.sh` lists every counted run. Evidence: `DX-S5-review/r6-archives`, with `SHA256SUMS`.

## Page 1

**The owner's rule of 2026-11-30 13:27 EST applies:** a line merges as soon as its state with every option off equals
the one branch's; faults that appear only with an option on are fixed afterwards on the one branch. So question 1
decides the merge (sent to the coordinator first, at 13:45), and each later finding says whether it must be fixed
before the setting is ever turned on.

**Fit to merge into the one branch with the setting OFF? Yes.** With the setting absent, against `65a851d1b`:
- **Stored log, replies and key store: identical.** The one branch's paired gate (`b2-keys/gate.sh`, paired phase):
  native log, every reply, and the key store after a shred pass are identical, with removals and without, unsealed and
  sealed (651, 696, 647 and 697 datoms).
- **Stored-function identities: equal.** The trial merge has the one branch's 70 keys in 6 settings: none new, none
  moved, none missing. The head alone has 66, all equal to the one branch's; the other 4 belong to the one branch's
  `index-hints` (section 2).
- **The gateway's Clojure suites:** 92 tests, 236,380 assertions, 1 error (the known `feed-test http-route`), the same
  as `65a851d1b`; `sweep-shapes-test` 1 test, 89 assertions, 0 failures on both.
- **The SDK suite:** 489 passed, 53 skipped, 0 failed. The SDK files are byte-identical to the one branch's, so every
  request and body is the one branch's.
- **Changes a caller can see with the setting absent:** a body that is not JSON is answered `400` (was `503`); a
  request that names an account and asserts another account in `:subject/account` is refused `400`; `/health` reports
  the test override when it is set. None reaches a client of the SDK with every option off.

**Four breaks. None blocks this merge: two are the one branch's own with every option off (equal on both sides), one
needs the setting, one is Low.**

1. **R6-1 (High; setting on and off; on the one branch today, every option off).** In rows mode, the SDK's default
   wire, the gateway checks the decoded `rows` and stores `rowTexts` as sent. Nothing compares the two. A client
   that writes its own texts can store a value other than the one checked:
   - R5-2 is still open: a request naming A gives a new entity B's account, and B then writes it (20 of 20 on the
     head, 5 settings, setting on and off; also on the one branch and the trial merge).
   - A sealed protected value is stored in plain. Every read of that subject then fails `503
     ErasureFrontierUnavailable`. A removal on request answers `200`, and the plain value stays in the store.
2. **R6-2 (Medium; setting on; exactness): one command still commits twice, a third way.** A request that names the
   account and a request that names none, sent for the same command at about the same time, both commit: one scoped
   claim and one plain claim.
   - Both checks (`stored-ids` and `unnamed-check!`) read the database the request was planned on.
   - Nothing in the transaction compares the two forms.
   - Results: 2 of 2 deterministic orders and 10 of 10 pairs on two threads, in each of 5 settings, group commit
     included.
3. **R6-3 (Medium; on the one branch today, every option off): the reach route follows a reference the row does not
   hold.** A row text's reference region (its prefix) is never compared with the row's value.
   - A reference row whose value is A's subject, with B's subject in its reference region: stored. A read shows A's
     subject; a reach from the row returns B's (12 of 12: rows mode and fresh texts × three trees × every option off
     and the card).
   - A region of another length: the save is refused (12 of 12), but with every option off the answer is
     `503 OutcomeUnknown`.
4. **R6-4 (Low): R5-5 is only half closed.** A body that is JSON but not a map (a number, a string) is still answered
   `503 OutcomeUnknown` on transact, fence and settings, though nothing was submitted (60 of 60 on the head; 6 of 6
   on `65a851d1b`, where bodies that are not JSON at all are `503` too).

**Closed by my own tests:**
- **R5-1:** a later build keeps the per-subject writer; so does a database turned on before the bar.
- **R5-3, the fifth review's order:** in process 4 of 4; on PostgreSQL with the real `a6d02225c`, `409`, committed
  once.
- **R5-4:** every one of 11 POST kinds closes an older build's window; GETs do not.
- **R5-5, for bodies that are not JSON:** answered `400`.
- **R5-7:** a POST read or a save puts the bar back.
- **R5-2 in the text modes:** 130 of 130 refused in fresh texts, the compact map, the ordered frame and consistent rows
  mode, Z1 included; 20 of 20 in import and settlement frames.

**R5-6 is acceptable.** R5-8 stands as information.

**The two changed checks (15.7).**
- **The settings call.** It has no retry loop and no lock of its own. Thread dumps on the stack show where the slow
  calls wait:
  - in `d/connect`, under the gateway-wide lock in `main.clj` `connection-view`;
  - in `turn-on!`'s unbounded `@(d/transact …)`.
  Both are waits on the transactor, which is slow after a restart or under load. One call took 8,305 ms, and all three
  dumps of it (at 2, 4 and 6 s) were in `d/connect`. The retry is safe: two callers, a gateway killed with the call in flight and restarted, then the
  retry gave one t for everyone and one setting datom, twice.
- **The classifier change is right.** 6 of 6 forced unknown outcomes were classified unknown:
  - 3 were stored and 3 were not;
  - the old classifier called all 6 failed;
  - in the two SDK end-to-end runs (plain and `save-wire`), 24 unknown answers (15 stored) were classified unknown,
    with 0 violations.

**One recommendation.**
- **Merge `d4b1c19cc` with the setting off now.**
- **R6-1 and R6-3 are the one branch's own, with every option off.** They are a raw-text problem in `storage/tx-data`,
  not in the save line, and need an owner now.
- **Before the setting goes on anywhere:**
  - fix R6-1 (one check: a new row's text must decode to the row the gateway checked, prefix included, which also
    closes R6-3);
  - fix R6-2 (the two claim forms must meet inside the transaction);
  - adopt the window's closure (section 3, R5-4) or keep the operations rule.

**How sure: sure.**
- Every break is a deterministic test that fails in every setting and tree it applies to.
- R6-2's concurrent form failed 50 of 50.
- The settings and unknown-outcome questions were run on PostgreSQL with real kills, pauses and thread dumps.

## For the fix branch: R6-1, R6-3 and R6-4 on the one branch, every option off

These three are faults of merged code on `65a851d1b` with every option off. They are the same on the trial merge and
the head. The tests are on this branch: `s5/rawtext6.clj` (all three, on any tree) and `s5/attack6_gate.clj` (R6-1's
account case and R6-4 across the five setting-on settings; it needs the save line's code, so it runs on the head or
the merged one branch, not on `65a851d1b`).

**How to run them on a tree** (no image build: the pinned lab runtime with the tree's gateway sources mounted
read-only):

    DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label <name> -- \
      bash lab/experiments/EXP-DX1/s5/rawtext6-run.sh <new dir under /Users> <checkout of the tree> "alloff server"

`alloff` passes no `TX2_` variable (every option off); `server` is the card. `S5_ONLY=rows|ref|bodies` narrows it.
The review's counted runs used `s5/clj-run3.sh <dir> rawtext6 "alloff server"` with `S5_BUILD=int1|merged6|head` on
the review image.

**Expected on `65a851d1b` today** (per run of both settings):
- rows: 2 of 2 value cases read back the text's value;
- rows: 2 of 2 account cases make the entity B's;
- rows: 2 of 2 sealed cases keep a plain copy after removal;
- ref: 4 of 4 same-length regions followed by reach;
- ref: 4 of 4 longer regions refused (2 as `503 OutcomeUnknown` with every option off, 2 as `400` on the card);
- bodies: 12 of 12 number and string bodies `503` on transact, fence and settings (and 6 of 6 bodies that are not
  JSON `503`, which the save line fixes).

Across the review: R6-1 20 of 20 (attack6 on the head) and 6 of 6 (three trees × two settings); R6-3 12 of 12 and
12 of 12; R6-4 60 of 60 (attack6 on the head).

| | R6-1 | R6-3 | R6-4 |
| --- | --- | --- | --- |
| Route | `POST /v1/db/<db>/transact` (every writer: per-subject and general) | the same save; then `POST /v2/db/<db>/reach` reads it | `POST /v1/db/<db>/transact`, `fence`, `settings` |
| Mode | **Rows mode** (`rows` + `newIds` + `rowTexts`): the SDK's default wire. The text modes (`rowMode: "texts"` with `freshTexts`, the compact map, the ordered frame) decode the stored text itself (`input-rows`), so their body is checked; R6-1 does not apply to them | **Every mode.** The prefix's reference region and the 32 valid-time characters are never compared with the body, in rows mode or the text modes | — |
| Lines | `storage.clj` 37-63 (`input-rows`: rows mode decodes `rows` only); 358-361 (the stored text checked only for its ID prefix); every check before it (privacy and sealing, `frame-check!`, `check-row-accounts!`) reads the decoded rows | `reach.clj` 168-185 (`on-row`: the region read raw); `storage.clj` 364 (`offset` computed from the row's `value_string` length) | `main.clj` 207-216 (`request-json` passes a JSON value that is not a map on; `write-status` then answers 503) |
| Fix I would accept | In `tx-data`, decode each new row's text (`lean/decode`, as the text modes do) and refuse `400` unless it equals the checked row, prefix region included. That means: the same `id`; every column equal after the gateway's own decoding (retraction columns compared as null, since a born-retired row's text carries them null; `recorded_at` as a double); for a reference row the region equal to `value_string`, for any other row the region empty; the valid-time characters equal to `valid_from` and `valid_to` | The same check closes it (rows mode through the comparison, the text modes through the prefix-region part, which must run in every mode) | `request-json`: a body that is not a JSON object is `codec/invalid` (`400`) |
| What its test must show | `rows` in `s5/rawtext6.clj`: every case refused `400` and nothing stored (no row datom, no claim); the controls (row and text agree) stored as today, sealed with 0 plain datoms | `ref`: both regions refused `400` in rows and fresh-texts mode, nothing stored, and a reach from a well-formed reference row unchanged | `bodies`: 400 for all 9 bodies on all 3 routes |
| Must not change | The SDK's own saves: they never differ (below), so the SDK suite (489/53/0), the SDK stack (plain and `save-wire`) and the one branch's paired gate (native log, replies, key store) must stay identical to `65a851d1b`. Stored-function identities: the check runs in the peer, not in a stored function, so `s3/idents.clj` must stay 70 = 70 | as R6-1 | the replies of every route to a JSON object |

**Is anything already stored affected? A database written only through the SDK cannot hold a disagreeing text, by
construction** (not by observation of stored databases).
- In `DatomicClient.transact` (`packages/datomic/src/DatomicClient.ts` 1529-1573) the request's `rows` are
  `inputRows.map(encodeRow)`, and each new row's text is `encodeRowText` of the same `inputRows` object, with its
  retraction columns set to null.
- The prefix region (reference and valid times) is written by the same `encode` from that row.
- `encodeRowTextFast` is pinned to the tagged codec by `rowText.test.ts` (10,000 random rows).
- Texts written any other way could disagree: lab drivers and fuzzers, import or replay tooling, the HA lab, or any
  client with direct gateway access. The gateway's own rewrite of a sealed row's text (`privacy/encode`) starts from the
  checked row.

**A cheap read-only audit exists** (described here; I did not write or run it).
- **What it is:** one peer pass over the current `:triplex.entity/row` datoms (`d/datoms db :aevt :triplex.entity/row`,
  no writes).
- **What it checks for each text, decoded as the gateway decodes it:**
  1. the prefix ID equals the body's `id`;
  2. the body's `entity_id` equals the `:triplex.entity/id` of the datom's entity;
  3. for a reference row the region equals `value_string`, otherwise the region is empty;
  4. the valid-time characters equal `valid_from` and `valid_to`;
  5. an attribute under a sealed protection declaration holds an envelope, never a plain value;
  6. a `:subject/account` value agrees with the account its entity's ID names, when it names one.
- **What it cannot do:** recover what a request's rows said. It re-applies every rule the gateway would apply to a
  text-mode save, which is what R6-1 bypasses.
- **Cost:** seconds at toy size. At the target scale it is one scan, and it can be limited to reference rows,
  protected attributes and `:subject/account` by the attribute column (`lean/decode-live`).

## 1. Findings

Line numbers are the head's (`d4b1c19cc`). Blocks this merge: none (R6-1, R6-3 and R6-4 are equal on the one branch;
R6-2 needs the setting). Must be fixed before the setting is ever turned on: R6-1 (R4-2 stays open without it), R6-2,
and R6-6 (so the gate sees what the setting installs). R6-3 and R6-4 do not depend on the setting but belong with
R6-1's fix; R6-5 is not a condition.

| ID | Severity | Finding | Where | Reproduction | Numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- | --- | --- |
| R6-1 | **High** (setting on and off; the one branch today, every option off) | In rows mode (`rows`, `newIds`, `rowTexts`: the SDK's default wire) every check runs on the decoded `rows`: privacy and sealing, the frame checks, `check-row-accounts!`. What is stored is `rowTexts[id]`, checked only for its ID prefix. So R5-2 stays open in rows mode, and a sealed protected value can be stored unsealed. The texts modes decode the stored text itself, so they are not affected | `storage.clj` 37-63 (`input-rows`, rows mode), 358-361 (the prefix check), 267-276 (`tx-data`) | `s5/rawtext6.clj` `rows-mode-the-text-says-something-else`; `s5/attack6_gate.clj` `r5-2-rows-mode-with-a-text-that-differs`. A save whose row is `:a/f0 "harmless"` and whose text, with the same prefix, is `:subject/account "B"` or `:p/secret "plain…"` | Account: head 20 of 20 (5 settings × setting on/off × slash escaped or not), and 6 of 6 across the one branch, the trial merge and the head (every option off and the card). Sealed value: stored in plain (1 datom), reads of the subject `503 ErasureFrontierUnavailable`, removal `200`, plain value still stored after it, 6 of 6. Control (row and text agree): 0 plain datoms before and after | In rows mode, decode each new row's text (`lean/decode`, as the texts modes already do) and refuse the request `400` unless it equals the decoded row in every column and its prefix region equals the row (reference and valid times; see R6-3). The SDK builds both from one row, so its requests pass unchanged |
| R6-2 | **Medium** (setting on; exactness) | A third order of one command committing twice. A request naming account A and a request naming none, for A's entities, under one command C. `stored-ids` looks for the plain claim and `unnamed-check!` for the scoped one, each on the database its request was planned on. When the two plans overlap, both pass, and the two claims have different values, so the unique attribute never meets them. Who sends the unnamed one: a client of the account without `claimAccount` (a mixed fleet during rollout), the system, or an older build's planner | `account_claims.clj` 534-568 (`stored-ids`), 570-580 (`unnamed-check!`); `storage.clj` 677-684 | `r5-3-the-two-forms-at-once`: the second request runs to its end inside the first's plan-to-submit gap (`at-submit`), both orders; then 10 pairs started at once on two threads | 2 of 2 orders and 10 of 10 pairs committed twice in each of 5 settings (`accounts-on`, `-nopred`, `-general`, `-serial`, `group-accounts`): 60 of 60 | Make the two forms meet inside the transaction. Under the setting, every save carries a guard (a transaction function like `setting-guard`, so the setting-off identities do not move) that refuses `409 CommandConflict` when the other stored form of any of its command IDs exists in the transaction's database |
| R6-3 | **Medium** (the one branch today, every option off; setting-independent) | A row text's prefix carries a reference region (and the valid-time bits) that the reach route reads raw (`reach.clj` 168-185). Nothing compares the region with the decoded `value_string`, in any mode. A reach then returns an entity the row does not reference, another account's included. A region of another length shifts the offset the commit function writes the position at; the save is refused, but answered `503 OutcomeUnknown` on the general writer | `reach.clj` 168-185; `storage.clj` 364 (`offset`) | `rawtext6.clj` `the-reference-region`: E's `:e/subject` is A's subject `acct/a6/subject/y`, and its text's region names `acct/b6/subject/x` (same length) | Same length: stored, the read shows `acct/a6/subject/y`, and the reach from E returns `acct/b6/subject/x` and not Y: 12 of 12 (rows and fresh texts × 3 trees × 2 settings). Longer region: not stored, answered `503 OutcomeUnknown` with every option off and `400` on the card, 12 of 12 | The same check as R6-1, in every mode: for a reference row, the region must equal `value_string`; for any other row it must be empty; the 32 valid-time characters must equal the row's `valid_from` and `valid_to` |
| R6-4 | Low | R5-5 is half closed. A body that is not JSON is now `400`. A body that is JSON but not a map (a number, a string) still reaches `write-status` as an exception and is answered `503 OutcomeUnknown` on transact, fence and settings. Nothing was submitted | `main.clj` 207-216 (`request-json`: a JSON value that is not a map is passed on) | `r5-5-bodies-that-are-not-a-json-map` (8 bodies × 6 routes) | 60 of 60 (3 routes × 2 bodies × setting on and off × 5 settings); arrays, `null` and wrong-shape maps get `400`, as do all other routes | In `request-json`, refuse a write route's body that is not a JSON object with `codec/invalid` (`400`) |
| R6-5 | Low (the one branch; seen through the settings call) | `connection-view` holds the gateway-wide `connections` lock while `d/connect` waits on the transactor. The first request to a database this gateway has not opened can wait seconds after a transactor restart, and every other first contact on that gateway waits behind it | `main.clj` 29-35 (`connection-view`) | Thread dumps in `s5/q3.ts` S3 and S4 (`stack-q3/work/gw-1808{1,2}.log`) | S4 (delay 80): a settings call took 8,305 ms, its 3 dumps (at 2, 4 and 6 s) all in `d/connect` under the lock; S3: G2's call waited in `d/connect` while the transactor was paused | Connect outside the global lock (a per-URI promise in the atom). Not a merge condition |
| R6-6 | Info | The identity gate (`s3/idents.clj`) never sees `account_claims.clj`: that namespace is loaded through `requiring-resolve`, after the gate takes its list, so the setting guard's code and the refusal body are in no identity set. With the setting absent nothing of it is written (the paired gate's native log is identical) | `s3/idents.clj`; `account_claims.clj` 1-40 | `idents-*/` (0 keys from `account-claims` in any tree) | — | `(require 'triplex.gateway.account-claims)` in the identity script, before the setting goes on |

## 2. Question 1: fit to merge with the setting off

**Yes.** Against `65a851d1b`, with the setting absent:

| Check | How | Result |
| --- | --- | --- |
| Native log, replies, key store | `b2-keys/gate.sh` paired phase, the trial merge's tree against `65a851d1b`: one fixed workload, removals and none, unsealed and sealed | identical, all four (log SHA-256, every reply, key files after one shred pass) |
| Clojure suites | the same gate's suites phase | 92 tests, 236,380 assertions, 1 error (`feed-test http-route`, the known one); `sweep-shapes-test` 1/89/0/0; equal to the base |
| Stored-function identities | `s3/idents.clj` on the head, `23b7df344`, `65a851d1b` and the trial merge, 6 settings each (`s5/idents6.py`) | trial merge = one branch, 70 = 70 in every setting: 0 new, 0 moved, 0 missing |
| SDK | `git diff` of `packages/datomic/src`, `packages/core`, `packages/datomic/test` against `65a851d1b` | empty: requests and bodies are the one branch's, request for request |

**The builder's "0 of 66 shared identities differ and 58 equal to its base", explained** (the same in all 6 settings):
- The head has 66 keys and the one branch 70. All 66 shared keys are equal.
- The one branch's other 4 are `triplex.gateway.index-hints/{general-code, general-ident, subject-code, subject-ident}`
  (`:triplex.write/prefetch-a79eb8d9…`, `:triplex.subject/hints-8189ce7f…`). That namespace is another line's, merged
  into the one branch; the save line does not have it, and the trial merge keeps it unchanged.
- Against `23b7df344` the head's 58 shared keys are equal. Its other 8 are the several-owners and creation writers
  (`subject-owners/{code, ident, owners-update, source-hash}`, `subject-create/{code, create-update, ident,
  source-hash}`, values per setting). The one branch has the same 8, equal.
- No key is new, moved or missing in the merge. One caution: none of these lists includes `account_claims.clj` (R6-6).

**What does change with the setting absent** (by reading and by the tests above; none of it reaches an SDK client
with every option off, because the SDK sends `account` only with `claimAccount` set):
1. A body that is not JSON: `400 InvalidValue` instead of `503 OutcomeUnknown` (R5-5's fix).
2. A request that names an account and asserts another account in `:subject/account`: `400`
   (`check-row-accounts!`, setting on and off). The one branch has no such check.
3. `/health` adds `accountIdsNopredForTests` only when `TX2_ACCOUNT_IDS_NOPRED_FOR_TESTS=1`.
4. Every POST runs `close-window!`: with the setting absent, one read of the setting datom, nothing written.
5. `installing` now returns the connection's current database, not the one the installs returned. `create-scope!`
   reads only fixed scope flags from it, so the reply is the same (the paired gate's replies are identical).
6. `general-hash` returns the recorded hash unchanged while the second attribute is absent.

## 3. Question 2: R5-1 to R5-8

| ID | Status | My test and numbers |
| --- | --- | --- |
| R5-1 (the bar froze the general writer's hash) | **Closed** | `a-later-build-with-another-general-writer`: one-owner before and after the later build's open, setting on and off, 4 settings (8 of 8). `a-database-turned-on-before-the-bar`: this build's save takes the one-owner writer, 4 of 4. Flip-flop: two builds of this pass with different general writers make each other's next saves take the general writer until their own next open. The setting absent does the same through `install-base!`, so this is not a new behaviour |
| R5-2 (R4-2 through the compact row modes) | **Closed in the texts modes, open in rows mode (R6-1)** | attack5 `r4-2-*`: 130 of 130 refused `400` (fresh texts, the compact map, the ordered frame, each with an escaped slash, no escape, `\u003a` and Z1; plus consistent rows mode), and 20 of 20 in import and settlement frames. Rows mode with a text that differs from its row: 20 of 20 stored with B's account |
| R5-3 (one command twice) | **The fifth review's order is closed; a third order is open (R6-2)** | attack5 `a-command-saved-in-the-window-and-again`: `409 CommandConflict`, committed once, 4 of 4. Stack (`window5.ts` P3, real `a6d02225c`): stored in the window, this build's resend refused (`DatomicCommandIdTaken`), committed once. The builder's second order (an unnamed request sent after the scoped claim committed) I did not run on its own; by reading, `unnamed-check!` refuses it. The third order: the two requests at once (R6-2), 60 of 60 |
| R5-4 (what closes the window) | **Closed for this build's requests; the window itself remains until this build's next POST** | `r5-4-what-closes-the-window`: 11 POST kinds (claim lookup, read, reach, snapshot, fence, protection, removal, settings, a transact body that is not JSON, a refused save, a save) each close it; the GET `write-options` and GET operation lookup do not; 5 settings. Stack: the serial `a6d02225c` stored 10 of 10 after its open, then 0 of 10 after this build's lookup, read, fence and settings, after a body that is not JSON, after a refused save and after a save. My "alone for 30 s" step stored 0 of 35, because the driver's own claim lookup (a POST) closed the window first. Ruling below |
| R5-5 (`503` for a body that is not JSON) | **Half closed (R6-4)** | bodies that are not JSON (not JSON, empty, truncated): `400` on all 6 routes, 180 of 180; JSON numbers and strings: `503 OutcomeUnknown` on transact, fence and settings, 60 of 60 |
| R5-6 (the test override) | **Acceptable** | `r5-6-health`: `/health` reports `accountIdsNopredForTests: true` with the override and nothing without it (2 of 2; the case as fixed at `e02cfe1b3`, run with that committed file mounted, because the image's copy errored before the field was built). The warning `-main` logs: by reading. Ruling below |
| R5-7 (the bar retracted) | **Closed** | `r5-7-the-bar-comes-back`: after a retraction, the bar is back after a POST read and after a save; a GET leaves it off; 5 settings. attack5's bar test: back after a save and after an open, 5 of 5 |
| R5-8 (re-asserting the same hash is refused) | **Stands, as information** | attack5: the same hash again is refused, 5 of 5. No path of this pass writes the old attribute under the setting (`rewrite-install` sends it to `:triplex.scope/commit-fn-hash-ids1`) |

**R5-3, the third order (R6-2).** The fuzzer the builder ran sends requests one at a time, so it cannot find an order
that needs two requests in flight. A real older build in its window is a third case of the same kind: it runs neither
check, so if it saves C after A's scoped commit, C is stored twice. That case needs the window (R5-4).

**R5-4: is a window that lasts until this build's next POST acceptable for turning the setting on? Not without the
operations rule.**
- **What happens in the window.** An older build's saves are those of a build that does not know the setting. Its
  claims are plain, so R6-2's twin case applies. Its account checks are missing: it runs neither R4-2's nor
  `stored-ids`.
- **How long it lasts.** The window's length depends on traffic. One database holds every account, so in production
  it is likely milliseconds. In a quiet period, a test system or a restore drill it has no bound.
- **What closes it without an operations rule:** pre-install the refusal under every writer ident any earlier build
  installs, at the transition and at every open of this build.
  - Every earlier build decides whether to install a writer only by its ident's presence. `commit/install!` checks
    `(not (d/entid db ident))`. `subject-save`, `subject-owners` and `subject-create` check `installed` (a `:db/fn`
    datom on the ident). `general-prefetch` and `subject-hints` check `installed?` (the ident). `owner-layout`
    installs only missing definitions. This holds for `23b7df344` and for `a6d02225c`.
  - So with a refusal already under the ident, an older build's open writes nothing.
  - The general writer is already covered: the bar refuses the one write (`install-base!`) that compares a hash.
  - The list of idents is finite: the writer idents of every commit before this pass.
- **Not run.** This is by reading: I did not start an older build against a database with pre-installed refusals.

**R5-6: acceptable.** The predecessor-lookup rule no longer guards R4-4 (the bar does), so a stray override now costs
a stated condition rather than a window. Logging and `/health` let an operator detect it. For turning the setting on
I would still add the cheap refusal: at start, refuse the override unless the URI template is `datomic:mem`.

## 4. Question 3: the two checks changed after they failed (15.7)

Run on PostgreSQL (`s5/stack8-run.sh`, driver `s5/q3.ts`), with real kills and pauses of the transactor and the
gateways (restart loops), and a thread dump of the serving gateway whenever a call waited more than 2 s.

**The settings call (`s6/transition4.ts`, 5 s → 60 s).**

| Case | Answers (ms) | Result |
| --- | --- | --- |
| S1 first contact (G1 never opened the database) | 862 | t 1016 |
| S2 both permitted gateways at once, six old-build workers saving (319 saves) | 1,477 and 1,723 | both t 1600 |
| S3 (×2) transactor paused; X → G1 and Y → G2; G1 killed with X's call in flight; transactor resumed; G1 restarted; X retries | X first: socket hang up (1,557 and 1,552); X retry 318 and 304; Y 3,557 and 2,834 | X retry = Y = Y again = t 1016 in both rounds; the old build refused after; one setting datom (history read by a peer) |
| S4 transactor killed 0, 25, 80 ms into the call; the call again about 20 s after the restart | first: `503 OutcomeUnknown` (222, 180, 157); again: 455, 3,323, **8,305** | again ok, t 1016 each; one setting datom each; the bar on in every database |

- **Is there a wait in the settings route?** It has no retry loop and no lock of its own. Every dump of a slow call
  (6 dumps in S3 and S4) shows one of two waits:
  - `main.clj` `connection-view` → `d/connect` → the transactor's admin request, holding the gateway-wide `connections`
    lock (S3's Y; all three S4-80 dumps);
  - `account_claims.clj` `turn-on!` → `@(d/transact …)` with no timeout of its own (S4-25).
  The 8,305 ms call was in `d/connect` at 2, 4 and 6 s, after a transactor restart.
- **So the chain-9 failures are load and reconnects, not a defect of the route.** They match B25 and B80 (a call about
  20 s after a restart) and A (load 19).
- **The 60 s client is right for a lab driver.** The product's client already uses 35 s.
- **R6-5 is the gateway-wide lock**, a property of the one branch.
- **The claimed safe retry holds**, under two callers and a gateway restart between attempt and retry:
  - every answer in a database names one t;
  - the history has exactly one assertion of the setting in each of the 7 databases turned on;
  - the old build is refused afterwards.
- **One more detail:** the first call in S4 was answered `503 OutcomeUnknown` within 157 to 222 ms. Whichever call
  committed the transition, each database ended with one setting datom and every later call answered its t.

**The SDK stack's classifier (`s6/sdk-stack.ts`).** I forced unknown outcomes six ways through the SDK (`openProduct`,
the options of `transition4.ts`, an 8 s resolution deadline). The changed classifier and the old one were both
applied to each answer, and the truth is the command's claim read after the stack was quiet.

| Case | SDK answer (ms) | Changed classifier | Old classifier | Truth |
| --- | --- | --- | --- | --- |
| U1, U1b transactor paused past the deadline, then resumed | unknown (8,011; 8,015) | unknown | failed | stored, stored |
| U2, U2b paused past the deadline, then killed | unknown (9,006; 9,020) | unknown | failed | not stored, not stored |
| U3 gateway killed as the save was sent | unknown (8,032) | unknown | failed | not stored |
| U3b gateway killed 300 ms after | unknown (8,023) | unknown | failed | stored |
| U4 reply lost; U5 request lost (the client resent it); U6 transactor paused 6 s | ok (128; 136; 6,033) | — | — | stored ×3 |

- **The change is right.** Every unknown answer carries the SDK's message and `"reason":"outcome-unknown"`, and no class
  name. The old classifier therefore counted all six as failed, three of them stored: exactly chain 9's
  `reportedFailedButStored`.
- **The SDK's answer is right in each case:** unknown when the outcome could not be resolved (stored or not), ok and
  stored when it could, never failed when stored. `"reason":"outcome-unknown"` would be a sturdier match than the
  message.
- **On the full SDK stack** (section 5) the changed check counted 24 unknown answers in two runs: 15 stored, 9 not.
  There were 0 violations.
- **Is an unknown after 90 s acceptable?** Unknown is the only correct answer while neither the lookup nor the fence
  can complete. How long the SDK waits is an availability setting, not exactness. Under SIGKILL every 4 to 10 s at load
  19, it is acceptable. A decided `failed` answer (fenced, never committed) did not occur in my cases (U5's lost request
  was resent and stored), so that branch of the classifier rests on the SDK stack runs.

## 5. Question 4: the SDK

- **Requests and bodies, request for request, every option off: identical to the one branch's.** The trial merge
  changes no file under `packages/datomic/src`, `packages/core` or `packages/datomic/test` against `65a851d1b`. Since
  the merge base `9f210018f` the line has changed only seven gateway files. Its earlier SDK changes are already on the
  one branch.
- **The SDK suite** (the trial merge's tree, `packages/datomic`, vitest as the package's test script runs it): 489
  passed, 53 skipped (they need a gateway), 0 failed. Run from the repository root instead,
  `writer-heap.test.ts` fails on a path relative to the working directory. That is a property of the test, not of the
  code.
- **The SDK end to end on PostgreSQL with faults** (`s6/sdk-stack.ts` unchanged, bundled from the trial merge's SDK,
  against the trial merge's gateway, the card's options; `s5/sdkstack6.sh`):

  | Run | Saves | Faults | Outcomes | Violations | Read back | Constraints, replay |
  | --- | --- | --- | --- | --- | --- | --- |
  | plain | 1,470 (the 420 s budget at load ~20) | 26 | 1,454 ok, 16 unknown (11 stored) | 0 of 4 kinds; positions contiguous | 304 subjects, 0 differences | ok, ok |
  | `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` (passed to the driver; its image line records it) | 5,853 | 27 | 5,845 ok, 8 unknown (4 stored) | 0 of 4 kinds; positions contiguous | 949 subjects, 0 differences | ok, ok |

- **The live test files** (`s5/live6.sh`): every file of `packages/datomic/test` that reads `DATOMIC_INTEGRATION`,
  except `reach.test.ts`, each on its own fresh stack. The stack is PostgreSQL, a transactor and one gateway of the trial
  merge with no `TX2_` variable, published to the Mac. vitest runs in the trial merge's tree. `reach.test.ts` was left
  out as instructed: the full live suite cannot finish, because a gateway runs out of class memory at its 160 MiB cap
  there.

  | File | Result | | File | Result |
  | --- | --- | --- | --- | --- |
  | `adapter` | 11 passed | | `layout-unsupported` | 1 passed |
  | `cache-budget` | 1 passed | | `position-regularity` | 2 passed |
  | `clock-order` | 1 passed | | `predecessor` | 13 passed |
  | `commit-fast` | 3 passed | | `read-pins` | 4 passed |
  | `concurrent-commits` | 4 passed | | `record-time-peer` | 1 skipped (its own condition) |
  | `head-version` | 1 passed | | `route-equivalence` | 1 passed |
  | `journal-fast` | 9 passed | | `strict-order` | 4 passed |
  | `w0-page` | 2 passed | | `layout-differential` | whole file: 1 passed, the 300-scenario test timed out at its own 900 s; in three slices of 100: 2 of 2 passed in each (below) |
  | `history-grouping` | 1 failed, **the same on the one branch** (below) | | | |

  - **15 of 17 files passed: 57 tests, plus `layout-differential`'s 300 scenarios in three slices. 1 was skipped.
    1 failed, the same on the one branch.**
  - **`history-grouping`** fails at its seed: `seed command …:seed:s0-53 failed 8 times … (400 InvalidValue Request too
    large)`. Its 2,000-fact seed batches exceed the gateway's 4 MiB request limit with every option off. I ran it again
    on fresh stacks of `65a851d1b` and of the trial merge, with `DX_INT1_SEED_ERRORS=1`: the same command failed the
    same way on both. It is a test that cannot run with every option off on the one branch, not a fault of the merge,
    and it hides nothing (it fails loudly).
  - **`layout-differential`**'s 300 scenarios did not finish inside the test's own 900 s on this Mac. The one branch's
    gates run it in three slices of 100 (`b10/gates.sh`). Run the same way (`DX_B5_SCENARIOS=100`,
    `DX_B5_SCENARIO_START=0/100/200`), each slice on its own fresh stack: 2 passed each (669, 622 and 649 s). All 300
    scenarios passed.

## 6. Question 5: the two raw-text findings assigned to other lines

**The reference region: real on the one branch today, every option off.** It is R6-3 (Medium). The reproduction is
`s5/rawtext6.clj` `the-reference-region` (mode `rawtext6`, `S5_BUILD=int1`, setting `alloff`).
- A same-length region naming another account's subject is stored.
- A reach then returns that subject, while a read of the row shows the real value.
- A longer region is refused with an unknown outcome.

The builder's survey says the region is "checked equal" for the row's identity. That holds for the ID, not for the
reference region or the valid-time characters.

**A third one the survey misses: rows mode (R6-1, High).** The survey's row "Protected attributes … on the decoded
rows: no finding" is true of what is checked, but in rows mode what is stored is a different string. This is the
larger of the three, and it is on the one branch today.

**The HA lab's tenant check: not reachable through the gateway; Low inside the HA lab.**
- `ha_shared.clj` is a separate server (its own `-main`, `HA1_SHARED_SCOPE` and an admin token). Nothing in
  `triplex.gateway.main` loads it, so with every option off no gateway route reaches it.
- Inside that server, `validate-body` (lines 75-96) does check the decoded rows: the row ID, `entity_id`, `tx_id` and a
  reference's value must be the tenant's.
- The builder's description ("the request's ID lists, not the decoded rows' entity IDs") is therefore not accurate.
- What it does not check is the text of each row, which `store/tx-data` then stores (line 116). That is R6-1's gap in
  the lab server: a row can name another tenant's entity in its stored text.
- Reproduction: R6-1's test shows the mechanism in the shared `tx-data`. I did not start the HA lab server.

## 7. Verdict, conditions for turning the setting on, and the standing gate

**Verdict: fit to merge with the setting off.** The merge changes nothing a caller of the one branch sees with every
option off. The visible changes listed in section 2 are all refusals of requests the SDK does not send.

**Conditions for turning the setting on, on any database:**
1. **R6-1 fixed and tested in rows mode.** Without it, R4-2 (an entity given another account) is open in the SDK's own
   wire format.
2. **R6-2 fixed:** the two claim forms meet inside the transaction.
3. **The window (R5-4):** either the pre-installed refusals (section 3) or the operations rule. Only builds of this
   pass or later open a database after its transition.
4. **R6-6:** the identity gate loads `account_claims.clj`, so the setting guard and the refusal body are compared.
5. **Standing from the fifth review:**
   - the layer in front (S6 13.2 points 1 to 4);
   - predecessor lookup on;
   - a database turned on under `cdfc70e02` or `9f210018f` is opened first by a build of this pass;
   - if the removal branch has merged, the corrected resolution (R4-3).
6. **R6-3 and R6-4** should be fixed with R6-1 (the same check, and one line), but they do not depend on the setting.

**The standing gate the setting needs:**
- **On every head:** `s5/attack6_gate.clj` (mode `attack6`) and `s5/attack5_gate.clj` (mode `attack5`) in the five
  settings `accounts-on accounts-on-nopred accounts-on-general accounts-on-serial group-accounts`. Today they pass
  except the R6 assertions, which are the merge condition. Plus `s5/rawtext6.clj` on the head with every option off
  and on the card.
- **On PostgreSQL:** `s5/stack6-run.sh` (the window with real older builds) and `s5/stack8-run.sh` (settings calls
  and unknown outcomes).
- **The one branch's own gates with the setting absent:** `b2-keys/gate.sh` paired and suites, and the identities.

## 8. What held

| What | How | Size | Result |
| --- | --- | --- | --- |
| The setting absent: log, replies, key store | `b2-keys/gate.sh` paired | removals and none × unsealed and sealed | identical to `65a851d1b` |
| The setting absent: identities | `s3/idents.clj`, 4 trees × 6 settings | 70 keys | trial merge = one branch |
| R5-1 | attack5 `later`, `frozen` | 4 settings each | per-subject writer kept, 12 of 12 |
| R5-4 | attack6 `posts`; window stack | 11 POST kinds × 5 settings; real `a6d02225c` | every POST closes the window; stack 0 of 10 after each request kind and after its reopen |
| R5-5 (not JSON) | attack6 `nonjson` | 6 routes × 2 states × 5 settings | `400` |
| R5-7 | attack6 `bar`, attack5 `bar` | 5 settings each | the bar is back after a POST or an open |
| R4-1 on the stack | the profile build's open (`a6d02225c` + load profile) | 1 | refused; `23b7df344` then refused 5 of 5 |
| The settings call's retry | `q3.ts` S2, S3 | 2 callers × gateway restart × 2 rounds | one t, one setting datom |
| Unknown outcomes | `q3.ts` U1 to U6; the SDK stack, plain and `save-wire` | 9 forced; 1,470 and 5,853 saves under 26 and 27 faults | the SDK never reported failed when stored; unknown answers counted unknown |
| The SDK on the trial merge | vitest; the SDK stack, plain and `save-wire` | 489 tests; 7,323 saves | 0 failed; 0 violations, 0 read-back differences (1,253 subjects) |
| The SDK's live files on the trial merge | `s5/live6.sh`, a fresh stack per file, every option off | 17 files (not `reach.test.ts`) | 15 passed (57 tests and 300 scenarios), 1 skipped, 1 failed the same way on `65a851d1b` (`history-grouping`: request too large) |

## 9. Not tested

- **An older build against pre-installed refusals** (the R5-4 closure): by reading only.
- **The HA lab server:** not started. R6-1's mechanism there is by reading.
- **A decided `failed` answer** in my forced cases: none occurred. The SDK stack's own checks (0 reported failed but
  stored) cover it.
- **The override's start-up warning:** by reading (`-main` is not run in process; no stack gateway of mine set it).
- **R6-1 and R6-3 through the SDK:** the SDK builds texts from the rows it sends, so its own saves never differ. The
  breaks need a client that writes its own texts.
- **`reach.test.ts`:** left out, as instructed.
- **Scale and timing:** toy sizes; every time is diagnostic.

## 10. Cleanup

- **Images, by ID:** `tx2-dxs5r3:fc2172251764` (development) removed when the counted image was built;
  `tx2-dxs5r3:310a72aa0fa1` removed when the last run ended. No other image was touched.
- **Containers:** none of this review is left (listed by label `dx-s5r3` and name prefix `tx2-dxs5r3-`). Stacks and
  in-process runs remove their own. A `tx2-dxs5r3-raw-…` container that ran while I worked was started by another
  agent with `s5/rawtext6-run.sh`; it was left alone.
- **Worktree:** the trial merge's worktree was removed. `c35b10b8b` stays on the local branch `local/dx-s5-merge6`,
  never pushed.
- **Evidence:** `DX-S5-review/r6-archives`, one archive per run, with `SHA256SUMS` checked. The raw folders were removed.
