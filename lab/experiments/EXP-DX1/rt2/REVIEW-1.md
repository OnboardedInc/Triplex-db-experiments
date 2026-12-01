# RT2 review 1: a save's journal must describe its own facts (adversarial)

Reviewer's branch `exp/DX-RT1R-row-text-review`. Under review: `origin/exp/DX-RT2-journal-text-protected` at `f6f9c49dc`
(read from the remote at 21:18 EST on 2026-11-30), merged with the one branch `b75d15488`; page `rt2/JOURNAL-TEXT.md`.
Against `b75d15488` its product diff is three gateway files: `journal_rule.clj` (new, 104 lines), `storage.clj` (+10),
`selftest.clj` (one unit test's fixture). Started 21:19 EST, written 22:09 EST. Every figure is toy-size and
diagnostic; Mac correctness only. At most two heavy jobs of this review ran at a time. [RT1 review 2](../rt1/REVIEW-2.md)
· [RT1 review 1](../rt1/REVIEW-1.md) (R1-3)

## Verdict

**Fit to merge as a partial fix of R1-3; R1-3 is not closed.** Sent to the coordinator by 22:05 EST. Merge it (it
refuses no SDK-built save, closes the nine named shapes and the cross-account feed names, and changes nothing else),
but the page's claim that "sealing by attribute then covers every journal copy" does not hold: a save's own change
record can still carry a sealed value in plain past removal (RT2-1, High), and under the client's clock a retire
record can too (RT2-2, Medium). Fix both in a second pass before R1-3 is called closed.

- **No SDK-built save refused** (question 2): 12,318 saves of the reviewer's generator with every new edge value, 8 wire
  forms, 3 settings, on both branches merged: 0 refused, 0 read-back differences. The SDK suite 489 / 53 / 0.
- **The nine journal cases** (question 1): `400` with 0 plain copies in every option off, the card and group commit,
  in my run and in RT2's own gate. Six more shapes of mine are refused as they should be.
- **What still passes the rule:** the plain value under an SDK key the rule does not compare (RT2-1); a retire
  record's value under the client's clock (RT2-2); a fact with no record, a repeated record, no changed-entity row
  (RT2-3); a record that spells the row's number as another integer (RT2-4).
- **The changed unit test:** the correction is right (question 3).
- **The eager require:** both identity checks equal; LR2's gate passes; the race control holds (question 5).
- **Order** (question 7): beside RT1, not on it. Merge the removal line first, then RT1, then RT2; `storage.clj`'s
  requires end `removal-scope`, `row-text`, `journal-rule`, measured equal on the removal line's newer head `360b71cad`.

## Findings

| # | Severity | What | Reproduction | Numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- | --- |
| RT2-1 | **High** (every option off; both clocks; not SDK-reachable) | **A save's own change record can carry its sealed value in plain under any SDK key the rule does not compare.** The rule checks a record's keys against the SDK's set and compares only `entityId`, `attribute` and `value`. `envelope/protect` seals the record's `value` (its attribute is protected), so the plain copy rides in another of the SDK's keys. This is the reviewed "value copied into another key" shape with an SDK key instead of an invented one | `rt1r/attack.clj` `journal-rule-shapes`: the record for the `:p/secret` row sets `entityType`, `assertionTxId` or `validTo` to the secret, then a removal of `(S, :p/secret)` | **6 of 6 stored `200`** (3 keys × 2 clocks), in each of 3 settings on RT2, and every option off on RT1+RT2 and on RT1+RT2 with the removal line (`a690a86db` and `360b71cad`): the plain value **1 copy in the store and in the change feed before and after the removal (`200`)**. By reading, the same holds for `validFrom`, `recordedAt`, `retractedAt` and `retractionTxId` (the rule never reads them); the server clock may overwrite `recordedAt` | In `journal_rule/check!`, compare every key the record carries with its row: `entityType` = `:entity_type`, `validFrom`/`validTo` = the row's valid times, `recordedAt` = `:recorded_at`, `retractedAt` = `:retracted_at`, `assertionTxId` = `:tx_id`, `retractionTxId` = `:retract_tx_id` (absent or null where the row has none). This is the 2^69 risk again: rerun the generator at volume before the merge of that pass |
| RT2-2 | Medium (every option off; client clock) | **A retire record's value is never compared, and under the client's clock nothing replaces it.** The rule's reason (`commit.clj` `change-code` replaces it with the stored row's) holds under the server's clock only. With `assignRecordTime: false` (one clock for the whole commit, accepted on strict scopes) a retire record for an unprotected row keeps whatever value the client wrote: the feed shows a value the row never had (the class the rule refuses for assert records), and a copy of a sealed value placed there survives its removal | `rt1r/attack.clj` `journal-rule-shapes-3`: save `:p/secret` and `:a/f0`, then retire `:a/f0` under the client's clock with its retire record's value set to the secret; remove `(S, :p/secret)` | control (the same retirement, record unchanged): stored, 0 copies. The copy: **stored `200`; 1 plain copy in the store and the feed after the removal**, on RT2, RT1+RT2 and RT1+RT2+`360b71cad` (and on RT1, which has no rule). Under the server's clock the commit function replaces the value: 0 copies | Compare a retire record's value with the retired row's stored value (as `stored-attribute` reads its attribute), or have the commit function replace it under both clocks |
| RT2-3 | Low (every option off; the writer's own account) | **The journal may leave a fact out, repeat one, or name no changed entity.** The rule checks the records a save sends, not that each fact has exactly one. The account's own change feed then misses a change or counts it twice | `journal-rule-shapes`, the last four cases | a fact with no record: stored, feed 0 records for it; two identical records: stored, feed 2; no changed-entity row: stored, the feed does not name the entity | Require exactly one `assert` record per new business row and one `retract` record per retired row, and a changed-entity row per entity written |
| RT2-4 | Low (not SDK-reachable) | **A record may spell the row's number as another integer.** `same?` compares an integer spelling with the row's double through the double, so `9007199254740993` equals `9007199254740992.0`. The feed shows `9007199254740993`; every read shows `9007199254740992` | `journal-rule-shapes`, the last case | stored `200`; the feed holds `9007199254740993` | Compare the integer spelling with the shortest decimal of the row's double (what JavaScript writes: `590295810358705700000` for 2^69), not exactly (that would refuse the SDK's 2^69) and not through the double |
| N1 | Note (outside the rule, by design) | A journal attribute the SDK does not write (`:_tx/memo`) on the save's own journal entity carrying the secret is stored and survives removal | `journal-rule-shapes` | 2 of 2 stored, plain after removal | None needed for R1-3: it is the same as writing the secret under any unprotected attribute, which no rule can stop. Refusing journal attributes the SDK does not write would tidy the journal (it writes `:_tx/actor`, `causation-id`, `change`, `changed-entity`, `command-id`, `config-snapshot`, `correlation-id`, `instant` and `position`) |
| N2 | Note | **RT2's journal audit would not find RT2-1 or RT2-2 in a store.** Its `sealed` rule checks a record's `value`, its `keys` rule passes SDK keys, and its `value` rule reads assert records only | reading `rt2/journal_audit.clj` | — | With RT2-1's fix, add the same comparisons to the audit |

## 1. Question 1: the nine journal cases, and the rule attacked

**The nine cases: refused `400`, 0 plain copies, in three settings** (every option off; the card; group commit):

| Case (review 1, `journal-against-facts`) | Sealed | Unsealed |
| --- | --- | --- |
| 8b: the record names the sealed row's `tripleId` under another attribute | `400`, 0 copies before and after removal | `400` |
| The record keeps its attribute and copies the value into another key | `400` ("only the SDK's keys"), 0 copies | `400` |
| A second record with a new `tripleId`, the protected attribute misspelled | `400`, 0 copies | `400` |
| The record names another account's entity | — | `400`; the feed does not name the victim |
| A changed-entity row names another account's entity | — | `400`; the feed does not name the victim |
| The record's value is not the fact's | — | `400` |

RT2's own gate (`rt2/gate.sh`, run by me on its tree): **9 cases, 9 refused clean, wrong `[]`, in each of the three
settings; exit 0.**

**Every way I found for a client's record to disagree with its facts**, on RT2 every option off (the J cases also in
the other two settings, and all of them on RT1+RT2 and RT1+RT2+`360b71cad`, with the same results):

| Disagreement | Shape | Result |
| --- | --- | --- |
| Attribute | 8b (above) | refused |
| Entity | another account's entity, in a record or a changed-entity row (above) | refused |
| Value | not the fact's (above); the sealed value's envelope token instead of the value, both clocks | refused |
| Value, spelling | `9007199254740993` for the row's `9007199254740992` | **stored** (RT2-4) |
| Sealed against clear | the SDK's own record, unchanged, sealed by attribute (control), both clocks | stored; 0 copies in the store; the feed's plain view gone after removal |
| A record for a fact not in the request | a second record with a new `tripleId` (above); an `assert` record for an older row, not new in this save | refused, refused |
| A record missing for a fact that is | the save's one record removed | **stored**; the feed has 0 records for the fact (RT2-3) |
| Order | the change records reversed and placed before the business rows | stored; harmless (one commit, one record time) |
| Duplicates | one fact with two identical records | **stored**; the feed has 2 (RT2-3) |
| Changed entity | no changed-entity row for a written entity | **stored** (RT2-3) |
| Retirement: a record for a row the save does not retire | a `retract` record naming a live row | refused |
| Retirement: the retire record's value | a copy of the sealed value, retired row `:a/f0` or `:p/secret`, server clock | stored; the commit function replaces the value: 0 copies |
| Retirement: the retire record's value, client clock | the same, `assignRecordTime: false` | `:p/secret`: sealed by attribute, 0 copies. **`:a/f0`: 1 plain copy after removal** (RT2-2) |
| Other SDK keys | `entityType`, `assertionTxId`, `validTo` carrying the sealed value, both clocks | **stored; 1 plain copy after removal** (RT2-1) |
| The gateway's own records | a client record with `op` `erase` | refused |
| Shape | a record that is a JSON array; a record without `op` | refused, refused |
| Outside the change records | another journal attribute (`:_tx/memo`) carrying the sealed value | stored (N1, by design) |

Run with `RT1R_ONLY=journal,journal2` (lane 3) and `journal3` (lane 5); each case's line is an `RT1R_CASE` JSON line in
the evidence folder.

## 2. Question 2: no SDK-built save may be refused (the number class)

**None found.** One refused SDK-built save would block; there is none in any of these:

| Run | Where | Saves | Refused | Other |
| --- | --- | --- | --- | --- |
| The reviewer's generator, extended for this review, 3 settings (every option off, the card, group commit) × 8 modes (compact; compact with `row,body`; rows; rows with `row,body`; ordered `save-wire`; fresh texts; import; envelope) | RT1+RT2 | **12,318** (393,054 new rows) | **0** | 0 other failures; 0 read-back differences in 63,414 rows compared |
| The same generator, before the last extension | RT1+RT2 | 12,300 | 0 | — |
| SDK suite | image of RT1+RT2 | 489 passed, 53 skipped | **0 failed** | — |
| PostgreSQL stacks under faults (RT1's stack) | image of RT1+RT2 | 24,000 | 0 | 0 violations |

**What the generator writes now** (`rt1r/sdkgen.ts`), aimed at the class that refused 41 saves (a value the SDK spells
one way beside a row the gateway reads another):
- **numbers:** the largest safe integer, its negative, it − 1 and + 2, 2^53 and 2^53 − 2; 2^31, 2^32, 2^32 − 1,
  −2^31 − 1; 2^63, −2^63, 2^64, 2^69; 1e20, 1e21, 1e22, 9.999999999999999e22, 123456789012345680000; ±1e300, the largest
  double, the smallest normal, the smallest subnormal; 1e-6, 1e-7, 5e-7, 123e-20, 0.1 + 0.2, 1/3, 1e15 + 0.3,
  1e15 + 0.5; in number columns and inside JSON values; **integers** (strings) to the int64 bounds and ±2^53 ± 1;
- **dates and times** at ±8.64e15, ±8639999999999999, ±1e15 and fractional; valid-from times at the same bounds;
- **strings:** Unicode NFC and NFD (é both ways, the Ångström sign), BOM, ZWJ sequences, the RTL override, a ligature,
  a lone combining mark, astral characters, the text `\u0041`, NBSP and the ideographic space, CRLF, quotes,
  backslashes, `/`, `-0`, the empty string and 100,000-character strings;
- **JSON values** nested 20 deep, empty containers, Unicode keys; booleans, blobs with metadata, refs; protected
  attributes sealed and plain.

**Why the rule's comparisons hold for every SDK value** (reading `row-value` and `same?` against core
`transactionChangeFromTriple` and the row encoders):
- numbers: two integers exactly, otherwise through the double, so any integer spelling of a double the SDK writes
  (2^63, 2^64, 1e20, 2^69) matches; `-0` never reaches the rule (core `ValueDomain` refuses it before sending);
- JSON values: compared deep, keys as sets, numbers as above; both sides are the SDK's own `JSON.stringify` output;
- blobs: the row's metadata merged with type and value, as the record carries it;
- strings, refs, integers (strings): compared as text.
- **The one place a new rule could refuse SDK saves is RT2-1's fix**: the SDK's `recordedAt`, `retractedAt` and tx
  ids may differ from the row's columns under the server's clock (the commit function stamps them later). Its second
  pass must run this generator at this volume.

## 3. Question 3: the changed unit test (`selftest` `speculative-layout-pricing`)

**The correction is right: the old record was a shortcut of the test, not something a writer produces.**
- **The old record:** `{"tripleId": "fact-a", "recordedAt": 1.0, "text": "[,]\""}`. It has no `op`, no `entityId`,
  `attribute` or `value`, and a key, `text`, that no writer has.
- **Who writes change records, and with which keys:**
  - the SDK (core `transactionChangeFromTriple`): `op`, `tripleId`, `entityId`, `attribute`, `entityType`, `value`,
    `validFrom`, `validTo`, `recordedAt`, `retractedAt`, `assertionTxId`, `retractionTxId`;
  - the gateway's removal (`erase.clj` `journal-rows`): `op` `erase`, written with `d/transact`, never through a save;
  - the lab's frame (`s5/fuzz.clj` `frame`) and AGE1's loader (`age1/src/triplex/age/tape.clj`): subsets of the SDK's
    keys, with `op` (`assert`, `retract`).
  None writes `text` or a record without `op`.
- **What the test is for** (`[DX-T1-11]`): layout pricing must keep a row's values, escaped JSON included, and the
  server clock's assignment. The escapes now ride in the fact's own value (`quotes \" and , commas [arrays] / slashes
  \\ and unicode λ`), which the record carries as its `value`, and the record keeps `recordedAt` for the clock. Both
  things the test checks are still exercised.
- **Could stored records of the old shape break anything?** The rule runs only on a save's input in `tx-data`. Layout
  replay re-applies captured `tx-data` output (`layout_replay` `apply-one`), never input, so a stored record of any
  shape is never judged again.

## 4. Question 4: the gateway's own removal records

**The gateway's own removal records never meet the rule.** `erase.clj` builds them (`journal-rows`, op `erase`) and
writes them with `d/transact` in its own transaction (lines 184-190); the rule runs only in `storage/tx-data` on a
save's input (`storage.clj` 283). A client record with `op` `erase` is refused (question 1).

**Against the removal line's merged head.** It moved during this review, from `a690a86db` (lane 3) to `360b71cad`
(committed 21:25 EST, merged with `b75d15488`). I checked both:

| Check | RT1+RT2+`a690a86db` | RT1+RT2+`360b71cad` |
| --- | --- | --- |
| Merge | one conflict, `storage.clj`'s `ns` form | the same one conflict; resolved identically (byte-identical file) |
| 70-key identities, 14 settings, against the removal line alone | **14 of 14 equal** | **14 of 14 equal** |
| Every attack case (journal, journal shapes, tails, old-encoder rows) | as on RT1+RT2: only RT2-1 fails | as on RT1+RT2: only RT2-1 and RT2-2 fail |
| Removals after each case | `200` every time | `200` every time |
| Old-encoder rows retired and updated with the rule on | `200` | `200` |

**One interaction to know about, by reading:** the removal line's `written-protected` (`removal_commit.clj` 908,
used when a database's removal policy is behind or a removal follows the save's frame) reads a save through
`storage/input-rows` with the same normalisation as `tx-data`. With RT1 merged it runs RT1's checks on the same rows
first, so a save RT1 refuses can be answered `400 InvalidValue` there instead of `400 TransactionRejected`. The verdict
is the same; the code differs. RT2's rule is not in `input-rows`, so it is not affected.

## 5. Question 5: the eager require

**Both identity checks equal, and the load fix's gate passes:**

| Check | Compared | Result |
| --- | --- | --- |
| 70-key identities (`rt1/idents14.sh`), 14 settings | RT2 against `b75d15488` | **14 of 14 equal** |
| The same | RT1+RT2 against `b75d15488` | **14 of 14 equal** |
| Identities after a served start (LR2's gate, `lr1` phase), 12 settings | RT2, and RT1+RT2, against the base with the load fix (`b332029e1`) | **75 of 75 in each of the 12**, both; `LR1R_COMPARE OK` |
| LR2's inventory | both | 75 sites, 44 symbols, 0 new, 0 no longer resolved |
| Served start | both | 0 bound late at the first accept; 64 answers, 0 wrong |
| LR2's race step against `060ad0fdd` | RT2 | every case holds on RT2; on the base, as designed, `lost-once` and `lost-always` do not hold |

**Restart form** (`rt1/restart.sh`: 100 fresh gateways, 4 side by side, each answering 8 simultaneous first saves
right after it is healthy): **RT2 100 of 100 rounds, 800 of 800 saves stored, 0 refused, 0 start or setup failures;
RT1+RT2 the same.** 0 driver errors in either.

**Why the place is safe** (as for RT1): `journal_rule.clj` requires only `codec`, `lean` and `data.json`, all loaded by
storage before it; it is required last; the only call is `storage.clj` 283 in `tx-data`.

## 6. Question 6: unchanged behaviour against `b75d15488`

| Check | Result |
| --- | --- |
| LR2's paired phase against `b75d15488` (with and without removals) | native log identical, replies identical, key store after a shred pass identical; RT2 and RT1+RT2 |
| Gateway suites | 92 tests, 236,380 passed, the 1 known error, on both sides; sweep shapes 89 of 89; RT2 and RT1+RT2 |
| SDK suite | 489 passed, 53 skipped, 0 failed (image of RT1+RT2) |
| PostgreSQL stacks, RT1's stack and audit | plain: 12,000 of 12,000 under 11 faults; `save-wire`: 12,000 of 12,000 under 12 faults; 0 violations; 0 read-back differences; row audit 129,900 and 129,854 rows, 0 disagreeing |
| RT2's own stack with its journal audit (`rt2/stack.sh`, image of RT1+RT2), plain | **12,000 of 12,000 ok under 13 faults** (transactor SIGTERM, SIGKILL, SIGSTOP 3 each; gateways SIGKILL 4); 0 violations; 1,889 subjects read back, 0 differences; constraints and replay ok. **Journal audit: 89,409 records in 12,070 journals, 2 databases, 0 disagreeing** (the builder: 178,785 over plain and `save-wire`). The `save-wire` run was not started: the coordinator held new stack runs at 22:08 EST (the lab's memory pool) |

## 7. Question 7: how RT2 relates to RT1, and the merge order

**Beside RT1, not on it.** Both branch from the one branch `b75d15488`; RT2 does not contain RT1's `row_text.clj` or
its `storage.clj` changes (`git merge-base` of the two is `b75d15488`).
- **Conflict:** one, `storage.clj`'s `ns` form, where each adds its require last. Keep both.
- **Order: the removal line first (it merges next), then RT1, then RT2.** Each merge then adds its require after the
  last one, giving `removal-scope`, `row-text`, `journal-rule`: the order measured equal against the removal line in 14
  settings (question 4). RT1 and RT2 do not depend on each other; this order only keeps each merge's conflict the same
  one-line kind and matches what was measured.
- RT1+RT2 (`488b27bf6`, local only) passed everything RT2 passed alone (questions 5 and 6).

## 8. Not tested

- **`validFrom`, `recordedAt`, `retractedAt`, `retractionTxId` carrying the value** (RT2-1): by reading only; three of
  the seven keys the rule does not compare were run.
- **The removal line's per-account setting** (`TX2_REMOVAL_PER_ACCOUNT`, `written-protected`): by reading only
  (question 4); the attack cases ran every option off on RT1+RT2+`360b71cad`.
- **RT2's journal audit against RT2-1 and RT2-2's stores** (N2): by reading only.
- **RT2-3's and RT2-4's other forms:** a missing retract record, a record repeated with different keys, a changed-entity
  row repeated.
- **RT2's stack with its journal audit under `save-wire`** on RT1+RT2: held by the coordinator (22:08 EST); RT1's
  `save-wire` stack on the same tree ran (question 6).
- Any size above toy; any timing (diagnostic only; two lanes of this review ran at once).
- Clients other than the SDK and the lab's frames; the Cloudflare adapter's journal.

## 9. Cleanup

Final (22:13 EST): 0 containers and 0 images of this review remain (lane 2's image and lane 6's
`tx2-dxrt1r:488b27bf67eb`, `sha256:ee669a7d138d…`, removed by their IDs after their runs); the scratch checkout of
RT1+RT2 is removed (`git worktree remove`); the local-only merge commits (RT1+RT2 `488b27bf6`; with the removal line
`6f1dd5dd6` and `8db117ad8`) were never pushed. No stack or restart was started after the coordinator's 22:08 EST hold
(lane 6's `save-wire` stack was stopped before it began). Evidence, outside the repository:
`evidence/DX-RT1R2-2026-11-30.tar.gz` (6.7 MB, sha256 `d3c88d1d…`; 944 files, `SHA256SUMS` inside), the exported
trees deleted before archiving and the raw folder after.
