# Fourth review of `TX2_DERIVED_SEAL`: the builder's fourth round at `8ad6ede88`

Reviewer DX-ERA5, 2026-11-30 (started 10:20 EST, this page closed 13:45 EST; runs waited for shared heavy slots for most of that time). Pin `origin/exp/DX-ERA4-derived-copies` at `8ad6ede88`
(code `843d96ecb`); base: the one branch `origin/exp/DX-INT1` at `65a851d1b`. This branch was fast-forwarded to the pin;
no line of code under review was changed (tests and a page only). Mac, toy sizes, every time on this page diagnostic.
The builder's gates and its page were read, never taken as evidence: every number below is from a run of this review.
Evidence: the lab evidence folder, `DX-ERA5/r4.tar.gz`.

## Verdict

**Fit to merge into the one branch with every option off: no, not as pinned.** The derived line's own code is clean
with every option off (the pin's stored log, replies and key store identical to the one branch's; its stored functions equal to the removal head's, 68 of 68 in each of 8 writer settings), but the
pin does not merge (16 files conflict), and it carries the removal line at `eba14e02d`, whose SDK sends a request the
one branch's does not with every option off and fails 5 of its own tests, and whose stored functions are not the one
branch's (section 1, section 6).

**Turning the option on, on any database, needs all of these first:**

1. the merge done in the order of section 1, and every options-off gate of section 1 and section 6 passing on the
   merged head;
2. no subject that can be stopped for good: the parts cap priced with the real closing piece and enforced at the
   Publish, with the retired-item archive on (section 3), or deferred retraction under its four conditions;
3. `TX2_NOTICE_LEDGER=whole` refused under the option (section 5);
4. every deep database declares its subject boundary before its first protected value, and a database without one
   refuses deep places under the setting (F3), the declaration refused while a protected value lies outside every
   subject (F4), and a derived write's account bound to the document's account, not to the account the write claims
   (F5);
5. the re-sweep's work per pass bounded in the values it checks, not only in the records it reads (F6);
6. every gateway of a database on this build, and the setting declared again after any restore of an older backup (the
   builder's admissions, unchanged).

**The standing gate it needs** (one runner, on the merged head, both removal boundaries, passing only on exactly the
listed failures): the options-off identity checks of section 1 (paired log, replies and keys; identities in every
writer setting; suites; the SDK suite, its request-for-request comparison and its end-to-end runs plain and with
`save-wire`); the option's in-process attacks (`attack5.clj` to `attack9.clj` cases, `attack8.clj`), `fuzz7` at 20,000
schedules or more, gate (e) at 20 runs with a harness whose points fire once (section 4); the writers' drivers
(`one-subject.ts` in both formats, `ledgers.ts` edge and remove cases at the cap, `deep-remove.ts`, `calendar.ts`,
`removed-kept.ts`); `cap.ts` as a unit test of the sizing; and the two-gateway privacy stack of section 7. Expected
failures, named, and nothing else: `feed-test` `http-route` (1 error, as on the one branch), the domain oracle's
`C91`, `C92`, `C128` (as on the one branch), and `era3e9-on`'s two E9 violations (the derived copy written in clear without the option; section 2).

## 1. Fit to merge into the one branch with every option off (question 1)

**Not as pinned.** What the pin would bring to the one branch is three lines, not one: the removal line at
`eba14e02d` (merged as `898ce90e7`; the removal line has moved on since, and is not on the one branch), DX-ACT9's
account tickets (`main.clj` `source-ticket!`, `touched-fields`; not on the one branch), and this line. Measured, every
option off, the same runtime image by ID for both (`sha256:21a67288…`, only the mounted gateway sources differ):

| Check | Pin `8ad6ede88` against the one branch `65a851d1b` | Run |
| --- | --- | --- |
| The merge | **16 files conflict**: 8 of code, 23 hunks (`main.clj` 6, `storage.clj` 4, `envelope.clj` 3, `reply.clj` 3, `DatomicStorageAdapter.ts` 3, `failures.clj` 2, `privacy.clj` 1, `subject_save.clj` 1); the recorder (`recorded.ts` 5, `ledger-parts.ts` 1: the one branch's retired-item archive and Publish cap meet this line's sealed parts and named stops); 6 lab files | `git merge-tree 65a851d1b 8ad6ede88` |
| Stored log, replies, key store | **identical**: native log after the one branch's normalisation (651 and 696 datoms with removals, unsealed and sealed; 647 and 697 without), every reply, the key store after a shred pass (0 and 5 keys; 0 and 10) | the one branch's `b2-keys/gate.sh` phase `paired`, both sources (`r4/b2paired`) |
| Stored-function identities, 8 writer settings | **66 of 70 equal in each, 0 differ; 4 missing** (`index-hints` `general-code`, `general-ident`, `subject-code`, `subject-ident`: the one branch's later work, not in the pin); **2 new keys**: `removal-scope/fence-code`, `removal-scope/fence-ident` (`:triplex.removal/fence-v1`), the removal line's. Against the removal head it merged (`eba14e02d`): **68 of 68 equal in every setting**, so this line adds and changes no stored function | the one branch's `int5/idents.sh` and `compare-idents.py` (`r4/idents`) |
| The gateway's suites | the pin's 10 namespaces: 76 tests, 71,170 assertions, 0 failures, **1 error, `feed-test` `http-route`**; the one branch's 14: 92 tests, 236,380 assertions, 0 failures, the same one error. The pin lacks 4 suites the one branch has (`cross-index`, `omit-protected`, `question-reader`, `sweep-shapes`) | `r4/suites-pin`; `r4/b2paired/suites-this` |
| The SDK | **not the one branch's with every option off**: an extra request before a client's first optimistic commit; its own suite 5 failed (section 6) | `vitest run` (`r4/sdk-suite-pin.log`) |

So the derived line's own part is clean with every option off (the paired runs; no stored function of its own), and what blocks the
merge is what it carries: unresolved conflicts, the removal line's SDK as of `eba14e02d`, and stored functions that
are not the one branch's. The order that works is the one the builder names: the removal line lands first (with
`d76b55e68` and the load-race fix of 15.7 item 17), then this line takes that exact head and the one branch's
recorder, resolves, and the options-off gates above run again on the merged head, plus the SDK's request-for-request
comparison and its end-to-end runs.

## 2. The third review's findings, the builder's expected failures and its changed checks (question 2)

**Each finding of `REVIEW-3.md`, by my own test on the pin** (both removal boundaries unless said):

| # | Third review's finding | Test, this review | Result | Ruling |
| --- | --- | --- | --- | --- |
| T1 | One removal in the deep format stopped the account | `deep-remove.ts`, in process (`r4/deep-remove`, 11:15 to 11:24 EST; the removal is database-wide there) | the second release's settlement stored and recorder recorded; subject 0's 2 parts opened as removed after the removal, then 202 items in generation 1; subject 1 202 items in generation 0; 39 then 54 packets | **closed** |
| T2 | One subject's full ledger stopped the account | `ledgers.ts` `edge:1780,1795,1796,1800`, `shrink:1700:100`, `lone:1800`, `remove:400` (`r4/ledgers-edge`, `ledgers-lone`) | over the cap the subject alone gets `LedgerFull`; `lone:1800`: only the lone subject stopped, the second subject recorded and delivered; `remove:400` recorded at two later releases, X in a new generation | **closed** for the account; the subject's own stop can be permanent (section 3, F1) |
| T3 | The root check accepted a root that is not the subject's | `attack7.clj` d1 (`r4/cases7-log`, `cases7-commit`) | a second root: refused 400; no root: the gateway finds the root, the record opens as removed; the same number in another account: sealed under that subject's values by a call that names no account, and refused when stored in the first account's page (409) | **closed** at the subject's own place; open where the write names another account or no boundary exists (F3, F5) |
| T4 | The walk reached other subjects and missed entities pointing at the subject | `attack7.clj` d2 under the boundary | each record names its own subject's 2 values; a protected value on a shared entity or on an entity that only refers to a subject refused 409 `ProtectedValueOutsideSubject`; another subject's removal leaves this subject's records | **closed** for values written after the declaration; open for values written before it (F4) |
| T5 | The re-sweep held every removal and sorted them each second | `attack9.clj` r9 (`r4/resweep9`, the real `resweep-one!` and the real key check on the file authority, 10,000 removal records due a day ago, each naming 1, 16 or 64 values; six passes) | the memory is gone (three positions held) and a pass reads at most 4,096 new and 4,096 rotation records, as built; but the values a pass checks are not bounded: 1 value a record, 1,808 to 8,192 checks and 78 to 928 ms a pass; 16 values, 28,928 to 131,072 checks and 1.6 to 9.6 s; **64 values, 115,712 to 524,288 checks and 7.4 to 30.4 s a pass**, about 58 us a value (Mac, diagnostic) | **closed for the number of removals; open for their size** (F6) |
| T6 | Seed 915's refusal (E4) | `attack7.clj` e4race7 (the removal builder's forced interleaving, 12 interleavings; `r4/e4race7-log`, `e4race7-commit`) | 48 oracles, 0 violations on each boundary (2 of 12 refused on each at the third review) | **closed** (the removal line's `383db77d1`, merged) |
| T7 | 22 content-free kinds and 3 ID fields took a protected value | `attack7.clj` b1 | **0 of 22** kinds and **0 of 3** ID fields accepted, each refused 409 `DerivedRecordUnsealed` | **closed** |
| T8 | Conflicts with the one branch | `git merge-tree` | 16 files (section 1) | **open** |
| fuzz | the deep-layout fuzzer under the declared boundary | `attack7.clj` fuzz7, 1,500 schedules a run: seeds 811 and 812 (log), 911 (commit); 812 and 911 split the residual by whose value was removed (`r4/fuzz7-*`) | **4,500 schedules, 129,515 oracles, 0 violations**; a second root: every seal call refused 400 (3,434 calls, 0 sealed); records named in full from a removed value: 5,628 of 5,628 removed; at the real root from the subject's own value: 2,147 of 2,147 removed; in the two split runs, with no root from its own value 319 of 319 removed, and from its own value on an entity that points at the subject 214 of 214 removed. Still open, counted apart: records computed from **another** subject's value (the admitted residual: 1,214 at a real root in the three runs; 189 with no root and 139 on such an entity in the split runs), and records of one subject's content sealed for the same number in another account by a call naming no account (304 in the split runs), each refused when stored (the fuzzer's 409 oracle held) | **closed** for every record of a subject's own values at a place of its account; the residuals are F5 and the builder's 15.7 items 2 and 10 |

**The builder's expected failures: each is the named case, not a neighbour.**

| Expected failure the builder lists | Run here | What failed | Same as the one branch |
| --- | --- | --- | --- |
| the gateway suites' one error | the pin's suites (`r4/suites-pin`); the one branch's (`r4/b2paired`) | exactly 1 error, `feed-test` `http-route` (`ClassCastException`, `json.clj` 82), 0 failures | yes: the one branch's suites end with the same one error |
| the domain oracle, 133 of 136 | `python3 -I lab/oracles/domain/cli.py cases` on both trees | exactly `C128-err-cents-nan`, `C91-err-bytes-bom`, `C92-err-bytes-not-utf8` | yes, the same three |
| `era3e9-on`, 2 of 2 | `era5/e9.sh` (that phase alone, the gate's options: per account, no derived seal; `r4/e9-on`, 12:15 EST) | exactly the two E9 cases, "E9 derived copy recorded before the removal unsealed" and "... sealed" (TARGETS 7.3, a copy written in clear by a writer without the option, readable after the removal); 10 builder checks, 0 failed | not run on the one branch (the phase is the removal line's); this is the problem the option exists to solve, so it must stay red with the option off |
| W0's own tests | `vitest run` in `packages/w0` | none: 174 of 174 | |

**The two checks the builder changed in its own gates: both accepted.**

1. *`races.clj` setting case (`b0651e2eb`).* The oracle ("the setting accepts a sealed or content-free document")
   kept its meaning; its two hand-made documents (a receiver key naming origin `o`, a cursor `{"count": 1}`) were never
   a writer's, and T7 rightly refuses them now. The new documents are the writers' forms, and the refusal they used
   to stand for is asserted elsewhere: my own `b1` (0 of 22, 0 of 3 accepted, above). The real recorder's cursor,
   with its optional fields, is accepted in every `ledgers.ts` and `deep-remove.ts` run above.
2. *`derived.ts` T1 gate (`b41d85714`, `2576e6591`).* Accepted: the owner's ruling of 2026-11-25 keeps the
   expired-document notice, so its item ID must stay; the change counts it apart, still requires the removed date and
   the notice's version to appear nowhere, and narrows the ID to account A's notice archive and requires it there. What
   the ID tells: that the document had an expired-document notice owed (it is a hash of subject, rule, kind and
   document key), never the date.

**The builder also changed my own tests** (`era5/attack6.clj`, `attack7.clj`, `forms.ts`, `inproc.sh`): the deep cases
declare the boundary and name their account; `d2` now asserts the boundary's refusals instead of the walk's findings;
`r1` is replaced by a pointer to `resweep8`; `fuzz7`'s one oracle on a unit placed in another account now expects 409;
`forms.ts` names the ledger form either way. All accepted: each follows a design change, none weakens what the test
asked. Two consequences are covered here instead: `fuzz7`'s reverse-reference values now fall inside the declared
pattern `val:{n}:*`, so the fuzzer no longer reaches a value outside every subject (that is F4's case, by hand), and
`r1`'s question is asked again of the new design by `r9` (T5).

## 3. The parts cap (question 3)

**The cap is set by one frame: a ledger change retracts every old part beside the head change and the cursor change,
in one commit, and that commit must fit the writer's bound (`frames.ts` `frameBoundUs` = 8,000 us by the writer's own
estimate `bulkUs`: 3,500 us a transaction, 45 us a row, 5 rows an op plus 16, 70 us a KiB of wire). Nothing in the
gateway refuses it; the writer does, before it writes.**

**Computed with the writer's own code** (`era5/cap.ts`, new: the closing piece built by `ledgerChangeUnits` as the
recorder builds it, priced by `frameEstimate`; no database; `r4/cap-id26.jsonl`, `cap-id40.jsonl`). `ledgerPartsMax()`
is 10, sized with a cursor whose epoch has 26 characters, a head without `form: "units"` and 40-character row IDs. The
recorder writes a 64-hex epoch (the account's seal, the only form the setting accepts) and the store's row IDs have 26
characters. With those:

| Closing piece of a change of a k-part ledger | Test counters (event 3, 4,000 deliveries) | A deep account of a million subjects after four years (event 1,500, 4e9 deliveries, 4e7 packets) |
| --- | --- | --- |
| k = 10, nothing else | 7,963 us, fits | 7,968 us, fits |
| k = 9, plus the subject's generation written the first time (its first removal: a put) | 7,997 us, fits | **8,002 us, does not fit** |
| k = 8, plus a later generation (its second removal: a retraction and a put) | 7,997 us, fits | **8,002 us, does not fit** |
| k = 9, plus its kept set written the first time (T1: one held expired-document notice) | **8,010 us, does not fit** | **8,015 us, does not fit** |
| k = 8, plus a first kept set and a first generation in one event | **8,043 us, does not fit** | **8,049 us, does not fit** |

With the writer's own 40-character assumption every row is about 30 us higher (`cap-id40.jsonl`: a 10-part change at
the large counters is 8,003 us, which is the builder's "10 parts can never be changed again"); with the store's IDs it
fits by 32 us. **The end-to-end runs agree with the 26-character figures** (`ledgers.ts`, test counters, one subject,
its document dates removed between releases; `r4/removebig`, `removebig3`, ended 11:41 and 13:05 EST): 7 parts
(1,200 forms) and 8 parts (1,300) recorded at the next two releases in a new generation; 9 parts (1,500 forms, then a
release of 20) recorded too, 3 us under the bound by the table, the ledger rebuilt as one part of 21 items. My two
predictions of a stop at 8 and at 9 parts were both wrong (written in `predictions.txt` before the runs): the first by
pricing the first generation as a retraction and a put, the second by pricing 40-character IDs.

So:

1. **Which limit:** one frame, the head's: `ledgerPartsMax()` (10) bounds the parts, but it is computed for a different
   closing piece than the recorder writes: a shorter epoch and no `units` (smaller), longer IDs (larger), and none of
   the changes that ride in the same piece (`recorded.ts` 716-731: the generation when a removal restarts the subject,
   the kept notice IDs of T1, the retraction of a named stop). The split check prices the real piece and refuses the
   subject (`LedgerFull`) when it does not fit. The margin at 9 and 10 parts is a few microseconds and moves with the
   digits of the cursor's counters.
2. **A subject stopped for good.** At the counters of a large account: a subject with 9 or more parts at its first
   removal, or 8 or more at its second, gets `LedgerFull` at every later event, because the closing piece of any change
   retracts all its old parts (even when the new ledger is one part). At any counters: a subject with 9 or more parts
   when it first holds an expired-document notice (its document expires), or 8 or more when that and a first removal
   come in one event. Its notices stop; nothing retries it into success. With about 180 items a part that is from about
   1,260 to about 1,600 items, below the builder's 1,795, and it is the account's history, not one release, that fills
   the ledger (W0 keeps retired items).
3. **End to end, test counters, without removals** (`ledgers.ts`, the pin's default ledger form, which is parts under
   the option, `r4/ledgers-edge`, ended 11:13 EST): `edge:1780` and `edge:1795` recorded, 10 parts (1,781 and 1,796
   items); `edge:1796` and `edge:1800`: X `LedgerFull`, no ledger, no delivery; `shrink:1700:100` (1,701 items, then 100
   new forms): the second release gives X `LedgerFull` and its ledger stays at 1,701 items. The cap there is 1,795
   forms, as the builder found. A release of 1,501 forms on top of one of 1,500 is refused at the Publish itself (`r4/removebig2`:
   "its Publish record (1,391,910 bytes of operations) exceeds the 4 MiB request limit"): one release cannot carry a
   subject to the cap, but releases add up.
4. **What the publisher is answered:** the Publish of a release over the cap is accepted (200); nothing refuses it.
   The refusal is a row the recorder writes later, `recorded-stopped:<subject>` = `{code: "LedgerFull"}` in the notice
   archive, and the subject's deliveries of that release are not written. That is a typed, named stop, not an
   exception, and the account goes on; but in the two cases of item 2 it is permanent, and no request ever answers
   with it. A fact save of that subject is not affected.

**Is removing the cap by deferred retraction sound?** Deferred retraction: the head's frame names the new parts and
retracts no old part; the old parts (unreachable once the head moves) are retracted in the frames after. Sound, on
four conditions, each checked against the code:

1. **Order.** New parts are written first, unreachable (keys carry the new event, `ledgerPartKey(subject, event, i)`);
   then the head switches in one frame; then the old parts go. A reader reads parts by the head's event, so a reader
   pinned at any position sees one whole ledger, the old or the new (`readLedgers` checks count, length and hash).
   Retracting old parts *before* the head moves would break that; after is the only safe order.
2. **The list of old parts is durable in the head's frame** (in the new head, or the cursor), so a recorder stopped
   between the head and the retractions retracts them on the next turn. Without it they stay for good (a storage leak,
   not a privacy one: they are sealed under the subject's keys, and a removal still makes them unreadable).
3. **Retractions are idempotent:** a part already retracted (by a retry) is skipped, not retracted again.
4. **The setting's check accepts a write that only retracts derived parts** (`check-rows!` reads a write's new rows and
   its journal change records; today parts are retracted only beside the head's new row, and no test shows a write of
   retractions alone accepted: one must), and the kept, generation and stop changes stay in the head's frame, where
   they must be atomic with the switch.

It removes the cap from the frame entirely (the head's frame no longer grows with the parts) and the stuck state of
item 2. What it does not remove: every change rewrites every part (about 7.6 ms of estimated service a part, about
175 ms for 23 parts at 4,000 forms).

**The smallest safe change for version 0.1.** The one branch already holds the Publish line's retired-item archive
(`65a851d1b` `ledger-parts.ts` 120-140: under the account setting `archive` a ledger holds only the items in force, each
retired item a row of its own) and the cap at Publish (`TX2_LEDGER_CAP_AT_PUBLISH`). The pin's recorder conflicts with
both in the merge (`recorded.ts` 5 hunks, `ledger-parts.ts` 1). The smallest change I would accept:

1. **Under the option, the retired-item archive is on**, with its rows in the exact form the setting already accepts
   (15.5 item 1), so a ledger is bounded by what one release can owe a subject, not by history;
2. **`ledgerPartsMax()` priced with the real closing piece**: the 64-hex epoch, `form: "units"`, the largest counters a
   supported account reaches, the store's row IDs, and room for the generation, kept-set and stop changes that ride
   with it at their largest (by `cap.ts`'s method: 7 parts with room for a first kept set and a first generation
   together, fewer for later changes of both); a unit test that fails when the real piece of `ledgerPartsMax()` parts
   with those changes does not fit;
3. **the cap at Publish computed from that sealed capacity** (15.5 item 5 says it is not), so a release that one
   subject could not be recorded under is refused at the Publish, with a typed answer, instead of accepted and stopped
   later.

With those, the cap counts items owed at once (about 7 x 180 = 1,260 in the synthetic form), which a release near the
1.3 MB ceiling of definitions in force does not reach (the one branch's `r3c` gate: 200 forms take 0.6 to 1.2 MB of
definitions). If a release must be able to owe one subject more than that, deferred retraction is the change that
removes the cap, under the four conditions above.

## 4. The 409 `OperationDuplicate` of seed 940 (question 4)

**What the answer means.** `409 OperationDuplicate` with the message "Operation already committed" is the gateway's
check at the start of `storage/commit!` (`storage.clj` 601-602): the operation ID is already in the database the
request reads. The gateway gives it only when the same operation reaches `commit!` a second time. The delivery goes to
the recipient database, which holds no protection (`offers/in-scope`), so it takes the second branch of the write route
(`main.clj` 733-785) and its plain `(run next)`: no re-plan (`boundary-moved?` is consulted only for a managed write),
no group commit (`fresh-scope` turns it off), no internal retry. So a second `commit!` of one delivery means a second
request.

**Where a second request can come from: the gate's own harness.** `era4/races.clj` 98-100:

```clojure
fire! (fn [p] (when-not (@reached p)
                (swap! reached conj p)
                (doseq [w writes :when (= p (:at w))] (swap! replies assoc (:cmd w) (future (send! w))))))
```

The check and the mark are two steps. `fire!` runs from two threads: the gateway's hook at each removal step (`rc/hold!`
fires `:after-hold`, era3/attack.clj 61), and the main thread after the first answer (races.clj 110, for every point the
hook did not reach). A removal stopped before its native commit is left pending, and a write of the removed account
that the gateway refuses completes it on that write's own thread (`complete-pending!`, through `hold!` at
`removal_commit.clj` 855) while the main thread is resetting the plan and firing the points not reached. When both
threads pass the check before either marks the point, every write at `:after-hold` is sent twice; the first commits,
the second is answered `409 OperationDuplicate`, and `replies` keeps the second future, which the oracle reads. The
series' tally fits: `:point-not-reached :after-hold` is 999 of 1,000 in seed 940 (the hook reached the point in at
least one schedule), and the one violation is a write at `:after-hold`.

**Not reproduced: 4 runs of seed 940 on the commit boundary, 4,000 schedules, 0 `OperationDuplicate`.** `era5/q4.sh`
(`era4/inproc.sh` with `era5/q4.clj` loaded, instrumentation only: every decoded transact request and every
`storage/commit!` counted per operation ID; any second one, and any re-plan after a boundary move, printed with its
thread and stack; `r4/q4-940-1` to `-4`, 12:34 to 13:18 EST):

| Run | Oracles | Violations | Second request or commit of one operation | `:after-hold` reached by the hook |
| --- | --- | --- | --- | --- |
| 1 | 16,549 | 0 | none | 0 of 1,000 schedules |
| 2 | 16,485 | 0 | none | 0 of 1,000 |
| 3 | 16,548 | 1: the start-up load race (`outcome/kind` unbound, the case the coordinator set aside) | none | 0 of 1,000 |
| 4 | 16,537 | 0 | none | 0 of 1,000 |

So in 4,000 schedules the gateway never committed one operation twice and never re-planned a write, and the
condition the harness race needs (the hook reaching `:after-hold`) never arose; in the builder's failing run it arose
in exactly one schedule, and the one violation is a write fired at that point. I cannot show the double send
happened (the builder's run recorded neither the requests nor whether the write landed); I can show that the answer
is the gateway's correct one for an operation sent twice, that nothing in the gateway sends one twice on that path,
and that the harness can. **Ruling:** a harness fault, most likely, not a gateway fault. The fix is in the test: make
`fire!` mark the point and fire in one step (`(when (compare-and-set! ...))`, or a `swap-vals!` on `reached`), and
have the gate record, for a write answered `OperationDuplicate`, how many times it was sent and whether its operation
is committed (the `operation` route), so a recurrence names itself.

## 5. The whole-ledger form under the option (question 5)

**Yes: refuse it.** Under the option a whole ledger is one sealed record that must fit one frame beside the cursor
change, so it holds one sealed chunk (about 180 items); a subject owing the owner's 200 forms cannot be served in that
form at all.

**Test** `era5/forms.ts` case P on the pin (`r4/forms-whole`, ended 11:34 EST; the setting declared on every database,
`TX2_NOTICE_LEDGER` named per case, three subjects, one release):

| Owed forms, ledger form | Recorder | Named stops | Deliveries X, Y, Z |
| --- | --- | --- | --- |
| 150, whole | recorded | none | 151, 151, 150 |
| 178, whole | recorded | **Y `LedgerFull`** | 179, **0**, 178 |
| 200, whole | recorded | **X, Y, Z `LedgerFull`** | **0, 0, 0** |
| 200, parts (the option's default) | recorded | none | 201, 201, 200 |

At the owner's 200 forms the whole form serves no subject at all; at 178 it already drops one. The account goes on in
every case (T2's fix holds), but nothing tells the operator who set `whole`.

**Why refuse rather than accept it quietly.** The pin accepts an explicit `TX2_NOTICE_LEDGER=whole` under the option
(`ledger-parts.ts` 26-30): every subject of every account then stops at about 180 owed items, by a named stop no one
is answered with (section 3, item 4). The builder's reason for not refusing at start-up, that the option is turned on
for running accounts and a refusal would stop all of them, cuts the other way: the same writer already refuses a
neighbouring wrong combination (`recorded.ts` 316 asserts "TX2_DERIVED_SEAL needs TX2_SETTLE_FRAMES=bytes" at every
turn), and a configuration that cannot serve 200 forms is better refused once, at the start, than
discovered subject by subject. The change is the one assertion the builder names (`ledgerMode`); an existing whole
ledger is still read and rewritten in parts (`noticeCandidate` with mode `parts` converts it), so refusing the setting
strands no data.

## 6. The SDK (question 6)

**This line's own commits touch no SDK file; the pin does, through the removal line it carries, and with every
option off that SDK sends a request the one branch's does not.**

1. **What changed.** `git diff eba14e02d 843d96ecb -- packages/core packages/datomic/src packages/datomic/test` is empty:
   the derived line's code is the gateway (`derived_seal.clj`, `main.clj`, `privacy.clj`, `storage.clj`, `erase.clj`)
   and `packages/w0`. Against the one branch (`65a851d1b`) the pin's SDK differs in 13 files, all from the removal line
   at `eba14e02d` (merged here as `898ce90e7`) or from the one branch's later work the pin lacks (`ask.ts`,
   `callReads.ts`).
2. **The request the one branch does not send.** In the pin's `DatomicStorageAdapter.ts` (978) an optimistic commit
   first calls `ensureRemovalStamp`, a `GET /v2/db/<db>/erasure-frontier?stampOnly=1` once per client and database,
   whatever the options; a failed read fails the save. The one branch's SDK has no such call (`git grep
   ensureRemovalStamp 65a851d1b -- packages/datomic/src`: none). So, request for request, the pin's client is not the
   one branch's with every option off. (The removal line removed that read on its own branch at `d76b55e68`, 10:13
   EST today; it is not in the pin.)
3. **The SDK suite on the pin** (`packages/datomic`, `vitest run`, built from the pin, 10:40 EST): **5 failed**, 471
   passed, 53 skipped. All five are in `predecessor.test.ts`, and all fail on that read: the test's gateway answers
   the one branch's routes only (`Unexpected HTTP: /v2/db/.../erasure-frontier?stampOnly=1`, then `WriteError: Cannot
   acquire Datomic source cut`; the fifth expects `DatomicSerializationConflict` and gets that `WriteError`). The one
   branch's readiness page records its own SDK suite at 489 passed, 53 skipped, 0 failed (recorded there, not re-run
   here).
4. **Not run here:** the request-for-request recording of the pin's client against the one branch's, and the SDK end
   to end plain and with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`. The difference above is already decisive for this
   pin; the comparison and both end-to-end runs belong to the merged head, after the removal line lands with
   `d76b55e68`, and the derived line adds nothing to them (item 1).

## 7. A removed value from a derived copy, two gateways (question 7)

**Held, on both removal rules, on both gateways, at every pin read.** `era5/stack-privacy.sh` with `era5/privacy.ts`
(new): a stack of a transactor, PostgreSQL, a write gateway W and a read gateway R, every container on its image by ID
at start and end (the runtime `sha256:21a67288…` with the pin's gateway source, PostgreSQL `sha256:526f86d9…`); the
derived option, per-account removals and the subject check on both gateways. One held, namespaced deep account
(SCALE1's, two subjects: SCALE1 gives every account the same dates, and a third subject would hold subject 0's), its
document expiry dates protected and sealed, the setting declared, a release of 30 forms settled and recorded through
W. Then R was warmed: every route read and every sealed record found opened through R. Then subject 0's date
(`2026-12-01`) was removed through W, and at once (R first, then W) and again 3 s later, on each gateway: the
transactions route, every transaction's journal, every entity's rows at the head, with history, pinned at the
position before the removal, and pinned with history; packed documents inflated; every sealed record found opened for
its header's place. Needles: the date, and the next day's end (`2026-12-02T00:00:00`, what the old calendar derived).

| Run | Before the removal, through R | At once, R then W | After 3 s, R then W |
| --- | --- | --- | --- |
| database-wide rule (`r4/stack-privacy-c0`, ended 13:27 EST) | 251 sealed records found; subject 0's 124 open (one holds its date, as it should); the other's 127 open; the needles in clear: nowhere | **subject 0's 124 open as removed on R and on W**; the other's 127 open; needles in clear: **0 places**; in anything opened: 0 | the same |
| per account, the commit boundary (`r4/stack-privacy-b1`, ended 12:56 EST) | the same: 251, 124, 127, none | the same: **124 removed on both**, 127 open, **0** needles | the same |

No route was refused on R. The read gateway, which had just opened subject 0's records, answered every one of them as
removed in the first request after W's answer. (Two earlier runs, `stack-privacy-0` and `-1`, stopped in my driver
before any check, and `stack-privacy-b0` read the archives' database without finding its documents: the held layout
keeps them in the source database, which the fixed driver reads once; none of them is counted.)

What the attack did not reach: a third gateway that never opened the records; a pin given as a time rather than a
position; the `q` route.

## 8. Findings

| # | Severity | Finding | Where | Reproduction, numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- | --- |
| F1 | High | **A subject can be stopped for good.** Every change of a sealed ledger in parts retracts all its old parts in the head's frame, beside the generation, kept-set and stop changes that ride with it; `ledgerPartsMax()` (10) is sized for a different piece. At a large account's counters a subject with 9 or more parts at its first removal (8 at its second) is refused at every later event; at any counters a subject with 9 or more parts when its document expires (its first held notice), or 8 when that comes with a first removal. The Publish that brought it there was accepted; nothing answers it | `ledger-parts.ts` 37-58, 164-199; `recorded.ts` 256-269, 716-731 | `cap.ts` (section 3; the end-to-end runs at test counters agree with it: 7, 8 and 9 parts recorded after a removal, 9 parts at 3 us under the bound) | section 3: the retired-item archive on under the option, `ledgerPartsMax()` priced with the real closing piece and its extras, the cap enforced at the Publish; or deferred retraction under its four conditions |
| F2 | High (merge) | **The pin does not merge, and what it carries is not the one branch's with every option off:** 16 files conflict; the removal line's SDK (`eba14e02d`) sends `GET erasure-frontier?stampOnly=1` before a client's first optimistic commit and fails 5 of its own tests; stored functions 66 of 70 equal (4 missing, 2 new, none of them this line's) | merge of `8ad6ede88` into `65a851d1b`; `DatomicStorageAdapter.ts` 978, `DatomicClient.ts` 1165 | sections 1 and 6 | the merge order of section 1, the removal line with `d76b55e68` first |
| F3 | Medium | **A deep database that never declared its boundary seals a subject's records under none of its values.** Without a declaration the gateway applies W0's rule (the subject ID's own entities), which finds nothing of a deep subject; the record is stored under the setting, still opens after the subject's value is removed, and decodes with no key at all. Only a held deep store that writes under the option declares the boundary (`actv-lazy/store.ts` 148-149) | `derived_seal.clj` 361-365 | `attack9.clj` u1 (`r4/cases9-commit`, `cases9b-*`): names 0; stored 200; after the removal `:value`; decoded outside with no key | under the setting, refuse a deep place (`<scope>\|<account>\|<subject>` with an account) on a database without a declared boundary, or refuse a placed seal that finds no protected value of its subject and names none |
| F4 | Medium | **A protected value written before the declaration lies outside every subject.** The declaration checks only later writes; a record computed from such a value is sealed under its subject's own values only and survives the value's removal. A value written after is refused 409 `ProtectedValueOutsideSubject` | `derived_seal.clj` 296-314 (`declare-boundary!`) | `attack9.clj` u3: record names 2 (the subject's), stored 200, the site value removed: the record opens | the declaration refused (409) while any protected value lies on an entity no pattern gives to a subject (one pass over the protected-entity index at declaration) |
| F5 | Medium | **A write's account is the account it claims.** With the boundary declared, a unit must be placed in the write's `derivedAccount`, which the writer states; a write claiming account b stores, in any page, a record of a7's content sealed under b7's values, and after both of a7's values are removed it still opens for b's place (a reader of a's place gets 409 `DerivedRecordMisplaced`). A seal call that names no account is not refused either (the builder's 15.7 item 2) | `derived_seal.clj` 698-713, 965-969; 476-489 | `attack9.clj` u2: `claims-b` stored 200, after the removal `:value`; `claims-a` and `claims-none` refused 409 | bind `derivedAccount` to the document (a held account's documents carry its namespace) and require it on every seal call of a database whose boundary has accounts |
| F6 | Medium | **The re-sweep's pass is bounded in records, not in the values they name.** 64 values a removal: up to 524,288 key checks and 30 s a pass on the Mac (a pass is scheduled every second, one thread for every database); the restored-key bound "two cycles" then stretches in time with the values | `derived_seal.clj` 566-592 | `attack9.clj` r9 (section 2, T5) | take records until a fixed number of values (4,096), carrying the position inside a record |
| F7 | Medium | **`TX2_NOTICE_LEDGER=whole` is accepted under the option** and serves no subject owing 200 forms (all three `LedgerFull`; one at 178) | `ledger-parts.ts` 26-30 | `forms.ts` P (section 5) | refuse it under the option (`ledgerMode`) |
| F8 | Low (test) | **The series' 409 `OperationDuplicate` is, most likely, the gate's own double send.** `fire!` checks and marks a point in two steps from two threads; the gateway answers a second send of a committed operation exactly so, and sends nothing twice on that path | `era4/races.clj` 98-100, 110 | section 4: 4 instrumented runs, 4,000 schedules, 0 duplicates, 0 second requests | make `fire!` atomic; record sends and the operation's receipt on that answer |

## 9. What held

Counted from this review's own runs on the pin (both removal boundaries unless said):

| What | Count |
| --- | --- |
| Options off against the one branch: native log, replies, key store | identical in all 4 paired runs (with and without removals, unsealed and sealed) |
| This line's stored functions against the removal head it merged | 68 of 68 equal in each of 8 writer settings |
| `attack9.clj` (u1, u2, u3) | 49 and 50 oracles, 0 violations; its three findings counted apart (F3, F4, F5) |
| `attack7.clj` cases7 (d1, d2, d3, b1) | 95 oracles on each boundary, 0 violations; b1: 0 of 22 kinds, 0 of 3 ID fields accepted |
| `attack7.clj` e4race7 (E4 forced, 12 interleavings) | 48 oracles on each boundary, 0 violations |
| `attack7.clj` fuzz7 | 4,500 schedules, 129,515 oracles, 0 violations (3 runs, both boundaries) |
| The writers (`ledgers.ts`, `deep-remove.ts`, `forms.ts`) | 15 cases: every recorder and settlement completed, every stop named and confined to its subject (a 16th, `remove:1500`, stopped at its second Publish, refused by the 4 MiB request limit) |
| Gate (e) seed 940, instrumented | 4 runs, 66,119 oracles, no `OperationDuplicate`, no second request or commit; 1 violation, the start-up load race |
| Two gateways, a removal, every route and pin | 2 stacks: subject 0's 124 sealed records removed on both gateways at once, the other's 127 open, 0 needles |
| Expected failures | each exactly the named case: `http-route` (1 error), `C91`, `C92`, `C128`, the two E9 cases; W0 174 of 174 |

## 10. Not tested

1. **The merged head.** Nothing here ran on a merge of the pin into the one branch: the merge does not resolve by
   itself (section 1), and resolving it is the builder's.
2. **The SDK's request-for-request comparison and its end-to-end runs** (plain and `save-wire`): decided without them for
   this pin (section 6); they belong to the merged head.
3. **The stuck cases at a large account's counters, and the kept-set case end to end.** Computed only (section 3): the
   Mac cannot reach counters of billions, and a W0 save of a protected document value does not run on a sealed database
   (the builder's 15.7 item 9), so a document expiring after a big ledger was not driven; the deep save path was not
   driven here.
4. **Deferred retraction**: reasoned against the code (section 3), not built.
5. **The re-sweep on the PostgreSQL authority** and above 10,000 records (r9 ran on the file authority).
6. **Two gateways under load, a restore, an old build beside this one:** not run.
7. **The builder's remaining gates** (`one-subject.ts`, `removed-kept.ts`, `calendar.ts`, `attack8.clj`, the era2 gate and
   suites, the series): read, not re-run, except where a run above covers the same claim.

## 11. Reproducing, and cleanup

Every run: `DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label <name> -- <command>` from this branch,
one ordinary token, at most two at a time; `ERA5_EXTRA_ENV=TX2_REMOVAL_COMMIT_BOUNDARY=1` for the commit boundary in
process. No image was built: every container ran the lab's runtime image by ID with the head's gateway sources mounted
(`sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be`, PostgreSQL
`sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32` on the stacks); the one branch's sources were
mounted on the same image for its side of each comparison.

| What | Command |
| --- | --- |
| Paired log, replies, keys; suites (question 1) | from a checkout of `65a851d1b`: `B2_GATE_PHASES="paired suites" bash lab/experiments/EXP-DX1/b2-keys/gate.sh NEW_DIR 8ad6ede88` (the pin is the gate's `base` side) |
| Identities | `bash lab/experiments/EXP-DX1/int5/idents.sh <tree> OUT.jsonl <image id>` (the one branch's script) for each tree, then its `compare-idents.py` |
| The pin's suites | the one branch's suites form on the pin's own namespaces (`r4/suites.sh` in the evidence) |
| `era5/attack9.clj` | `bash lab/experiments/EXP-DX1/era5/inproc.sh NEW_DIR cases9` (u1, u2, u3); `... resweep9` (r9) |
| `era5/attack7.clj` on the pin | `... inproc.sh NEW_DIR cases7`, `e4race7`, `fuzz7` (`ERA5_N=1500 ERA5_BLOCK=100 ERA5_SEED=S ERA5_RUN=r4sS`) |
| `era5/cap.ts` | `TX2_DERIVED_SEAL=1 node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/era5/cap.ts` (no gateway) |
| `era5/ledgers.ts` | `ERA5_DRIVER=ledgers.ts ERA7_PEOPLE=1 ERA7_CASES=edge:1780,edge:1795,edge:1796,edge:1800,shrink:1700:100 bash lab/experiments/EXP-DX1/era5/run.sh NEW_DIR on`; `ERA7_CASES=lone:1800,remove:400` (3 subjects); `ERA7_PEOPLE=1 ERA7_CASES=remove:1200,remove:1300` |
| `era5/deep-remove.ts`, `era5/forms.ts` | `ERA5_DRIVER=deep-remove.ts DEEP_FORMS=200 bash .../run.sh NEW_DIR on`; `ERA5_DRIVER=forms.ts ERA5_FORMS=150,178,200 ERA5_PARTS_FORMS=200 ERA5_PARTS_OFF= ERA5_FORMS_ONLY=1 bash .../run.sh NEW_DIR on` |
| `era5/q4.sh` (question 4) | `ERA4_EXTRA_ENV=TX2_REMOVAL_COMMIT_BOUNDARY=1 ERA4_N=1000 ERA4_BLOCK=100 ERA4_SEED=940 ERA4_RUN=q940rK bash lab/experiments/EXP-DX1/era5/q4.sh NEW_DIR on` |
| `era5/stack-privacy.sh` (question 7) | `PRIVACY_COMMIT=0|1 DEEP_FORMS=30 bash lab/experiments/EXP-DX1/era5/stack-privacy.sh NEW_DIR` |
| `era5/e9.sh` | `bash lab/experiments/EXP-DX1/era5/e9.sh NEW_DIR` |
| The SDK, W0 and the oracle | `pnpm --config.store-dir=<the lab's store> exec vitest run` in `packages/datomic` and `packages/w0` (after building `core`, `w0`, `datomic` from the pin); `python3 -I lab/oracles/domain/cli.py cases` |

**Cleanup.** No image was built or removed. Every container of this review ran with `--rm` or was removed by its
script (names `tx2-dxera5-…`, `tx2-dxera5p-…`, `tx2-dxera5-q4-…`, `tx2-dxera5-e9-…`, `tx2-dxera5-r4-suites-…`, and the
one branch's `tx2-dxint5-idents-…` and `tx2-dxb2-gate-…` scripts' own); a listing by those prefixes at 13:40 EST found no
container, volume or network left. The base checkout (a worktree of `65a851d1b`) was removed after the runs; the
stacks' toy database passwords were replaced in the evidence before it was archived. The console on 127.0.0.1:28580 and
its containers were not touched.
