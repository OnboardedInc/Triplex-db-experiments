# The stored row text must equal the checked row (DX-RT1)

Branch `exp/DX-RT1-row-text-equals-row`, from the one branch `origin/exp/DX-INT1` at `65a851d1b` (unchanged when
checked at the start, 13:53, and before the push, PUSHCHECK). Fixes R6-1, R6-3 and R6-4 of the save line's sixth
review ([REVIEW-6](../s5/REVIEW-6.md), section "For the fix branch"; the reviewer's tests are on this branch unchanged
from `514f79eff`). Started 2026-11-30 13:53 EST, written WRITTEN. Mac figures are toy-size and diagnostic (load
average 13 to 19). At most two heavy slots of this work ran at a time.

## Verdict

VERDICT

## 1. The three faults, before and after

The review's tests, unchanged (`s5/rawtext6.clj` through `s5/rawtext6-run.sh`), every option off (`alloff`) and the
card (`server`). Before: the one branch `65a851d1b`'s gateway sources (13:53 to 13:56). After: this branch (14:02 to
14:03, and again inside the standing gate).

| Fault | Case | Before (per run of both settings) | After |
| --- | --- | --- | --- |
| R6-1 | the row's value is one value, its text another | 2 of 2 stored; the read shows the text's value | 2 of 2 refused `400`; nothing stored (read: no row) |
| R6-1 | a request naming A; the text gives the new entity B's account | 2 of 2 stored as B's; B then writes it (`200`) | 2 of 2 refused `400`; stored account none |
| R6-1 | sealed protected value written as another field's text | 2 of 2 stored in plain: reads `503 ErasureFrontierUnavailable` before and after; removal `200`; 1 plain datom stays | 2 of 2 refused `400`; 0 plain datoms; reads `200` |
| R6-1 | controls (row and text agree), sealed and unsealed | stored; sealed 0 plain datoms | the same, 4 of 4 |
| R6-3 | a same-length region naming another account's subject (rows and fresh texts) | 4 of 4 stored; reach returns `acct/b6/subject/x` | 4 of 4 refused `400`; reach returns only the row's own entity |
| R6-3 | a longer region | 4 of 4 not stored, answered `503 OutcomeUnknown` (2, every option off) and `400` (2, the card) | 4 of 4 refused `400` |
| R6-4 | a JSON number or string body on transact, fence, settings | 12 of 12 `503 OutcomeUnknown` | 12 of 12 `400 InvalidValue` |
| R6-4 | a body that is not JSON (the save line's half) | 6 of 6 `503 OutcomeUnknown` | 6 of 6 `400 InvalidValue` |
| Totals | `DX-S5R6_RESULT` | 3 tests, 7 passed, 14 failed, per setting | 3 tests, 21 passed, 0 failed, per setting |

Every reproduction count matched the task's expectations, so the work went on.

**The neighbour cases** (`rt1/neighbours.clj`) are new, so their "before" is the code as read (section 3): on
`65a851d1b` every one of them is stored except the longer region. After, in each of the three settings:
- 31 disagreeing saves refused `400`, nothing stored, 0 disagreeing rows found by the audit afterwards;
- 9 controls stored and read back;
- 1 staged read refused;
- 1 planted-audit case;
- 1 report-only case.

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

`rt1/cost.clj`, in the peer (one JVM, the lab VM, JIT warm, median of 7 rounds of 2,000 calls). **Diagnostic only:** the
Mac's load average was 16 to 19 throughout, so absolute times are inflated. Saves of 1 to 60 facts from the save line's
frame; each save also carries its journal rows, so "new rows" is larger than "facts".

| Facts | New rows | Rows mode: the check, per save | per row | Text modes: the check, per save | per row | The peer's whole preparation (`tx-data`), per save | Rows-mode check as a share of it |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 6 | 54 µs | 8.9 µs | 3.9 µs | 0.65 µs | 213 µs | 25% |
| 4 | 12 | 89 µs | 7.4 µs | 9.7 µs | 0.81 µs | 380 µs | 23% |
| 15 | 34 | 317 µs | 9.3 µs | 40 µs | 1.19 µs | 1,051 µs | 30% |
| 60 | 124 | 1,134 µs | 9.1 µs | 88 µs | 0.71 µs | 3,122 µs | 36% |

- **Rows mode costs one JSON decode per new row, about 9 µs per row here.** That is the price of exactness: in rows mode
  nothing else ever decodes the stored text, which is the whole fault.
  - Against the save bar (p50 10 ms, p99 50 ms) it adds about 0.05 ms to a 1-fact save and about 0.3 ms to a 15-fact
    save. That is up to 3% of p50 and under 1% of the measured 1-billion p99 (51.5 to 62.7 ms).
  - At 60 facts it adds about 1.1 ms, 11% of p50. **That is not small, said plainly.** It is about a third of the
    peer's own preparation of that save.
  - It runs outside the transactor's serial point (in the peer, before submission), so it adds to that save's
    latency, not to other saves' waits.
- **The text modes cost about 1 µs per row (4 to 88 µs per save):** a header string comparison.
  - The SDK sends the compact map whenever it opened the database and learned it is lean (`createScope`), and the v0.1
    database is lean.
  - **So the product's saves pay the text-mode cost.** Rows mode is what the SDK sends before it has learned a lean
    layout, and on legacy scopes.
- **Group commit** runs the check once more when a worker rebuilds a save (`prepared-for` falls back to `tx-data`).
- **The cheapest exact comparison.**
  - Byte comparison of a re-encoded row is not exact here (section 2): the codec is not canonical across the SDK and
    the gateway's own encoder.
  - A faster JSON reader could cut the rows-mode decode. It must keep `data.json`'s number semantics (integer, big
    integer, double). Not done; noted as the one lever.

## 5. What did not change

Against the base `65a851d1b` (each run on this branch's committed head of the time; the gateway files did not change
after `c529bf19b`):

| What | How | Result |
| --- | --- | --- |
| Stored log, replies, key store | `b2-keys/gate.sh` paired phase against `65a851d1b`, removals and none × unsealed and sealed | **identical in all four** (native log SHA-256, every reply, key files after one shred pass; 651, 696, 647 and 697 datoms on both) |
| Gateway suites | the same gate's suites phase | base and this branch: 92 tests, 236,380 assertions, 0 failures, **1 error (the known `feed-test` `http-route`)**; `sweep-shapes-test` 1 test, 89 assertions, 0 failures |
| Stored-function identities | `s3/idents.sh` on the base's and this branch's gateway sources, 8 writer settings (base, server, server-wide, server-wide-hints, serial-retire, owner-head, several, several-serial); `s3/compare-idents.py` | **70 of 70 equal in every setting**: 0 differ, 0 missing, 0 new |
| SDK suite | vitest from `packages/datomic` (`rt1/sdk-suite.sh`: builds core, testkit, datomic, qualification and w0 with their own tools, then the package's test command) | **489 passed, 53 skipped, 0 failed** (76 files passed, 17 skipped); the SDK files are byte-identical to the base's |
| SDK saves never refused: the fuzz | `rt1/sdk-fuzz.ts` → `rt1/fuzz.clj`. Random rows of every value family (string, ref, integer, number with signed zero and edge doubles, datetime, boolean, json, blob), protected rows, journal rows (position, instant, change), born-retired rows, retirements of older rows, IDs and strings with quotes, backslashes, NUL, lone surrogates, `/`, U+2028. Each save goes through the real `DatomicClient.transact` with only its HTTP call replaced, printed with the SDK's own request encoder. Each body goes to the gateway's `input-rows` and `tx-data` on a lean scope (rows-mode bodies also on a legacy scope) | **5,196 saves, 120,068 new rows (14,228 protected), 0 refused.** Wire forms: rows mode 1,884 saves / 40,019 rows; compact map 1,866 / 40,031; ordered frame (save-wire) 939 / 20,002; fresh texts 507 / 20,016. The second half ran with `TRIPLEX_DATOMIC_FAST_PATHS=row,fresh-texts,body` (the fast row and body encoders) |
| The SDK end to end on PostgreSQL under faults, plain and `save-wire` | STACKCMD | STACKRESULT |
| The default scorecard step | DEFAULTCARD | DEFAULTCARDRESULT |

**A first fuzz run refused 1,877 of 2,795 saves, all for faults of my harness, not of the gateway:**
- 913 (rows mode): the harness printed the captured body with `JSON.stringify`, which writes `-0` as `0`; the SDK's
  request encoder (`stringifyExact`) writes `-0.0`. The row then said `+0` where its text said `-0`, and the check
  refused it, correctly.
- 964 (compact map): the harness wrote retired rows with no `retract_tx_id`, which the gateway's existing check
  refuses ("Invalid compact row identities or retirements").

The harness now prints with the SDK's encoder and writes the retraction ID. The second run is the one counted.

## 6. The read-only audit

`rt1/audit.clj` (namespace `rt1-audit`). One peer pass over the current `:triplex.entity/row` datoms (`d/datoms :aevt`).
It reapplies to each stored text every rule a text-mode save now gets, decoded as the gateway decodes it:

| Rule | What it checks |
| --- | --- |
| `decodes` | the text decodes to a row at all |
| `prefix-id` | the prefix's ID equals the body's `id` |
| `entity` | the body's `entity_id` equals the `:triplex.entity/id` of the datom's entity (its owner's, for a version entity of the covering owner head) |
| `reference` | for a reference row, the prefix's region equals `value_string`; for any other row it is empty |
| `valid-times` | the prefix's 32 valid-time characters equal `valid_from` and `valid_to` |
| `position` | after the header and its marker, `[\"` + the row's 16 position digits + `\"` (on the logical text, so the gateway's own compressed and packed forms pass) |
| `sealed` | under a sealed declaration, a protected attribute's row holds its envelope token (or a removed marker). A journal change record naming such an attribute, or naming by its `tripleId` a row of one, carries the token |
| `account` | a `:subject/account` value equals the account the entity's ID names in clear (`acct/<a>/…`, `lazy/account/<kind>/<a>`, `notice:v2:<n>/<a>/…`) |

- **What it reports.** Counts per rule and up to five row IDs per rule. It never prints a stored value.
- **What it does not write.** It calls no transact; the report carries the basis t before and after.
- **Limiting it.** `:attributes` limits the pass to rows of those attributes, read from column 3 before the full decode.
- **What it cannot do:** recover what a request's rows said.
- **How to run it:**
  - in a peer, `(rt1-audit/audit db {:name <database>})`, which reads the declaration through `privacy/cut`, or
    `(rt1-audit/audit db {:protected #{…} :sealed true})`;
  - over every database of a storage, `(rt1-audit/audit-all "<URI template>")`;
  - from the command line, `clojure.main -m rt1-audit <URI> [name] [attribute …]`, which exits 1 on any disagreeing row.

**Results:**

| Database | Rows | Disagreeing |
| --- | --- | --- |
| Every toy database of the neighbour cases, 3 settings (43 cases each; 41 audited after their save) | after a refused save 0 (26 cases), or 6 where the case first stored a seed save for the reference (5): nothing of the refused save, journal rows included; after a control 6 (5) or 12 with its seed save (4) | **0** in every case, except the report-only journal case, where it finds exactly that shape: 1 of 6 rows, rule `sealed` |
| One planted row of each of the 8 kinds, written directly with `d/transact` (no gateway), audited with a sealed declaration of `:p/secret` | 9 (1 good + 8 planted) | **8, one per rule, each naming only its planted row's ID**; basis t 1006 before and after (nothing written); limited to `:p/secret` and `:subject/account`: 2 rows read, 7 skipped, 2 disagreeing (`sealed`, `account`) |
| The PostgreSQL databases the SDK stack wrote (plain and `save-wire`, under faults), audited through a third peer with the stack still up | STACKAUDITROWS | STACKAUDIT |

- **Not audited: the REAL2 production gate's own database** (`prep1/manage.py <out> production …`). That script admits only a
  fixed list of holders, and its stack stops at the end. The audit's command line above is what a holder would run on
  it.
- **The SDK stacks' databases are the closest stand-in:** saves through the product path (TriplesLive and the Datomic
  adapter), on PostgreSQL, with transactor and gateway kills.

## 7. The standing gate

One command, one exit code (`0` only when every part passes), about 4 minutes on the Mac under load (diagnostic):

    DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label <name> -- \
      bash lab/experiments/EXP-DX1/rt1/gate.sh <new dir under /Users> [<gateway tree>]

It runs two parts:
1. **The review's three tests, unchanged** (`s5/rawtext6.clj`), every option off and the card. Every disagreeing text is
   refused `400` with nothing stored, the controls are stored, and every body that is not a JSON object is `400`.
2. **`rt1/neighbours.clj`**, every option off, the card and group commit. It covers every wire form and the staged read,
   and runs the audit after every case and on the planted rows.

The SDK fuzz (`rt1/run.sh OUT TREE fuzz alloff`) and the PostgreSQL stack with the audit (`rt1/image.sh`, then
`rt1/stack.sh OUT IMAGE_ID`) are separate commands. They take longer (3 and 10 minutes) and are not in the gate.

GATERESULT

## 8. Not tested

- **The save line's setting on** (`s5/attack6_gate.clj`, R6-1's account case in the five setting-on settings): it needs the
  save line's code, which is not on the one branch yet. With the setting on, R6-1 is closed by the same function, since
  `check-row-accounts!` reads the rows `input-rows` returns, which now equal the stored texts.
- **The REAL2 production gate's own database:** not audited (section 6).
- **The default scorecard card:** not run. `v01/mac.ts` admits only its own two holders (`DX-V01`, `DX-THIN1`) and builds
  its managed image under them. Nothing the card's plan output is made from changed: this branch changes no file under
  `lab/experiments/EXP-DX1/v01` or `packages/` outside the gateway's three files. Its saves go through the SDK, so they
  are among the saves section 5 shows are never refused.
- **The HA lab server** (`ha_shared.clj`): not started. It calls the same `store/tx-data`, so it has the check.
- **Open, reported, not fixed:**
  - 8b: a journal change record can carry a sealed value under another attribute's name;
  - 19: the marker byte and noncanonical body spelling.
- **Load order under the account setting:** `row_text.clj` loads on the first save, after `account_claims.clj`, which
  also loads lazily. The identity gate does not see lazily loaded namespaces (R6-6). With every option off nothing of
  either is written (the paired gate is identical).
- **Scale:** toy sizes only. Every time on this page is diagnostic.
- **Stored databases written before this fix:** a database written only through the SDK cannot hold a disagreeing text
  (REVIEW-6, "Is anything already stored affected?"; the fuzz confirms the SDK side). Others need the audit run on them.

## 9. Cleanup

CLEANUP
