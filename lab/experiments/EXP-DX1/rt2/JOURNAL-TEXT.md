# A save's journal must describe its own facts (DX-RT2)

Branch `exp/DX-RT2-journal-text-protected`, from the one branch `origin/exp/DX-INT1` at BASEHEAD. Fixes R1-3 of the
RT1 review ([REVIEW-1](../rt1/REVIEW-1.md); the reviewer's tests are on this branch unchanged from `74f8948ca`), which
widened the builder's 8b. Started 2026-11-30 18:00 EST, written WRITTEN. Mac figures are toy-size and diagnostic. At
most two heavy slots of this work (with RT1's) ran at a time.

## Verdict

VERDICT

## 1. The findings, before and after

`rt2/journal_gate.clj` through the transact route, every option off. **Before:** the one branch `060ad0fdd`'s gateway
sources with this branch's tests. **After:** this branch. "Plain copies" counts stored row datoms (current database)
that contain the protected value as plain text.

| Shape (the review's R1-3 and the builder's 8b, and their neighbours) | Sealed, before | Sealed, after | Unsealed, before | Unsealed, after |
| --- | --- | --- | --- | --- |
| 8b: the record names the protected row under another attribute | stored; **1 plain copy after the removal** | **refused `400`**, nothing stored, 0 copies | stored | refused |
| The record copies the value into another key | stored; **1 plain copy after the removal; the feed still shows it** | refused, 0 copies, the feed shows none | stored; the feed shows it after the removal | refused |
| A second record with a new `tripleId` and the attribute misspelled (`:p/Secret`) | stored; **1 plain copy after the removal; the feed still shows it** | refused, 0 copies | stored (3 plain copies) | refused |
| The record names another account's entity | stored; the feed names it | refused | stored | refused |
| A changed-entity row names another account's entity | stored | refused | stored | refused |
| The record's value is not the fact's | stored (sealed: the token is sealed in by attribute) | refused | stored; the feed shows a value no read ever had | refused |
| The record's op is `erase` (the gateway's own op) | stored | refused | stored | refused |
| Control: the journal as the save line's frame writes it | stored; 0 plain copies after the removal | the same | stored (unsealed protection keeps plain text by design: 2 before and after the removal) | the same |
| An update that retires the earlier value (control) | — | stored | — | — |
| A retract record naming another attribute | stored (the commit function's rewrite then corrects it) | refused | — | — |
| An SDK number spelling (2^69 as the integer 590295810358705700000), rows mode and compact | — | stored, 2 of 2 | — | — |
| Totals (every option off) | 3 tests, 33 passed, 56 failed | **4 tests, 91 passed, 0 failed, 21 cases**; the same on the card and with group commit | | |

**The review's own journal cases** (`rt1r/attack.clj` `journal`, unchanged), at `9b775f3bb`, every option off, the card
and group commit: **9 of 9 refused `400` in each setting**, nothing stored, 0 plain copies before and after the removal,
no feed naming the other account's entity or showing a value no read had. On the pin the review found each of them
stored.

**The rule's first form refused SDK-built saves, and that must never ship.** The review's generator, run on it, refused
**41 of 677 rows-mode saves in each setting**: "an assert record carries its row's value".
- **Which spelling:** a `number` value of 2^69. The SDK spells that double as the integer `590295810358705700000`
  (JavaScript prints the shortest round-trip digits, padded with zeros), in the tagged row and in the change record
  alike.
- **Why rows mode only:** the gateway reads the tagged row as a double (`codec/decode-value` "double"), and the first
  rule compared the record's integer with that double's exact value (590295810358705651712). In the compact map the row
  is decoded from the text, which spells the same integer, so it matched.
- **The fix:** a record and its row compare as the gateway reads a double: two integers exactly, any other two numbers
  by the double each denotes. That is the gateway's own rule for a tagged double.
- **The named case:** it is now in the gate ("an SDK number spelling", rows mode and compact, both stored).
- **Volume:** the generator reran on the final rule at the review's volume (section 3).

## 2. The fix

**One rule, in the peer, before anything is checked or sealed** (`journal_rule.clj` `check!`, called from
`storage/tx-data` right after the rows are decoded, so it covers every writer, every wire form, group commit and the
staged read). On every new journal row of a save (entity type `_Transaction`):

- **`:_tx/change`:**
  - The record is a JSON object with only the keys the SDK writes (core `transactionChangeFromTriple`): `op`,
    `tripleId`, `entityId`, `attribute`, `entityType`, `value`, `validFrom`, `validTo`, `recordedAt`, `retractedAt`,
    `assertionTxId`, `retractionTxId`.
  - `op` is `assert` or `retract`. `erase` records are the gateway's own (written by the removal, never through a save).
  - An `assert` names by `tripleId` a new business row of this save, a born-retired one included. Its `entityId`,
    `attribute` and `value` equal that row's: the value as the commit function and the feed read a row
    (`commit.clj` `recorded-row`); numbers compare exactly.
  - A `retract` names a row this save retires, with that row's `entityId` and `attribute`. An older row's attribute is
    read from its stored text.
  - **Why a retract record's value is not compared:** under the server's record clock the commit function already
    replaces it with the stored row's (`commit.clj` `change-code`). With the attribute equal, `envelope/protect` seals
    it.
- **`:_tx/changed-entity`:** it names an entity this save writes or retires.
- **Otherwise** the save is refused `400` before anything is submitted.
- **Why sealing by attribute is then enough:** every journal copy of a protected value now sits under that value's
  own attribute, which `envelope/protect` seals. No change to the sealing code is needed, so no stored function's code
  can move. The identities below confirm it.

**Load order.** The rule is a namespace of its own (`journal_rule.clj`), required by `storage.clj` last in its `ns` form,
and called directly from `tx-data`.
- **Why not resolved lazily:** RT1's R1-1. A lazily resolved check can be called unbound by a save that arrives while
  the first save loads the file, and the transact route answers that `400`: a valid save refused. The rule's first form
  here was lazy; it is eager since `1e2c09594`.
- **Why eager and not LR2's hook:** the same decision as RT1's second pass, on the same evidence. `storage` is loaded by
  `main`'s `ns` form before any request, so the rule is loaded before `tx-data` can be called, and nothing on a save's
  path resolves anything lazily.
- **Identities:** with the rule required last, the 70 stored-function keys are equal to `060ad0fdd` in each of 14 writer
  settings (section 3). LOADORDER

## 3. What did not change

UNCHANGED

## 4. The journal audit

AUDIT

## 5. The standing gate

GATE

## 6. Not tested

NOTTESTED

## 7. Cleanup

CLEANUP
