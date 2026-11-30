# Sixth adversarial review: the Publish line at d1114f634 (DX-ACT10, 2026-11-30)

Reviewer DX-ACT10, branch `exp/DX-ACT10-publish-review`. Under review: `origin/exp/DX-ACT8-publish-beside-saves` pinned
to `d1114f634` (last code commit `7cb36246d`; the round's code is `51a4130ee`, `db7ebfa8e`, `cfd9f9807`, `7cb36246d`).
Base: the one branch `origin/exp/DX-INT1` at `65a851d1b`, which carries the Publish line at `a6f89a409` (merged as
`ee8ba6b11`), every option off. The code diff `a6f89a409...d1114f634` was read before the page; the builder's gates and
reasoning were not taken as evidence. The merge candidate is a local merge of `d1114f634` into `65a851d1b` (`6fbc87412`,
one conflict in a test file, resolved to the Publish line's side); the held toy runs used it with this reviewer's rerun
switch added (`4bfb8a833`, `ha1/local.ts` only). Mac only, toy sizes; every time is diagnostic and taken from `date`.
Two private images, each built once and reused by ID: the base's `1f1a36c0ae9a` (build inputs `269810618fb1`) and the
merge candidate's `2c13334a729a` (`763171c207aa`). Finished 2026-11-30 12:20 EST.

## Verdict

**Fit to merge into the one branch with every option off? Not as it stands; yes without Y6's package change, or with B1
fixed.** Everything the merge changes with every option off equals the base, except one thing that is not behind an
option: the journal page bound (Y6's fix). With it, once 1,000 consecutive transactions of the database pass 16 MiB of
page text, the gateway refuses the page, the SDK returns a shorter page as the answer to the caller's request, and the
core's own feed readers take that as the end of the feed: a materialization records a stale source position, entity
validation takes a stale checkpoint as current, a derivation's next boundary ignores later facts, and the replica's
follow fails. Silent, no attacker, every option off (B1, High). On a toy stack: 1,100 transactions, the SDK's page of
1,000 holds 690, and the materialization's source position is 690 instead of 1,100. How sure: certain; the test
reproduces it on the merge candidate's own gateway, and the code paths are short.

Everything else with every option off equals `65a851d1b`: stored-function identities 70 of 70 in 8 writer settings, 0
moved, 0 missing, **no new key**; the key gate's paired native log, replies and key store identical, with and without
removals, sealed and unsealed; the gateway suites with exactly the one branch's known error; the SDK suite (489 and 490
with the new case); the SDK's requests equal to the base's wherever both runs reached the same test (the journal feed
test 5,374 of 5,374 in order), and the 13 live files that run to a verdict on this Mac stack passing on both sides (53
of 53 plain; 53 of 53 with save-wire on the merge).

**The three most serious findings**

1. **B1 (High, every option off):** the page bound's page-down returns a shorter page and the core's feed readers stop
   there. Test `review6-journal-page.test.ts` on a stack (690 of 1,100).
2. **B2 (Medium-low):** the re-stamp can land beside the old build's `schedule`, leaving a re-stamped account that owes
   the old build's scheduled release. Test `review6-stamp.test.ts` S1 (8 of 24 seeds).
3. **Y3 (Medium, open):** a permitted Publish is still refused for as long as a backlog over 32 lasts; my ruling is
   option 3 now, option 1 on top, not option 2 (section 2.5). Test `review5` V4 (34 pending, refused throughout the
   pause).

**The fifth review's findings:** Y1 and Y9 closed by my own tests; Y2 closed as asked, with the hole B2; Y6's gateway
side closed and its SDK side open as B1; Y3 and Y8 open with owners; Y4, Y5, Y7 held or moot (section 2.2).

**Conditions before each option is on, and the standing gate:** section 2.7.

**One recommendation: take `db7ebfa8e`'s package changes out of this merge (or make the SDK page to the caller's limit),
then merge with every option off; fix B2's guard before any build change on a database with held accounts.**

## 1. Findings

| # | Severity | Finding | Reproduction and numbers | Smallest fix I would accept, and what its test must show |
| --- | --- | --- | --- | --- |
| B1 | **High (every option off; silent; no attacker)** | Y6's page bound is not behind an option. The gateway refuses a journal page whose text passes 16 MiB (`journal.clj` 88-93, 155: 413 `JournalPageTooLarge` with `maximum`), and the SDK's `getTransactionsAfter` asks again for `maximum` and returns that shorter page as the answer to the caller's request (`DatomicStorageAdapter.ts` 1229-1241; in the bounded loop the shorter request's `stopped: "limit"` ends the loop too, 1258). The core's feed readers ask for 1,000 and take a shorter page as the end of the feed (`Materialization.ts` 234, `EntityValidation.ts` 463, `Derivation.ts` 291). So once any 1,000 consecutive transactions of the database pass 16 MiB of page text, a materialization records a stale source position, entity validation's `currentInvalid` takes a stale checkpoint as current, and a derivation's next temporal boundary ignores later facts; nothing reports it. The replica's two feed sources call the route without the retry (`replica/source.ts` 24-34, `replica/inlineSource.ts` 36-46), so a refused page fails the replica's follow. The gateway's own comment rejects this behaviour (`journal.clj` 87: "readers take a page shorter than their limit as the end of the feed"); the builder's new SDK case asserts it (`journal-bounds.test.ts` 123: a request for 1,000 returns 2 of the fake's 5 journals) | `review6-journal-page.test.ts` on the merge candidate's stack: 1,100 transactions of 4 values of 5,000 characters each (every row under the gateway's 8,000-character overflow mark). The route: **413, `maximum` 690** ("its first 691 transactions pass 16777216 characters"). The SDK's page of 1,000: **690 transactions** (next 690) of 1,100; `Materialization.currentSourcePosition`: **690**; the last position: 1,100. The same test on the base's stack: the route **200 with 1,000 transactions**; the page of 1,000 holds 1,000; the source position **1,100**; the test passes. With 40 transactions of one 512 KiB value the rows overflow and the route declines, the SDK falls back to its full read, and the answers are right (the route answers `{"declined": "row-overflow"}`; 40 of 40, source position 40) | The SDK never returns fewer transactions than asked while the feed goes on: after a refusal it asks for the rest in requests of at most `maximum` until it holds `limit` or a request comes back short of what it asked (the end), in both loops; the replica's sources page the same way. Its test: this test passes on a stack (and with `TX2_JOURNAL_PAGE_MAX_CHARS` set low, so pages of a few transactions are refused); the builder's `journal-bounds` case expects all 5 journals; with no page past the bound, the SDK's requests equal the base's request for request. Or: leave Y6 (`db7ebfa8e`'s package changes) out of this merge; the line's lab code does not need it |
| B2 | Medium-low (the upgrade route; a race of one round trip) | The re-stamp refuses while the account owes a scheduled release not yet past (`owes().scheduled`), but its commit is guarded only on `join-meta`, the notice tail and the origin row (`account.ts` `restamp`). The old build's `schedule` writes the release log and the calendar root, none of those three. A re-stamp that read the account before the old build's `schedule` committed lands after it: the account is re-stamped while it holds a release the old build scheduled, which the re-stamp's own rule forbids; at its instant the new build's tick activates it under the new code, the case the stamp exists to prevent | `review6-stamp.test.ts` S1 at the merge candidate, with the stamp tree `comment`: the re-stamp racing the old build's `schedule`, interleaved, 24 seeds: **both landed in 8 of 24**; right after, `stampStatus` shows the account current and owing the scheduled release; the new build's `advance` past its instant then activates it (tail 1) | Guard the re-stamp on the calendar root as well (every `schedule` rewrites it, `touchRoot`), or on the release log entity. Its test: S1 gives 0 of 24 with both landed, and in every seed where the `schedule` landed the re-stamp is refused with `RestampRefused` naming the scheduled release |
| B3 | Information | The fifth review's own stack run (`a10stamp6`) is counted by the builder as a gate "as expected", but `stack-stamp.ts` asserts nothing; and R6-3's "enrolment state equals a fresh enrolment's" compares the stamp, census, epoch and index, not the calendar, which for a held account the old build's joined saves filled with its own date rules (`deep.ts`, one of the 14 stamped files) | Code; section 2.2 | Count `stamp6b` (15 assertions) as the stack gate for Y2; say in the page what R6-3 compares |
| Y3 | Medium (open; the owner's decision) | As in the fifth review; nothing built | `review5` V4 at the merge candidate | Section 2.5 |
| Y8 | Medium-low (open; owner named) | Z5 unchanged | `review4` W2 at the merge candidate | The gateway rule of 0.B |

## 2. Question by question

### 2.1 Options off against the one branch (question 1)

**What the merge changes outside the line's lab code.** `git diff 65a851d1b 6fbc87412` outside `act10/` and
`actv-lazy/`: `notify1/journal.ts` (the stamp's typed refusals; lab), `journal.clj` and `journal_page_test.clj` (the
gateway's page bound), `DatomicStorageAdapter.ts` and `journal-bounds.test.ts` (the SDK's page-down). Nothing else in
`packages/`.

| Check (base `65a851d1b` against the merge candidate) | Result |
| --- | --- |
| Stored-function identities, `int5/idents.sh` in 8 writer settings (base, server, server-wide, server-wide-hints, serial-retire, owner-head, questions, prefetch), both trees on the base image by ID, `int5/compare-idents.py` | **70 of 70 equal in every setting; 0 differ, 0 missing, 0 new keys** ("DX-XQ10_IDENTS_COMPARE equal") |
| Stored log, replies and key store: the key gate's paired phase (`b2-keys/gate.sh`, `B2_GATE_PHASES=paired`, base `65a851d1b`), with removals and with none, unsealed and sealed | **native log identical, replies identical, key store after a shred pass identical**, both workloads (651 and 696 datoms with removals, 647 and 697 without; the same SHA-256 on both sides) |
| The gateway's suites (group, feed; and the new journal page suite on the merge) | base 17 tests, 363 of 364 assertions; merge 18 tests, 370 of 371; each exactly one error, `feed-test`'s `http-route` (`json.clj:82`), the one branch's known error |
| The SDK suite (`packages/datomic`, `vitest run`) | base 489 passed, 53 skipped; merge 490 passed (the new `journal-bounds` case), 53 skipped |
| The SDK end to end, and its requests against the base's | section 2.3 |
| Any journal page under 16 MiB of text | the same reply (the bound only adds a check); the paired phase and the end to end read only such pages |
| A journal page past 16 MiB of text | **different, with every option off**: the base answers the page; the merge answers 413 to the route and a shorter page through the SDK (finding B1) |

**No new key; nothing moved; nothing missing.** The new things with every option off are not keys: the reply 413
`JournalPageTooLarge` (with `maximum`) on `POST /v2/db/<db>/transactions`, the environment variable
`TX2_JOURNAL_PAGE_MAX_CHARS` (default 16,777,216), and the SDK's retry. They are not behind an option, so "options off
equals the base" holds only while no journal page passes 16 MiB.

### 2.2 The fifth review's findings, and the builder's expected failures (question 2)

**Each fifth-review finding, by my own test at the merge candidate.**

| # | Fifth review | Now | My evidence |
| --- | --- | --- | --- |
| Y1 | High: a 10-part ledger can never be closed at a real cursor | **Closed.** The parts are sized with the largest cursor an account can write (64-character epoch, every counter at 2^53 - 1, a 35-character placement ID): 9 parts; the recorder refuses a cursor outside those bounds at its first frame | `review5` V1 at the merge: 0 of 70 closing pieces over the bound with each of my four cursors (worst 7,767 us with a real epoch and the sizing counters; 7,765 at a million subjects); every field either cursor builder writes (`recorded.ts` 111-124, 259-268) is in `largestCursor` |
| Y2 | High for upgrades: the source-bytes stamp strands accounts | **Closed as asked, with one hole (B2).** Typed `CompilerChanged` everywhere the stamp is read, nothing written; `restamp()` for an account that owes nothing; `upgradeCheck` | `round6` R6-1 to R6-5 at the merge with my own two trees (`stamp-trees.sh`): both builds refuse typed, 0 written before the re-stamp, the re-stamp refused while R2 is owed, the oracle equal after; R6-2 exactly one of re-stamp and Publish in 24 of 24. My S1: the re-stamp and the old build's `schedule` both land in 8 of 24 seeds (B2) |
| Y3 | Medium: a permitted Publish refused for as long as a backlog over 32 lasts | **Open** (not built; the owner's decision, section 2.5) | `review5` V4 at the merge: 34 pending, 3 permitted Publishes refused in 559 ms, a process allowed nothing published, the pause still holding after 2 s, the settings on after the drain |
| Y4 | Held | Held | `review5` V5 at the merge: the Publish at its first try beside a long settlement |
| Y5 | Information: archive rows carry no payload | Information (the page now says where a reader finds it) | `review5` V3 at the merge, exact against the kernel |
| Y6 | Medium-low: nothing bounds a journal page; a large page killed the write gateway | **The gateway is bounded; the fix opens B1, with every option off** | section 2.3 and finding B1 |
| Y7 | Information: moot by Y2 | Moot: the old build refuses (bare assertion), the new one typed | R6-1's `aPublishAfter` |
| Y8 | Z5 unchanged | **Open**; owner named (the gateway account mechanism) | `review4` W2 passes as written at the merge |
| Y9 | Medium: the calendar row reaches the 1 MiB value | **Closed.** Bounded rows, byte for byte the one list up to 256 instants | my C1: 18 random histories (three row shapes, six seeds, 1,500 to 3,000 plans each, one to five inserts a plan, 30 % ticks) against a sorted-set model: every plan's rows equal the model, the first instant right, every row in bounds, every retraction of a live row; C2: 256 instants are today's list, 257 are five leaves of 51 or 52 under a root |

**The builder's expected failures and its changed checks.**

- `a10stamp6`, the fifth review's own stack run, "as expected: exactly the two checks the review's sentence names fail
  ('Publish and settle fail ... and write nothing')". **The right case, not a neighbour, but misquoted and not a gate.**
  My sentence (REVIEW-5 section 3, item 2) is "under build B, before the re-stamp: Publish and settle refuse with the
  typed error naming both stamps, nothing written, and saves and reads on the account go on"; the two steps that refuse
  are exactly `newPublishR2` and `newSettle`, and every other step works, which is that sentence. But
  `act10/stack-stamp.ts` asserts nothing (it records each step); "exactly the listed failures" is a reading of its
  record, not a check that fails otherwise. It should not count as a gate; `stamp6b` (`stack-stamp6.ts`, 15 assertions)
  is the gate for Y2 on a stack.
- The gateway suites: "1 error, `feed-test`'s `http-route`, which errors the same way on `850517da9`'s gateway". **That
  case, not a neighbour**: on my images, the base's gateway 17 tests, 363 of 364 assertions and the merge's 18 tests,
  370 of 371, each with exactly one error, `http-route` at `json.clj:82`; `journal-page-test` passes (7 of 7). It is the
  one branch's known error (the readiness page's key-gate suites phase).
- `review4` W8c and W8d skip by design (diagnostic probes), as on the one branch.
- The builder's `r3c6` note, "one diagnostic number moved: the largest notice frame is 7,993 us (8,000 before), because
  Y1 sizes ledger parts for the largest cursor": my `r3c-m` on the merge candidate, every count equal, has its largest
  notice frame at 8,000 us again. A frame is filled up to the bound whatever the part count, so its largest estimate
  varies with the data; the note's cause does not hold. Information only.
- **Checks the builder changed in its own gate, ruled:**
  - my `review5` V1 now asserts the fix (every cursor 0 failing, and the writer builds the worst case's closing frame)
    instead of the break: **accepted**, it is stronger than the check it replaces;
  - `review4` W5 and W8b take the release size from the cap the code computes (`capFor`; the page gives 1,427 policies)
    instead of 1,590: **accepted**: the property is the same (a subject at the per-release cap records; after a ledger
    of the most parts, small releases record), though the size now comes from the code under test, so these two no
    longer check the cap's value independently (R5-3 and my V1 do);
  - `round5` R5-3 now prices the 77 closing pieces at the largest cursor and two real-epoch cursors: **accepted**,
    stronger.

### 2.3 The SDK (question 3)

**The line touches the SDK** (`DatomicStorageAdapter.ts`: the page-down on 413 `JournalPageTooLarge`, used by
`getTransactionsAfter` in both its loops; `journal-bounds.test.ts`: one new case). Nothing else in the SDK changes.

**Requests and bodies, request for request, with every option off.** I ran the SDK's own end to end (its live tests,
`DATOMIC_INTEGRATION=1`, files one at a time) through a recording proxy (`rec-proxy.mjs`: every request's method, path
and body, every reply's status and body), once with the base's SDK against the base's gateway and once with the merge
candidate's against its own, each on its own image, and compared the two recordings after normalising what differs from
run to run (scope names, UUIDs, hashes, ULID-like IDs, clock values, instants: `compare-requests.py`).

| Recorded run (plain, one dev stack each) | Requests | Tests (by scope) | Failed tests | Journal page route replies |
| --- | ---: | ---: | --- | --- |
| Base SDK on the base's gateway | 60,542 | 12 | 25 of 542 | 1,416 × 200, 1 × 409; **no 413** |
| Merge SDK on the merge's gateway | 68,843 | 20 | 19 of 543 | 1,478 × 200, 1 × 409; **no 413** |

In both recorded runs the stack's gateway stopped answering partway (the proxy then got "connection refused"), after
`layout-differential` on the merge side and after `reach` on the base side, so every live test after that point failed
on both sides and the two runs reached different tests; neither run's failure count says anything about the code. Of the
8 tests both runs reached, request for request:

- **`dxb4` (`journal-fast.test.ts`, the feed through `getTransactionsAfter`, the path this line changes): 5,374 requests
  on each side, every one equal, in order**, and every status equal;
- three small tests (3 requests each): equal;
- `da01` (`adapter.test.ts`): 57 each, the same requests with two concurrent sends in the other order;
- `dxt1-history`: 20 each, the same lengths, differing only in IDs packed inside row texts (a transaction's ULID);
- `DX-B3-concurrent` (`concurrent-commits.test.ts`, 16 clients racing): about 36,000 each, interleaved differently;
- requests with no database (health, scope creation): interleaving.

No difference that is not an ID, a clock value or an interleaving. With no page past the bound, the merge's SDK sends
what the base's sends.

**The SDK suite:** base 489 passed and 53 skipped; merge 490 passed (the new `journal-bounds` case) and 53 skipped.

**The SDK end to end, plain and with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`** (straight to the gateway, a fresh stack
for each mode):

| Run (straight to the gateway, a fresh dev stack per mode) | Result |
| --- | --- |
| Merge, plain, the whole live suite | 496 passed, 46 failed: the stack's gateway stopped answering during `reach.test.ts` (that test timed out at 600 s), and every live test after it was refused (`ECONNREFUSED`) |
| Merge, save-wire, the whole live suite | 493 passed, 49 failed, the same way; the stack's log: "Terminating due to java.lang.OutOfMemoryError: Metaspace" |
| **The 13 live files the whole runs did not reach** (`journal-fast`, `adapter`, `commit-fast`, `head-version`, `clock-order`, `read-pins`, `position-regularity`, `strict-order`, `w0-page`, `layout-unsupported`, `route-equivalence`, `cache-budget`, `predecessor`), a fresh stack each | **merge plain: 53 of 53 pass; merge save-wire: 53 of 53 pass; base plain: 53 of 53 pass** |

The whole suite in one run does not finish on the dev stack on either side: the recorded base run lost its stack the
same way (section 2.3 above), so the four long files (`reach`, `layout-differential`, `concurrent-commits`,
`history-grouping`, the last failing on both sides before any loss, "Expected a scope produced by DatabaseScope.make")
have no verdict here on either side.

**What the comparison cannot show:** a page past the bound, where the merge's SDK sends a second request the base's
never sends (finding B1); no test of the SDK's suite reaches 16 MiB.

### 2.4 The held-account compiler stamp in a deployment (question 4)

**The stamps.** The stamp hashes 14 source files (`index.ts` 34-58). The base and every session build from it carry
`ef5124d35ead…` (the 14 files at `65a851d1b` equal `f5b7f2446`'s; my fifth-review stack run read that stamp from the
merged head). `850517da9` carried `df82a8be…`. The pin and the merge candidate carry `e10eb47907b7…` (the 14 files at
`6fbc87412` equal the pin's; R6-1 prints it). So this merge changes the stamp again: `account.ts`, `index.ts` and
`notify1/journal.ts` differ from the base.

**What the code refuses, and what only a script does.** The code refuses the mix in both directions, and writes nothing
when it does:

- the merged build, on an account another build stamped: `CompilerChanged` (typed, both stamps named) from `meta()`,
  `state()`, the Publish's stamp check before any write, the release record check and the notice journal (each event's
  inputs, the tail at plan). So its Publish, `schedule`, settlement, tick (`advance`), joined saves and receipts refuse;
- the base build, on an account the merged build enrolled or re-stamped: its own bare assertion (`account.ts` 249 at
  `65a851d1b`, `assert(m.compiler === selector && ...)`), on the same operations.

Saves and reads through the store go on in both directions (a save is a store commit and does not read the stamp). The
way from one stamp to the next is a script's: `upgradeCheck(accounts)` and `JoinedAccount.restamp()` are functions, with
no command line and no route; a deployment has to call them. The re-stamp refuses while the account owes anything under
its stamp (`RestampRefused`, with what), except in the race of finding B2.

**What a deployment must do so builds are never mixed on one account.**

1. Route every account's account-level writes (Publish, `schedule`, settlement, the clock's tick, joined saves) to the
   one build whose stamp the account holds. The database holds every account, so a fleet with both builds routes by
   account, not by process.
2. Before an account moves to the merged build: stop the old build's account-level writes for it (all of them,
   `schedule` included: B2), keep its settlers running until the merged build's `upgradeCheck` lists the account as
   ready, then `restamp()` (one commit), then route the account to the merged build.
3. An account that owes and whose old build is gone cannot be finished (the page says so): keep the old build available
   until every account it stamped is re-stamped.
4. No rollback past a re-stamp: the base build has no re-stamp route and refuses a re-stamped account with a bare
   assertion, and no build can move an account back to the base's stamp (the re-stamp code is in `account.ts`, one of
   the 14 stamped files, so any build that has it carries another stamp). Roll forward only.
5. For the server session: enrol, publish and settle its held accounts with one build. If the merge lands between, run
   the merged build's `upgradeCheck` and `restamp()` before its runs, or use fresh accounts.

### 2.5 Background writing beside saves: a save's worst wait and the backlog (question 5)

**What a subject's save waits for, at worst, with background writing on.** Saves, frames and Publish records are each
one transaction, and the transactor applies one at a time; a save takes no lock the settlement holds (with the account
guard a Publish and a frame never fence the head). So a save waits for the commits queued ahead of it, and the question
is the largest of those. By the writer's own estimate (`frames.ts` `frameEstimate`; Mac numbers diagnostic):

| Ahead of the save | Bound | Largest seen on the merge candidate |
| --- | --- | --- |
| A values or notice frame (the background writing itself) | 8,000 us by construction (`fillFrame` cuts a frame at the bound) | `r3c-m` (200 forms): 76 value frames, at most 7,995 us; 510 notice frames, at most 8,000 us |
| A Publish record with full documents (the release marker holds the new and the old document) | none of its own; only the 1 MiB value refuses it (`ReleaseTooLarge`) | `r3c-m`: 619,097 B, 132,364 us (1,000 forms); 938,509 B, 197,868 us (the next release, old and new documents); **1,233,297 B, 258,323 us** (2,000 forms; 852 ms on the Mac, diagnostic); the next 2,000-form release refused at 1,059,385 B |
| A Publish record with definitions by reference | about 6.1 ms | `r3c-m`: 3,532 to 3,547 B, 6,125 to 6,128 us, at 1,000 to 5,000 forms |
| The settings transition (once per account) | at most 32 fenced progress rows, the calendar root (now at most 256 entries) and the cursor | not priced here |
| A due instant's tick | one per distinct instant; the calendar part is now one leaf and its path | not priced here |

So the background writing itself costs a save at most one frame, 8 ms of estimated service, per writer whose frame is
ahead of it; one writer working account by account puts at most one frame ahead. The worst wait is not the background
writing but a Publish with full documents: one Publish record with full documents, up to about **258 ms of estimated
service** (32 frames' worth) before the 1 MiB value refuses the next one. With definitions by reference it is about 6
ms. **Ruling:** with background writing on, a Publish's documents go by reference (`TX2_RELEASE_DOCS=ref`), or the
Publish record is cut to the same 8 ms bound as a frame; otherwise the 100 ms read bar and a save's latency are set by
the largest inline release, not by the settlement.

**What happens to a backlog when settlement falls behind.** Values: only the newest owed release's values are written;
an older owed release still pending is superseded (`r2`'s `second-p`, `s4` S2: "superseded, not stored after the later
release"), so the values backlog does not grow with the number of releases. Notices: every notice event is recorded in
order and none is skipped, so that backlog grows by one event per Publish and per due instant's tick, and readers of
notices see them late, never wrong. The only refusal a backlog causes is Y3's: a process holding a permission whose
settings transition finds more than 32 owed releases still pending is refused (`SettingsPending`) for as long as that
lasts, while processes allowed nothing keep publishing.

**The three Y3 options, ruled.**

1. **The permitted Publish waits (a deadline).** Safe for exactness: it writes nothing the refusal would not. It only
   moves the refusal later; under a pause it ends in the same refusal, and many waiting callers each poll the account.
   Acceptable with a deadline below the caller's own timeout.
2. **The permitted Publish goes ahead under the stored settings, after its own cap check.** **Not safe as written.** The
   cap it checks must be the one the account's settler will apply to that release. Until the transition lands no setting
   is stored, and each settler writes the ledger mode it runs with (`ledgerFor`, `account-settings.ts` 57-58: `settings
   ? "parts" : own`); the whole-ledger limit is smaller than the parts cap the permission brings, so a release under the
   permitted cap but over the whole-ledger limit, settled by a process without the parts mode, would stop the account's
   notices at its first frame (`FrameTooLarge`): Z2's fault by another door. And every such Publish adds one more owed
   release the transition must later fence, so on an account nobody settles the settings never turn on.
3. **The refusal says how long.** Safe and smallest: the same refusal, with the owed releases waiting, the bound,
   whether a values settler serves the account, and the recent settle rate.

**My ruling: option 3 now; option 1 on top of it if callers want to wait, with a deadline below their timeout; not
option 2.** The worst case of the rule in force is the pause, and `review5` V4 is its test at the merge candidate: 34
owed releases under a paused settler, three permitted Publishes refused in 559 ms, a process allowed nothing publishes
meanwhile, the pause still holding after 2 s, and after the pause ends and the values drain, the permitted Publish lands
and the settings turn on. Any option must keep that test's last line and change only what the caller is told (3) or how
long it waits (1).

### 2.6 The pinned-read rule (question 6)

**Rule (the read-options review, `rd6/REVIEW-1.md` condition 1; `rd7/audit.clj` rule a): no transaction retracts a datom
of a subject without asserting anything on that subject other than an index entry.** On this head:

- The line's only gateway change is `journal.clj`'s page bound, a read; it adds no write and no retracting path. With
  every option off the writers are the base's: 70 of 70 stored-function identities equal in 8 writer settings, and the
  key gate's paired phase gives the base's native log byte for byte (section 2.1).
- Every write of the line's lab code is a store commit through the general writer (or the per-subject writer for a
  subject's own save), and the read-options review found that both assert `:triplex.entity/rev` on every entity whose
  row they retract (`storage.clj` 320; `subject_save.clj` 151-152 at `345f833e4`). The line's retraction-only entities
  (a calendar node that empties, a ledger part retracted beside its new head) are therefore revision-stamped in the same
  transaction, by the writer, not by the line.
- Not run: the writers' audit (`rd7/audit-gate.sh`) over a database the line's gates wrote. It is on
  `exp/DX-RD7-pinned-read-hardening`, not on the one branch; the line's held toy stack is removed at the end of each
  run.

### 2.7 Conditions for each option, and the standing gate (question 7)

**Turning each option on (each in addition to the verdict's condition, B1, for the merge itself).**

| Option or setting | Conditions before it is on |
| --- | --- |
| `TX2_PUBLISH_BESIDE` (a Publish beside saves) | Y8 (Z5 b) and U8 closed by the gateway rule of 0.B (a write that touches an account's names must name that account); B2 fixed before any build change on a database with held accounts; Publish documents by reference, or the record cut to the frame bound (section 2.5) |
| `TX2_ENROL_BESIDE_SAVES` | Y8 (Z5 a and b) closed by the same gateway rule |
| The account settings (`TX2_ACCOUNT_KEYS`, `TX2_SETTLE_FRAME_GUARDS`, `TX2_LEDGER_CAP_AT_PUBLISH`, ledgers in parts, the archive) | Y3 decided (option 3 at least); U8 closed (the account claims); Z4: the removal line accepts the archive rows and seals ledger parts with Z1's rule, or the two lines' settings are never on in one database; Y1 is closed |
| Background writing beside saves (settlement frames) | already bounded per frame (8 ms); the backlog rule above; B1 fixed, since the settlers and every feed reader page the journal |

**The standing gate it needs (one command per step, each on the head's own image by ID):**

1. With every option off, against the one branch: stored-function identities (`int5/idents.sh`, 8 settings, 70 of 70, no
   new key); the key gate's paired phase (native log, replies, key store identical, with and without removals); the SDK
   suite; the SDK end to end plain and with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, every request recorded and compared
   with the one branch's (section 2.3); the gateway suites with exactly `feed-test`'s `http-route` error.
2. The line's in-process suites (137 tests in 25 files, `held.test.ts` under `--experimental-transform-types`), with the
   stamp trees for `round6` and my `review6.test.ts`, `review6-stamp.test.ts` (S1 must show 0 of 24 once B2 is fixed).
3. On the toy stack: the options-off gate with the ID scan, `r1`, `r2`, `r3c`; the stamp run with assertions
   (`stack-stamp6.ts`), not the record-only `stack-stamp.ts`.
4. `review6-journal-page.test.ts` against a stack: the page of 1,000 equals the whole feed and the materialization's
   source position is the last position (fails today: B1).
5. When it reaches the one branch: the writers' audit (`rd7/audit-gate.sh`) over the gate's databases.

## 3. What held, with counts

- **The line's in-process suites at the merge candidate** (`act10/*.test.ts` and `actv-lazy/join/*.test.ts`, the stamp
  trees for `round6`): 137 tests, 131 pass, 0 fail in substance, 5 skipped (`review4` W8c and W8d by design; `review5`
  V2, V2b and V2c, which need the previous round's tree); `held.test.ts` fails to load under strip-only types and passes
  3 of 3 under `--experimental-transform-types`, as on every earlier head.
- **Y1:** `review5` V1, 0 of 70 closing pieces over the bound with each of four cursors; `round5` R5-3 at the largest
  cursor.
- **Y2:** `round6` R6-1 (both stamp trees), R6-2 (24 of 24 exactly one), R6-3, R6-4, R6-5, at the merge candidate with
  my own trees.
- **Y9:** my C1 (18 random histories against a sorted-set model) and C2; the builder's `calendar` Y9-1 to Y9-4.
- **Y3's rule in force, Y4, Y5:** `review5` V4, V5, V3 at the merge candidate.
- **Options off:** 70 of 70 identities in 8 settings, 0 new keys; the paired native log, replies and key store
  identical; the gateway suites with the one known error on both sides; the SDK suite 489 and 490.
- **Stacks on the merge candidate** (this reviewer's merge image `2c13334a729a` by ID, held toy stack, every option
  off):

  | Run | Result |
  | --- | --- |
  | `g4off-m`: the Publish gate, every part, every option and permission off, the ID scan in pages of 100 | **pass**: 49 Publishes, 457 positions and 3,656 pinned reads between read and record, 171 racing saves checked (155 before, 16 after), 6,764 notices in order; the scan: 43,800 transactions, 42,540 ordered saves, 4,538 other IDs, **0** inside a save block, 0 duplicates |
  | `r3c-m`: ACT6's gate at 200 forms | **pass**, the earlier counts: 72 subjects, 4 stops (1 inside a ledger's parts), notices 14,400 / 7,200 / 21,672 delivered, then 0 again; 2 parts per ledger; the independent rule 72 / 42,720 / 14,400; 76 value and 510 notice frames, at most 7,995 and 8,000 us; the definitions table as before (619,097, 938,509 and 1,233,297 B; refused over the 1 MiB value) |
  | `review6-journal-page.test.ts`, 40 transactions of one 512 KiB value | passes on the merge (the route declines `row-overflow`; the SDK reads the feed its other way) |
  | `review6-journal-page.test.ts`, 1,100 transactions of 4 values of 5,000 characters | **fails on the merge** (690 of 1,100, B1); passes on the base |

## 4. What was not tested

- **B1 at production sizes.** Shown on a toy stack with 1,100 transactions of 20,000 characters each; not measured how
  often a production window of 1,000 transactions passes 16 MiB of page text. The replica's sources are code read, not
  run against a refused page.
- **The writers' audit (`rd7/audit-gate.sh`)** over a database the line wrote: not on the one branch (section 2.6).
- **Y9 and the calendar at size on a stack:** in process only (C1, C2), as the builder's.
- **The re-stamp on a stack:** the builder's `stamp6b`, not rerun here; B2 is in process only.
- **An upgrade across more than one build change, a rollback after a re-stamp:** not run.
- **Y3's options:** none is built.
- **The removal line beside the archive (Z4):** not merged here.
- **The SDK's whole live suite in one run.** On the dev stack (a 160 MiB Metaspace cap per JVM, `slots.json`) a JVM of
  the stack ended with "Terminating due to java.lang.OutOfMemoryError: Metaspace" during `reach.test.ts`'s 200 seeded
  scenarios (the merge's direct save-wire run, its container log), and every later live test was refused; the merge's
  direct plain run lost its stack in the same test, the base's recorded run too (connection refused after `reach`), and
  the merge's recorded run during `layout-differential` (the long tests run in a different order each time). So `reach`,
  `layout-differential`, `concurrent-commits` and `history-grouping` (which fails on both sides before that, "Expected a
  scope produced by DatabaseScope.make") were not run to a verdict on either side; the other 13 live files were (section
  2.3).
- **The base's `dev`-slot Metaspace death** was not diagnosed further; it is not this line's (both sides).

## 5. How to run

```sh
# In process (the merge candidate's code; the stamp trees from act10/stamp-trees.sh):
node --experimental-strip-types --test lab/experiments/EXP-DX1/act10/review6.test.ts                 # C1, C2 (calendar)
STAMP_A=<trees>/comment/lab/experiments/EXP-DX1 \
  node --experimental-strip-types --test lab/experiments/EXP-DX1/act10/review6-stamp.test.ts         # S1 (fails: B2)
# Against a gateway (copy into packages/datomic/test; a stack from engine.mjs up --lane datomic --slot dev):
DATOMIC_INTEGRATION=1 DATOMIC_GATEWAY_URL=<url> npx vitest run test/review6-journal-page.test.ts  # B1 (fails)
```

The private scripts (`agents/DX-ACT10/r6/`): `prep6.sh` (dists, SDK suite, both images), `idents.sh`, `e2e.sh` with
`rec-proxy.mjs` (the SDK end to end, every request recorded), `y6.sh`, `gw.sh`, `toy6.sh`, and the key gate's paired
phase (`b2-keys/gate.sh`, `B2_GATE_PHASES=paired`).

## 6. Cleanup

From a listing at 12:20 EST (`docker ps -a --filter label=tx2.holder=DX-ACT10`, and by the names `tx2-dxact10-*`,
`tx2-datomic-dev`, `tx2-datomic-s1`, `tx2-ha1-*`): no container. Removed by exact name: the volumes
`tx2-datomic-dev-data` and `tx2-datomic-s1-data` (created by this review's stack starts, `--fresh`, neither existed
before). Removed by ID: this review's images `2c13334a729a` and `1f1a36c0ae9a` (no container used them). After: 0
containers, 0 volumes, 0 images of this review. The run checkout (`dx-act10-run`) stays on its local branch
`local/dx-act10-merge6` (`4bfb8a833`, the merge candidate with the rerun switch; not pushed); the stamp trees are
deleted; the evidence is kept compressed in `agents/DX-ACT10/r6/`.
