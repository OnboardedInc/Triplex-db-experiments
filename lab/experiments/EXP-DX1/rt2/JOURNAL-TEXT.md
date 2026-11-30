# A save's journal must describe its own facts (DX-RT2)

Branch `exp/DX-RT2-journal-text-protected`, from the one branch `origin/exp/DX-INT1` at BASEHEAD. Fixes R1-3 of the
RT1 review ([REVIEW-1](../rt1/REVIEW-1.md); the reviewer's tests are on this branch unchanged from `74f8948ca`), which
widened the builder's 8b. Started 2026-11-30 18:00 EST, written WRITTEN. Mac figures are toy-size and diagnostic. At
most two heavy slots of this work (with RT1's) ran at a time.

## Verdict

VERDICT

## 1. The findings, before and after

BEFOREAFTER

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

**Load order.** The rule is a namespace of its own (`journal_rule.clj`), resolved from `tx-data` the way the row-text
check is.
- That alone has RT1's R1-1 race: a save arriving while the first one loads the file can call it unbound.
- The cure is the same: the namespace in `main/answer-path-namespaces` and `journal-rule/check!` in LR2's lazy-symbol
  list. LOADORDER
- **Why not an eager `require`:** RT1's second pass measured that an eager require of a new namespace at the end of
  `storage.clj`'s `ns` form left all 70 stored-function identities equal in 8 settings. So an eager require would also
  have been safe for identities. The hook keeps one place for every lazily resolved namespace.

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
