# Sixth review of `TX2_DERIVED_SEAL`: the option-on fixes A1, F1 and A2 (`8a07b41f1`)

Reviewer DX-ERA5, 2026-12-01 (started 03:34 EST). Pin `origin/exp/DX-ERA9-derived-option-fixes` at `8a07b41f1`, cut
from `ed7df9601` (the rebuilt line ruled fit with every option off in `era8/REVIEW-5.md`, not merged yet). The builder's
page is `era9/OPTION-FIXES.md`; its gates were read, never taken as evidence: every number below is from a run or a
reading of this review. This review branch is cut from the pin and adds lab files only (section 5 and section 8). Mac,
toy sizes, every time diagnostic. Evidence: the lab evidence folder, `DX-ERA5/r6.tar.gz` (the `r6/` paths below).

## Verdict

| Fix | Verdict |
| --- | --- |
| **A1** (`7f4554d08`), the option with the notice archive | **Closed.** After a removal nothing of the removed subject's protected values is in clear anywhere the archive touches, on two gateways, under both removal rules, and at the cap on realistic data; the archive rows are content-free and their form is checked by the gateway. The generation restart re-sends every item of that subject from sequence 1 (by design; the owner should know) |
| **F1** (`466d82264`), no subject stopped for good | **Partly closed.** The refused Publish is typed and writes nothing; subjects owing 200 to 660 forms work through removals and new generations. Open, **V1** (Medium). The recorder caps a subject's ledger by its own expired-document notices, while the Publish assumes 8. A subject with 10 or more expired documents is stopped at every event of a release the Publish accepted, with no word to the publisher; a smaller release gets it out. A subject with **58 or more** is stopped at every event of every release once its ledger is in parts, which means **for good** until its document values are removed. Shown at 10, 14, 16, 40 and 60 expired documents (section 2) |
| **A2** (`8a07b41f1`), the gates without the account-ticket helper | **Closed**, with the builder's oracle change (`b3647cc6c`) taken only in this branch's narrowed form: the counting oracle cannot fail |

- **Fit to merge after the rebuilt line (`ed7df9601`) lands: yes.** With every option off, nothing changes against
  `ed7df9601`, by my runs (section 6). Conditions are in section 7.
- **The answer for the owner (question 4).** During a removal on request in one account, deliveries out of that
  database are refused for every account, under both removal rules:
  - 503 while the removal runs;
  - 409 until the sender reads the removal sequence again.

  With the option on, the next try lands (856 of 856). With every option off, delivery never recovers: one removal stops
  every account's recorded notices. Section 9 makes this exact for the one branch: it is a fault of its own, High.
- **Next of F3 to F8: F5, with F7 alongside.** F5 is where one account's write keeps another account's content past its
  removal (section 7).
- **Gate scripts:** three runners now exit by their verdict. This is a separate lab-only commit, shown with planted
  failures (section 5).

## 1. A1: the option together with the notice archive

**What I ran.** `era9/privacy6.ts` (new, the fourth review's two-gateway privacy driver extended to the archive), on a
stack (`era9/stack-privacy6.sh`: a transactor, PostgreSQL, a write gateway W and a read gateway R, every container on
the runtime image `sha256:21a67288…` by ID with the pin's gateway source mounted, prefix `tx2-dxera5r6-`). One held,
namespaced deep account (2 subjects from SCALE1's generator, `scale1/decision/plan.ts`), its document expiry dates
protected and sealed, the setting declared on every database, the option on (so the archive is on: F1's change).
Releases through W: R1 200 forms, R2 20
forms (180 items of each subject retire into archive rows), each settled and recorded; a consumer reads every packet of
R1 before the removal; subject 0's expiry date removed on request through W; then, at once, after 3 s and after R3 (200
forms again, settled and recorded): every route of the three databases read on both gateways at the head, with history,
and pinned before the removal (with and without history), every packed value inflated two levels, every sealed record
found opened on both gateways for its header's place, and every JSON object holding `"retired":true` checked for its
keys. Twice:

| Removal rule | Result |
| --- | --- |
| database-wide (`r6/a1db`, 116 s) | `A1_VERDICT OK` |
| per account, with the commit boundary (`PRIVACY_COMMIT=1`: the database moved per account, `boundary: commit`; `r6/a1acct`, 108 s) | `A1_VERDICT OK` |

The two runs give the same counts, on R and on W alike:

| | At once, after 3 s | After R3 |
| --- | --- | --- |
| The removed date (as text, and the end of day derived from it) in clear, any route, any pin, either gateway | **0** | **0** |
| Sealed records found | 2,590 | 4,001 |
| Of them subject 0's, recorded before the removal, that still open | **0** (1,276 open as removed) | **0** of the same 1,276 (707 new ones of subject 0 open: R3's, computed after the removal) |
| Other subjects' records that open as removed | 0 (1,314 open) | 0 (2,018 open) |
| A removed date inside any record that opens | 0 | 0 |
| Archive rows found / with a key outside `{id, retired, seq, subject, generation}` | 360 / **0** | 360 / **0** (all generation 0: nothing retired at R3) |
| Ledgers (parts; named stop; generation) | R1 2, 2; R2 1, 1; none stopped | subject 0 2 parts, generation 1 (the removal's sequence); subject 1 2 parts, generation 0; none stopped |

**The rule's questions, one by one.**

1. **Does anything of the removed subject's protected values survive after the removal is published, anywhere the
   archive touches?** No, on every place I could read: the rows (content-free, all 360 of the exact form), the ledger
   parts and the deliveries already recorded (sealed: every one of subject 0's 1,276 records opens as removed on both
   gateways), the cursor (no value field; its form is checked by the gateway: `recorder-cursor`, the new `archive: true`
   only), the journal and history routes at every pin (0 occurrences), the old generation's rows (never read again,
   content-free). A delivery already received by a recipient is sealed in the recipient's state (`receiver.ts`
   `sealedReceive`), so it opens as removed too; gate (e)'s recipient oracle covers that (section 3: 0 violations).
2. **Is anything protected ever in clear in the archive?** No. A row is built from four fields of the item state and
   the generation (`archivedItemSealed`), and the gateway refuses any other key or form (`derived_seal.clj` `:retired`:
   `exact-keys!` with `generation` the only optional key, the ID and subject those of its key, `retired` true, `seq` a
   natural at least 1, `generation` a natural). The item ID is `wi:` and a SHA-256 of `{key, kind, rule, subject}`; I
   read every `addWork` call of the W0 kernel: the keys are `""`, a document's entity ID or a form's ID, never a fact's
   value, so the ID is not a hash of a protected value either. One limit, not a leak: the check bounds the form of
   `seq` and `generation`, not their size, so a writer could put a number there (no writer does: both come from the
   kernel's sequence and the removal's sequence).
3. **Can the generation restart lose, repeat or reorder a notice for a consumer who was mid-stream?**
   - **Repeat: yes, by design, every item.** A consumer that had read R1's packets got, after R3, **201 of subject 0's
     deliveries again, all 201 items it already had, every one at sequence 1, generation 1** (the consumer count of
     both runs). Each item of a forgotten subject is delivered again from sequence 1; the recipient replaces the subject's
     state at the new generation (`sealedReceive`: `generation > held.g` starts it again). This is `era4/DERIVED-COPIES.md`
     3.4 working as designed, but it is a repeat to whoever acts on each delivery (an email per notice would be sent
     again), and the owner should know it: one removal of one value re-sends every notice of that subject.
   - **Lose: the deliveries recorded before the removal and not yet read are not applied.** They open as removed (all of
     a subject's records are sealed under its whole world, so a removal of one value removes all of them, not only those
     computed from it), and the next event re-delivers the items in force. What is lost is a transition between them: an
     item delivered in an unread packet and retired before the next event is never seen by that consumer. In these runs
     R2's packets carried no delivery of subject 0, so the count of such losses here is 0; the mechanism is the code's.
   - **Reorder: no.** Packets stay in one chain (`inOrder: true`, batches contiguous, 26 then 25), and a packet holds one
     generation per subject (`receiver.ts` asserts it).
4. **Is the clear row itself something that must not outlive a removal?** It holds a subject's placement ID, an item
   ID (a hash of the rule, kind, key and subject), the item's sequence and the generation. None is a protected value or
   computed from one, so the removal on request does not have to reach it, and it does not: the old generation's rows
   stay (360 after R3, all generation 0) and are never read again (`rowsOfGeneration`). What they keep is that the
   subject owed those forms and how many times each item changed: the account's own business data, the same as the
   clear archive keeps without the option.

**Read in the code, beside the runs:** a forgotten subject reads no rows and folds nothing (`input = []`); a later
retirement of an item whose old-generation row exists reads that row as the change's prior (`retiredWanted` names every
item leaving the ledger), so the row is replaced, not doubled; a restart inside a subject counts the parts written by
the part keys of the event that exist and recomputes the rows after them (a row's value is fixed by the fold, and the
fold's input is unchanged by rows written earlier in the same event, since a retiring item is still in the old ledger
until the head is written).

**A1: closed**, with the repeat above as the owner's to know (not a fault of this fix: the generation restart predates
it).

## 2. F1: no subject stopped for good

**What I ran.** `era9/f1r.ts` (new): the builder's `era9/f1.ts` account (W0, subjects X, Y and Z, the setting declared on
every database, the option on, ledgers in parts, the frame counters on), with this review's cases; in process
(`era5/run.sh on`, the pin's gateway). Beside it, `a1cap`: section 1's driver in process on SCALE1's realistic
subjects at 650 then 640 forms (the cap's edge on real data).

| Case (`r6/`) | What happened |
| --- | --- |
| `over:700` (`f1r`) | the Publish refused at once, typed: `ReleaseTooLarge: Release refused: one subject could owe 722 notice items from this release (700 notice policies, 500 not published before, and up to 22 from the base rules), a sealed ledger of about 5 parts, over the 4 ...`; **the heads of all three databases identical before and after** (source 7, settlement 57, notices 45), the notice sequence 1 before and 1 after; the publisher's next Publish (199 forms) stored, settled and recorded |
| `stored:700` (`f1r`) | a stored Publish over the cap: refused the same way (the check runs at the plan's read for every Publish under the option) |
| `gens:200` (`f1r`) | three removals, a release after each: X's generation 0, 1, 2, Y's 3; **no stop, 2 parts throughout**; X's deliveries opened at the end: generation 0 201 removed, generation 1 200 removed, generation 2 199 open, every one at sequence 1 |
| `a1cap` (realistic, 650 then 640 forms) | ledgers at 4 parts, no stop, through a removal; subject 0 at generation 1 after it, its 651 items delivered again at sequence 1 |
| `kept:600:10`, `kept:580:10`, `kept:580:14` (`f1r`, `f1r2`) | **X, holding 10 (or 14) expired documents, stopped `LedgerFull` at its first release, a release the Publish had accepted**; Y and Z recorded at 4 parts. After X's document values were removed (its kept set 0), X recorded 4 parts at the next release; the small releases (20, 21 forms) recorded 1 part each |
| `grow:580:8:16`, `grow:580:8:40` (`f1r3`) | the builder's residue 1 as it names it: X holds 8 expired documents at a 580-form release (recorded, 4 parts, kept set 8), then 16 (or 40) at the next releases, published at a later valid time when its other documents have expired. **At 579 forms X is stopped `LedgerFull`** (Y and Z recorded); **at the next release, 20 forms, X records 1 part, its stop retracted, its kept set 16 (or 40)**, and at 21 and 22 forms again. The real closing piece that retracted X's 4 old parts with the kept set going to 40 fitted (the priced one would not: question 2). The kept row read 9 (or 8) after the stopped release, written beside the stop; I did not trace why it is not 16 there |
| `grow:580:8:60` (`f1r4`) | the same with 60 expired documents at the later releases (the cap for 58 or more is 0): **X is stopped `LedgerFull` at the 579-form release and again at the 20-, 21- and 22-form releases (the stop's event 63, 64, 65, 66: every event)**, its ledger left at 4 parts; Y and Z recorded 1 part each time |

**The rule's questions, one by one.**

1. **Can a subject still be stopped for good?** Yes, a subject with 58 or more expired documents. Fewer than that, from
   10 up, it is stopped for as long as the release stands, without a word to the publisher. Both reach more subjects
   than the builder's first residue names.
   - **The first residue is wider than "a kept set growing past the room in one event".** The recorder caps a
     subject's parts by its own kept set (`ledgerChangeUnits`: `sealedPartsMax(max(keptRoom, keptIds))`), and the kept
     set is every expired-document notice the subject holds (`recorded.ts` `keptOf`: every `DOCEXP`
     `notify.document-expired` item of the event, one per expired document). The Publish prices every subject at a
     kept set of 8 (`sealedPartsMax()`) and its ledger at two items per base rule (`noticeItems`: "the base rules give
     at most one per rule and document"). The cap against the kept set, from the pin's own `sealedPartsMax`
     (`r6/tools/closing2.mts`):

     | Expired documents a subject holds (its kept set) | 0 to 9 | 10 to 25 | 26 to 41 | 42 to 57 | 58 or more |
     | --- | --- | --- | --- | --- | --- |
     | Sealed parts its ledger may have | 4 | 3 | 2 | 1 | 0 |

     So **every subject with 10 or more expired documents is stopped at every event of a release the Publish accepted
     at 4 parts**, with no growth at all (the `kept` cases: stopped at the first release). The owner kept the
     expired-document notice (2026-11-25), so a subject's kept set only grows as its documents expire. At 58 or more the
     cap is 0. Read in `ledgerChangeUnits`: the cap is checked on every ledger in parts, and a ledger escapes it only in
     the whole form, which needs it to fit one part's 10,240 characters and to have had no parts before (or to be
     empty). A subject with 58 or more expired documents always has that many items, so **once its ledger is in parts,
     no release of any size gets it written again** (`grow:580:8:60`: stopped at every event, down to 20 forms).
   - **What gets it out.** The stop is per event: the next event tries the subject again and a recording that succeeds
     retracts the stop (`recorded.ts`, third review T2). In the runs, two ways: the removal of X's document values (kept
     set 0, then X recorded 4 parts: the `kept` cases), and a release whose ledger for X fits X's own cap (20 forms, 1
     part, with the kept set grown to 16 and to 40: the `grow` cases). Nothing else: under an unchanged release and kept
     set X is stopped at every event, its Publish was accepted, and the stop is a row of the recorder
     (`recorded-stopped:<subject>`), not an answer to anyone. **So with 10 to 57 expired documents a stop lasts as long
     as the release that caused it; with 58 or more, once the ledger is in parts, it lasts until the subject's document
     values are removed or its documents unlinked: no release gets it out, and since documents do not un-expire and
     the notice is kept, that is a stop for good for everything the subject is owed.**
   - **The second residue (read, not run).** `account.ts` `ledgerCap` returns without a check when one earlier release
     held all of this release's notice policies at once. That lets through every release accepted before the option
     was on (under the clear cap, which allows more) and every later subset of one. Each such release's subjects are
     stopped `LedgerFull` at every event under it, again silently; a release that fits gets them out. Not permanent, by
     the same per-event rule.
2. **Is the price right at the boundary?** On its own terms, yes; on the bytes sent, not shown.
   - **The closing piece's price is a worst case, not a real frame.** 7,985 µs is `sealedClosingPiece(4, 8)`: every
     row ID 40 characters (the store's are 26), the head and cursor at the largest safe integers with a 64-character
     epoch, a generation change, a kept set of 8 and a stop's retraction, all in one piece. A real closing piece is
     cheaper (`f1.test.ts` builds the recorder's own piece from a ledger at the cap to one at the cap, with a kept set of
     0, 1 and 8, and checks each fits and is within the price plus 1 µs; it passes: section 6).
   - **The largest real frames, by the writer's estimate** (the bound is enforced on it): realistic (`a1cap`, 154 notice
     frames) **7,946 µs** (3 ops, 13 rows, a 36,709-byte request, 30 datoms), 119 at 7,900 or more, none over 8,000;
     synthetic W0 (`f1r`, 506 frames) **7,981 µs** (2 ops, 28 datoms), 218 at 7,900 or more, none over; the growth cases
     (`f1r3`, 2,105 frames) **8,000 µs exactly** (3 ops, 30 datoms, a 37,076-byte request), none over. The frame rule
     fills each frame up to the bound (`fillFrame`), so frames within 20 to 60 µs of it are expected, not a sign of
     trouble.
   - **The estimate's inputs against what was sent** (`f1r2`, all 672 notice frames, `f1r-frames.jsonl`). Rows: the
     estimate counts `ops × 5 + 16`; the datoms written were 1 to 4 fewer in every frame of 3 or more ops, and 2 more in
     the 2-op frames (the 7,981 frame: 28 against 26, 90 µs by the model's 45 µs a row, more than paid for there by the
     wire term: 48 KB estimated against a 36.8 KB request). Bytes: **for frames of 7 to 11 ops the transaction input the
     SDK was given (the counter's `requestBytes`) was larger than the estimated wire, up to 114,616 bytes against 19,120**
     (10-op frames; 11-op up to 106,162 against 17,581). Priced with those bytes and the datoms written, by the model's
     own coefficients, such frames come to up to 14,126 µs, 1.8 times the bound (406 of 672 frames price above their
     estimate that way). Where the bytes come from (read after the run, section 9, not measured): the estimate prices a
     retraction as its ID (`{op: "retract", id}`), but the store reads the retracted row and sends it back whole, value
     included (`DatomicStorageAdapter.ts` `retract`: `state.rows.set(id, {...row, retracted_at, ...})`), so a frame that
     retracts a ledger's sealed parts (about 11 KB each) beside a small new piece carries them unpriced. It is outside F1's change, but
     it decides whether the 8 ms bound means what it says: the transactor's own time on those frames on a server
     (`transactMicros`, with `TX2_REMOVAL_COST_READBACK=1`) is the check.
3. **Is a refused Publish really nothing written, and reported to the publisher?** Yes (`over:700`): the publisher gets
   `ReleaseTooLarge` with the reason and how many notice policies a release can carry; no transaction in any of the
   three databases; the sequence unchanged; the next Publish within the cap goes through. A stored Publish is refused
   the same way (`stored:700`).
4. **Does a subject owing 200 forms and more keep working through removals and new generations?** Yes: `gens:200`
   (three removals, three new generations, 2 parts, no stop, the old generations' deliveries removed and the new one's
   open at sequence 1) and `a1cap` (650 and 640 forms, 4 parts, through a removal, no stop), as long as the subject holds
   9 or fewer expired documents (question 1).

**F1: partly closed.** Closed: the stuck case of the fourth review (a ledger always changeable at the priced cap), the
refusal at the Publish (typed, nothing written), subjects owing 200 to 660 forms through removals and generations. Open
(**V1**, Medium; for the subjects it reaches at 58 or more expired documents, every notice stops for good): the recorder
caps a subject's ledger by its own kept set, which grows with its expired documents, while the Publish prices a kept set
of 8. A subject with 10 to 57 expired documents is stopped at every event of a release accepted at 4 parts (for 26 and
more, at 3; for 42 and more, at 2), with no word to the publisher; at 58 or more, once in parts, at every event of any
release. Any subject of a release let through by the "an earlier release held them" rule is stopped the same way (read,
not run). The smallest fix I would accept: take the kept set out of the closing piece (write it as units before the
head, as A1 writes the archive rows), so the piece and the cap no longer depend on a subject's expired documents; failing
that, chunk the kept set like the ledger. Either way, the Publish counts `DOCEXP` per document, not two per rule, and
the exemption skips the refusal only for releases accepted under the option's own cap.

## 3. A2: the gates run without the account-ticket line's helper

**The move is exact.** `era4/tickets.clj` holds `arm`, `after?`, `tally`, `bump!`, `doc-of` and `recipient-checks!`,
each byte for byte the same as in `act9/tickets.clj` on `origin/exp/DX-ACT9-account-tickets` (I diffed each form);
only the namespace and the docstring differ. `races.clj` requires it in place of `act9-tickets`; the four runners copy
it and no longer set `TX2_ACCOUNT_TICKETS` (they keep `ACT9_ARM=after`, which on this branch means only that the
same-database writes name their account in `erasureAccounts`, the removal line's per-account ticket). No product file
changes (`git diff ed7df9601 8a07b41f1 -- packages` is the 9 lines of `derived_seal.clj`, A1's).

**My run of gate (e)** (`era4/inproc.sh on`, 1,000 schedules, block 100, seed 901, the builder's seed; with my
narrowed oracle of section 4 (b); `r6/gate-on`, 04:03 to 04:06 EST): **`ERA4_SUMMARY on {:oracles 17299, :violations
0}`**; 252 kills, 112 key restores; another account's frames, notices and Publishes landed 1,000 of 1,000 each; its
deliveries 144 landed, 644 refused 409 `ErasureFrontierChanged`, 212 refused 503 `ErasureFrontierUnavailable`, and **856
of 856 refused ones landed when sent again** with the source's sequence read after the removal. The removal's own
account: 154 deliveries, 149 frames, 141 notices and 142 Publishes landed (the rest refused, as designed). The
attack suite 8 (`era5/inproc.sh cases8`, `r6/cases8`): `{:oracles 266, :violations 0}`.

**A2: closed.** The option's in-process gates run on this branch. Two things go with it: the oracle change of section 4
(b), which I would take only in its narrowed form, and the runners' exit status (section 5).

## 4. The builder's two changes to its own checks

**(a) `df3914442`, `era9/f1.ts`.** Line by line:
- the second release becomes `F - 1` forms instead of `F`: right. Publishing the identical release again makes no new
  notice event, so the first run recorded nothing after the removal and its `new-generation` check could only fail (it
  did, every generation 0). The case still tests what it was written for: the ledgers are at 4 parts before the second
  release, so the second release's closing piece retracts 4 parts beside the first generation and Y's kept notice
  (`at-most-cap` shows `[4,4]`), which is the fourth review's stuck case; one item of each subject now retires, which
  adds an archive row to that frame (more, not less, to fit);
- `removed-before` is new (X's ledger opens as removed before the second release; the keys are gone): a strengthening;
- `new-generation` loses its `gone &&` (moved into `removed-before`) and gains `seq2 > seq1`: equal or stronger.
**Ruled: a fault of the gate, rightly fixed; nothing weakened.**

**(b) `b3647cc6c`, `era4/races.clj`.** **The builder's reading is right.** On the one branch a delivery into another
database is checked in `removal_commit.clj` `check-source!`: a removal in flight in the source, of any account, refuses
it 503 `ErasureFrontierUnavailable`; then `privacy/ensure-seq!` requires the delivery's ticket to equal the source's
`:seq`, which counts every removal of the database, per account or not (`removal_scope.clj` keeps `:seq` for both rules;
per account only the same-database writes are fenced on their own accounts, `ticket-accounts`). DX-ACT9's
`source-ticket!` is what narrowed it to the named accounts, and it is not on the one branch. So "a derived write of
another account is never refused by this removal" was DX-ACT9's promise for deliveries, and it cannot hold here.

**But the weakened oracle can no longer catch anything for a delivery.** It counts the outcome, whatever it is: a
delivery of account B refused for a wrong reason (say 409 `DerivedRecordMisplaced` because A's removal reached B's
record, or a 500) would be counted and pass. The smallest form that keeps what can still be promised, which I added in
the review branch (section 8) and ran (section 3): **another account's delivery lands or is refused only with 409
`ErasureFrontierChanged` or 503 `ErasureFrontierUnavailable`; and every refused one, sent again once the removal is
complete with the source's sequence read again, lands.** 1,000 of 1,000 within the two codes, 856 of 856 landed when
sent again. Planted (`ERA4_TICKETS=1`, the old oracle back, 50 schedules, `r6/gate-planted`): 40 violations, every one
a delivery of the other account refused with one of the two codes, so the old oracle does fire here as the builder
says.

**What the product does today (for the owner).** On the one branch, during a removal on request in one account:
1. **Deliveries into another database, of every account of the same source database, are refused** while the removal
   runs: 503 `ErasureFrontierUnavailable` from its intent until it is published (the delivering gateway completes the
   source's pending removal), then 409 `ErasureFrontierChanged` for any delivery whose ticket (the source's removal
   sequence) was read before the removal finished. **On both removal rules**: the source check compares the whole
   database's sequence on the database-wide rule and on the per-account rule alike (gate (e) runs the per-account rule:
   644 of 1,000 refused 409, 212 refused 503).
2. **For how long:** the 503 lasts as long as the removal is in flight (its intent to its publication); the 409 lasts
   until the sender reads the source's sequence again, one read. Nothing waits longer than the removal itself.
3. **Does the publisher's retry recover them:** at the gateway, yes: 856 of 856 refused deliveries landed when sent
   again with the sequence read after the removal. In the writers it depends on the option. With `TX2_DERIVED_SEAL=1`
   the receiver reads the source's sequence again right before each delivery's commit (`receiver.ts` `requireFrontier`,
   called twice) and the recorder reads it at each turn, so the next delivery attempt lands. **With every option off it
   does not recover:** the receiver requires the packet's own recorded sequence to be the source's current one
   (`state.seq !== p.erasureSeq`), and the recorder refuses to go on once the database's sequence has moved past its
   cursor's ("Recorded notices belong to an earlier removal sequence", `recorded.ts`). Since every account lives in one
   database, one removal on request anywhere stops every account's recorded notices and their deliveries, with nothing
   in the code that restarts them; the Publish line recorded exactly that (`actv-lazy/PUBLISH-BESIDE-SAVES.md`, the M3
   pass: "one removal on request anywhere stops every account's recorded notices"). The other derived writes of
   another account (settlement frames, notice frames, Publishes) are not refused (1,000 of 1,000 each, per account).

## 5. Gate scripts whose exit status did not carry the verdict

The option-on gate runners that print a summary and exit 0 whatever it says (their Clojure mains end with
`(System/exit 0)`, and the runner exits with the container's status):

| Script | Its summary | Change (review branch, lab-only commit) | Shown |
| --- | --- | --- | --- |
| `era4/inproc.sh` (gate (e), `races.clj`) | `ERA4_SUMMARY ... {:oracles N, :violations V}` | exit 1 unless the run printed an `ERA4_SUMMARY` line and every one says `:violations 0` (3 lines and a comment, before the runner's last `exit`) | clean run exit 0 (`r6/gate-on`); planted `ERA4_TICKETS=1`: 40 violations, **exit 1**; the `off` control (copies in clear): 3 violations, **exit 1** |
| `era5/inproc.sh` (attack suites 5 to 8, every phase) | `ERA5_SUMMARY` | the same, on `ERA5_SUMMARY` (printed findings are not violations) | `cases8` exit 0; planted `ERA5_EXTRA_ENV=TX2_DERIVED_SEAL=0` (the gateway without the option): 16 violations, **exit 1** |
| `era5/cost.sh` (`cost5.clj` or `pending5.clj`) | `ERA5_SUMMARY` | the same | not run (it needs PostgreSQL and is a cost run); its lines shown on the made-up logs below |

The container runs above were made with a first form that read only the last summary line; I then made it read every
line (a main that printed two would otherwise pass on the second). The final lines, taken from each script and run
against the same logs (`r6/tools/verdict-test.sh`): `gate-on` 0, `gate-planted` 1, `gate-off` 1, `cases8` 0,
`cases8-planted` 1, and on two made-up logs, two summaries with the first failing and a crash with no summary, 1 and 1
for each of the three scripts.

Not affected: `era5/run.sh` exits with its driver's status, and the drivers `era9/archive.ts` and `era9/f1.ts` exit 1
unless their verdict is OK; `era4/server.sh` is a server command, not run on the Mac. A missing summary line (a crash
before it) also exits 1 now.

## 6. Every option off, against `ed7df9601`, by my own runs

All from the review worktree at the pin, one heavy slot per step, 03:36 to 03:58 EST (`r6/`):

| Check | Result |
| --- | --- |
| Key gate, `paired` and `suites`, base `ed7df9601` | native log, replies, reads and key store **identical**: with removals 651 datoms unsealed (keys 0) and 696 sealed (keys 5); without 647 (0) and 697 (10); suites equal, 93 tests, 236,387 assertions, 1 error (`http-route`) on both; exit 0 |
| `era3/paired7.sh` (the fixed one: exit by verdict) | `PAIRED7_VERDICT OK`: every datom and reply identical, the one branch stable, per account and commit boundary identical with 0 decline datoms, the source-less case identical; exit 0 |
| `era3/idents7.sh` | `IDENTS7_VERDICT OK`: 72 of 72 equal in each of 11 settings, 0 new, 0 differ, 0 missing |
| `era3/idents9.sh` | `IDENTS9_VERDICT OK`: **83 of 83 equal in each of 12 settings, nothing moved, missing or new**; installed functions and replies equal |
| Load fix, `race`, control `060ad0fdd` | exit 0: the control broken (`lost-always` escapes, `lost-once` planted 500, `loop` 3 of 1,600 wrong), the pin every case the typed 409, `loop` 0 wrong |
| Load fix, other steps | exit 0: 199 sites, 113 symbols, the list 113, new []; plants OK; served 0 unbound, 64 of 64 in 2 of 2; entries 7 of 7; hook2 0 in both arms; throws `:leaking []`; idents equal, `LR1R_COMPARE OK` |
| SDK suite, plain and `save-wire` | 509 passed, 53 skipped, 0 failed; build and `tsc` exit 0, both |
| Gateway-free: join and notify unit tests, `derived-seal.test.ts`, `era9/f1.test.ts` | 66 of 66 |

**Unchanged.** With every option off the fixes change nothing: the gateway's 9 lines are inside the setting's check,
which runs only under the option, and every writer change is behind `derivedSealOn()`.

## 7. Verdict, conditions, the standing gate, and what next

| Fix | Verdict | Why |
| --- | --- | --- |
| A1 (`7f4554d08`) | **closed** | nothing of a removed subject's protected values in clear anywhere the archive touches, on two gateways under both removal rules and at the cap on realistic data; the rows are content-free and checked by form at the gateway; no reorder. The generation restart repeats every item of the subject (by design, the owner's to know) |
| F1 (`466d82264`) | **partly closed** | the fourth review's stuck case closed; the refusal is typed and writes nothing; 200 to 660 forms work through removals and generations. Open: V1 (section 2). A subject with 10 or more expired documents, or any subject of a release let through by the exemption, is stopped at every event of an accepted release, silently. At 58 or more expired documents the stop is for good |
| A2 (`8a07b41f1`) | **closed** | the helper's forms moved byte for byte; gate (e) and suite 8 run on this branch, 0 violations; with the builder's oracle change taken only in its narrowed form (section 4 (b)) |

**Fit to merge after the rebuilt line (`ed7df9601`) lands: yes**, with every option off unchanged (section 6), on these
conditions:
1. the oracle of `b3647cc6c` replaced by the narrowed one of this branch (another account's delivery lands or is
   refused only with the two removal codes, and every refused one lands when sent again); the counting one cannot fail;
2. the exit-status commit of this branch taken with it (`era4/inproc.sh`, `era5/inproc.sh`, `era5/cost.sh`), so the
   option's gates fail when their oracles do;
3. V1 recorded as open against the option (it stays off by default), and the option not described as "no subject
   stopped" until V1 is fixed;
4. the owner told the two product facts of sections 1 and 4: one removal re-sends every notice of that subject (with
   the option), and during a removal every account's deliveries out of that database are refused, recovering on the
   next try with the option and never with every option off.

**The standing gate for this line** (each exits by its verdict now):
- every option off: `era3/paired7.sh`, `era3/idents9.sh` (83 of 83 in each of 12 settings), the key gate `paired`
  against the base, the SDK suite plain and with `save-wire`;
- the option on: `era4/inproc.sh on` (1,000 schedules, the narrowed oracle; 0 violations), `era5/inproc.sh cases8`,
  `era9/stack-privacy6.sh` under both removal rules (`A1_VERDICT OK`), `era9/f1.ts` and `era9/f1.test.ts`;
- for V1, once fixed: `era9/f1r.ts` with `kept:580:10`, `grow:580:8:16` and `grow:580:8:60`, which must show no
  `LedgerFull` for X.

**Which of F3 to F8 next: F5, with F7 beside it.** F5 (a write's account is the account it claims) is the only one of
the six where one account's write keeps another account's content past that content's removal on request, through an
ordinary write path, in the one database every account shares: a writer that names the wrong account (a bug, not an
attacker) is enough, and the removal is the promise the option exists for. F3 and F4 need a database written under the
option without its boundary declared, or protected values written before the declaration: the held store always
declares, and the owner ruled migration out (2026-11-25), so both are narrower. F6 is a cost bound, F8 is the gate's
own. F7 is one line in `ledgerMode` (refuse `whole` under the option) and costs nothing to take in the same pass. V1 is
F1's own remainder, not one of the six: it belongs to the F1 fix and should not wait behind them.

## 8. Run notes and this branch's files

- **Times** (from `date`, EST): started 03:34; every option off 03:36 to 03:58; option on 03:58 to 04:18; the growth
  cases 04:24 to 04:42 (`f1r3`, `f1r4`). One heavy slot per step through `lab/bin/heavy.mjs` (default poll); before each step the heavy
  processes and the four slot owners read and logged (`r6/slot-checks.log`); no step started while a `DX-INT` heavy
  process waited without a slot. One slip, stated: in `lane2.sh` and `lane3.sh` the check for a `DX-INT` `-card-`
  process applied only to the first lane's step names (the shared file set its own list after mine), so for the option-on
  steps it was not enforced by the script; the `ps` listing logged at each of those starts shows no `-card-` process.
  The growth lane sets its list after the shared file.
- **Images:** none built. Every container ran the runtime image `sha256:21a67288007d…` by ID with the pin's sources
  mounted (gateway source SHA-256 `d713d406…` in each run's folder), names prefixed `tx2-dxera5r6-` (the stacks) or the
  runners' own run prefixes; each removed by ID at its end; none left (checked at the end).
- **Memory:** the in-process runs and the stack at the runners' sizes, within the 5 GiB.
- **Evidence:** `DX-ERA5/r6.tar.gz` and its SHA-256 file in the lab evidence folder (every `.out`, every run folder,
  the lane scripts and the slot log).
- **This branch's files** (lab only; no product file):
  - commit 1, the exit status (section 5): `era4/inproc.sh`, `era5/inproc.sh`, `era5/cost.sh`;
  - commit 2, the review: this page; `era9/privacy6.ts` and `era9/stack-privacy6.sh` (section 1); `era9/f1r.ts`
    (section 2); `era4/races.clj` (the narrowed oracle, section 4 (b)).
  - commit 3, section 9: `era9/offseq.ts`.

## 9. Addendum: one removal and every account's recorded notices, with every option off

The coordinator asked me to make one sentence of section 4 exact before it goes to the owner: "With every option off it
never recovers: one removal stops every account's recorded notices." This section is about the one branch as it stands
(`origin/exp/DX-INT1` at `0a14aa4ca`, removal on request and the Publish line merged, every option and switch off).

**It means what it says, and it is a fault of its own.**

**1. The sequence.** The database has protected attributes declared (the writers read the removal sequence only then:
`readErasure` returns nothing for a database with none). Account B has published, settled and recorded. Its notice
cursor and every packet it recorded carry the database's removal sequence at that time (`erasureSeq`), and so does every
release it published (the marker). Then one removal on request of one value anywhere in the database (on the
database-wide rule the sequence has no notion of an account) moves the sequence by one. From then on, for B (line
numbers of `0a14aa4ca`):

| B's write or read | Result | How it is refused | For how long |
| --- | --- | --- | --- |
| reading its recorded packets, and so delivering them to a recipient | refused | the writer's own `ErasureFrontierChanged`, "Discard the old protected input cut", thrown before any request (`recorded.ts` 410: each packet's stamp against the current sequence) | for good: a packet's stamp never changes |
| recording the notices of any release, old or new (notice frames) | refused | `ErasureFrontierChanged`, "Recorded notices belong to an earlier removal sequence", before any frame (`recorded.ts` 198-199: the cursor's stamp against the current sequence) | for good: only a recorded frame rewrites the cursor's stamp, and none is let through |
| a recipient taking a packet (the receiver) | refused | `ErasureFrontierChanged`, "Receiver erasure frontier unavailable or stale" (`receiver.ts` 20-23) | for good, as above |
| settling the values of a release published before the removal (value frames) | refused | "Discard the old protected input cut" (`archive.ts` 306 and the other `recheckErasure(..., marker.erasureSeq)` calls) | for good: the release's stamp is fixed |
| a new Publish, and settling its values | not refused by the removal sequence | In the Publish line's run `M3`, a Publish in flight across the removal was refused once and landed when offered again. In my W0 run the next Publish failed on a read instead (see 3) | – |

**What gets B out: nothing in the code.**
- A new read of the sequence does not, because each check compares with the stamp stored in the cursor, packet or
  release, not with an earlier read.
- A restart does not, because everything compared is durable (shown below).
- A new Publish does not either. By the code its values can settle (its release carries the new stamp), but the
  recorder's cursor check comes before any release, so its notices are never recorded. (The cursor check was run on R2 and read for a later release; the next Publish did
  not land in my run, see below.)

Nothing outside the code was tried. Removing or rewriting B's cursor row by hand is not a product path.

**2. No option is needed to reach it.**
- **Settings in the run:** every `TX2_` variable was empty. That includes the Publish line's two frame switches (count
  frames, the head precondition). The derived option was off, the removal rule database-wide, and no setting was stored
  for the account (none is stored without a switch).
- **Removal on request works with all of that off.** It takes the protection declaration (a call on the database, not an
  option) and the removal itself.
- **Recorded notices and deliveries are written with all of that off.** The owed Publish, its settlement, the recorder
  and the delivery all ran: R1 recorded 1 packet, and the recipient received 60 deliveries.
- **One limit found on the way: sealed protection.** If a database's protection is declared *sealed*, the Publish line
  does not get that far with every option off. The gateway refuses every in-transaction preview on such a database: 409
  `ProtectedPreviewUnavailable` ("A protected row preview requires a guarded save", `storage.clj` `read-rows` and
  `read-db`, the same on `0a14aa4ca`). Installing the census needs a preview, so my first two attempts stopped there
  (`r6b/offseq-first`, `offseq-second`). On a database with sealed protection, the Publish line's writers do not run at
  all with every option off. The stop is reached on databases with plain protection.

**3. The reproduction.** The driver is `era9/offseq.ts`, a W0 account B (subjects X, Y and Z, holding no protected
value). The database's document type and expiry are protected (plain), and a document of subject OTHER, outside B's
roster, holds a protected expiry. The removal is of OTHER's expiry only.

```
ERA5_DRIVER=../era9/offseq.ts ERA5_EXTRA_ENV="TX2_SETTLE_FRAMES= TX2_SETTLE_PRECONDITION=" \
  node lab/bin/heavy.mjs --label <name> -- bash lab/experiments/EXP-DX1/era5/run.sh <new absolute dir> off
```

- **Where it ran:** on this review branch, which is `ed7df9601` with every option off (the pin's 9 gateway lines are
  inside the option's check).
- **Why it is the same code as `0a14aa4ca` for this path:**
  - Since the two lines' common base `53f131393`, the one branch changed only the gateway's row-text check
    (`row_text.clj`, its call in `storage.clj`, `main.clj`'s JSON-object check, `selftest.clj`).
  - Nothing changed in the writers (`recorded.ts`, `receiver.ts`, `archive.ts`, `account.ts`, `datomic-erasure.ts`) or
    in the gateway's removal code.
  - `ed7df9601`'s two commits are the derived line, which is behind the option. With every option off it is identical
    (section 6).

Output (`r6b/offseq`, 05:00 to 05:02 EST, the final form of the driver; the fourth attempt printed the same lines
under an older verdict rule). The lines' code positions are the review branch's:

```
OFFSEQ switches {"switches":{"TX2_SETTLE_FRAMES":"","TX2_SETTLE_PRECONDITION":""},"derivedSeal":false,...}
OFFSEQ before-removal {"frontier":0,"r1":{"sequence":1,"settle":{"ok":true,"value":"stored"},"record":{"ok":true,"value":"recorded"}},"packets":{"ok":true,"value":1},"deliver":{"ok":true,"value":60},"r2":{"sequence":2,"settled":false}}
OFFSEQ removal {"of":"OTHER's expiresOn (not in B's roster)","assertions":1,"seq":1,"keysGone":true,"frontier":1}
OFFSEQ after-at-once {"frontier":1,
  "readPackets":{"ok":false,"error":"ErasureFrontierChanged: Discard the old protected input cut @ async RecordedNotices.orderedPackets (actv-lazy/join/recorded.ts:860:9)"},
  "deliver":{"ok":false,"error":"ErasureFrontierChanged: Discard the old protected input cut @ async RecordedNotices.orderedPackets (...)"},
  "settleR2":{"ok":false,"error":"ErasureFrontierChanged: Discard the old protected input cut @ async JoinedAccount.marker (actv-lazy/join/account.ts:978:5)"},
  "recordR2":{"ok":false,"error":"ErasureFrontierChanged: Recorded notices belong to an earlier removal sequence @ RecordedNotices.turn (actv-lazy/join/recorded.ts:357:13)"},
  "publishR3":{"ok":false,"error":"ReadError: Datomic read failed <- Error: Schema validation failed <- Error: [object Object]"}}
OFFSEQ after-restart {the same five answers, after 3 s, every writer opened afresh}
OFFSEQ_VERDICT REPRODUCED
```

**The next Publish (R3) failed too in this run, but not on the removal sequence.** It failed on a read the SDK refused
("Schema validation failed"), which I did not trace; my guess is the removed value's row in a read the Publish makes. The
Publish line's own run `M3`, on its deep miniature with every option off, had the republish land after the removal. So I
do not count new Publishes as stopped by this fault. That they land on W0 with a removed value in the database is not
shown either.

**4. The code that decides it, what would narrow it, and the change I would accept.**
- **What decides it:** the Publish line's writers compare stamps with the database's whole removal sequence. The three
  places are the recorder's cursor check, the packet read and the receiver; the settlement does the same for releases.
  `readErasure` and `recheckErasure` are called with no account, so `seq` counts every removal in the database. The
  gateway keeps that `seq` under both removal rules, so the per-account switch (`TX2_REMOVAL_PER_ACCOUNT=1`) does not
  change these checks (read, not run). The gateway's own source check (`removal_commit.clj` `check-source!`, 409 and 503,
  section 4) is not reached: the writers refuse first.
- **What would narrow it: the account-ticket line** (`origin/exp/DX-ACT9-account-tickets`, unmerged). Under
  `TX2_ACCOUNT_TICKETS=1`, on a database guarded per account, its recorder checks the cursor's stamp against the
  account's own removals (`cursorAuthority`: `stamp <= seq`, `accountSeq <= stamp`, `unscopedSeq <= stamp`), and the
  packet read does the same. Two limits remain even with it:
  - under the database-wide rule it still compares the whole sequence;
  - a removal that touches one of B's own subjects with a notice ledger still refuses B (its `cursorAuthority` comment
    says so; I did not look for a way on there).
- **The derived-copies option** (`ed7df9601`, on) is the line where the recorder goes on after a removal: it forgets
  the subject and restarts it in a new generation (sections 1 and 4).
- **The smallest change I would accept on the one branch without that line has two parts:**
  1. **Under the per-account switch,** pass the account into those three checks and the settlement's, and compare as
     `recheckErasure` already does for an account (DX-ERA2's narrow form: `sequence <= seq`, `accountSeq <= sequence`,
     `unscopedSeq <= sequence`). That is the core of DX-ACT9's `cursorAuthority`, without its gateway tickets. Then a
     removal in A stops nothing of B's.
  2. **For the database-wide rule, and for B's own removals, a way on rather than a narrower check.** Under the
     database-wide rule nothing narrower is correct: the sequence cannot say which account a removal touched. So when the
     recorder finds the sequence moved, it drops the packets stamped earlier that no recipient has taken, and records the
     account's items in force again at the new stamp, re-delivering them as the derived option's generation restart
     does for one subject. A recipient already holding an old packet keeps its copy, as with every option off today.

  Until then, with every option off, removal on request and recorded notices cannot share a database without this
  stop.

**5. Severity: High**, as I would file it against the one branch.
- **Why High:** one routine action, a removal on request for any subject of any account, stops for every account in the
  database, permanently and with nothing in the code to recover:
  - its recorded notices;
  - their delivery;
  - the settlement of every release published before the removal.
- **Why not Critical:**
  - it fails closed: nothing removed is served;
  - nothing is lost: the facts and the releases stay, and new Publishes land.

**The request sizes of section 2, with every option off:**
- **Measured:** only with the derived-copies option on. All four runs that recorded frame sizes had `TX2_DERIVED_SEAL=1`;
  no run with every option off had the frame counters on.
- **The cause, read and not measured:** a retraction is priced as its ID, while the store sends the retracted row back
  whole (`DatomicStorageAdapter.ts` `retract`).
- **So with every option off:** the same under-count is present, but smaller. A whole ledger's change retracts one old
  ledger row beside its new one, which the estimate's 3x wire factor mostly covers unless the ledger shrinks. Only the
  option retracts up to four sealed parts of about 11 KB each beside a small new piece.
