# The derived copies option's open findings, fixed one by one (DX-ERA9)

Builder DX-ERA9, 2026-12-01. Branch `exp/DX-ERA9-derived-option-fixes` from `ed7df9601` (the derived copies line
re-applied on the one branch, ruled fit to merge with every option off in `era8/REVIEW-5.md`,
`origin/exp/DX-ERA5-derived-copies-review-5` at `35a62c0ea`). The option is `TX2_DERIVED_SEAL` (default off). The
order, each its own commit: A1 (the option with the Publish line's notice archive), F1 (a subject stopped for good at
the parts cap), A2 (the option's in-process gates without the account-ticket line). F3 to F8 stay open (section 9).
The second pass (section 4) answers the sixth review: V1, the frame price, and the review's two conditions.

Every time on this page is from `date` on the Mac; Mac numbers are correctness only, never results. Gate tools: the
fixed `era3/paired7.sh`, `idents7.sh`, `idents9.sh` and their `_cmp.py` files, byte for byte from
`origin/exp/DX-ERA7R-transport-check-review` at `380d33c21` (commit `6f21eaac7` here): they exit 1 unless their printed
verdict is OK.

## 0. Answer

- **Second pass (the sixth review), section 4:** the review's two conditions taken as their own commits; the frame
  price corrected under the option to the bytes the SDK sends (a retraction sends its whole row twice: row and change
  record); V1 fixed by taking old parts and the kept set out of the head's frame (a head of its own key, the kept set in
  parts, replaced parts retracted at the next change), so a sealed ledger has no cap and no subject is stopped for its
  expired documents (0 to 200 shown); with every option off nothing changes. The first pass's F1 (below) is superseded.
- **A1 fixed:** the option works with the notice archive; the archive's rows are content-free (`{id, retired, seq,
  subject, generation}`), a removed value survives in no row and no part, and a forgotten subject restarts at sequence 1
  whatever its rows say (`ARCHIVE_VERDICT OK`, section 1).
- **F1 fixed by the fourth review's agreed fix:** under the option the archive is on for every account, a sealed ledger
  never has more parts than a later change can retract with everything that rides with it (4 parts, priced with the Y1
  cursor), and a Publish over that is refused with `ReleaseTooLarge`; 200 forms take 2 parts, 660 fit, 670 are refused
  (`F1_VERDICT OK`, section 2). What it does not remove is stated (2.2). **Superseded by the second pass:** that cap
  is 0 parts once frames are priced with what they send; the head's frame no longer carries old parts (section 4).
- **A2 fixed:** gate (e) and the attack suites run on this branch without the account-ticket line (0 violations sealed;
  one oracle that was the ticket line's own promise is now a count, section 3; in the second pass replaced by the
  review's narrowed oracle, 4.1).
- **With every option off nothing changes against `ed7df9601`**, at each of the three commits (identities, paired
  runs, the load fix, the SDK suite plain and `save-wire`).
- **F3 to F8 open, unchanged** (section 9).

## 1. A1: the option and the Publish line's notice archive

**The finding** (fifth review, medium): the recorder asserted `!archive || !(derivedSealOn() || subjectStopsOn())`
before it read the archive, and `account-settings.ts` writes `ledger: "parts", archive: true` at every settings
transition, so with the option on any account whose settings were ever turned on stopped recording notices with an
untyped assertion at every event. It also blocked F1's agreed fix (the archive on under the option).

### 1.1 Design (written before the code)

**What the archive is, in clear** (the Publish line, U9 and Z4, `ledger-parts.ts`): under the account setting
`archive` a subject's ledger holds only its items in force; each retired item is one row of its own,
`recorded-retired:<subject>:<item ID>` = `{id, retired: true, seq, subject}`: no payload, so no value of a subject's
facts (the ID is a hash of the item's key, kind, rule and subject). The kernel's fold reads the ledger plus the rows
of the work items not in it (a retired item that comes back continues at its sequence + 1); its output's items in
force are the new ledger and its retired items become rows. Each row is one more unit of the subject's candidate
after the ledger's parts, written before the head.

**Under the option, the same, with three differences:**

1. **The rows are read after the ledger is opened.** The sealed path's ledger units are sealed records of chunks of
   items; the item IDs (which decide the rows a fold reads or replaces, `retiredWanted`) are inside them. So the sealed
   path opens the ledgers first (as it already does), then reads the rows, then folds (`foldInput`, unchanged), then
   splits the output: the items in force are sealed in chunks as before (the ledger in units); each retired item
   becomes its row, in clear.
2. **A row names the subject's notice generation** (`archivedItemSealed`: `{id, retired: true, seq, subject,
   generation}`), and a fold reads only the rows of the subject's current generation (`rowsOfGeneration`; a row
   without one is generation 0). Why: under the option a subject a record of which opens as removed is forgotten
   (`era4/DERIVED-COPIES.md` 3.4): its ledger is taken as empty and it takes a new generation, the removal's sequence,
   and its items start again at sequence 1. A row written before that, of the old generation, must not continue an
   item's sequence (the recipient replaces the subject's state at a new generation and expects sequence 1). A
   forgotten subject therefore reads no rows; its old rows stay (content-free) and are never read again, and a row of
   the new generation replaces one when the item retires again.
3. **The gateway's check accepts exactly this form.** Under the setting every derived document is checked
   (`derived_seal.clj` `check-rows!`); the row's kind was already listed, content-free and exact (the third review's
   T2: `{id, retired, seq, subject}`, its ID and subject those of its key). It now also accepts `generation`, a
   number, and nothing else. The recorder's cursor (`notice-progress`) under the archive carries `archive: true`; the
   cursor's exact form now accepts that field (before, an archived account's first sealed frame would have been
   refused as unsealed).

**What a removal reaches, and what stays.** A removed value must not survive in an archived notice, in any part,
after the removal is published, and nothing of a protected value may be in clear in the archive:
- the ledger's parts are sealed records of chunks of the items in force (as before): after the removal they open as
  removed, and the subject is forgotten at its next event;
- a row holds an item ID, a subject ID, a sequence and a generation: no payload and no value of the subject's facts,
  by construction (the writer builds it from those four fields only) and by the gateway's check (any other key, or a
  field not of its form, is refused 409 `DerivedRecordUnsealed`). The archive therefore never holds a protected value,
  before or after a removal;
- the deliveries are sealed as before.

**The subject stops (`TX2_SUBJECT_STOP`, in clear)** get the same fold and rows as the clear path without them: a
subject whose evaluation failed has no work items and reads no rows; the others fold with the archive exactly as
without the stops.

**A restart inside a subject.** The units of a subject written by an earlier frame of the same event are counted by
the cursor (`part`): its deliveries, then its parts, then its rows. The sealed path keeps the parts already written
exactly as stored (a part is never sealed twice). With rows after the parts, the parts written are now the keys of
the event that exist, in order; the units after them are rows, recomputed exactly (a row's content is fixed by the
fold, so the units after the cursor are the ones the first frame would have written).

**With every option off nothing changes:** the clear path (no stops) is the one branch's line for line; the gateway's
check runs only under the setting; the rows a clear account writes keep their form (no generation).

### 1.2 What was built

Commits `b1b81ee71` (the code, the gate and this design) and `ffd9e0c02` (the gate prints values with BigInt sequences).
- `actv-lazy/join/recorded.ts`: the recorder's assertion removed; `sealedCandidates` takes `archive`, reads the rows
  after opening the ledgers, folds with them, seals the items in force only and returns the rows as units after the
  parts; a restart inside a subject takes the parts written as the event's existing part keys; the clear stop path folds
  with the archive.
- `actv-lazy/join/ledger-parts.ts`: `archivedItemSealed`, `rowsOfGeneration`; `noticeCandidateUnits` takes the rows.
- `derived_seal.clj`: the archive row's optional `generation`; the cursor's optional `archive: true`. No new lazily
  resolved site, no stored function.
- `era9/archive.ts`: the gate (its header states the cases and the checks).

**The gate, option on** (`era9/archive.ts` through `era5/run.sh`, `ERA5_EXTRA_ENV="TX2_NOTICE_LEDGER=parts
TX2_LEDGER_CAP_AT_PUBLISH=1"`, one held deep account of 3 subjects, releases of 200, 20 and 200 forms, subject 0's
document date removed between the second and third; head `ffd9e0c02`, 2026-12-01 02:30:17 to 02:31:10 EST). **Pass
mark: printed lines** (each `ARCHIVE_CHECK ... ok`, then `ARCHIVE_VERDICT OK`; the script exits 0 exactly then). Before
this fix the recorder threw the assertion at the first event. The lines:

```
ARCHIVE_CHECK recorded ok {"r1":{"seq":1,"settlement":"stored","recorder":"recorded"},"r2":{...,"recorder":"recorded"},"r3":{...,"recorder":"recorded"}}
ARCHIVE_CHECK cursor-archive ok {"cursor":{"archive":true,...,"ledger":"parts",...}}
ARCHIVE_CHECK rows-written ok {"rowsAfterR2":{"s0":180,"s1":180},"retiredInLedger":0,"itemsInForce":{"r1":201,"r2":21,"r3":201},"parts":{"r1":2,"r2":1,"r3":2}}
ARCHIVE_CHECK rows-form ok {"rows":1080,"bad":[]}
ARCHIVE_CHECK no-clear-value ok {"dates":1,"found":[]}
ARCHIVE_CHECK removed-after ok {"removal":1,"s0":{"units":1,"removed":1},"s1":{"units":1,"removed":0},"deliveries":{"s0":{"readable":0,"removed":201},"s1":{"readable":201,"removed":0}}}
ARCHIVE_CHECK forgotten ok {"generation":1,"removal":1,"items":201,"backWithAnOlderRow":180,"seqs":[1]}
ARCHIVE_CHECK continued ok {"back":180,"wrong":[]}
ARCHIVE_VERDICT OK
```

So: the account records every release with the archive on; R2 moved 180 retired items of each subject into rows and
its ledgers hold the 21 items in force (2 parts, then 1); every row has exactly the five fields; no row and no part
holds subject 0's document date as text; after the removal subject 0's ledger and every one of its 201 deliveries open
as removed, subject 1's open; at R3 subject 0 is in generation 1 (the removal's sequence) with every item at sequence
1, although 180 of its items have rows of generation 0; subject 1's 180 returning items continue at their row's
sequence + 1.

**Every option off, against `ed7df9601`** (same chain, 02:31:10 to 02:43 EST, one heavy slot per step; before each
step the owner files and `ps` were read and logged, `slot-checks.log`: no `DX-INT` step waited and none with `-card-`
ran):

| Gate | Pass mark | Result |
| --- | --- | --- |
| `idents7.sh` (fixed) | exit status, set by the printed `IDENTS7_VERDICT` | exit 0; `IDENTS7_VERDICT OK`; each of 11 settings `72 before, 72 after; equal 72; differ 0; missing 0; new keys 0` |
| `idents9.sh` (fixed) | exit status, set by the printed `IDENTS9_VERDICT` | exit 0; `IDENTS9_VERDICT OK`; each of 12 settings `variables one 83 head 83, common 83 equal 83, moved [], missing [], new [] \| installed {'lean': 'equal', 'legacy': 'equal'} \| replies equal`; `IDENTS9_SUMMARY settings 12 with a moved, missing or differently installed identity: 0` |
| `paired7.sh` (fixed) | exit status, set by the printed `PAIRED7_VERDICT` | exit 0; `PAIRED7_VERDICT OK`; `PAIRED7_ONE_STABLE True`; `PAIRED7_EVERY_DATOM a-off vs one: identical \| replies identical` (and `b-off`); `PAIRED7_WITHOUT_DECLINE` a- and b-subject, a- and b-commit: `identical \| decline datoms ['0', '0'] \| replies identical`; `PAIRED7_SOURCELESS` sl-a and sl-b: `every datom identical \| replies identical` |
| Key gate, `paired` phase | exit status (the gate fails unless the logs and replies are identical) and the printed lines | exit 0; `B2_PAIRED_COMPARE removals native log identical \| replies identical \| key store after a shred pass identical` and the same for `none` (651 and 647 datoms unsealed) |
| Load fix, `race`, control `060ad0fdd` | exit status | exit 0; every `LR1_SUMMARY` `:ok true`: the control broken (`lost-once` 500 `GatewayError` planted, `lost-always` escaped), this head `lost-once` and `lost-always` 409 `ProtectionPolicyMismatch`, `loop` 0 wrong |
| Load fix, other steps | exit status | exit 0; `LR2C_INVENTORY lazy lookups: 199 sites, 113 symbols; review's list 113; new []; no longer resolved []`, `LR2C_INVENTORY OK`, `LR2C_PLANT OK`, `LR1R_THREADS_BY_HOOK ()`, `LR1R_SERVED_SUMMARY ... :not-bound-at-accept 0, :answers 64, :wrong 0 ... :ok true` (twice), `LR1R_HOOK2 ... :ok true` (both arms), `LR1R_THROWS_SUMMARY ... :ok true`, `LR1R2_THROWS_SUMMARY ... :leaking [], :ok true`, `LR1R_COMPARE OK` |
| `sdk-suite.sh`, plain | exit status | exit 0; `Tests  509 passed \| 53 skipped (562)`, `vitest exit 0`, `tsc exit 0` |
| `sdk-suite.sh`, `save-wire` | exit status | exit 0; the same counts |

**Mac, no gateway** (dx-era8 worktree): the recorder's unit tests (`recorded-split` 8, `frames` 5, `bulk` 7, `held` 3,
`derived-seal` 4) pass; the Publish line's gateway-free tests (`act10/*.test.ts`) pass, 76 tests, 11 skipped, except
`review6-journal-page.test.ts`, which imports a workspace package this path cannot resolve (it is a stack test; not
run).

## 2. F1: a subject stopped for good at the sealed parts cap

**The finding** (fourth review, high; fifth review: the cap one lower, 9): a change of a sealed ledger in parts
retracts every old part in the head's frame, beside the head change, the cursor change and what rides with them (the
subject's generation when a removal restarts it, its kept set of T1, a named stop's retraction). `ledgerPartsMax()` was
sized for a smaller piece (no generation, no kept set, no stop, no `form: "units"`), so a subject with 8 to 10 parts
(about 1,260 to 1,600 items: the account's history, since W0 keeps retired items) could be refused at every later event:
stopped for good, and the Publish that brought it there had been accepted with 200, the stop never reported.

### 2.1 Design (written before the code): the fourth review's agreed fix

`era5/REVIEW-4.md` section 3, "the smallest change I would accept", all three parts, with the Publish line's corrected
cursor size (Y1):

1. **Under the option the retired-item archive is on**, for every account (not only those whose settings were turned
   on): at an event boundary the recorder takes `archive` when the option is on, and the cursor keeps it. A sealed
   ledger then holds the items in force only (A1 built the archive under the option), so its size is bounded by what one
   release owes a subject, not by the account's history.
2. **The sealed cap priced with the real closing piece** (`ledger-parts.ts` `sealedClosingPiece`, `sealedPartsMax`):
   the largest k for which k part retractions, the head change (the units form, at the largest counters), the cursor
   change (the Y1 cursor: a 64-character epoch, every counter the largest safe integer, `archive: true`), the generation
   change (a retraction and a put, the largest safe integer), the kept-set change (a retraction and a put of a room of 8
   IDs) and a named stop's retraction, every row ID 40 characters, fit the writer's bound. The writer never writes a
   sealed ledger of more parts (`ledgerChangeUnits`), so every ledger it writes can be changed again by its next event,
   whatever rides with that change. A subject whose kept set written now is larger than the room gets the cap for its own
   kept set (fewer parts). The part itself is priced with the Y1 cursor too (`ledgerPartValueMax`). A unit test fails
   if the real piece at the cap does not fit or one more part would (`era9/f1.test.ts`).
3. **The cap enforced at the Publish** (`account.ts` `ledgerCap`): under the option, for every account (the held
   account's check before its definitions are written, and the plan's own), a release is refused with
   `ReleaseTooLarge` (a typed answer, nothing written) when one subject's worst ledger of it would need more sealed parts
   than the cap: the release's notice items as the clear cap counts them (each notice policy, plus twice the base rules),
   built with the longest IDs (`worstLedgerStates`, the clear cap's sample) and chunked as the sealed writer chunks them,
   with 3% of each chunk kept back (`recorded.ts` `sealedLedgerParts`). The clear cap's rule stays: a release whose notice
   policies an earlier release held all at once always publishes.

Rejected for now: deferred retraction (the review's other path, which removes the cap from the frame): it needs the old
parts' list durable in the head and their retraction in later frames, a larger change to the frame filler than this fix;
it is the change to make if one release must owe one subject more than the cap below.

### 2.2 What was built

Commit `520fcc8ca` (code, unit test, gate, this design), and `df3914442` (the gate's second release made a different
release: its first run published the same release twice, which makes no new event, so the removal was never
recorded; the check now also asserts the sequences move).
- `ledger-parts.ts`: `sealedClosingPiece`, `sealedPartsMax(kept)`, `keptRoom` = 8; `ledgerChangeUnits` refuses
  (`FrameTooLarge`, "ledger needs", which the recorder names `LedgerFull`) a sealed ledger of more parts than
  `sealedPartsMax(max(8, the kept set written with it))`; `ledgerPartValueMax` priced with the Y1 cursor;
  `worstLedgerStates` (the clear cap's sample, shared; `worstLedgerChars` computes the same as before).
- `recorded.ts`: the archive at an event boundary under the option; the kept set's size passed to the cap;
  `sealedLedgerParts`.
- `account.ts` `ledgerCap`: the sealed capacity under the option, for every account.

**The numbers** (`era9/f1.test.ts`, the writer's own estimate, no database):

| | Value |
| --- | --- |
| `sealedPartsMax()` (room for a kept set of 8) | **4 parts**: the closing piece at 4 is 7,985 us, at 5 would be 8,223 (bound 8,000) |
| the same with a kept set of 0, 1, 4, 16, 32, 64 | 4, 4, 4, 3, 2, 0 |
| `ledgerPartsMax()` (clear ledgers, unchanged) | 9 |
| `ledgerPartValueMax()` with the Y1 cursor | 12,765 characters (12,918 with the old sizing cursor); a full sealed chunk is about 11,400 |
| a release of 200 synthetic forms | 2 sealed parts |
| the largest synthetic release that fits the cap | 660 forms (4 parts); 670 needs 5 and is refused at the Publish |

So the cap is lower than before (4 parts, about 660 synthetic forms of one release, against the old 9 to 10 parts that
the account's history could fill and then not change), and it is a hard bound with no stuck state: a ledger at the cap
changes again with its generation, its kept set (up to 8 IDs, or its own if larger) and a stop's retraction all in the
same frame. The owner's requirement (200 forms and more) is served with 2 parts, half the cap.

**The unit test** (`node --test era9/f1.test.ts`; pass mark: exit status, 4 of 4): the cap's piece fits at 4 parts and
not at 5; the recorder's own closing piece at the cap (built by `ledgerChangeUnits` with incompressible units, plus the
generation, kept-set and stop changes and the Y1 cursor) fits and is within the priced one, for kept sets of 0, 1 and 8;
the writer refuses a fifth part (`FrameTooLarge`, "ledger needs") and fewer parts with a kept set of 32; a full part
fits with the Y1 cursor; 200 forms take 2 parts and the largest release that fits is 660 forms. Printed:
`{"sealedPartsMax":4,"keptRoom":8,"ledgerPartsMax":9,"us":7985,"next":8223}`,
`{"forms200Parts":2,"largestFormsThatFit":660,"partsAtIt":4,"partsAfter":5}`.

**The gate, option on** (`era9/f1.ts` through `era5/run.sh`, `TX2_NOTICE_LEDGER=parts`, no account setting: the
archive is on by the option; W0 format, X, Y and Z, Y's document expired so Y holds a kept notice; head `df3914442`,
2026-12-01 02:58:00 to 02:59:34 EST). **Pass mark: printed lines** (`F1_CHECK ... ok` each, then `F1_VERDICT OK`; exit 0
exactly then). The case `keep:660` is the fourth review's stuck case: ledgers at the cap (4 parts) when X and Y take
their first generation (Y with its kept notice), which before this fix was refused for good from 8 or 9 parts:

```
F1_CHECK keep:200 recorded ok {"first":{"settlement":"stored","recorder":"recorded"},"second":{"settlement":"stored","recorder":"recorded"}}
F1_CHECK keep:200 no-stop ok {"pl:s00000000":[null,null],"pl:s00000001":[null,null],"pl:s00000002":[null,null]}
F1_CHECK keep:200 at-most-cap ok {"cap":4,"parts":{"pl:s00000000":[2,2],"pl:s00000001":[2,2],"pl:s00000002":[2,2]}}
F1_CHECK keep:200 removed-before ok {"removal":1,"keysGone":true,"X":{"units":2,"removed":2}}
F1_CHECK keep:200 new-generation ok {"removal":1,"sequences":[1,2],"generations":{"pl:s00000000":1,"pl:s00000001":1,"pl:s00000002":0},"keptY":[1,1]}
F1_CHECK keep:200 archive-on ok {}
F1_CHECK keep:660 recorded ok {"first":{"settlement":"stored","recorder":"recorded"},"second":{"settlement":"stored","recorder":"recorded"}}
F1_CHECK keep:660 no-stop ok {"pl:s00000000":[null,null],"pl:s00000001":[null,null],"pl:s00000002":[null,null]}
F1_CHECK keep:660 at-most-cap ok {"cap":4,"parts":{"pl:s00000000":[4,4],"pl:s00000001":[4,4],"pl:s00000002":[4,4]}}
F1_CHECK keep:660 removed-before ok {"removal":1,"keysGone":true,"X":{"units":4,"removed":4}}
F1_CHECK keep:660 new-generation ok {"removal":1,"sequences":[1,2],"generations":{"pl:s00000000":1,"pl:s00000001":1,"pl:s00000002":0},"keptY":[1,1]}
F1_CHECK keep:660 archive-on ok {}
F1_CHECK over:670 refused-typed ok {"refused":"ReleaseTooLarge: Release refused: one subject could owe 692 notice items from this release (670 notice policies, 670 not published before, and up to 22 from the base rules), a sealed ledger of about 5 parts, over the 4 the settlement can write for one subject and change again (TX2_DERIVED_SEAL). ...","sequence":[0,0]}
F1_VERDICT OK
```

Its first run (on `520fcc8ca`) failed `new-generation` in both `keep` cases with every generation 0: the gate published
the same release twice, which makes no new notice event, so the second "release" recorded nothing after the removal. A
fault of the gate, not of the writer; fixed in `df3914442` (the check now also asserts the sequences move and that X's
ledger opens as removed before the second release).

Not reached by the gate: Y's kept set was already written at the first release, so at the second its kept set did not
change; the closing piece with a first kept set, a first generation and a stop's retraction all at once at the cap is
the unit test's (priced at their largest, retraction and put each).

**The archive gate again on the F1 head** (`era9/archive.ts`, head `520fcc8ca`, 02:45:53 to 02:46:43 EST):
`ARCHIVE_VERDICT OK`, 8 of 8 checks, the same counts as section 1.2.

**Every option off, against `ed7df9601`** (head `520fcc8ca`, 02:46:43 to 02:57:49 EST; `slot-checks.log`: no `DX-INT`
step waited, none with `-card-`): every step exit 0; `IDENTS7_VERDICT OK` (72 of 72 in 11 settings, 0 new);
`IDENTS9_VERDICT OK` (83 of 83 in 12, nothing moved, missing or new; installed functions and replies equal);
`PAIRED7_VERDICT OK`; `B2_PAIRED_COMPARE removals ... identical` and `none ... identical`; the load fix's race step and
other steps exit 0 (`LR2C_INVENTORY lazy lookups: 199 sites, 113 symbols; review's list 113; new []`); the SDK suite
`Tests  509 passed | 53 skipped (562)` plain and `save-wire`, `tsc exit 0`. Pass marks as in section 1.2. The F1 head
after the gate's fix (`df3914442`) differs from `520fcc8ca` in `era9/f1.ts` only.

**Mac:** the recorder's unit tests and `derived-seal.test.ts` pass as in 1.2; `era9/f1.test.ts` 4 of 4.

**What this does not remove** (stated, not hidden):
1. **A kept set that grows past the room between two changes of a subject at its cap.** The cap is computed with the
   kept set written now (or 8); the next change writes the next kept set. Each ID beyond 8 costs about 15 us of the
   closing piece (wire only), and the piece at 4 parts with 8 IDs is 15 us under the bound, so a subject at 4 parts
   whose held expired-document notices grow from 8 or fewer to 10 or more in one event (that many of its documents
   expired, with their dates removed) gets a piece over the bound: it is named `LedgerFull` at that event and at every
   later one while the kept set stays that large. Not reached by any gate here; the fix is deferred
   retraction (2.1).
2. **A release accepted before the option was on, or one the clear cap's rule always admits** ("one whose notice
   policies an earlier release held all at once"), can still bring a subject over the cap: the recorder names it
   `LedgerFull` (a row, `recorded-stopped:<subject>`), and the publisher was answered 200 when it published.
3. **F7 changes as a side effect, and stays open:** under the option the recorder now writes in parts whatever
   `TX2_NOTICE_LEDGER` says (the archive needs parts); `ledgerMode` still accepts `whole` for the processes that read
   it (the Publish's clear cap no longer applies under the option, which uses the sealed capacity).


## 3. A2: the option's in-process gates without the account-ticket line

**The finding** (fifth review, low, test): gate (e) (`era4/inproc.sh`, `era4/races.clj`), the reviews' attack suites
(`era5/inproc.sh`: `attack5.clj` to `attack7.clj`, `era4/attack8.clj`), `era5/cost.sh` and `era4/server.sh` loaded
DX-ACT9's `act9/tickets.clj` and set `TX2_ACCOUNT_TICKETS=1`; neither is on the one branch.

**What was moved, and what was not.** `races.clj` uses three things of `act9/tickets.clj`: `after?` (whether a derived
write names its account, `erasureAccounts`: the removal line's per-account ticket, DX-ERA2, which is on the one
branch), `doc-of` (the document names of each kind of derived write) and `recipient-checks!` (the recipient's oracle:
no removed value outside the deliveries that landed before the removal), with their callees (`bump!`, `tally`, and
`era2/gate.clj`'s `foreign-copies` and `era3/attack.clj`'s `oracle!`, both on the one branch). They are copied,
unchanged but for the namespace, into `era4/tickets.clj` (`era4-tickets`); `races.clj` requires it in place of
`act9-tickets`; the four runners copy it in place of `act9/tickets.clj` and no longer set `TX2_ACCOUNT_TICKETS`
(`era4/server.sh` neither its `DX_ACCOUNT_TICKETS` stack switch). Nothing of the account-ticket line's product code
(`main.clj` `source-ticket!`, `touched-fields`, `account-tickets.ts`) is brought: the option's gates never needed it,
they ran with it on because the line was built on top of it. The attack files load `races.clj` and need nothing else.

Commits `2464df947` (the move) and `b3647cc6c` (gate (e)'s oracle on another account's deliveries, below).

**One oracle of gate (e) is the account-ticket line's own promise, not this option's.** Its first run here (`2464df947`,
seed 901, 1,000 schedules) gave 848 violations, all of one oracle, "a derived write of another account is never refused
by this removal", every one a delivery: without the ticket line, a delivery into another database is checked against
its source database's removal sequence as a whole (409 `ErasureFrontierChanged`, 503 `ErasureFrontierUnavailable`), so a
removal in account A refuses account B's delivery read under the old sequence; DX-ACT9 narrowed that check to B's
account. Every frame, notice and Publish of account B landed (1,000 of 1,000 each). The same happens in clear (86 of 100
schedules). So on this branch such a delivery is counted (`:other-account-delivery` with its outcome) and the oracle
stays for every other kind of write, and for deliveries with `ERA4_TICKETS=1` (a branch holding the ticket line).

**The gates, option on, now running on this branch** (each through `lab/bin/heavy.mjs`, one slot; 2026-12-01 03:02 to
03:33 EST; while a `DX-INT` step waited without a slot the chain held, 3 times a minute each, `chain.log`):

| Gate | Pass mark | Result |
| --- | --- | --- |
| Gate (e), sealed (`era4/inproc.sh ... on`, `ERA4_N=1000`, block 100, seed 901), head `b3647cc6c` | printed `ERA4_SUMMARY` (the script exits 0 whatever it prints) | `ERA4_SUMMARY on {:oracles 15473, :violations 0}`, `ERA4_VIOLATIONS on {}`; 1,000 schedules, 252 kills, 112 key restores; native datoms holding a removed value in clear: 0 in the source and 0 in the recipient (10 exact scans each); another account's frames, notices and Publishes landed 1,000 of 1,000 each; its deliveries 146 landed, 666 refused 409 `ErasureFrontierChanged`, 188 refused 503 `ErasureFrontierUnavailable` (counted); 138 s |
| Gate (e), in clear (`... off`, 100 schedules, seed 902), the control | printed `ERA4_SUMMARY` | `ERA4_SUMMARY off {:oracles 510, :violations 3}`: `the journal pages never answer a removed value` 1 and `no native datom holds a removed value in clear (exact scan)` 2 (280 in the source, 16 in the recipient): the copies in clear the option exists to seal, as in the line's own control |
| Attack suite 5 (`era5/inproc.sh ... cases`), head `2464df947` | printed `ERA5_SUMMARY` | `ERA5_SUMMARY {:oracles 1523, :violations 0}` |
| Attack suite 6 (`cases6`) | printed `ERA5_SUMMARY` | `ERA5_SUMMARY {:oracles 1803, :violations 0}`; printed finding `ERA6_FINDINGS {:e1-accepted 1}` (an under-named record accepted: the second review's E1, the limit of 11.2 of the design page, open) |
| Attack suite 7 (`cases7`) | printed `ERA5_SUMMARY` | `ERA5_SUMMARY {:oracles 95, :violations 0}`; printed finding `ERA7_FINDINGS {:d1-under-sealed-place-accepted 1}` (`:same-number-in-another-account`: F5, open) |
| Attack suite 8 (`cases8`) | printed `ERA5_SUMMARY` | `ERA5_SUMMARY {:oracles 266, :violations 0}` |

Not rerun here: the 20,000-schedule series of gate (e) (1,000 took 138 s; the series is for the reviews), the fuzz
phases of the suites, `era5/cost.sh` and `era4/server.sh` (a stack).

**Every option off, against `ed7df9601`** (head `2464df947`; the SDK suite ran after `b3647cc6c` was committed, which
differs in `races.clj` only): every step exit 0; `IDENTS7_VERDICT OK` (72 of 72 in 11 settings, 0 new);
`IDENTS9_VERDICT OK` (83 of 83 in 12, nothing moved, missing or new); `PAIRED7_VERDICT OK`; `B2_PAIRED_COMPARE removals
... identical` and `none ... identical`; the load fix's two commands exit 0 (`LR2C_INVENTORY lazy lookups: 199 sites,
113 symbols; review's list 113; new []`); the SDK suite `Tests  509 passed | 53 skipped (562)` plain and `save-wire`,
`tsc exit 0`. A2 changes no product file.

## 4. Second pass: the sixth review (V1 and the frame price)

Builder DX-ERA9, 2026-12-01 from 05:28 EST, same branch, new commits on `8a07b41f1`. The sixth review
(`era9/REVIEW-6.md`, `origin/exp/DX-ERA5-derived-copies-review-6` at `64d656ad4`): A1 closed; A2 closed with the
reviewer's narrowed oracle; F1 partly closed, with V1 open (medium); the frame price measured against the bytes sent
(its section 2, question 2).

### 4.0 Answer

- **Item 1, the review's conditions, taken unchanged as their own commits:** `c2d2e0fd0` (gate (e)'s narrowed oracle,
  `era4/races.clj` from `f33d19efc`), `19c152725` (`git cherry-pick -x 60eac383e`: `era4/inproc.sh`, `era5/inproc.sh`
  and `era5/cost.sh` exit 1 unless every summary line says 0 violations), and `08d819c81` (the review's page and test
  files, unchanged).
- **Item 3, the cause, exactly:** every op the SDK sends carries its value twice (the row, and the journal's change
  record for that op) and its entity four times; a retraction's row is read back and sent whole. The estimate priced
  a retraction as its ID. Before the fix, 285 of 474 notice frames sent more than their estimated wire, the worst
  111,072 bytes against 8,989 (6 retracted rows of 46,774 bytes, and their change records inside 62,049 bytes of
  assertions). After it, 0 of 1,071 frames; the bytes counted exceed the bytes sent by 2,991 at least (4.2).
- **The same under-count exists with every option off**, left unchanged there (changing it would change which frames
  the one branch accepts). Measured by default (count frames, whole ledgers): every notice frame that changes ledgers
  sent more than estimated, about twice (26,647 bytes against 13,069 at 5 forms); computed at the largest whole ledger
  the check admits: 61,741 bytes against 42,046, about 9,342 µs. With the Publish line's byte frames and parts: 8 of 60
  notice frames, the worst 97,390 bytes against 7,531 (4.2).
- **New, not fixed (F9, section 9):** under the option a Publish stored at once is refused by the gateway
  (`join-output:` is not on the option's list of kinds); F1's cap had hidden it.
- **V1 fixed, by a design other than the review's smallest fix, because the corrected price rules that fix out:**
  priced with what is sent, a head frame that retracts old parts cannot retract even one (the first pass's cap is 0
  parts at every kept set). So old parts and the kept set leave the head's frame altogether: the head is a row of its
  own key, the kept set is in parts written before it, and replaced parts are retracted as units at the subject's next
  change. The head's frame is the same small piece for every subject, so a sealed ledger has no cap (4.3).
- **The bar, by runs:** no subject stopped at any release, with 0, 9, 10, 25, 26, 57, 58, 100 and 200 expired
  documents (4.4); no limit applies under the option, so the Publish refuses nothing for a sealed ledger and no
  `ReleaseTooLarge` is needed (W0 keeps every item at 211 compressed bytes or less against the 7,942 a part holds); the
  exemption's case run: a release of 700 forms (the first pass refused it) and a subset of it, X holding 200 expired
  documents, both recorded, no stop (4.4, `big`); a subject stopped `LedgerFull` by the first pass's own recorder gets
  out at its next release, no removal, and the first pass's rows go at the change after (4.4, `legacy`).
- **Item 4, every option off: nothing changes against `ed7df9601`** in identities, paired runs, the key gate's
  paired phase, the load fix's two commands and the SDK suite plain and `save-wire` (4.5). **The SDK's 18 live files
  are owed:** neither mode has a complete run (my stack's transactor was lost in both attempts: undersized; the plain
  run's first 8 files passed, the rest are void), and the rerun on a larger stack is handed to the next builder (4.5).
- **Where this line meets `exp/DX-ACT11-notices-after-removal`:** 4.7.

### 4.1 Item 1

| Commit | What | Source |
| --- | --- | --- |
| `c2d2e0fd0` | `era4/races.clj` with the narrowed oracle: another account's delivery either lands or is refused with `409 ErasureFrontierChanged` or `503 ErasureFrontierUnavailable`, and every refused one lands when sent again | the file of `f33d19efc`, unchanged |
| `19c152725` | `era4/inproc.sh`, `era5/inproc.sh`, `era5/cost.sh` exit 1 unless every summary line says 0 violations | `git cherry-pick -x 60eac383e` |
| `08d819c81` | `era9/REVIEW-6.md`, `f1r.ts`, `privacy6.ts`, `stack-privacy6.sh`, `offseq.ts` | the files of `64d656ad4`, unchanged |

My own counting oracle of `b3647cc6c` is replaced by the first: it counted deliveries and could not fail.

### 4.2 Item 3: what a frame sends, and its price

**The cause, read in the SDK and measured.** A settlement frame is one `transact` of the SDK (`bulk.ts` `bulkClaim`).
For each op the request carries:
- **the row** (`DatomicStorageAdapter.ts`): for an assertion, the new row; for a retraction, the stored row read back
  and sent whole with its retraction fields set (`retract`: `state.rows.set(id, {...row, retracted_at, ...})`). The
  value is in the row as a JSON string;
- **its change record** (`packages/core/src/store/transactionMetadata.ts`): one `:_tx/change` row per assertion and per
  retraction, whose value is the change as JSON (op, triple ID, entity, attribute, the value, valid-from, ...), sent as
  a JSON string: the value a second time, escaped twice;
- **a changed-entity row** per entity, the entity in the request's entity list, and the op's IDs in its lists;
- and per frame the transaction's journal rows (position, instant, command, ...) and the request's own fields.

The estimate (`frames.ts` `frameEstimate`) priced wire as 4,096 bytes and 3 x the canonical JSON of the ops. An
assertion's op holds its value, so 3 x covers its row and change record when the value is large; a retraction's op is
`{op: "retract", id}`, so its row and its change record (each the whole value) were not priced at all, and for many
small ops the fields around them were not either.

**Measured** (`era9/price.ts`, `DX_ACT7_FRAME_COUNTERS=1`, the request split by kind of row in `bulk.ts`; one account,
subjects X, Y, Z, releases of F, F-1 and 20 forms each settled and recorded, cases `200:10:20` and `640:9:20`; one
in-memory gateway through `era5/run.sh`):

| | Notice frames | Sent more than estimated wire | Worst frame | Priced with the bytes sent (the model's 70 µs per KiB) |
| --- | --- | --- | --- | --- |
| Option on, before (`17febc09e`) | 474 | 285 | 9 ops: estimated 8,989 bytes, 6,860 µs; sent 111,072 bytes: 6 retracted rows of 46,774 bytes, 24 assertion rows of 62,049 (the change records of those retractions among them) | up to 13,839 µs; 279 frames over 8,000 |
| Option on, after (`28ab13290`) | 707 | 0 | largest request 36,985 bytes; largest estimate 7,974 µs | none over 8,000 |

The settlement's value frames, the same runs: before, 3 of 364 sent more than estimated (by up to 2,932 bytes: 3 ops,
1 retraction of 838 bytes, 12 assertion rows of 11,729: the fields around small values), none over 8,000 µs priced
with the bytes; after, 0 of 364. The fields, at their largest over the after run's 1,071 frames: a row besides its
value 624 bytes (with its entity), a change record's row besides its change 488, a changed-entity row 495; per frame
the journal rows 3,042 and the rest of the request 2,233.

**The correction** (commit `9f0050be3`, under `TX2_DERIVED_SEAL` only): the wire is also never below the bytes counted
as sent, `notify1/store.ts` `sentBytes` per op (2,048 bytes of fields, its entity four times, its value as JSON and as
JSON of JSON) plus 6,144 per frame; a retraction's count is noted when `Documents.retraction` builds it, from the row
it retracts (kept beside the op in a WeakMap, so the ops and everything keyed by them are unchanged), and the estimate
refuses a retraction without that note. The 3 x term stays as the floor: no frame is priced lower than before. Over the
after run the bytes counted exceed the bytes sent by 2,991 at least (`sentMarginMin`), and every frame's estimated
wire is at least its request (`PRICE_VERDICT agree`).

**With every option off, on the one branch: the same under-count, left as it is.** The SDK sends the same rows; only
the option's estimate counts them. How large it is there:
- **The default (count frames, whole ledgers):** the estimate does not fill frames, it only checks them
  (`archive.ts`: `assert(estimate.fits)`). Every retraction there is a whole ledger's, a cursor's or a progress row's,
  and without the archive a ledger only grows, so its new value (priced 3 x) is as large as the old one (not priced).
  At the largest whole ledger the check admits (11,642 characters), one subject's change beside the cursor change is
  estimated 42,046 bytes and 7,995 µs; the bytes counted as sent, less the smallest margin measured (2,991), are 61,741:
  about 9,342 µs priced with them (computed: `era9/v1.test.ts`, `V1_TEST whole-at-the-cap`; not measured on a
  server). Measured on the Mac (case `5:2:1`, `fc8caa5b1`, every option and switch off): all 3 notice frames sent more
  than their estimate,
  the worst 26,647 bytes against 13,069 (8 ops: 4 retracted rows of 4,318 bytes, three subjects' whole ledgers and the
  cursor, with their change records), 7,843 µs priced with the bytes against 6,914 estimated; the 3 value frames did not
  (`PRICE_VERDICT under 3`). With the review's W0 account at 20 forms the default could not record at all: its count
  frame of 4 subjects fails that check ("Bulk batch exceeds W1 service estimate", the one branch's own count-frame
  limit, DX-ACT4), so frames near the bound are refused there before they are sent.
- **With the Publish line's switches** `TX2_SETTLE_FRAMES=bytes` and `TX2_NOTICE_LEDGER=parts` (no archive): 8 of 60
  notice frames sent more than their estimate, the worst 97,390 bytes against 7,531 (8 ops: 6 retracted rows of 41,438
  bytes, the old parts of a ledger, and their change records), 12,678 µs priced with the bytes, 6 frames over 8,000;
  4 of 28 value frames by up to 1,858 bytes (case `600:10:20`, `3cabb4302`).
- **Why not corrected there:** it would change which frames the one branch accepts (every option off must not change),
  and the clear caps priced with what is sent would fall from 11,642 to 5,991 characters (whole) and from 9 to 0 parts
  (`TX2_NOTICE_LEDGER=parts`, whose head frame retracts the old parts as the first pass's sealed one did:
  `era9/v1.test.ts`, `V1_TEST clear-caps`). The correction is one condition in `frameEstimate`; with it, the clear
  parts ledger needs this pass's deferred retraction too. That is the one branch's decision, and the Publish line's.

**What it does to the caps.** Priced with what is sent, the first pass's head frame (old parts retracted in it, beside
the head, cursor, generation, kept set and stop) cannot retract one part: its cap is 0 parts at every kept set from 0
to 58 (`era9/v1.test.ts`, `previousPartsMax`; one part with a kept set of 8 is 10,745 µs and 62,532 bytes). That is why
V1's fix moves everything out of that frame (4.3). After it there is no cap on parts or forms; the largest part a frame
carries with the cursor change stays 12,765 characters (`ledgerPartValueMax`: for one large value the 3 x term is the
larger), and the only bound on a release is W0's own (8,192 policies).

### 4.3 V1: the design, and why not the review's smallest fix

**The finding** (sixth review, medium): the first pass capped a sealed ledger's parts by what its head frame could
retract beside the subject's kept set (one ID per expired-document notice, rewritten in that frame), while the Publish
priced a kept set of 8. A subject with 10 to 57 expired documents was stopped `LedgerFull` at every event of a release
the Publish accepted; with 58 or more, once its ledger was in parts, at every event of every release until its document
values were removed. The owner kept the expired-document notice (2026-11-25), so the case is real.

**Why not the review's smallest fix** (the kept set out of the head frame, the Publish counting `DOCEXP` per document).
It keeps the old parts' retraction in the head frame. Priced with the bytes that frame sends (4.2), each retracted part
costs its row and its change record (about 24 KB, about 1,900 µs by the model), and the frame cannot retract one part:
the cap would be 0, and every subject owing more than one part's items stopped. The fix has to take the old parts out
of the head frame as well, which is the deferred retraction the first pass named and set aside (2.1, "Rejected for
now").

**The design** (ledger-parts.ts, recorded.ts; only under the option, every option off untouched):
1. **The head is a row of its own key**, `recorded-head:<subject>`: `{parts, event, chars, sha, form: "units", kept,
   stale?}`. It names this event's ledger parts (`recorded-ledger-part:<subject>:<event>:<i>`, as before), the kept
   set's parts (`kept` of them) and, as `stale`, the event and counts of the parts of the head it replaced.
2. **The kept set is in parts** of at most 128 IDs, `recorded-kept-part:<subject>:<event>:<i>`, written as units before
   the head, like the ledger's parts. It is read with the ledger (`readLedgers` returns it) and given to the
   evaluation as before; it is rewritten at each change of the head (a subject's ledger changes at every event it is
   sealed at).
3. **Replaced parts are retracted as units at the subject's next change** (`staleKeys`, `staleUnits`): the parts its
   head names as stale, then the first pass's head row and kept row. One unit per key, the retraction of the row, or
   nothing when the row is gone, so a restart inside the subject counts the same units. Until then they stay stored and
   unread: one earlier ledger per subject at most.
4. **The head frame is then the same for every subject:** the head change, the cursor change, a generation change and
   a stop's retraction. Priced at its largest (40-character row IDs, every counter the largest safe integer, the head
   with stale parts, the Y1 cursor): 7,664 µs and 27,330 bytes against 8,000 µs and 64 KiB (`sealedClosingPiece`;
   the writer asserts it fits before the first change). No cap on parts, kept set, or forms.
5. **The first pass's rows** (a packed head or a head in parts at `recorded-ledger:`, a kept row at `recorded-kept:`)
   are read while a subject has no head of its own key. The first new head names the first pass's parts as stale; the
   first pass's head and kept rows are retracted at the change after. Why a new key: a packed head of the first pass is
   up to 10,240 characters, and retracting it in the head frame beside a generation change and a stop does not fit once
   priced with what is sent.
6. **The Publish refuses nothing for a sealed ledger** (account.ts `ledgerCap` returns under the option): nothing is
   left to bound. A part holds at least one item, and W0 bounds an item: form IDs of at most 37 characters, 8,192
   policies, an expired-document notice names a type and a date; the largest item packs to 211 compressed bytes against
   the 7,942 a part holds (`era9/v1.test.ts`). So F1's sealed cap, its typed refusal and its exemption are removed; a
   Publish under the option is refused for the reasons it was before F1 (a value over 1 MiB, a request over 4 MiB).
7. **The gateway's check** takes the two new kinds: `recorded-head:` (content-free, exact keys, numbers and a hash)
   and `recorded-kept-part:` (the kept set's check: IDs only, of exact form, sorted and distinct).

**The way out for a subject stopped under the first pass:** no removal. Its next event reads its first-pass ledger and
kept row, writes the ledger and kept set in parts and its own head, and retracts its stop in the head frame (4.4,
`legacy`).

Rejected: retracting the old parts before the head (a reader in between finds the head's parts gone), chunking the
kept set inside the head frame (each chunk retracted there costs what a part does), and keeping the old head key
(item 5).

### 4.4 V1: the runs

**Without a gateway** (`era9/v1.test.ts`, 15 tests, 0 failed; exit status of `node --test`): the head frame at its
largest 7,664 µs, 27,330 bytes; the first pass's cap under the corrected price 0 parts at kept sets 0 to 58; a subject
holding 0, 9, 10, 25, 26, 57, 58, 100 and 200 expired-document notices takes its ledger from 1 to 6 to 20 parts and
back to 1 with every unit (a part with the cursor change, at most 7,994 µs) and every head frame within the bound, its
ledger and kept set read back exactly, and nothing older than the head before it left stored; a first-pass ledger (a
packed head of 10,240 characters, or a head in 4 parts, beside a kept row of 100 IDs) changes, keeps its old rows for
one change, then has them retracted; a restart inside a subject counts the same stale units after one landed.

**Live** (`era9/v1.ts` through `era5/run.sh`: the pinned runtime image by ID, an in-memory Datomic, this head's gateway;
`TX2_DERIVED_SEAL=1`, `DX_ACT7_FRAME_COUNTERS=1`; pass mark the printed `V1_VERDICT OK` and the exit status, 0 exactly
when it is OK):

| Case (head) | Releases, each settled and recorded | X's parts, kept set, generation after each | Stops | Frames: sent more than estimated wire; largest estimate | Pass mark |
| --- | --- | --- | --- | --- | --- |
| `docs:640:0`, `:9`, `:10` (`3cabb4302`) | 640, 639, 20 forms | 4, 4, 1 parts; kept 0 / 9 / 10 at every release | none | 0 of 2,431; 8,000 µs | `V1_VERDICT OK`, exit 0 |
| `docs:640:25`, `:26`, `:57` (`3cabb4302`) | 640, 639, 20 | 4, 4, 1; kept 25 / 26 / 57 | none | 0 of 2,495; 7,999 µs | `V1_VERDICT OK`, exit 0 |
| `docs:640:58` (`28ab13290`) | 640, 639, 20 | 4, 4, 1; kept 58 | none | 0 of 847; 7,997 µs | its 9 checks `ok` (the run's verdict FAILED on the first `legacy` attempt, below) |
| `docs:640:100`, `:200` (`3cabb4302`) | 640, 639, 20 | 5, 5, 1 and 5, 5, 2 (over the first pass's cap of 4); kept 100 / 200 | none | 0 of 1,876; 7,999 µs | `V1_VERDICT OK`, exit 0 |
| `grow:580:8:16`, `grow:580:8:60` (`3cabb4302`, the review's cases) | 580 at the basis, then 579, 20, 21 later | 4 parts; kept 8, then 16 (60) at the 4-part release, then 1 part | none (the first pass: stopped at every event; at 60 for good) | 0 of 4,632; 8,000 µs | `V1_VERDICT OK`, exit 0 |
| `kept:600:10` (`3cabb4302`, the review's case) | 600; X's 10 document values removed (20 assertions, keys gone); 599, 598, 20, 21 | 4 parts; after the removal generation 1, kept 10 (the owner's rule), recorded at 4 parts | none | 0 of 842; 7,998 µs | `V1_VERDICT OK`, exit 0 |
| `big:700:200` (`fc8caa5b1`, the exemption's case) | 700 forms (over the first pass's cap: its `over:700` was refused), then 690 (a subset of it: the shape the "an earlier release held them" rule let through), then 20 | 6, 6, 2 parts; kept 200 | none | 0 of 1,071; 7,997 µs | `V1_VERDICT OK`, exit 0 |
| `legacy:200:58` (`fc8caa5b1`, the way out) | the first pass's recorder (`08d819c81`, `era9/v1-old.ts`): 20 forms, then 200; then this head, no removal: 199, then 20 | first pass: X's packed head (6,548 characters) and kept row of 58, then **stopped `LedgerFull` at the 200-form release**; this head: X recorded at 199 forms (2 parts, its own head, kept 58, the stop retracted), the first pass's kept rows still stored (X 58, Y 1); at 20 forms they are retracted (none left) | none after the first pass | 0 of 168; 7,995 µs | `V1_VERDICT OK`, exit 0, its 12 checks `ok` |

**The review's own driver** (`era9/f1r.ts`, unchanged, `F1R_CASES=kept:580:10,grow:580:8:60,gens:200,over:700,stored:700`,
head `3cabb4302`; it has no verdict of its own: its printed `F1R_STATE`/`F1R_CASE` lines are the record; its `kept`
column reads the first pass's kept row, which this head no longer writes, so it prints 0):
- `kept:580:10`: X recorded at every release (4, 4, 1, 1 parts), generation 1 after the removal, no stop anywhere;
- `grow:580:8:60`: no stop at any of the five releases (the first pass: X stopped at every one, for good);
- `gens:200`: three removals, X in generations 0, 1, 2 (its deliveries of generations 0 and 1 open as removed, 201 and
  200; generation 2's 199 open at sequence 1), Y in generation 3, no stop;
- `over:700`: accepted (`answer: accepted at 2`), and recorded with the next release (199 forms); no stop;
- `stored:700`: refused by the gateway, `DerivedRecordUnsealed`, "`join-output:1:0` (a kind of derived document this
  gateway does not know)": a Publish stored at once writes its outputs as `join-output:` documents, which are not on the
  option's list of kinds. F1's cap refused this release earlier, at the Publish, so the review did not reach it. A
  stored Publish of 20 forms is refused the same way (`stored:20`, `fc8caa5b1`): not a size limit and not this pass's
  change; a Publish stored at once cannot be made under the option on a database that requires sealed derived documents.
  Typed (409); whether an earlier write of that Publish landed was not checked. New, listed in section 9 (F9), not
  fixed here.
- frames: 3,229 notice frames, the largest 7,994 µs, none over 8,000.

### 4.5 Item 4: every option off, against `ed7df9601`

**The one branch this branch contains:** `53f131393` (through `ed7df9601`, the derived copies line re-applied on it).
Not `0a14aa4ca` nor `756bea034` (`origin/exp/DX-INT1` at 08:49 EST: the test repairs, test and lab files only). So two
live files repaired on `756bea034`, `history-grouping` and `layout-differential`, are known failures here when they
fail with the message they fail with on a base without the repairs.

This pass changes, with every option off: nothing in `packages/datomic/src`; in the gateway, two entries of the
option's list of derived kinds (read only on a database that requires sealed derived documents); in the lab writers,
code under `TX2_DERIVED_SEAL` only, a WeakMap note beside each retraction a `Documents` builds (read by nobody with the
option off), and the frame counters' split of a request (only under `DX_ACT7_FRAME_COUNTERS=1`). `account.ts` differs
from `ed7df9601` by one early return under the option (F1's change to it is gone).

| Gate (head `3cabb4302`, against `ed7df9601`) | Pass mark | Printed |
| --- | --- | --- |
| The fixed `era3/idents7.sh` | exit status (1 unless the verdict is OK) | `IDENTS7_VERDICT OK`; each of 11 settings `72 before, 72 after; equal 72; differ 0; missing 0; new keys 0` |
| The fixed `era3/idents9.sh` (against `origin/exp/DX-LR1R-answer-path-review`) | exit status | `IDENTS9_SUMMARY settings 12 with a moved, missing or differently installed identity: 0`, `IDENTS9_VERDICT OK` |
| The fixed `era3/paired7.sh` | exit status | `PAIRED7_VERDICT OK` |
| The key gate's paired phase (`b2-keys/gate.sh`, `B2_GATE_PHASES=paired`) | exit status and printed lines | `B2_PAIRED_COMPARE removals native log identical \| replies identical \| key store after a shred pass identical`, and the same for `none` |
| The load fix's two commands (`B2_GATE_PHASES=lr1`: `race` against `060ad0fdd`; `static inventory served entries hook2 throws idents`) | exit status and printed lines | both exit 0; every `LR1_SUMMARY` `:ok true`; `LR2C_INVENTORY lazy lookups: 199 sites, 113 symbols; review's list 113; new []`, `LR2C_INVENTORY OK`, `LR2C_PLANT OK` |
| The SDK suite, plain and `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` (`era3/sdk-suite.sh`) | exit status (build, vitest, tsc) | each: `datomic build exit 0`, `Test Files  79 passed \| 17 skipped (96)`, `Tests  509 passed \| 53 skipped (562)`, `tsc exit 0`. The 53 skipped are the live files' tests, which skip without `DATOMIC_INTEGRATION`: next row |
| The Mac unit tests with no gateway (the join and notify tests, `derived-seal.test.ts`), `28ab13290` | each file's `node --test` exit | 20 files, 0 failed |
| The SDK's live files, plain and `save-wire`, on a stack of my own built from the head | vitest's exit status | **not passed yet, owed**: no complete run in either mode (below); handed to the next builder (2026-12-01 10:35) |

**The live files: how they ran, and the attempts that do not count.** Every file under `packages/datomic/test` that
reads `DATOMIC_INTEGRATION`: 18 files, 64 tests (the merge's 13 among them, and `concurrent-commits`,
`history-grouping`, `layout-differential`, `reach`, `record-time-peer`). One vitest run per mode, one file at a time
(`--no-file-parallelism`), against a stack of my own (`stack/up.sh`: PostgreSQL, a transactor, a write and a read
gateway on the images the stack pins by ID; the gateway source `git archive` of the head under test; every option
off), under one heavy slot, after the count of the rule of 2026-12-01 (fewer than two 5 GiB live stacks besides the
merge's, logged) and the coordinator's holds (09:14 to 09:19 for the removal reviewer's step; 09:58 to 11:15 for the
notices fix and the SDK read fix).
- **Plain, 08:49 (`fc8caa5b1`), does not count whole:** 8 files passed every test (`adapter` 11, `cache-budget` 1,
  `clock-order` 1, `commit-fast` 3, `concurrent-commits` 4, `head-version` 1, `journal-fast` 9, `predecessor` 13);
  `history-grouping` failed with its known message ("seed command ...:seed:s0-53 failed 8 times: WriteError Datomic
  transaction was rejected (InvalidValue, 400)"); then my stack's transactor was lost during `layout-differential`
  (its container of 1,536 MiB at 1.3 GiB; the gateway: "Transactor not available"), and that file and the 8 after it
  failed against a stack with no transactor: void, not results.
- **`save-wire`, 09:30 (`fc8caa5b1`), does not count:** `layout-differential` timed out at its own 900 s and
  `history-grouping` failed with its known message (both as on a base without `756bea034`); then the transactor ended
  ("java.lang.OutOfMemoryError: Cannot reserve 8192 bytes of direct buffer memory (allocated: 134213243, limit:
  134217728)", "Terminating process - Critical background task failed": the toy profile's 128 MiB of direct memory),
  and every later file failed against it.
- **Both modes again** with the transactor at 2,048 MiB and 512 MiB of direct memory (4.9 GiB in all, within this
  task's 5), and `DATOMIC_READ_URLS` set to the stack's read gateway so `record-time-peer` runs instead of skipping:
  **owed**, not run: held by the coordinator from 09:58 for the pool, then all work moved to another builder at 10:31.
  The two known failures on this base, if they recur with their messages, are `history-grouping` ("seed command
  ...:seed:s0-53 failed 8 times: WriteError Datomic transaction was rejected (InvalidValue, 400)") and
  `layout-differential` ("Test timed out in 900000ms"), both repaired on `756bea034`.

**The ways the SDK builds a save, and which live file makes each** (its source, not a generator; with every option off
this pass changes none of them, and the gateway's check it adds runs only on a database that requires sealed derived
documents):
- one `Triples.transact`: `commit-fast.test.ts` ("prefetches once, preserves duplicates/stale conditions/lost ACK"),
  `strict-order.test.ts`, `journal-fast.test.ts`;
- several inside one `withTransaction`, nested: `adapter.test.ts` ("rolls back nested failures while preserving the
  parent", "reconstructs intermediate logical cuts ... in one physical commit"), `concurrent-commits.test.ts` ("shifts
  nested positions together");
- SPI writes with no journal beside journaled ones: `journal-fast.test.ts` ("declines unindexed command metadata
  written through the SPI"), `layout-differential.test.ts`;
- commands: `journal-fast.test.ts` ("every command over 100 scopes"), `adapter.test.ts` ("returns the original
  transaction id for a duplicate command"), `route-equivalence.test.ts`;
- imports and staged routes: `route-equivalence.test.ts` ("seeded source, held, staged and guarded live routes");
- Publish and settlement frames: the lab's writers, not the SDK's suite: every option off by `paired7`, `idents7`,
  `idents9` and the key gate above; with the option by 4.4 and gate (e);
- retries and replays: `adapter.test.ts` ("resolves an acknowledgement lost after durable submission", "replays one
  safe callback after a concurrent scope conflict"), `predecessor.test.ts` ("retries a serialization conflict"),
  `commit-fast.test.ts` ("rejects a remotely moved stamp after optimistic replay"), `concurrent-commits.test.ts`
  ("500 races on the same live row have one typed loser").

Not run to its end: `big:1600:200` (`3cabb4302`), which I stopped after 9 minutes with its first release unfinished
(the Mac's client busy at 87% of a core while the gateway idled: a release of 1,600 forms to a subject is a server run,
not a Mac one); `big:700:200` above stands for it. The first `legacy` attempts failed in the driver (the first pass's
source copied without all the folders it imports, then an account stamped by another build); the driver was fixed
(`3cabb4302`, `98250e68a`) before the run above.

### 4.6 Every gate of this pass, its pass mark, and what it printed

Each through `lab/bin/heavy.mjs`, one slot at a time, from a second checkout detached at the head under test (so the
gates ran on committed bytes while I edited); while a `DX-INT` step waited without a slot the chain held (logged).

| Gate (head) | Pass mark | Printed |
| --- | --- | --- |
| `era9/v1.test.ts` (`fc8caa5b1`, the Mac, no gateway) | exit status of `node --test` | `# pass 15`, `# fail 0` |
| `era9/price.ts`, option on (`28ab13290`), `PRICE_REQUIRE_AGREE=1` | exit status (1 unless the verdict is agree) and the printed verdict | `PRICE_VERDICT agree`; `PRICE_FRAMES notice {"frames":707,"sentMoreThanWire":0,...,"sentMarginMin":2991,...}`, activation 364 frames, 0 |
| `era9/v1.ts`, eight steps (4.4) | exit status, 0 exactly when `V1_VERDICT OK` | `V1_VERDICT OK` in each of `v1b`, `v1c`, `v1d`, `v1f`, `v1g` (`3cabb4302`) and `v1a` (`legacy`), `v1e` (`big`) (`fc8caa5b1`); `docs:640:58` its 9 checks `ok` (`28ab13290`) |
| `era9/f1r.ts`, the review's (`3cabb4302`) | none of its own: printed `F1R_STATE`, `F1R_CASE`, `F1R_FRAMES` lines; exit 0 | no `stopped` in any `F1R_STATE` line; `F1R_FRAMES {"notice":3229,"maxUs":7994,...,"over8000":0}` |
| `era9/archive.ts`, A1 (`3cabb4302`) | exit status, 0 exactly when `ARCHIVE_VERDICT OK` | `ARCHIVE_VERDICT OK` |
| `era9/stack-privacy6.sh`, the review's A1 privacy gate on a stack (`3cabb4302`) | exit status, 0 exactly when `A1_VERDICT OK` | `A1_VERDICT OK`: 3 releases recorded, no stop, after the removal no needle in any place, no old record of subject 0 opens (both gateways), 360 rows, 0 bad |
| Gate (e), sealed (`era4/inproc.sh ... on`, 1,000 schedules, seed 901, `3cabb4302`) | exit status (`19c152725`: 1 unless every summary line says 0 violations) | `ERA4_SUMMARY on {:oracles 17346, :violations 0}`, `ERA4_VIOLATIONS on {}`; the narrowed oracle: another account's deliveries 157 landed, 609 refused 409 `ErasureFrontierChanged`, 234 refused 503 `ErasureFrontierUnavailable`, and all 843 refused landed when sent again |
| Gate (e), in clear, the control (100 schedules, seed 902) | exit status, which is 1 by design here: the control must show the copies in clear | `ERA4_SUMMARY off {:oracles 695, :violations 3}`: `the journal pages never answer a removed value` 1, `no native datom holds a removed value in clear (exact scan)` 2; `inproc.sh: verdict FAILED` |
| Attack suites 5 to 8 (`era5/inproc.sh` `cases` to `cases8`, `3cabb4302`) | exit status (`19c152725`) | `ERA5_SUMMARY {:oracles 1523, :violations 0}`, `{:oracles 1803, :violations 0}` (`ERA6_FINDINGS {:e1-accepted 1}`, E1, open), `{:oracles 95, :violations 0}` (`ERA7_FINDINGS {:d1-under-sealed-place-accepted 1}`, F5, open), `{:oracles 266, :violations 0}` |
| `era9/price.ts`, every option off with the Publish line's byte frames and parts (`3cabb4302`) | measures; exit 0 | `PRICE_VERDICT under 12` (4.2) |

### 4.7 Where this line meets `exp/DX-ACT11-notices-after-removal`

Not this line's job: with every option off, on a database with plain protection, one removal on request stops every
account's recorded notices for good (the review's section 9); the Publish line's builder fixes it on the one branch.
The fix as approved (the status page, 05:31): (a) the account passed into the four checks; (b) where no narrower
comparison is right, the recorder starts a new generation numbered by the removal's sequence, every census subject
evaluated again and folded from an empty ledger, packets of earlier generations never read again, old ledgers retracted
in the frame that writes the new one, packets carrying a generation and the receiver keying its progress by it. This
line already takes each of the four checks a different way under the option, and leaves the one branch's check as it
is when the option is off. So both changes touch the same four places, each an `if` with this line's branch under
`TX2_DERIVED_SEAL` and the one branch's in the other:

| Place | This line, option on | One branch (option off), where ACT11 changes it | What a merge must keep |
| --- | --- | --- | --- |
| The recorder's cursor check (`recorded.ts` `turn`, 359-362) | reads the frontier after the cursor and never refuses: a record of a removed value is sealed under its key, and a subject whose record opens as removed is forgotten into a new generation of its own (`recorded-generation:<subject>`, the removal's sequence) | `ErasureChanged` "Recorded notices belong to an earlier removal sequence" when the cursor's sequence differs | ACT11's account-wide new generation in the option-off branch only; under the option a removal must not also restart every subject of the account. One word, two meanings: this line's `generation` is per subject, ACT11's per account recorder (its own condition 3) |
| The packet read (`recorded.ts` `orderedPackets`, 873) | `servedCurrent(p.erasureSeq)`: a sealed packet is served whatever removals came after (a delivery of a removed value opens as removed) | the packet's sequence rechecked | ACT11's "packets of earlier generations never read again" must not apply under the option, or the deliveries recorded before a removal vanish instead of opening as removed |
| The receiver (`notify1/receiver.ts` 26-28) | skips the sequence comparison (`!sealOn && state.seq !== p.erasureSeq`) | refuses `ErasureChanged` "Receiver erasure frontier unavailable or stale" | ACT11 keys the receiver's progress by generation: the option's branch must read the same key |
| The settlement (`archive.ts` 327, 531, 561, 617, 716; `account.ts` 970, 1294) | `readErasure` and `servedCurrent` (settled values are sealed) | `recheckErasure(marker.erasureSeq)` | ACT11's account argument (part a) in the option-off branch |

**One more meeting point, from this pass:** ACT11 retracts old ledgers "in the frame that writes the new one". Priced
with what the frame sends (4.2), a retraction costs its whole row twice; with every option off a whole ledger's change
already sends about four times the ledger (its row and change record, old and new), and the clear caps would fall from
11,642 to 5,991 characters (whole) and from 9 to 0 parts (`TX2_NOTICE_LEDGER=parts`) if priced so
(`era9/v1.test.ts`, `V1_TEST clear-caps`). A snapshot that retracts every subject's ledger beside its new one is
the frame this pass moved its retractions out of; the same deferred retraction (old rows as units at the next change)
is the change I would expect it to need.

## 9. Open, unchanged

F3 to F8 are not touched by this branch's fixes (the coordinator's order: a later pass); F9 is new in the second pass. Quoted from
`era5/REVIEW-4.md` section 8 (`0f934157a`); the fifth review found them unchanged on the one branch:

| # | Severity | Finding | Where | Reproduction, numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- | --- |
| F3 | Medium | **A deep database that never declared its boundary seals a subject's records under none of its values.** Without a declaration the gateway applies W0's rule (the subject ID's own entities), which finds nothing of a deep subject; the record is stored under the setting, still opens after the subject's value is removed, and decodes with no key at all. Only a held deep store that writes under the option declares the boundary (`actv-lazy/store.ts` 148-149) | `derived_seal.clj` 361-365 | `attack9.clj` u1 (`r4/cases9-commit`, `cases9b-*`): names 0; stored 200; after the removal `:value`; decoded outside with no key | under the setting, refuse a deep place (`<scope>\|<account>\|<subject>` with an account) on a database without a declared boundary, or refuse a placed seal that finds no protected value of its subject and names none |
| F4 | Medium | **A protected value written before the declaration lies outside every subject.** The declaration checks only later writes; a record computed from such a value is sealed under its subject's own values only and survives the value's removal. A value written after is refused 409 `ProtectedValueOutsideSubject` | `derived_seal.clj` 296-314 (`declare-boundary!`) | `attack9.clj` u3: record names 2 (the subject's), stored 200, the site value removed: the record opens | the declaration refused (409) while any protected value lies on an entity no pattern gives to a subject (one pass over the protected-entity index at declaration) |
| F5 | Medium | **A write's account is the account it claims.** With the boundary declared, a unit must be placed in the write's `derivedAccount`, which the writer states; a write claiming account b stores, in any page, a record of a7's content sealed under b7's values, and after both of a7's values are removed it still opens for b's place (a reader of a's place gets 409 `DerivedRecordMisplaced`). A seal call that names no account is not refused either (the builder's 15.7 item 2) | `derived_seal.clj` 698-713, 965-969; 476-489 | `attack9.clj` u2: `claims-b` stored 200, after the removal `:value`; `claims-a` and `claims-none` refused 409 | bind `derivedAccount` to the document (a held account's documents carry its namespace) and require it on every seal call of a database whose boundary has accounts |
| F6 | Medium | **The re-sweep's pass is bounded in records, not in the values they name.** 64 values a removal: up to 524,288 key checks and 30 s a pass on the Mac (a pass is scheduled every second, one thread for every database); the restored-key bound "two cycles" then stretches in time with the values | `derived_seal.clj` 566-592 | `attack9.clj` r9 (section 2, T5) | take records until a fixed number of values (4,096), carrying the position inside a record |
| F7 | Medium | **`TX2_NOTICE_LEDGER=whole` is accepted under the option** and serves no subject owing 200 forms (all three `LedgerFull`; one at 178) | `ledger-parts.ts` 26-30 | `forms.ts` P (section 5) | refuse it under the option (`ledgerMode`) |
| F8 | Low (test) | **The series' 409 `OperationDuplicate` is, most likely, the gate's own double send.** `fire!` checks and marks a point in two steps from two threads; the gateway answers a second send of a committed operation exactly so, and sends nothing twice on that path | `era4/races.clj` 98-100, 110 | section 4: 4 instrumented runs, 4,000 schedules, 0 duplicates, 0 second requests | make `fire!` atomic; record sends and the operation's receipt on that answer |
| F9 (new, second pass) | Medium | **Under the option, a Publish stored at once is refused by the gateway.** It writes its outputs as `join-output:<seq>:<i>` documents, which are not on the option's list of derived kinds, so a database that requires sealed derived documents refuses it (409 `DerivedRecordUnsealed`, "a kind of derived document this gateway does not know"), typed. Not a size limit (20 forms and 700 alike), not this pass's change: F1's cap refused the review's `stored:700` earlier, at the Publish, which hid it | `derived_seal.clj` `content-kinds` (no `join-output:`); `account.ts` `dataKey` | `era9/f1r.ts` `stored:20` and `stored:700` (4.4) | seal a stored release's outputs as the settled pages are (one record per subject), or refuse `storage: "stored"` at the Publish under the option, typed, before anything is planned |

What moved around them here, without fixing them:
- **F7:** under the option the recorder now writes ledgers in parts whatever `TX2_NOTICE_LEDGER` says (F1: the archive
  is on under the option, and the archive writes in parts). `ledgerMode` still accepts `whole`, and a process that
  reads it (the clear cap at Publish, which no longer applies under the option) is unchanged: F7 stays open for its own
  fix and review.
- **F8:** gate (e) runs again on this branch (A2), with the same `fire!`; not changed.
- The fifth review's other items (its section 6, end): the held reader needs `removalStamp` where the one branch does
  not send it, and `keptOf`'s type: unchanged. The part value's 26-character epoch is fixed by F1 (`ledgerPartValueMax`
  priced with the Y1 cursor).
