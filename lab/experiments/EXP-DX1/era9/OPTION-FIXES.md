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

F1_BUILT

## 9. Open, unchanged

OPEN
