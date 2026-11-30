# The stored row text must equal the checked row (DX-RT1)

Branch `exp/DX-RT1-row-text-equals-row`, from the one branch `origin/exp/DX-INT1` at `65a851d1b` (unchanged when
checked at the start, 13:53, and before the push, PUSHCHECK). Fixes R6-1, R6-3 and R6-4 of the save line's sixth
review ([REVIEW-6](../s5/REVIEW-6.md), section "For the fix branch"; the reviewer's tests are on this branch unchanged
from `514f79eff`). Started 2026-11-30 13:53 EST, written WRITTEN. Mac figures are toy-size and diagnostic (load
average 13 to 19). At most two heavy slots of this work ran at a time.

## Verdict

VERDICT

## 1. The three faults, before and after

BEFOREAFTER

## 2. The fix

Three files under `packages/`; no SDK file and no stored function changes.

- **`row_text.clj` (new).** For each new row with a text, every wire form:
  - **The header must be the checked row's own, character for character:** `2`, the ID's length and the ID, the 16 hex
    characters of `valid_from` and of `valid_to` (16 dashes when it has none), the reference region's length and the
    region. The region is the row's `value_string` for a reference row and empty for any other row.
  - **Then one marker character** (not compared: the gateway never reads it; see the neighbours table).
  - **Then `["`, the row's position as 16 digits and `"`.** This is where the commit function writes the final position
    (`storage.clj` `offset`, computed from the row).
  - **Rows mode only:** the body, decoded as every gateway reader decodes a stored text (`lean` columns), must equal the
    decoded row in all 17 columns. Retraction columns are not compared: a text never carries them, and a born-retired
    row's text has them null. Two integers compare exactly. Any other two numbers compare as the double they denote
    (raw bits, so `-0.0` and `0.0` differ). Anything else compares by equality.
  - **In the text modes the row is the text's own decoding,** so only the header part applies there.
  - Refusal: `codec/invalid`, a decided `400` before anything is submitted. The transact route answers it as
    `400 TransactionRejected` with the check's message.
- **`storage.clj` `input-rows`:** two calls, one per mode, through `requiring-resolve`.
  - The check runs in the peer, in the one function every write path uses to read a request's rows: `tx-data`, and so
    every writer, group commit, the staged read and the HA lab server's `store/tx-data`.
  - **Why a namespace of its own, loaded on first use.** A new form in `storage.clj` would renumber the generated names
    of the namespaces `main` loads after it (`index-hints` has stored code). The identities below are unchanged.
- **`main.clj` `request-json`:**
  - a body that is not JSON is `400`: the save line's change, copied character for character, so the merge meets it;
  - a JSON value that is not an object is `400` on every route. The SDK sends an object on every POST.
- **Why decode and compare, not re-encode and compare bytes.** The codec is not canonical across the two encoders:
  - the SDK writes JavaScript number spelling;
  - the gateway's own fixture encoder (`selftest/row-text`, which the AGE1 loader used for 28.2 million saves) writes
    JVM spelling (`5.0`, `1.0E15`) and the `-` marker where the SDK writes `P`.
  - A byte comparison would refuse texts that mean exactly the row. The header is compared as bytes because its form is
    fixed: fixed-width lowercase hex and the ID and reference characters as they are.

## 3. Neighbours

Every place the gateway stores, forwards or later reads raw bytes a client sent beside a decoded form it checked. Each row
is one of:
- **compared:** a check now refuses a disagreement;
- **by construction:** the two cannot differ, and the row says why;
- **exposed:** the two can differ and nothing refuses it.

The neighbour tests are `rt1/neighbours.clj`: 43 cases in each of 3 settings (every option off, the card, group commit).
Each case is a save of one fact whose text was changed in one place, and in each form a control that must be stored.

| # | Where | Raw bytes beside the checked form | Status | Test |
| --- | --- | --- | --- | --- |
| 1 | Rows mode (`rows` + `newIds` + `rowTexts`), lean and legacy layouts, every writer | the text beside the decoded row | **compared** (was R6-1): header, position frame, 17 columns | rawtext6 `rows`; neighbours: valid times ×2, reference ×2, frame, 9 columns, legacy value and reference |
| 2 | The compact map (`rowMode texts`, `rowOrder`, map `rowTexts`) | the prefix beside the body the row is decoded from | **compared** (was R6-3): header and frame | neighbours `compact` ×5 + 2 controls |
| 3 | The ordered frame (`TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, `assertions-first-v1`) | as 2 | **compared**; `ordered-row-texts` turns it into form 2 before `input-rows` | neighbours `ordered` ×5 + 2 controls |
| 4 | Fresh texts (`freshTexts`) | as 2 | **compared** (`expand-fresh` → form 2) | rawtext6 `ref`; neighbours `fresh` ×5 + 2 controls |
| 5 | The commit function's stamp at `offset` (final position, record time) | `offset` is computed from the row; the text is written at it | **compared**: the frame check puts the 16 position digits exactly at `offset` (before, a text with a space wrote the position over the wrong characters, and a longer region answered `503`) | neighbours "a space", rawtext6 "a longer region" |
| 6 | Retirements (`rows` of retired rows; legacy rows' retraction columns) | none stored: the retirement marker is built by the gateway from the checked columns, and `[:triplex/retract entity id]` finds the stored text by ID | by construction | fuzz: retired and born-retired rows, 0 refused |
| 7 | Sealed protected values (`envelope/protect`) | the gateway rewrites the text from the checked row (`privacy/encode`) | by construction; and the client's own text is now checked first | rawtext6 sealed cases |
| 8 | Journal change records (`:_tx/change` `value_json`) | the gateway's checks parse the same stored string (`json/read-str`, last key wins as in `JSON.parse`) | by construction for text against row | the fuzz's journal rows |
| 8b | **The same record against the fact it describes** | under a sealed declaration, `envelope/protect` seals a change record's value only when the record's own `attribute` is protected | **exposed (open, reported):** a client whose change record names the protected row's `tripleId` under another attribute stores the plain value in the journal (1 plain copy, report-only case). The SDK writes the row's own attribute. The fix belongs in `envelope.clj`, which loads before the stored functions (its own identity care), so it is reported, not made here. **The audit finds it** (rule `sealed` checks the row the `tripleId` names) | neighbours "report only" |
| 9 | Per-subject, wide, several-owners and creation writers; owner layout | they take `tx-data`'s ops (texts already checked); none reads `rowTexts` | by construction (grep: `rowTexts` is read only in `storage.clj`, `envelope.clj`, `ha_shared.clj`) | rawtext6 and neighbours in the card setting |
| 10 | Group commit (`group.clj`, `group_prepare.clj`) | `prepared-for` reruns `tx-data` on the group's view, or reuses data `tx-data` built | by construction (the check runs once more for a rebuilt save) | neighbours with `TX2_GROUP_COMMIT=1` |
| 11 | Import (`TX2_IMPORT_PIPELINE`, whole-subject import), the `notice` write class, settlement frames | the transact route → `tx-data` | compared (same check) | — (same function) |
| 12 | A read with a staged save (`staged` + held snapshot) | `tx-data` on a speculative database; the answer shows the staged text | **compared**: refused `400 InvalidValue`; the text's value is not shown | neighbours "a staged read" |
| 13 | The batch route `/v2/batch`, read, reach | stored texts only; no client text | by construction once stored texts are right; the region reach reads raw is now equal at write; the audit covers what is already stored | rawtext6 reach checks |
| 14 | Replay capture, layout replay, `replay-after-restore`, failover replay | captured `tx-data` output, or the gateway's own removal entries | by construction | — |
| 15 | The HA lab server (`ha_shared.clj`) | `store/tx-data` | compared (same function; not started) | — |
| 16 | Claims (`commandId`, `txId`, `timestamp`) against journal command rows | parsed once; a journal that disagrees with its claims sets `feed-irregular` (the SPI rule), never refused | by construction for storage; not a text | — |
| 17 | `historyIdentityBounds` | client bounds beside the new IDs | compared in the commit function (`w1/new-range`) | — |
| 18 | `protectedWrite` (the encrypted body) | the decrypted body is the input | by construction | — |
| 19 | **Spelling a gateway reader ignores:** the marker byte, bytes after the JSON array, columns past 17 | the gateway decodes the same row; the SDK reader (`decodeRowText`) refuses a noncanonical header or a body that is not exactly 17 columns | **exposed to read availability only, reported.** Such a stored text can make the SDK refuse reads of that subject; no reader gets a different value. Comparing the marker would refuse the gateway's own fixture encoder (`selftest/row-text`, AGE1's loader). A canonical-body check in the text modes needs a second parse or a canonical encoder, more than a few lines | — |
| 19b | **Number spelling** | a number written with more digits than its double needs (say `9007199254740993` beside the double `9007199254740992`) | **accepted as the double it denotes**, the gateway's own rule for tagged doubles (`codec/decode-value` "double"). Every JavaScript reader, and every gateway path that converts to double, reads the same value. A gateway path that keeps the JSON integer would see the extra digits. The SDK never writes such a spelling, and two integers compare exactly | — |
| 20 | A JSON body that is not an object, any route | — | **compared** (R6-4): `400` | rawtext6 `bodies` |

## 4. Cost per save and per row

COST

## 5. What did not change

UNCHANGED

## 6. The read-only audit

AUDIT

## 7. The standing gate

GATE

## 8. Not tested

NOTTESTED

## 9. Cleanup

CLEANUP
