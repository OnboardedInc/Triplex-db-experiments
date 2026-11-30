# Seventh adversarial review: the Publish line at ea068010e (DX-ACT10, 2026-11-30)

Reviewer DX-ACT10, branch `exp/DX-ACT10-publish-review`. A short confirming review. Under review:
`origin/exp/DX-ACT8-publish-beside-saves` pinned to `ea068010e` (last code commit `3ef672297`; B1's fix `e22b6f4f6`,
B2's `3ef672297`; the one branch merged in as `40e4a636b`). Base: the one branch `origin/exp/DX-INT1`, whose head I
checked at the start and again before the comparison: **`65a851d1b` both times, not moved**. Between the base and the
pin, `packages/` differs only in the gateway's page bound (`journal.clj`, its test) and the SDK's page reading
(`journalPage.ts`, `DatomicStorageAdapter.ts`, the two replica sources, their tests); the rest is the line's lab code
and `notify1/journal.ts`. The pin's gateway tree equals the sixth review's merge candidate's. The held toy runs used the
pin with this reviewer's rerun switch added (`e535cb9fe`, `ha1/local.ts` only). Mac only, toy sizes; every time is
diagnostic and taken from `date`. Two private images, each built once and reused by ID: the base's `0113b1b035ac`
(build inputs `269810618fb1`) and the pin's `b56416bc661f` (`763171c207aa`, the builder's and the merge candidate's
inputs). The builder's gates and reasoning were not taken as evidence. Finished 2026-11-30 16:19 EST.

## Verdict

**Fit to merge into the one branch with every option off? Yes.** Every check with every option off equals the base
(`65a851d1b`, not moved), in my own runs on each side's own image:

- stored-function identities 70 of 70 in 8 writer settings, **no new key**;
- the key gate's paired native log, replies and key store identical, with and without removals, sealed and unsealed;
- the gateway suites with exactly the one branch's one known error;
- the SDK suite (489 and 494);
- the 13 live files (53 of 53 on the base; 53 of 53 on the pin with save-wire; plain 52 of 53, the miss being a
  cross-clock timing bound that also passed 5 of 5 on a fresh pin stack, R7-1);
- the SDK's requests, every journal page request equal to the base's with only run-to-run names masked;
- the options-off held gate with the ID scan, and the 200-form gate, both passing with their published counts.

The one behaviour that still differs with every option off is the route's refusal of a page past 16 MiB of text, and
the SDK now reads on: on a stack the base and the pin both give the page of 1,000 and the source position 1,100.

**B1, B2 and B3: confirmed fixed.**

- **B1**: the SDK reads a refused page on to the caller's limit or the feed's end, in both loops and both replica
  sources. My `review6-journal-page.test.ts`, unchanged, on the pin's stack: 1,000 and 1,100. My new P1 to P4: 600
  randomized feeds against an unbounded read, 0 duplicates, 0 gaps, never more or fewer than asked while the feed goes
  on, including 6,881 refusals of a continuation request and 183 feeds that grew mid page-down.
- **B2**: my S1, unchanged: 0 of 24. My new S2: 240 seeds, both orders: 0 with both, and every losing side refused as it
  should be. No other writer of the older build that a scheduled release depends on can land beside a re-stamp.
- **B3**: the page names `stamp6b` as the stack gate and says what R6-3 compares and what it does not (the calendar).

**The changed check** (the builder's `journal-bounds` case now expects the whole feed, not the short page): accepted; the
old expectation was B1.

**No new finding against the line.** Two notes: R7-1 (Low, the one branch's SDK suite: a timing bound across two clocks
that missed 3 times in one fifteen-minute window) and R7-2 (Information: a promotion between a refused request and its
continuation can make the replica rebuild, as a lagging gateway already can on the base).

**How sure: high.** The page-down is 54 lines, read in full and tested against a model on 600 feeds plus a real stack,
and every options-off check ran on both sides today. The options-off verdict was sent to the coordinator after the
base's timing reruns ended (16:03), before the base's recording finished; the recording and the comparison since then
agree with it.

**One recommendation: merge with every option off now, with the standing gate of section 3.**

## 1. Findings

| # | Severity | Finding | Reproduction and numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- |
| R7-1 | Low (the one branch's SDK suite, not this line; options off) | `commit-fast.test.ts`, "binds a new indexing job and timing samples", asserts that the gateway's index duration (`completedAtMs - requestedAtMs`, the gateway JVM's wall clock in the stack's VM) is at most the Mac's `performance.now()` elapsed time plus 5 ms. Two clocks on two machines: a small rate difference over a 2 s index wait passes 5 ms | Missed 3 times on the pin between 15:03 and 15:18 (2,071 against 2,064.6 ms; 2,035 against 2,030.0; 2,025 against 2,021.6), then passed 5 of 5 on a fresh pin stack at 15:26 and 5 of 5 on a fresh base stack at 16:02. The test, `DatomicClient` and the gateway's index route are identical at the base and the pin (the gateway differs only in `journal.clj`) | Compare the gateway's duration with a bound on the gateway's own clock (the gateway's own elapsed time for the request), or let the slack grow with the duration (for example 5 ms plus 1 %). Until then the gate reruns a miss of this one assertion on a fresh stack |
| R7-2 | Information | `journalPage` returns the last reply's `head` with every transaction held. If the gateway behind the client changes between a refused request and its continuation (a promotion) and the new one's head is behind the positions already held, the page carries positions past its own head | P4 in `review7-journal-page.test.ts`: head behind by 1 to 3: 240 of 240 pages refused by the replica's own follow check (positions past the head), so the replica invalidates and rebuilds; head on or past: 320 of 320 exact; 0 silent. The base rebuilds the same way when a lagging gateway answers the replica's next feed ("Feed regressed"); the plain path's readers take the short page as the end, as with any lagging gateway | None needed for the merge. If wanted: return the largest `head` of the replies; P4's "behind" case then gives an exact page |
| Y3, Y8, Z4, U8 | as in the sixth review | Open with their owners; not part of this round | — | Sixth review, sections 2.5 and 2.7 |

## 2. Question by question

### 2.1 B1: the page-down (question 1)

**The code.** `journalPage.ts`: `journalRequest` sends the request; on 413 `JournalPageTooLarge` it asks again with
`limit = maximum`, and throws if `maximum` is missing, not an integer, below 1, or not below the limit it asked.
`journalPage` returns the first reply as it is when it was answered whole (`asked === limit`). After a refusal it keeps
the transactions it holds and asks for the rest from the last one's position (`waitMs` 0, the whole remainder each time,
itself asked down again if refused), until it holds the caller's limit or a reply comes back shorter than the limit
that reply was asked for (the feed's end at that gateway's head); a declined reply declines the page. It returns the
last reply with every transaction held. Readers: `getTransactionsAfter`'s plain path, `replica/source.ts` (the caller's
limit) and `replica/inlineSource.ts` (`min(limit, 16)`, `replicaRows` and `validAt` kept on every request). The bounded
loop asks through `journalRequest` and now ends only on `"end"` or with the caller's limit held; the gateway answers
`"limit"` only when the page holds the limit asked (`journal.clj` 72), so without a refusal the loop ends exactly where
it did. The adapter's plain path reads only `transactions` and `declined`; the timed replica source records clock ends
per raw reply in its transport, so keeping only the last reply's other fields loses nothing. The three core readers
(`Materialization.ts`, `EntityValidation.ts`, `Derivation.ts`) are unchanged: `packages/core` has no diff.

**Without a refusal, the requests are the base's, by reading.** Plain path: `{after, limit, waitMs}`, timeout
`max(30000, waitMs + 5000)`, one request: as before. Inline source: the same body object, as before. Bounded loop: the
same body and the same timeout (`first ? waitMs : 0` in both). By recording: section 2.5.

**Confirmed, on a stack.** My `review6-journal-page.test.ts`, unchanged since `6695c087d`, on a fresh dev stack of each
side's own image, 1,100 transactions of 4 values of 5,000 characters:

| | Pin (`ea068010e`) | Base (`65a851d1b`) | The merge candidate, sixth review |
| --- | --- | --- | --- |
| The route, a page of 1,000 | **413**, `maximum` 690 | 200, 1,000 transactions | 413, `maximum` 690 |
| The SDK's page of 1,000 | **1,000** (next 1,000) | 1,000 (next 1,000) | 690 |
| The whole feed in pages of 10 | 1,100 | 1,100 | 1,100 |
| `Materialization.currentSourcePosition` | **1,100**, the last position | 1,100 | 690 |

**What the builder did not test, by my own tests** (`act10/review7-journal-page.test.ts`, in process against the pin's
SDK; a model of the gateway's route: journals at random positions with gaps, sizes at random with 5 % of them alone past
the bound, a random bound, a refusal after transaction i > 0 exactly as `journal.clj` decides it, an examine bound for
bounded pages, and, in half the feeds, a feed that grows by 1 to 5 entries after 30 % of the requests, refused or
answered). Every answer is checked against an unbounded read of the same feed: positions strictly increasing, a prefix of
the unbounded read (so no duplicate and no gap), never more than the limit, and when shorter than the limit, every
journal up to the head the last answered reply carried.

| Test | What | Result |
| --- | --- | --- |
| P1 | The plain path (`journalPage`), 400 randomized feeds | **400 of 400 right.** 378 feeds refused at least once; 14,918 requests, 14,140 of them continuations, **6,881 refusals of a continuation request** (asked down again from the same position); 183 feeds grew during the page-down; 316 feeds held a transaction past the bound served alone; 185 ended short at the feed's end. The 22 feeds with no refusal sent exactly one request, `{after, limit, waitMs: 0}`; every continuation has `waitMs` 0 |
| P2 | A refusal naming `maximum` 0, -1, 2.5, 5 or 6 (not below the limit 5) or none | the read fails with the gateway's 413 after **one** request: no retry, no loop |
| P3 | The bounded loop through the real adapter (`getTransactionsAfter`, `boundedJournalPages`) against an HTTP fake of the same model, 200 randomized feeds, examine bounds 1 to 40 | **200 of 200 right**: 6,526 requests, 2,490 refusals, 92 short at the feed's end; the caller never got more than its limit, never fewer while the feed went on |
| P4 | The replica's two sources at a promotion: the gateway behind the client changes after the first answered page that followed a refusal, the new one's head the last position served plus -3 to +3; 40 feeds each, both sources | head on or past the last position served (0 to +3): **320 of 320 exact**. Head behind it (-1 to -3): **240 of 240 refused by the replica's own follow check** (positions past the page's head, because the page carries the later gateway's head), so the replica invalidates and rebuilds. **0 silent** |

So: the feed growing mid page-down, a refusal on the continuation itself with a smaller maximum, a single transaction
over the bound (returned alone; it is never refused, since the gateway refuses only after transaction i > 0, and the
loop advances by at least one transaction per answered request, so it cannot spin), the bounded loop's caller (never
more, never fewer than its limit while the feed goes on), the seam (no duplicate, no gap in 600 randomized feeds against
an unbounded read): all hold. A `maximum` of 1 is an ordinary answer (one transaction per request, each advancing); 0 is
never sent by `journal.clj` and fails the read at once if it were.

**At a promotion** the only outcome that differs from a single request is P4's "behind" case: a rebuild, never a wrong
page. The base reaches the same rebuild when a gateway behind the replica answers its next feed ("Feed regressed"), so
this is not a new class of outcome; it is Information (R7-2).

### 2.2 The changed check (question 2)

The fifth round's `journal-bounds` case expected the page of 2 the fake gateway allowed as the answer to a request for
1,000; it now expects the whole feed, in both loops, with the request sequence `[0, 1000]`, `[0, 2]`, `[4, 998]`,
`[4, 2]`, `[91, 996]` for the bounded loop. **Accepted.** The old expectation was B1 itself (a shorter page returned as
the answer); the new one is the property the core's readers need, and the builder's other new cases (a page exactly on
the bound answered in one request with the base's body; a single transaction over the bound served alone and the feed
going on) add, they do not weaken. My P1 to P3 check the same property over 600 random feeds.

### 2.3 B2: the re-stamp beside an old build's writers (question 3)

**The fix.** The re-stamp's commit now also carries an `EntityState` guard on the release log (its live rows as read)
and on the calendar root (`join-calendar`, its row as read, or none).

| Test (at the pin, the stamp tree `comment`) | Result |
| --- | --- |
| My `review6-stamp.test.ts` S1, unchanged, 24 seeds | **0 of 24 with both landed** (8: the `schedule` first, the re-stamp refused; 16: the re-stamp first, the `schedule` refused); in every seed where the `schedule` landed, the account is left owing it and not re-stamped |
| My new `review7-stamp.test.ts` S2: 240 seeds, both orders (the re-stamp first in even seeds), either side given a head start of 0 to 40 turns, every store yield from 1 to 6 | **0 of 240 with both**, 0 with neither; 87 the `schedule` only, and in all 87 the re-stamp was refused with `RestampRefused` naming the scheduled release; 153 the re-stamp only, and in all 153 the `schedule` was refused |
| The builder's `round6` R6-6, 200 seeds | 0 with both (69 and 131) |

**Any other writer of the older build beside a re-stamp.** By reading the one branch's build (`65a851d1b`, which keeps
the calendar as one whole row) and this one:

| Writer of the older build | What it writes | Beside a re-stamp |
| --- | --- | --- |
| Publish | a release record (release log) and its notice event | refused: the release log is now guarded; `round6` R6-2 (exactly one of the two commits) passes at the pin |
| `schedule` | a release (release log), the calendar root | refused: both guarded (S1, S2) |
| The tick (`advance`) | the calendar root (the due instant off the front, always), the CLOCK slot, and a notice event when a scheduled release is due | refused: the calendar root is guarded |
| Settlement (values and notices) | frames, progress rows, ledgers | cannot matter: the re-stamp refuses while anything is owed, and a settlement only reduces what is owed; one that commits between the re-stamp's read and commit settles a release the re-stamp already refused for |
| A joined save (through the account) | source facts, the CLOCK slot, and the calendar when it adds an instant | the one branch's build rewrites the whole calendar row, so such a save between the re-stamp's read and its commit refuses the re-stamp's commit (it tries again); after the re-stamp the old build's joined save stops on its own stamp assertion (sixth review, section 2.4). With this line's bounded rows a save can add an instant to a leaf without touching the root: that is the calendar caveat B3 states (the old build's instants stay after a re-stamp, in any order) |
| A plain store save, a read | source facts | lands: a store save carries no stamp and goes on across builds by design. Harmless |

**Confirmed.** Nothing the older build writes that a scheduled release depends on can land beside a re-stamp.

### 2.4 B3: the page (question 4)

Section 0.E of `PUBLISH-BESIDE-SAVES.md` at the pin: names `stamp6b` (`act10/stack-stamp6.ts`, 15 assertions) as the
stack gate for Y2, and 0.D's table now marks `a10stamp6` as a record, not a gate. It says what R6-3 compares (after the
re-stamp, the account's `join-meta`, meaning the stamp, the census and the epoch, and its enrolment index, equal a
fresh enrolment's under the new build) and what it does not (the calendar: a held account's calendar keeps the
instants the old build's date rules computed, each removed at its own tick, and a subject's next save adds its instants
under the new rules). It also withdraws the `r3c6` note. **Confirmed.**

### 2.5 Options off, against the base (question 5)

| Check (base `65a851d1b` against the pin, my own runs) | Result |
| --- | --- |
| Stored-function identities, `int5/idents.sh` in 8 writer settings (base, server, server-wide, server-wide-hints, serial-retire, owner-head, questions, prefetch), both trees on the base image by ID, `int5/compare-idents.py` | **70 of 70 equal in every setting; 0 differ, 0 missing, 0 new keys** ("DX-XQ10_IDENTS_COMPARE equal") |
| The key gate's paired phase (`b2-keys/gate.sh`, `B2_GATE_PHASES=paired`, base `65a851d1b`), with removals and with none, unsealed and sealed | **native log identical, replies identical, key store after a shred pass identical** in both workloads: 651 and 696 datoms with removals, 647 and 697 without; the same SHA-256 on both sides, and the same as the sixth review's |
| The gateway suites (group, feed; and the journal page suite on the pin), each side's tree on its own image | base 17 tests, 363 of 364 assertions; pin 18 tests, 370 of 371; **each exactly one error, `feed-test`'s `http-route` at `json.clj:82`**, the one branch's known error; `journal-page-test` passes |
| The SDK suite (`packages/datomic`, `vitest run`) | base **489** passed, 53 skipped; pin **494** passed, 53 skipped (+3 `journal-bounds`, +2 `replica-source`) |
| The 13 live files (`journal-fast`, `adapter`, `commit-fast`, `head-version`, `clock-order`, `read-pins`, `position-regularity`, `strict-order`, `w0-page`, `layout-unsupported`, `route-equivalence`, `cache-budget`, `predecessor`), a fresh dev stack each, plain, recorded through the proxy | base **53 of 53**; pin **52 of 53**: the one miss is `commit-fast`'s index timing bound (next row, R7-1) |
| The 13 live files with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, straight to the gateway | pin **53 of 53** |
| `commit-fast.test.ts` alone, fresh stacks, straight to the gateway | pin: 1 of 3 at 15:17, then **5 of 5** at 15:26; base: **5 of 5** at 16:02. Every miss is the same assertion, the gateway's index duration against the Mac's elapsed time plus 5 ms: 2,071 against 2,064.6 ms, 2,035 against 2,030.0, 2,025 against 2,021.6; all three fell between 15:03 and 15:18. The test, the client and the gateway's index route are identical at the base |
| The SDK's requests against the base's, request for request (`compare-masked.py`, `compare-narrow-base7-pin7.out`) | base **26,687**, pin **26,684** requests, 23 tests in both runs, none in only one. **Every journal page request equal with only run-to-run names masked: 1,417 on each side**, replies 1,416 × 200 and 1 × 409 on each side, **no 413**. By test: 13 equal with names masked; 3 more with numbers masked (positions, timeouts); 5 more with the time-based IDs and hex clocks packed inside row texts masked. The other 2: `da01` (`adapter.test.ts`; two writers released by one barrier, `Promise.all`: on the base `a` was sent first and `b` retried, on the pin the reverse; 57 requests and every status equal on each side) and `dx2-index` (the pin's `commit-fast` miss: the test stopped after 4 of its 7 requests, and those 4 are equal) |
| `g4off-7`: the held gate, every part, every option and permission off, the ID scan (`toy7.sh`, the pin's image by ID) | **pass**: 49 Publishes, 512 positions and 4,096 pinned reads between read and record, 117 racing saves checked (104 before, 13 after), **6,764 notices in order**; the scan: 46,000 transactions, 44,739 ordered saves, 4,541 other IDs, **0 inside a save block, 0 duplicates** |
| `r3c-7`: ACT6's gate at 200 forms (`toy7.sh`, the pin's image by ID) | **pass**, the earlier counts: 72 subjects, 4 stops (1 inside a ledger's parts), notices 14,400 / 7,200 / 21,672 delivered, 0 twice; 2 parts per ledger; the independent rule 72 / 42,720 / 14,400; 76 value and 510 notice frames, at most 7,995 and **7,993** us (8,000 in my sixth-review run of the same gate: the largest frame varies with the data, as the builder's withdrawn note now says); the definitions table as before (619,097, 938,509 and 1,233,297 B inline; refused over the 1 MiB value; about 3,540 B by reference) |

**The builder's masks, checked.** The builder masked numbers, IDs packed inside row texts and whether a query carries a
cached `basisT`, and found 22 of 22 tests equal. In my two recordings:

- **`basisT`**: the client adds it only when a request's basis position equals its own last commit's position
  (`DatomicClient.ts` 654-660, unchanged). The number of queries carrying it is the same in every test on both sides
  (1,426 in all: `routes` 669, `b6-cache` 640, `dxb4` 100, `read-pin` 10, `b5-page` 4, `dxb10-duplicate` 2, `da01` 1),
  and no test needed that mask.
- **Packed IDs**: they are the time-based ULIDs and hex clocks inside row texts (`2001a01`, a ULID, hex fields).
  Masking exactly those, and not tokens in general, makes the same 5 tests equal.
- **Numbers**: needed in 3 tests (positions, timeouts), never for a journal page request: those are equal without it.

So the masks hide nothing here. The one request the line can change, a journal page, is equal with no mask beyond
run-to-run names; every other difference is a clock, a time-based ID, a position or the order of a race. A number mask
could hide a changed `limit` in a journal request, so the gate compares journal page requests with names masked only
(section 3, step 5).

**The held gates' conditions** are the builder's: `toy7.sh` runs the held runner with
`TRIPLEX_DATOMIC_FAST_PATHS=save-wire` and the gate's own settler settings (`TX2_SETTLE_FRAMES=bytes`,
`TX2_SETTLE_PRECONDITION=progress`, `TX2_NOTICE_LEDGER=parts` for `g4off-7`), as in the sixth review; the line's
options and permissions are off.

**No new key; nothing moved; nothing missing.** With every option off the pin differs from the base in one behaviour,
as in the sixth review: a journal page past 16 MiB of text is refused by the route (413 with `maximum`); the SDK now
reads on to the caller's limit, so a reader gets the base's answer (section 2.1). No test of the SDK's suite reaches 16
MiB (no 413 in either recording).

## 3. The standing gate for the merge

Each step on the head's own image by ID, with every option off unless named; the base is the one branch's head at the
time.

1. **Stored-function identities** (`int5/idents.sh`, 8 writer settings, `int5/compare-idents.py`): 70 of 70 equal in
   every setting, 0 missing, **no new key**.
2. **The key gate's paired phase** (`b2-keys/gate.sh`, `B2_GATE_PHASES=paired`, the base commit): native log, replies
   and key store after a shred pass identical, with and without removals, unsealed and sealed.
3. **The gateway suites** (group, feed, journal page): exactly the base's one error, `feed-test`'s `http-route` at
   `json.clj:82`.
4. **The SDK suite** (`packages/datomic`, `vitest run`): every case passes (494 at this head).
5. **The SDK end to end**: the 13 live files that run to a verdict on the dev stack, a fresh stack each, plain and with
   `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, 53 of 53 each, and the plain run recorded through `rec-proxy.mjs` and compared
   with the base's request for request (`compare-masked.py`): every journal page request equal with only run-to-run
   names masked, no 413, and every test equal under the masks this page names or differing only by a named race.
   `commit-fast`'s index timing bound compares the gateway's clock with the Mac's within 5 ms; a miss there is rerun on
   a fresh stack, and the step needs it to pass (R7-1).
6. **The page bound against a stack**: `review6-journal-page.test.ts` with 1,100 transactions of 4 values of 5,000
   characters: the route answers 413, the SDK's page of 1,000 holds 1,000, the materialization's source position is the
   last position.
7. **The line's in-process suites** (`act10/*.test.ts`, `actv-lazy/join/*.test.ts`, `held.test.ts` under
   `--experimental-transform-types`, the stamp trees for `round6` and `review6-stamp`), with my `review7-stamp.test.ts`
   S2 and, in `packages/datomic`, my `review7-journal-page.test.ts` (P1 to P4).
8. **On the toy stack**: the options-off held gate with the ID scan, and ACT6's gate at 200 forms; `stamp6b`
   (`stack-stamp6.ts`, 15 assertions) when the stamp code changes.
9. When it reaches the one branch: the writers' audit (`rd7/audit-gate.sh`) over the gate's databases.

## 4. What held, with counts

- **The line's in-process suites at the pin** (`act10/*.test.ts`, `actv-lazy/join/*.test.ts`, my S2 copied in, the
  stamp trees for `round6` and `review6-stamp`): 143 tests, 136 pass, 5 skipped (`review4` W8c and W8d by design;
  `review5` V2, V2b and V2c, which need the previous round's tree), 0 assertions failing. Two files do not load under
  node's runner, as on every head: `review6-journal-page.test.ts` (a vitest file, run on stacks above) and
  `held.test.ts` (3 of 3 under `--experimental-transform-types`). `round6` R6-1 to R6-6 and `review6` C1, C2 pass.
- **B1:** P1 400 of 400 feeds, P2 6 of 6 refusals failing at once, P3 200 of 200 bounded feeds, P4 560 feeds with 0
  silent; the builder's `journal-bounds` and `replica-source` cases in the SDK suite; my stack test on the pin (1,000;
  1,100) and the base (1,000; 1,100).
- **B2:** S1 0 of 24; S2 0 of 240 (87 and 153); R6-6 0 of 200 (69 and 131); R6-2 exactly one of re-stamp and Publish.
- **Options off:** 70 of 70 identities in 8 settings, 0 new keys; the paired phase identical; the gateway suites with
  the one known error on both sides; the SDK suite 489 and 494; the 13 live files 53 of 53 (base plain, pin
  save-wire) and 52 of 53 plus 5 of 5 on the missed file (pin plain); 1,417 journal page requests equal on each side,
  no 413; `g4off-7` and `r3c-7` pass with their published counts.

## 5. What I did not test

- **B1 at production sizes**, and how often a production window of 1,000 transactions passes 16 MiB of page text: a toy
  stack (1,100 transactions of 20,000 characters) and in-process models only.
- **The replica's two sources against a real refused page on a stack**: in process only (P4, and the builder's
  `replica-source` cases); no stack test drives a replica across a 413. A real promotion (a transactor failover between
  a refused request and its continuation) was modelled, not staged.
- **A gateway that answers a continuation from an older database value than the refused request's** other than by a
  lower head (P4 models only the head).
- **The bounded loop with `"time"` stops** in the model (it models `"entries"`, `"limit"` and `"end"`).
- **B2 on a stack**: in process only (S1, S2, R6-6); the builder's `stamp7` stack run was not rerun.
- **Writers of builds between the one branch and this pin** (the fifth and sixth rounds' builds) beside a re-stamp:
  by reading only; none was ever deployed.
- **The SDK's whole live suite in one run**: as in the sixth review, a JVM of the dev stack runs out of Metaspace (160
  MiB cap) during `reach.test.ts` on either side, so `reach`, `layout-differential`, `concurrent-commits` and
  `history-grouping` have no verdict here; the 13 other live files were run on both sides.
- **The line's other stack runs** (`g4` with permissions on, `s4`, `g4grp`, `g4res`, `g4k`, `w4`, `r3stack`,
  `r3kill`, `r1`, `r2`): not run by me in this review or the sixth; the builder's runs only. Of the stacks, I ran the
  options-off gate with the ID scan, the 200-form gate and the page test.
- **The writers' audit** (`rd7/audit-gate.sh`): not on the one branch.
- **Y3, Y8, Z4, U8**: open with their owners, unchanged since the sixth review; not retested.

## 6. How to run

```sh
# In process, the SDK (copy into packages/datomic/test of a checkout at the code under review):
ACT10_R7_OUT=<file> npx vitest run test/review7-journal-page.test.ts      # P1 to P4 (B1)
# In process, the stamp (the stamp trees from act10/stamp-trees.sh):
STAMP_A=<trees>/comment/lab/experiments/EXP-DX1 \
  node --experimental-strip-types --test lab/experiments/EXP-DX1/act10/review7-stamp.test.ts   # S2 (B2)
# Against a gateway (copy into packages/datomic/test; a stack from engine.mjs up --lane datomic --slot dev):
ACT10_R6_TRANSACTIONS=1100 ACT10_R6_CHANGES=4 ACT10_R6_VALUE_CHARS=5000 ACT10_R6_OUT=<file> \
  DATOMIC_INTEGRATION=1 DATOMIC_GATEWAY_URL=<url> npx vitest run test/review6-journal-page.test.ts
```

The private scripts (`agents/DX-ACT10/r7/`): `prep7.sh` (dists, SDK suite, both images), `idents.sh`, `gw.sh`,
`e2e-files.sh` with `rec-proxy.mjs` (the 13 live files, every request recorded), `compare-requests.py` and
`compare-masked.py` (the comparison under named masks), `y6.sh`, `toy7.sh`, `e2e-rerun.sh`, `chain7.sh`, `chain7b.sh`.

## 7. Cleanup

From a listing at 16:16 EST (`docker ps -a --filter label=tx2.holder=DX-ACT10`, and by the names `tx2-dxact10-*`,
`tx2-datomic-dev`, `tx2-datomic-s1`): no container. Removed by exact name: the volumes `tx2-datomic-dev-data` (created
16:10:37 by this review's base page-test stack start, `--fresh`) and `tx2-datomic-s1-data` (created 16:02:12 by this
review's base timing reruns); no container used either. Removed by ID: this review's images `b56416bc661f` and
`0113b1b035ac` (no container used them). After: 0 containers, 0 volumes, 0 images of this review. Deleted by literal
path: the stamp trees, and the six seed folders `route-equivalence.test.ts` leaves in the run checkout (three from my
sixth review's runs, three from this review's; five moved into the evidence folder before the held gates, whose runner
refuses untracked files, and the last one after the base's run). The run
checkout (`dx-act10-run`) is back on its local branch `local/dx-act10-r7` (`e535cb9fe`, the pin with the rerun switch;
not pushed), with no untracked file. The evidence is in `agents/DX-ACT10/r7/` (the recordings compressed).
