# RT2 review 2: the journal rule's second pass (confirming)

Reviewer's branch `exp/DX-RT1R-row-text-review`. Under review: `origin/exp/DX-RT2-journal-text-protected` at `d2c37a899`
(pinned; read from the remote at 23:21 EST on 2026-11-30), which contains the one branch `f3d229a76`; page
`rt2/JOURNAL-TEXT.md`, section "Second pass". Against `f3d229a76` its product diff is five gateway files:
`journal_rule.clj` (new, 193 lines), `storage.clj` (+17), and three unit tests (`selftest.clj`, `group_test.clj`,
`journal_page_test.clj`). Started 23:22 EST, written 00:30 EST on 2026-12-01. Every figure is toy-size and diagnostic; Mac
correctness only; one heavy slot of this review at a time, none started while a merge agent's (`DX-INT`) heavy job
waited. The builder's gates are taken as claims; every number below is from my own runs. The one branch moved to
`53f131393` at 00:05 EST (the removal line merged, every option and switch off); the review keeps its pin and base
`f3d229a76`, and section 9 adds a trial merge onto `53f131393`. [RT2 review 1](REVIEW-1.md) ·
[RT1 review 2](../rt1/REVIEW-2.md)

## Verdict

**Fit to merge after the row-text fix (`271964ce6`).** Sent to the coordinator with this page's head. No finding
above Low; RT2-1 to RT2-4 are closed; the builder's question-6 finding is not a product fault.

- **RT2-1 to RT2-4 closed** (question 1): the secret in each key a change record can carry besides `op`, `tripleId`,
  `entityId` and `attribute` (the SDK's seven others, the value, and two keys it never writes), assert and retire records, both clocks, sealed and unsealed, every wire form: every assert record
  refused, every retire record's row keys replaced, its own keys refused; 0 plain copies of a sealed value after the removal; 768 of 768
  per setting in three settings (348 of 768 on the one branch).
- **Replacement is right** (question 2): SDK-built saves store the one branch's journal, 72 of 72 cases identical
  under the server's clock; under the client's clock identical except a sealed row's retire record, whose two number
  spellings change and whose values are equal (N3).
- **No new `409` for SDK-built saves** (question 3): 0 `CasConflict` in the SDK's saves on two-gateway stacks under
  faults (server clock, client clock, group commit), the generator with group commit, and the retire pairs.
- **The three unit-test changes are right** (question 4), with one small loss of coverage (N5).
- **My four failures were my cases** (question 5): N1 recorded, not asserted; the client clock rebuilt from
  `recordClock.ts`; rerun: 0 failures in three settings.
- **The pattern finding is the fuzz's model plus one SDK round trip** (question 6, N4): reproduced on `f3d229a76` alone;
  no exactness issue.
- **Unchanged with every option off** (question 7): paired log, replies and key store identical; suites equal;
  70 of 70 identities in 14 settings, 75 of 75 after a served start; the generator: 12,318 SDK-built saves, 0 refused,
  0 read-back differences.
- **R2-1** (question 8): not made worse, closed wherever a journal exists; it does not hold `271964ce6`.
- **Onto the new one branch `53f131393`** (question 9): one `ns` conflict; the trial merge keeps 72 of 72 identities in
  14 settings, passes every journal case with removals, and refuses no SDK-built save.

## Findings

No finding above Low. RT2-1 to RT2-4 are closed.

| # | Severity | What | Reproduction | Numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- | --- |
| N3 | Note | **A sealed row's retire record is re-serialised under the client's clock.** The SDK's record carries the plain value it read, the store holds the token, so `check!` always replaces it; `data.json` then spells two numbers the Java way (`recordedAt` `1.796099682115E12` for the SDK's `1796099682115`; in rows mode `validTo` `9.0E15` for `9000000000000000`). Every value parses to the same double; the one branch's server-clock path writes the same spelling | `rt1r/retirepair.ts`, client clock, sealed string, both forms; `rt1r/pair-compare.py` | 8 of 72 client-clock cases (4 per form); 0 of 72 server-clock cases | None needed. If text identity is wanted: when only `value` differs and the row's attribute is sealed, leave the record's other keys as sent |
| N4 | Low (the one branch, SDK) | **The SDK's row cache keeps a born-retired row as live**, so a later retract by ID of that row gets `409 CasConflict` on its optimistic attempt, then a retry with a fresh read stores the right result. One extra round trip; no wrong answer. This is what the journal builder's fuzz saw (question 6) | `rt1r/patrepro.ts` on `f3d229a76`, every option off, both clocks | save 2's first answer `409`, the retry `200`, `retracted` 0, reads right; in the fuzz 9 of 9 `409`s are this | `DatomicStorageAdapter.ts` `remember`: drop a row whose `retracted_at` is set whatever the receipt-predecessor setting (today it resets `retracted_at` to null and caches it as live) |
| N5 | Low | **`selftest` `speculative-layout-pricing` no longer carries the literal `[,]"` run** the original record had; the other escapes are still in the fact's value | reading the diff | — | Append `[,]"` to the fact's `value_string` |
| N6 | Low (not SDK-reachable) | **`same?` treats `-0.0` and `0` as equal** (both are the decimal 0); the first pass compared raw bits. A record may say `-0` for a row that reads `0`, or the reverse | RT1 + this pass, `spellings`, compact: "0 beside -0" (the row reads `0`, its record keeps `-0`) and `"-0"` beside 0 (the row reads `-0.0`, its record keeps `0`), both stored | 2 of 2 | In `same?`, two numbers that are both zero agree only when their signs agree (the SDK refuses `-0` before sending, so no SDK save changes) |

## 1. Question 1: RT2-1 to RT2-4, attacked again

**All four are closed.** My own cases (`rt1r/attack.clj`), every option off, the card and group commit, server and
client clock (the client clock as the SDK sends it, question 5), sealed and unsealed declarations.

**Every key a change record can carry** (`journal4`, new): the secret written into one key at a time.

| Record | Key | Result on `d2c37a899`, each of 3 settings | On the one branch `f3d229a76` (before) |
| --- | --- | --- | --- |
| Assert | none (control) | stored `200`, 4 of 4; sealed: 0 plain copies after the removal | stored |
| Assert | `entityType`, `validFrom`, `validTo`, `recordedAt`, `assertionTxId` (the SDK writes them) | **refused `400`**, both clocks × sealed and unsealed: 20 of 20 per setting; 0 copies | stored; sealed: a plain copy after the removal |
| Assert | `retractedAt`, `retractionTxId` (the SDK writes them on a retract only) | **refused `400`**, 8 of 8 per setting | stored, a plain copy |
| Assert | `text`, `note` (the SDK never writes them) | **refused `400`**, 8 of 8 per setting | stored, a plain copy |
| Retract (`:a/f0` retired, or `:p/secret` itself) | none (control) | stored, 8 of 8 per setting | stored |
| Retract | `value`, `entityType`, `validFrom`, `validTo`, `recordedAt`, `assertionTxId` (row-derived) | **stored with the key replaced by the retired row's own: 0 copies before and after the removal**, 48 of 48 per setting (6 keys × 2 retired fields × sealed and unsealed × 2 clocks) | server clock: replaced by the commit function (0 copies); **client clock: stored as sent, a copy kept after the removal** |
| Retract | `retractedAt`, `retractionTxId` (the save's own) | **refused `400`**, 16 of 16 per setting | stored, a copy |
| Retract | `text`, `note` | **refused `400`**, 16 of 16 per setting | stored, a copy |

**In every wire form** (lane 9: assert records sent as rows, compact map, fresh texts and the ordered frame; retire
records as rows and the compact map): `journal4` alone, **768 passed, 0 failed in each of the three settings** on
`d2c37a899`; on `f3d229a76`, 348 passed, 420 failed. The table's counts above are per form.

Totals of the first run (compact map only), `journal`, `journal2`, `journal3`, `journal4` on `d2c37a899`: **10 tests, 351 passed, 2 failed in each of the
three settings**; the 2 are N1 (question 5). On `f3d229a76` the same tests: 183 passed, 170 failed (the holes this
branch closes).

**The first review's shapes** (`journal`, `journal2`, `journal3`), each setting:
- the nine journal cases: refused `400`, 0 copies;
- RT2-1 (`entityType`, `assertionTxId`, `validTo` on the assert record, both clocks): refused;
- RT2-2 (a retire record's value under the client's clock): stored with the value replaced, **0 copies** after the
  removal; under the server's clock the same;
- RT2-3 (a fact with no record; two identical records; no changed-entity row): **refused**; records in reverse order:
  stored (the feed reads a journal as a set);
- RT2-4 (`9007199254740993` for the row's `9007199254740992`): **refused**;
- the envelope token in place of the value; a retract record for a live row; an assert record for an older row; `op`
  `erase`; an array; no `op`: refused.

After my corrections (lane 6: `journal`, `journal2`, `journal3`): **10 tests, 33 passed, 0 failed in each of the
three settings** on `d2c37a899`; on `f3d229a76`, 23 passed, 10 failed.

## 2. Question 2: replacement, not comparison, for retract records

**Ruling: replacement is right, and for SDK-built saves the stored journal is the one branch's, value for value.**

**What I compared** (`rt1r/retirepair.ts` + `rt1r/pair-compare.py`): each SDK-built case saves one fact through the
product path, then retires it by ID; the store's assert and retire records (the journal route) on `f3d229a76` against
`d2c37a899`. 16 value families (strings with escapes and astral characters, the empty string, numbers 2^69, 1e21,
0.1 + 0.2, 1e-7, the largest safe integer, 5e-324, a negative decimal, int64 integers, booleans, datetimes to
−8.64e15, JSON with 2^69 and 1e21 inside, blobs, refs), plain and sealed attributes, open and bounded validity, with and
without an entity type; server and client clock; compact map and rows mode. Masked: the record times, the transaction
IDs and the triple ID (they differ between runs by design); every other key and value compared as written, number
spellings kept.

| Clock, form | Cases | Identical to the one branch | Differ |
| --- | --- | --- | --- |
| server, compact | 36 | **36** | 0 |
| server, rows | 36 | **36** | 0 |
| client, compact | 36 | 32 | **4**: the sealed string retire records; `recordedAt` spelled `1.796099682115E12` where the one branch keeps the SDK's `1796099682115` |
| client, rows | 36 | 32 | **4**: the same, and `validTo` `9.0E15` where the one branch keeps `9000000000000000` |

(22 more cases per run, a sealed attribute with a non-string value, are refused `ProtectedTypeUnsupported` on both
trees before any journal: a sealed scope takes string values only. 0 conflicts in any case.)

**What this shows:**
- **Server clock: identical.** The commit function already replaces a retire record's row-derived keys from the stored
  row (`commit.clj` `change-code`, `full` branch); the peer now does the same before sealing, and the commit function's
  rewrite over it yields the same text.
- **Client clock, plain rows: identical.** An SDK-built retire record already carries the row as the SDK read it;
  `check!` leaves a record whose row keys agree (`same?`) untouched, so its text is stored as sent.
- **Client clock, sealed rows: rewritten, same values.** The SDK's record carries the plain value it read; the store
  holds the envelope token, so they never agree and the record is replaced and re-serialised by `data.json`. Every value
  parses equal; only the spelling of two numbers changes (an integral double in exponent form). The server clock path
  on the one branch writes exactly that spelling already. Not a fault: change records stay stored, queryable and exact
  (every reader parses the same double). Noted as N3.
- **Can replacement silently store something other than what an honest client sent?** Only where the client's view of
  the retired row differs from the stored row: a sealed row (above: same value, token sealed as before), and a row whose
  value was removed on request after the client read it (the record then keeps the removal, not the client's plain
  copy: the point of the fix). An SDK client reads the row it retires (`TriplesLive` `getById`, or its row cache for an
  optimistic attempt); rows are never edited in place, so no other difference is reachable through the SDK.
- **Stored functions:** none changes. 70 of 70 identities in 14 settings, and the served-start check (question 7).

## 3. Question 3: the new 409 for a retired row the peer cannot see yet

**What is new.** `check!` answers `409 CasConflict` (`TRIPLEX_CONFLICT`) when a retire record names a row the peer
cannot read yet and the save is on the client's clock or a legacy scope; on a lean scope under the server's clock it
passes the record as sent and the commit decides. On the one branch such a save passed the peer, and the commit
function's live check decided: the row exists in the transactor, so it was stored.

**Can an SDK-built save reach it? By reading, no.** The SDK retires a row only after it has the row: `TriplesLive`
reads it in the transaction (`getById`, through the store's own gateway), or, on an optimistic attempt, takes it from
its own row cache, which only that store's reads and receipts fill, through the same gateway. A gateway's peer that
answered the read of a row, or committed it, sees it from then on, so the peer that prepares the retirement sees it.
With group commit, a batch is prepared against one database value, but no SDK client can retire a row another save of
the same batch creates: it cannot have read it before that batch commits, and its own earlier save is acknowledged
only after its batch commits. (The gateway's `group_test` reaches the path only because it hands the gateway a
retirement of a row it never read.)

**Measured**, every `/transact` answer counted by status and code at the SDK's side (`rt1r/sdk-stack-count.ts`, the
s6 stack driver with a counter: two write gateways on one PostgreSQL-backed transactor, four stores, two per gateway,
retiring rows other stores wrote through the other gateway, under faults; and the generator, whose proxy counts every
non-200 answer):

| Run (every write option off unless named; the stack keeps the verifier's two lean read routes on) | Tree | SDK saves | `409 CasConflict` in the SDK's saves | Other non-200 answers | Outcome |
| --- | --- | --- | --- | --- | --- |
| Two-gateway stack, server clock, under faults (3 transactor or gateway kills each) | `f3d229a76` | 3,000 | **0** | 8 × `503 OutcomeUnknown` (faults) | 3,000 ok; 0 violations; 540 subjects read back, 0 differences |
| the same | `d2c37a899` | 3,000 | **0** | 12 × `503 OutcomeUnknown` (faults) | 3,000 ok; 0 violations; 537 subjects, 0 differences |
| (its constraint phase after the faulted one: rules raced on purpose) | both | — | 40 on each tree | — | `constraintsOk` on both |
| Two-gateway stack, client clock (four client-clock writers), faulted phase | `f3d229a76` | 449 in 150 s | **0** | 47 × `409 ClockConflict` (each a clock replay), 28 × `409 CommitOrderGap` | 421 ok, 28 failed (`CommitOrderGap`), 0 violations |
| the same | `d2c37a899` | 208 in 150 s | **0** | 31 × `409 ClockConflict` (each a clock replay), 28 × `409 CommitOrderGap` | 180 ok, 28 failed (`CommitOrderGap`), 0 violations, 0 differences |
| Two-gateway stack, group commit on, server clock, under faults (10 and 6 kills or pauses) | `f3d229a76` | 2,899 | **0** | 36 × `503 OutcomeUnknown` (faults) | 2,899 ok; 0 stored-but-absent, 0 failed-but-stored, 0 read-back differences (525 subjects); constraint phase 40 `CasConflict` |
| the same | `d2c37a899` | 3,000 | **0** | 24 × `503 OutcomeUnknown` (faults) | 3,000 ok; the same zeros (535 subjects); constraint phase 41 `CasConflict` (deliberate races; 40 or 41 by timing) |
| The generator, group commit on (and every option off, and the card) | `d2c37a899` | 12,318 over the three | **0** | 0 | 0 refused, 0 read-back differences |
| SDK retire pairs (question 2), single gateway, both clocks, compact and rows | both | 144 per tree (72 per clock) | **0** | 0 | — |

**Ruling: no SDK-built save that the one branch stores gets a new `409`.** Not one `CasConflict` in the SDK's saves on
either tree in any run; the only `409 CasConflict` answers are the stack's own constraint races, the same 40 on both.
Four client-clock writers on one strict scope are not a configuration the SDK serves well on the one branch itself
(clock replays and `CommitOrderGap` failures, the same 28 on both trees; the stack's later constraint phase did not
finish on either and was stopped once the faulted phase was verified); the save counts in 150 s are diagnostic. The
`409` path is reachable only by a client that retires a row it never read through that gateway, which the SDK does not.
(With group commit on, the stack's verifier reports `receiptDiffers` on both trees, 725 and 876: it maps every command
of one physical commit to that commit's first position and transaction ID (`sdk-stack.ts`, `stored.set(c, { position:
tx.positions[0], txId: tx.txIds[0] })`), so every save after the first in a group batch "differs". A verifier
limitation, not a product fault; the stack is otherwise run with group commit off.)

## 4. Question 4: the three gateway unit tests

**All three corrections are right: each old journal was one no SDK writer produces, and each test still checks what it
checked.** The SDK's writer (core `store/transactionMetadata.ts`): `metadataInputs` writes one `:_tx/changed-entity`
row per distinct `entityId` *of the change records*, then the records; so a journal with a changed-entity row and no
change record, or a retirement with no retract record, cannot come from it.

| Test | Old journal | Was it SDK-writable? | New journal | Still catches what it caught? |
| --- | --- | --- | --- | --- |
| `selftest` `speculative-layout-pricing` (`[DX-T1-11]`: layout pricing keeps a row's values, escaped JSON and the server clock) | first pass: one record `{op, tripleId, entityId, attribute, recordedAt, value}`; no changed-entity row | No: the SDK writes `validFrom` always, `validTo` and `assertionTxId` when the row has them, and a changed-entity row for the record's entity | the record with the fact's own `recordedAt` 100.0, `validFrom` −500.0, `validTo` 5000.0, `assertionTxId` `journal`, and the changed-entity row | **Yes**: the same `replay/apply-one` over every layout shape, the same delta and stats checks, the same three state checks. The escapes ride in the fact's value (quotes, comma, brackets, slash, backslash, `λ`). One loss, Low: the original record's literal `[,]"` run (a comma inside brackets next to a quote) is no longer anywhere in the input; adding it to the fact's value keeps it |
| `group_test` (the group writer: outcomes, positions, clocks, batch sizes, worlds, accounts in one batch) | position, instant, changed-entity and command-id rows; no change record; the `remove` stage retires `a` with no retract record | No (above) | an assert record per fact, a retract record per retirement; the owner rewrite now also reaches the owner inside the record's JSON text | **Yes**: `expected` outcomes, positions 1 to 6, clocks 1000 to 1005, sizes `[1 5 5 5 5 5]`, worlds unchanged. It now also exercises the rule's new path: `remove a` sits in the same group batch as `first`, which creates `a`, and is stored (the peer does not see `a` yet; server clock, lean scope) |
| `journal_page_test` (`[DX-ACT8 Y6]`: a page past `page-max-chars` is refused 413 with `maximum`, one transaction never is) | position, instant, changed-entity, command-id; no change record | No (above) | the assert record for each fact | **Yes**: the bound is set from the page's own measured text (half of it), so a larger journal per transaction changes the cut, not what is checked |

The key gate's suites on `d2c37a899` against `f3d229a76`: **equal to the base: 93 tests, 236,387 passed, the 1 known error, on each side**; sweep shapes 89 of 89 on each.

## 5. Question 5: my own cases' four failures in each setting

**Both are faults in my cases, not in the branch; corrected and rerun.**
- **N1** (`:_tx/memo` carrying the secret, both clocks): my first review's own note N1 put it outside the rule by design
  (the same as writing the secret under any unprotected attribute), but my case still asserted 0 copies. Corrected:
  the case now records the copy and asserts only that the save is stored.
- **The client-clock pair** (control and copy): my review 1 helper moved the rows' record time, every retirement and
  the claims' timestamp, but left the change records' `recordedAt`, `retractedAt` and the `:_tx/instant` row at the
  frame's values. The SDK never sends that: `datomic/src/recordClock.ts` `assignRecordTime` moves a new change record's
  `recordedAt` (when it names a new row), every record's `retractedAt` and the instant together with the rows. Refusing
  it is RT2-1's fix working. Corrected from `recordClock.ts` (not from the builder's gate): `client-clock` now moves
  exactly those; review 1's helper is kept as a named case (`rows-clock-only`).

**Rerun with the corrections** (lane 6, every option off, the card and group commit; the same on each):

| Case | `d2c37a899` | `f3d229a76` |
| --- | --- | --- |
| client-clock retirement, journal unchanged (control), `:a/f0` and `:p/secret` retired | **stored**, 0 copies | stored |
| client-clock retire record carrying a copy of the sealed value as its value, `:a/f0` | **stored with the value replaced: 0 copies** after the removal | stored; **1 plain copy in the store and the feed after the removal** (RT2-2) |
| the same, `:p/secret` retired | stored, 0 copies | stored, 0 copies (sealed by attribute) |
| review 1's helper (rows moved, records not), both retired fields | **refused `400`** ("an assert record's `recordedAt` is its row's"), as the builder said | stored |
| N1, `:_tx/memo` carrying the secret, both clocks | stored, the copy kept (recorded, by design) | stored, kept |

(`journal2`'s own client-clock retire case still uses review 1's rewrite of the rows without the claims; it is
answered `400` on both trees, untyped, "strict scopes require one record clock per commit", the one branch's check.
`journal3` and `journal4` replace it.)

## 6. Question 6: the builder's pattern fuzz finding, on `f3d229a76` alone

**Not a product fault with every option off: the read-back differences are the fuzz's model; the 409s are the SDK's
optimistic first attempt, retried to the right result. Nothing touches exactness.**

**Reproduced first** (`rt1r/patfuzz.ts`: the builder's fuzz at `fbb0412fe` with retract patterns, its model's validity
fix from `c82d62789`, every save logged), plain protection, every option off, about 4,000 new rows each:

| Run | Saves | 409 answers | Read-back differences |
| --- | --- | --- | --- |
| compact, client clock, patterns | 172 | 6 | 56, all `missing` |
| rows, server clock, patterns | 170 | 3 | 76, all `missing` |
| compact, client clock, no patterns (control) | 176 | 0 | 0 |
| rows, server clock, no patterns (control) | 169 | 0 | 0 |

**Every difference traced to its saves:** 132 of 132 `missing` rows were asserted in a save that also had a
`retract-pattern` on the same subject and attribute *after* the assert. `TriplesLive` flushes pending asserts before a
retract or pattern op, and the adapter's in-transaction query sends the staged rows (`staged`), so the pattern sees the
row asserted just before it and retires it: born retired, as sequential ops mean. The fuzz's model assumed the pattern
does not see it and kept the row live. The store, the SDK's answer (`retracted` counts it) and every read agree.

**Every 409 traced:** 9 of 9 are a save that retracts by ID a row born retired in an earlier save (the model still held
it live). The SDK's first attempt is optimistic: it takes the retired row from its own row cache, where the earlier
save's receipt left it as live (`DatomicStorageAdapter.ts` `remember`, which resets `retracted_at` to null unless
receipt predecessors are configured). The commit finds the row retired and answers `409 CasConflict`, as it must; the
SDK retries with a fresh read, finds nothing to retire, and stores the save. Final state right in 9 of 9.

**Smallest reproduction** (`rt1r/patrepro.ts`, `f3d229a76`, every option off; the same under both clocks):

| Save | Ops | Answers | SDK reports | Live after |
| --- | --- | --- | --- | --- |
| 0 | assert W on (s, a) | `200` | stored | W |
| 1 | assert X on (s, a), then retract-pattern (s, a) | `200` (W retired; X new and retired in the same save) | stored; `retracted` 2 | none |
| 2 | retract X by ID | **`409 CasConflict`** (1 retirement sent), then `200` (none sent) | stored; `retracted` 0 | none |
| 3 | assert Y on (s, a) | `200` | stored | Y |

X's history: one row, `tx_id` equal to `retract_tx_id` (born retired). Reads are right at every step.

**Under this pass's rule** (lane 8, the same seeds on `d2c37a899`): the same counts to the save (172 and 170 saves,
6 and 3 `409 CasConflict`, 56 and 76 differences, all of the same two kinds) and the same reproduction step for step:
the rule accepts every born-retired row the SDK writes (an assert and a retract record for the same new row).

**Ruling:** the fuzz's model is wrong about patterns; the 409 is an efficiency cost of the SDK's optimistic cache for a
row the client itself saw born retired (one extra round trip), not a wrong answer and not a read-back difference.
Recorded as N4 (Low, SDK); no standalone fix branch needed. If wanted: `remember` should drop a retired row whatever
the receipt-predecessor setting.

## 7. Question 7: options off and identities against `f3d229a76`

**Unchanged with every option off, and no stored function moves.**

| Check (mine) | Compared | Result |
| --- | --- | --- |
| 70-key identities (`rt1/idents14.sh`), 14 settings: base, server, server-wide, server-wide-hints, serial-retire, owner-head, questions, prefetch, several, several-serial, create, index, accounts, import | `f3d229a76` against `d2c37a899` | **70 of 70 equal in each of the 14; 0 differ, 0 missing, 0 new keys** |
| The key gate's paired phase (`b2-keys/gate.sh` from a scratch checkout at `d2c37a899`, base `f3d229a76`): the native log, every reply, the key store after a shred pass, sealed and unsealed | with removals and with every removal left out | **identical** in both |
| The key gate's suites | `f3d229a76` against `d2c37a899` | **equal**: 93 tests, 236,387 passed, the 1 known error, each side; sweep shapes 89 of 89 |
| The key gate's `lr1` (without its race step: the base carries the load fix) | inventory; served start; identities after a served start | inventory OK (75 sites, 44 symbols, 0 new); 0 bound late at the first accept, 64 answers, 0 wrong (2 trials); **75 of 75 in each of 12 settings**, `LR1R_COMPARE OK` |
| The reviewer's generator at volume (`rt1r/gen-run.sh`, unchanged since review 1: the edge values, 8 wire forms: compact sealed, compact with `row,body`, rows sealed, rows with `row,body`, ordered `save-wire`, fresh texts, import, the client envelope) | `d2c37a899`, every option off, the card, group commit | **12,318 saves, 393,054 new rows, 22,926 retirements: 0 refused (the proxy counts every answer that is not `200`, a `409` included), 0 other failures, 0 read-back differences in 63,414 rows** |

## 8. Question 8: R2-1 (the first branch's compact spelling)

**Not made worse; with both branches merged it is closed wherever the save has a journal.** On RT1 + this pass
(`271964ce6` merged onto `d2c37a899`, storage requires `row-text` then `journal-rule`), every option off:
- compact, a number column spelled `9007199254740993` beside the record's `9007199254740992`: **refused `400`** by this
  rule ("an assert record carries its row's value"), where RT1 alone stores it; rows mode refused as before;
- every other spelling case as on RT1 alone (`1.50`, `15e-1`, `-0.0`, escapes stored; `0` and `"-0"` beside their
  opposite refused in rows mode, stored in compact, where the text is the only copy and reads as written);
- every tail, journal and old-encoder case as on RT1 alone; the only failures are N1's two.

R2-1 stays open only for a compact save whose journal is suppressed (no record to compare). It should not hold the
merge of `271964ce6`, and nothing in this pass changes my ruling on that head (fit).

## 9. Verdict, conditions, standing gate, and the removal line

**Verdict: fit to merge after the row-text fix (`271964ce6`).** No SDK-built save refused; RT2-1 to RT2-4 closed;
replacement keeps the stored journal the one branch's, value for value; no stored function moves; with every option
off nothing else changes. N3 to N6 need no fix before the merge.

**Conditions:**
1. **Order:** the removal line (now being merged onto `f3d229a76`), then RT1 (`271964ce6`), then this branch. Each merge's
   one conflict is `storage.clj`'s `ns` form; the requires end `removal-scope`, `row-text`, `journal-rule`.
2. **On the merged head, before it is pushed,** rerun the standing gate below against the head it merges onto.

**Standing gate** for any head that carries this rule (all toy-size, one heavy slot each):
- RT2's own `rt2/gate.sh`, three settings (the builder's cases);
- the review's cases, `rt1r/attack.clj` with `RT1R_ONLY=journal,journal2,journal3,journal4` (and `aged,tails,tails2,
  spellings` once RT1 is in), three settings: every failure is a regression;
- the reviewer's generator, `rt1r/gen-run.sh`, three settings: 0 refused (a `409` counts), 0 read-back differences;
- `rt1r/retirepair.ts` on the head and the one it merges onto, compared with `rt1r/pair-compare.py`: server clock
  identical; client clock identical outside sealed rows' number spellings (N3);
- the key gate, `b2-keys/gate.sh` phases `paired suites lr1` (with `lr1`'s race step only against a base without the
  load fix), and `rt1/idents14.sh`, both against the head it merges onto.

**The trial merge onto the one branch's new head `53f131393`** (the removal line merged, every option and switch off):
- **Conflicts:** one, `storage.clj`'s `ns` form: `53f131393` ends it with `removal-scope`, this pass with
  `journal-rule`. Resolved as `removal-scope`, then `journal-rule` (and `row-text` between them once RT1 is in).
  Everything else merges cleanly, `storage.clj`'s body included: the removal line's changes there (the per-account
  fences, `frame-check!` only when the replay rule is off, the decline keys through `removal-commit`) sit beside
  `check!`'s call, which still runs on the decoded rows before `privacy/validate-write!`.
- **Measured on the trial** (lane 7b, every option off): identities (`rt1/idents14.sh`; the removal line adds two keys, so 72 there), `53f131393` against the trial,
  **72 of 72 in each of the 14 settings**; the review's
  journal cases (`journal` to `journal4`, every key in every wire form, each case followed by a removal on request) and
  the old-encoder rows: **10 tests, 804 passed, 0 failed** (on `53f131393` alone `journal4` fails 420 of 768: the holes
  this pass closes); the generator, every option off: **4,106 SDK-built saves, 131,018 new rows, 7,642 retirements,
  0 refused, 0 read-back differences**. Removals answered `200` after every case: the removal line still writes its
  records outside a save, so this rule never judges them.

**What the real merge must recheck** (the removal line touches `storage.clj`, `erase.clj`, `privacy.clj`,
`envelope.clj` and the journal path):
- **the identities** after the `ns` order above, in 14 settings and after a served start (the removal line adds its own
  require last; a third "last" require is the one change that can move a generated name);
- **removals after each journal case** (`journal4` with its removal): removal records are still written outside a save
  (`erase.clj` `journal-rows` through `d/transact`), so this rule never judges them, and the count rule must not see
  them; confirm on the merged code;
- **the removal line's per-account setting** (`TX2_REMOVAL_PER_ACCOUNT`): its `written-protected` reads a save through
  `storage/input-rows` (RT1's checks run there, so a refusal can be answered `400 InvalidValue` instead of
  `TransactionRejected`); this rule is in `tx-data` only and replaces retire records before sealing, so rerun the
  generator and `journal4` with the setting on;
- **`privacy/encode`**, which this rule calls to re-encode a replaced record's text: if the removal line changes how a
  sealed row or a removed value is encoded, rerun `retirepair` (sealed rows, both clocks) and `journal4`'s sealed retire
  cases;
- the paired phase and the suites (the three unit tests changed here, and the removal line's own).

## 10. Not tested

- **A real server, a real transactor under load, more than two gateway processes**; any timing (diagnostic only).
- **Legacy scopes**: my cases and the generator create lean scopes; the 409 path's legacy branch and `storage/row`'s
  read of an older row were read, not run.
- **The removal line's per-account setting** (`TX2_REMOVAL_PER_ACCOUNT`) and its `written-protected` read: by reading
  only; lane 7 ran the removal line merged with this pass every option off.
- **Journals already stored** (aged databases): the rule judges new saves only; the extended audit was not run here.
- **A save whose meta suppresses the journal**: no record to compare (R2-1 stays open there, question 8).
- **The Cloudflare adapter's journal; clients other than the SDK and the lab's frames.**
- **The sealed scope with non-string values**: refused `ProtectedTypeUnsupported` on both trees before any journal, so
  question 2's pairs cover sealed strings only.

## 11. Cleanup

Final (00:30 EST): 0 containers of this review remain (every run `--rm`; the two stacks that had to be stopped were
stopped by their exact names, `tx2-dxrt2r2-stack-13264` and `-19973`); no image was built (every run started the lab
runtime by its ID with the exported sources mounted); the scratch checkout at `d2c37a899` is removed (`git worktree
remove`); the trial trees (RT1 + this pass, the removal line + this pass, `53f131393` + this pass) were never committed
or pushed. Evidence, outside the repository: `evidence/DX-RT2R2-2026-12-01.tar.gz` (17.9 MB, sha256 `eafa282a…`;
665 files, `SHA256SUMS` inside), the exported trees deleted before archiving and the raw folder after.
