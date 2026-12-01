# The derived copies option's open findings, fixed one by one (DX-ERA9)

Builder DX-ERA9, 2026-12-01. Branch `exp/DX-ERA9-derived-option-fixes` from `ed7df9601` (the derived copies line
re-applied on the one branch, ruled fit to merge with every option off in `era8/REVIEW-5.md`,
`origin/exp/DX-ERA5-derived-copies-review-5` at `35a62c0ea`). The option is `TX2_DERIVED_SEAL` (default off). The
order, each its own commit: A1 (the option with the Publish line's notice archive), F1 (a subject stopped for good at
the parts cap), A2 (the option's in-process gates without the account-ticket line). F3 to F8 stay open (section 9).

Every time on this page is from `date` on the Mac; Mac numbers are correctness only, never results. Gate tools: the
fixed `era3/paired7.sh`, `idents7.sh`, `idents9.sh` and their `_cmp.py` files, byte for byte from
`origin/exp/DX-ERA7R-transport-check-review` at `380d33c21` (commit `6f21eaac7` here): they exit 1 unless their printed
verdict is OK.

## 0. Answer

- **A1 fixed:** the option works with the notice archive; the archive's rows are content-free (`{id, retired, seq,
  subject, generation}`), a removed value survives in no row and no part, and a forgotten subject restarts at sequence 1
  whatever its rows say (`ARCHIVE_VERDICT OK`, section 1).
- **F1 fixed by the fourth review's agreed fix:** under the option the archive is on for every account, a sealed ledger
  never has more parts than a later change can retract with everything that rides with it (4 parts, priced with the Y1
  cursor), and a Publish over that is refused with `ReleaseTooLarge`; 200 forms take 2 parts, 660 fit, 670 are refused
  (`F1_VERDICT OK`, section 2). What it does not remove is stated (2.2).
- **A2 fixed:** gate (e) and the attack suites run on this branch without the account-ticket line (0 violations sealed;
  one oracle that was the ticket line's own promise is now a count, section 3).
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

## 9. Open, unchanged

F3 to F8 are not touched by this branch's fixes (the coordinator's order: a later pass). Quoted from
`era5/REVIEW-4.md` section 8 (`0f934157a`); the fifth review found them unchanged on the one branch:

| # | Severity | Finding | Where | Reproduction, numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- | --- |
| F3 | Medium | **A deep database that never declared its boundary seals a subject's records under none of its values.** Without a declaration the gateway applies W0's rule (the subject ID's own entities), which finds nothing of a deep subject; the record is stored under the setting, still opens after the subject's value is removed, and decodes with no key at all. Only a held deep store that writes under the option declares the boundary (`actv-lazy/store.ts` 148-149) | `derived_seal.clj` 361-365 | `attack9.clj` u1 (`r4/cases9-commit`, `cases9b-*`): names 0; stored 200; after the removal `:value`; decoded outside with no key | under the setting, refuse a deep place (`<scope>\|<account>\|<subject>` with an account) on a database without a declared boundary, or refuse a placed seal that finds no protected value of its subject and names none |
| F4 | Medium | **A protected value written before the declaration lies outside every subject.** The declaration checks only later writes; a record computed from such a value is sealed under its subject's own values only and survives the value's removal. A value written after is refused 409 `ProtectedValueOutsideSubject` | `derived_seal.clj` 296-314 (`declare-boundary!`) | `attack9.clj` u3: record names 2 (the subject's), stored 200, the site value removed: the record opens | the declaration refused (409) while any protected value lies on an entity no pattern gives to a subject (one pass over the protected-entity index at declaration) |
| F5 | Medium | **A write's account is the account it claims.** With the boundary declared, a unit must be placed in the write's `derivedAccount`, which the writer states; a write claiming account b stores, in any page, a record of a7's content sealed under b7's values, and after both of a7's values are removed it still opens for b's place (a reader of a's place gets 409 `DerivedRecordMisplaced`). A seal call that names no account is not refused either (the builder's 15.7 item 2) | `derived_seal.clj` 698-713, 965-969; 476-489 | `attack9.clj` u2: `claims-b` stored 200, after the removal `:value`; `claims-a` and `claims-none` refused 409 | bind `derivedAccount` to the document (a held account's documents carry its namespace) and require it on every seal call of a database whose boundary has accounts |
| F6 | Medium | **The re-sweep's pass is bounded in records, not in the values they name.** 64 values a removal: up to 524,288 key checks and 30 s a pass on the Mac (a pass is scheduled every second, one thread for every database); the restored-key bound "two cycles" then stretches in time with the values | `derived_seal.clj` 566-592 | `attack9.clj` r9 (section 2, T5) | take records until a fixed number of values (4,096), carrying the position inside a record |
| F7 | Medium | **`TX2_NOTICE_LEDGER=whole` is accepted under the option** and serves no subject owing 200 forms (all three `LedgerFull`; one at 178) | `ledger-parts.ts` 26-30 | `forms.ts` P (section 5) | refuse it under the option (`ledgerMode`) |
| F8 | Low (test) | **The series' 409 `OperationDuplicate` is, most likely, the gate's own double send.** `fire!` checks and marks a point in two steps from two threads; the gateway answers a second send of a committed operation exactly so, and sends nothing twice on that path | `era4/races.clj` 98-100, 110 | section 4: 4 instrumented runs, 4,000 schedules, 0 duplicates, 0 second requests | make `fire!` atomic; record sends and the operation's receipt on that answer |

What moved around them here, without fixing them:
- **F7:** under the option the recorder now writes ledgers in parts whatever `TX2_NOTICE_LEDGER` says (F1: the archive
  is on under the option, and the archive writes in parts). `ledgerMode` still accepts `whole`, and a process that
  reads it (the clear cap at Publish, which no longer applies under the option) is unchanged: F7 stays open for its own
  fix and review.
- **F8:** gate (e) runs again on this branch (A2), with the same `fire!`; not changed.
- The fifth review's other items (its section 6, end): the held reader needs `removalStamp` where the one branch does
  not send it, and `keptOf`'s type: unchanged. The part value's 26-character epoch is fixed by F1 (`ledgerPartValueMax`
  priced with the Y1 cursor).
