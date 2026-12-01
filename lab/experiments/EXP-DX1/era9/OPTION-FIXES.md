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

GATES_A1

## 9. Open, unchanged

OPEN
