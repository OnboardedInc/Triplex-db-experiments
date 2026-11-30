# RT1 review 1: the stored row text must equal the checked row (adversarial)

Reviewer's branch `exp/DX-RT1R-row-text-review`, from the pin `09e7724ac` (`origin/exp/DX-RT1-row-text-equals-row`, read
from the remote at 16:20 EST); nothing under `packages/` differs from the pin. The pin branched from the one branch at
`65a851d1b`. **The one branch moved at 16:48 EST to `060ad0fdd`** (the save line's sixth pass merged with the setting
off), so the merge verdict is given on a trial merge of the pin onto `060ad0fdd` (`ccf2daa9c`, local, never pushed).
Started 2026-11-30 16:21 EST, written 17:35 EST. Every figure is toy-size and diagnostic; Mac correctness only.
At most two heavy jobs of this review ran at a time. [The fix's page](ROW-TEXT.md) · [Sixth review](../s5/REVIEW-6.md)

**How it ran** (every script under `rt1r/` on this branch; each lane one heavy token):
- **Trees.** The pin's own gateway (`09e7724ac`, against `65a851d1b`), and the trial merges, all local and never
  pushed: `ccf2daa9c` (the pin on `060ad0fdd`), `de5c35e3a` (LR2 on that), `eb2c2c343` (RT1's namespace added to
  LR2's hook and list), `7fb559f60` (LR2 on `060ad0fdd` alone).
- **In process** (`rt1r/run.sh`: the pinned lab runtime `sha256:da58aea16b31…` with a tree's gateway sources mounted
  read-only): `s5/rawtext6.clj`, `s5/attack6_gate.clj` (with the trial's own lab files), the reviewer's attacks
  `rt1r/attack.clj`.
- **The SDK end to end:** the generator (`rt1r/sdkgen.ts`, `rt1r/gen-run.sh`); the SDK suite; the SDK stacks on
  PostgreSQL on an image of the trial merge (`rt1r/image-trial.sh`).
- **The one branch's gates:** the key gate's paired and suites phases and `s3/idents.sh` against the base of each tree;
  LR2's own gate on `eb2c2c343`; the fix's standing gate `rt1/gate.sh` on the trial merge.
- Lanes: a (the pin: rawtext6, attacks, key gate, identities), b2 (generator), d (trial: rawtext6, attack6, attacks,
  key gate, identities), e (SDK suite, image, stacks), g (feed pages through the SDK's decoder; LR2's gate), h
  (`rt1/gate.sh`). A first generator run (lane b) was stopped: most of its values were outside the SDK's value domain
  and were refused by the SDK before sending (0 by the gateway); the counted run keeps every value in the domain.
  Evidence: `DX-RT1R-2026-11-30.tar.gz` (private, outside the repository), with `SHA256SUMS` inside.

## Verdict

**Not fit to merge as pinned. Fit with one condition: `row_text.clj` loaded before the first request** (R1-1, every
option off, the only blocker). Sent to the coordinator at 17:12 EST.

- **The blocker.** A save that arrives while another save is loading the check calls it unbound and is refused
  `400 TransactionRejected`, a decided refusal of a valid SDK-built save: 4 of 800 on the pin, 7 of 800 on the trial
  merge, through the transact route with the check unloaded before each round. New with the fix.
- **The condition.** LR2 (`f260936bb`, merging next) loads the answer path's namespaces before a gateway accepts a
  request. Add `triplex.gateway.row-text` to `main/answer-path-namespaces` and `row-text/frame!`, `row-text/rows-mode!`
  to LR2's lazy-symbol list. LR2's own inventory then requires them: it fails on the trial merge with LR2 without
  them and passes with them. **With the addition, LR2's whole standing gate passes on `060ad0fdd` + pin + LR2
  (exit 0):** no listed symbol unbound at Jetty's first accept, `row-text` among the namespaces the hook loaded, every
  entry point clean, identities after a served start 75 of 75 in 12 settings, paired log identical. **For the LR2
  merge:** LR2 on `060ad0fdd` fails its own inventory even without RT1, on 10 symbols the save line added (section 6).
- **On the trial merge everything else holds** (sections 2, 5 and 7): R6-1, R6-3 and R6-4 closed for what they showed (rawtext6
  21 of 21 in three settings; attack6's R6-1 account case refused in 20 of 20); the one branch's paired log, replies and
  key store identical; suites equal; identities 70 of 70 in 8 settings; **0 of 7,432 SDK-built saves refused**
  (241,922 new rows, every wire form, every option off and the card).
- **Open, not blocking this merge, each its own fix:** R1-2 (High: a stored text can carry more than its row; reach
  serves a row the store does not hold, a plain sealed copy survives removal, one journal text stops the feed for
  every account), R1-3 (High: 8b and three more journal shapes), R1-4 (the audit), R1-5, R1-6.
- **Standing gate** (section 10): one command, one exit code.

## Findings

| # | Severity | What | Reproduction | Numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- | --- |
| R1-1 | **High, blocks this merge** (every option off) | **A first save can be refused `400` because it called the check before it was loaded.** `input-rows` reaches `row_text.clj` through `requiring-resolve` on every save. The compiler interns a `defn`'s var before it compiles and binds the body, and `requiring-resolve` resolves before it takes the load lock. So a save that arrives while another save is loading the file can find `frame!` or `rows-mode!` interned and unbound, and call it. The `IllegalStateException` is raised before submission, and the transact route answers any untyped exception there `400 TransactionRejected` (`storage.clj` 817-850): a decided refusal, which the SDK reports as failed and does not retry. On the one branch no lazily loaded namespace is on the path of a successful save (the lazy lookups are in error answers), so this is new with the fix | `rt1r/attack.clj` `two-first-saves-at-once`: the namespace unloaded before each round, 8 threads with staggered starts calling `input-rows` on a compact save; `race-route`: the same through the transact route, 8 distinct valid saves per round | pin, every option off: **22 of 2,400 calls unbound** (300 rounds); through the route **4 of 800 valid saves answered `400 TransactionRejected`**, 796 stored. Trial merge `ccf2daa9c`, every option off: **16 of 2,400** unbound; **7 of 800** answered `400`, 793 stored | Load `triplex.gateway.row-text` before the first request. LR2 (merging next) has the place: add the namespace to `main/answer-path-namespaces` and its two symbols to LR2's lazy-symbol list. LR2's own standing check then requires it: its inventory fails on the trial merge with LR2 without them and passes with them (section 6) |
| R1-2 | **High** (every option off; the one branch has it too; the fix does not close it) | **A stored text can still carry more than its row.** The check compares the header, the 16 position digits and (rows mode) the 17 decoded columns. Nothing checks what follows the 17-column array or the marker character. The gateway's decode reads the first JSON value only, so the rest is stored. Three effects, all with the SDK's own readers: (a) **reach serves a row the store does not hold** (it splices the stored body raw into its answer): a second row of the same entity is accepted by the SDK's reach decoder (`reach.ts` checks only that `entity_id` is the requested entity) and shows a value that every other read route lacks; (b) **a plain copy of a sealed value in such a row survives removal on request**; (c) **one bad journal text stops the change feed for every account**: the SDK's feed reader decodes every journal text with `decodeRowText` (`DatomicStorageAdapter.ts` 1262), which refuses an 18th column, bytes after the array and a marker other than its own, so the page that holds it throws on every retry. (c) needs no option: with the server's record clock (the default) the commit function's rewrite keeps an 18th column and the marker | `rt1r/attack.clj` `what-a-text-may-still-carry` (4 wire forms × 4 edits × server clock on and off) and `journal-texts-and-same-entity-tails` | business row, client clock (`assignRecordTime: false`, accepted on strict scopes): a fabricated row after the array **stored in all 4 forms; reach and reach row pages return it**; server clock: the tail is dropped, the 18th column and the marker are kept in all 4 forms. Same-entity tail with a sealed value in plain, client clock: **plain copy in the store 1 before and 1 after the removal (`200`); reach serves it after the removal**. Journal change record, trial merge, through the SDK's own `decodeRowText` on the real feed page: **an 18th column refused ("Invalid row text columns"), server clock and client clock; the marker refused ("Noncanonical row text header"), both clocks; bytes after the array refused ("Unexpected non-whitespace character after JSON"), client clock** (the server clock drops them). A `:subject/account` row with account `b8` after the array, in a request naming `a7`, client clock: **stored; reach gives the entity account `b8`**; `/v1/read` shows `a7` | In `row_text/frame!`, every mode, after the 16 position digits: the rest of the text must be exactly one JSON array of 17 top-level elements with nothing after it, and the marker `-`, or `P` on a `:_tx/position` row only. A string-aware bracket scan does it without a second parse (about the cost of the header comparison) |
| R1-3 | **High** (every option off; the one branch has it; not this fix's subject) | **8b and its family: a journal change record is never compared with the fact it describes.** `envelope/protect` seals a change record's `value` only when the record's own `attribute` is protected; the rest of the record, other records and changed-entity rows are stored as sent | `rt1r/attack.clj` `journal-against-facts`, sealed and unsealed | sealed: 8b (the record names the sealed row's `tripleId` under another attribute) **1 plain copy after removal**; the value copied into another key of the record: **plain in the store and in the feed after removal**; a second record, attribute misspelled `:p/Secret`: **plain in the store and in the feed after removal**. Unsealed: a record naming another account's entity, and a changed-entity row naming it, both stored, the feed names that entity, `feed-irregular` stays false; a record whose value is not the fact's: the feed shows a value no read ever had | In `tx-data`, one rule for the journal: each `:_tx/change` record has exactly the SDK's keys, names by `tripleId` a row this save writes or retires, and its entity, attribute and value equal that row's; each `:_tx/changed-entity` row names an entity this save writes; otherwise `400`. Then sealing by attribute is enough. **This merge may go without it** (the fix does not touch it), but it needs its own fix branch now: with every option off a non-SDK client can defeat removal on request |
| R1-4 | Medium | **The audit's "0 disagreeing" is weaker than it reads.** It is read-only (no transact; it reads the erasure authority for the declaration). It misses every R1-2 text (it decodes the first JSON value, as the gateway does), 2 of the 3 sealed shapes of R1-3 (a copy under another key, a misspelled attribute), and the unsealed journal shapes. When it cannot read the declaration it turns the `sealed` rule off silently (`protectedAttributes 0`) instead of failing | reading `rt1/audit.clj`; the R1-2 and R1-3 cases | — | Add rules `body` (one array, 17 columns, nothing after) and `marker`, and the journal rule of R1-3 as a read check; exit non-zero when a database has a protection ledger and the declaration cannot be read |
| R1-5 | Low | **The pin does not merge cleanly onto `060ad0fdd`**, despite "so the merge meets it" | `git merge 09e7724ac` on `060ad0fdd` | one conflict, `main.clj` `request-json`, the line after the shared not-JSON refusal | Take the fix's side (section 1): one copy of the not-JSON refusal, then the not-an-object refusal |
| R1-6 | Low | **19b is not only a JavaScript matter.** A text that spells the number `9007199254740993` beside the row's double `9007199254740992` is stored (rows mode and compact), and `/v1/read` answers `9007199254740993`: the read route keeps the JSON integer | `rt1r/attack.clj` `spellings` | 2 of 2 stored; read `9007199254740993` | In rows mode compare a number column by its spelling's exact value (integer or double, as `data.json` read it), not only by the double it denotes; or refuse an integer spelling in a double column |

## 1. The trial merge onto the moved one branch (`060ad0fdd`)

- **One conflict, in `main.clj` `request-json`.** Both sides carry the save line's not-JSON refusal (`[DX-S6d] S5 R5-5`),
  character for character, and git keeps it once. The conflict is the next line: the one branch keeps a non-map body
  as it is; the fix refuses it. **The right resolution is the fix's side:** one `try` around `json/read-str` answering
  "The request body is not JSON", then "The request body must be a JSON object" for any other JSON value. The trial
  merge `ccf2daa9c` has exactly that (`grep -c "The request body is not JSON"` = 1). `storage.clj` merges without a
  conflict. Under `packages/`, `ccf2daa9c` differs from `060ad0fdd` only in the fix's three files (`row_text.clj` new,
  2 calls in `storage.clj`, 1 line in `main.clj`).
- **`tx-data` on the trial merge runs, in this order:** `input-rows` (which now holds the row-text check:
  `rows-mode!` in rows mode, `frame!` per text in the text modes), then the save line's `check-row-accounts!` on the
  rows `input-rows` returned, then `privacy/validate-write!`, `frame-check!` and `envelope/protect`.
- **Why this order is right.** `check-row-accounts!` says it judges "the rows as decoded here, never the request's raw
  text". That is true of what is stored only once each new row's text equals its row, which is what the row-text
  check establishes; before the fix, R6-1's account case was exactly a row that passed this check beside a text that
  said another account. With the text compared first, the account check judges the stored content. Both checks refuse
  `400` before anything is submitted, so the other order would store and refuse the same requests; it would only
  change which message a request that breaks both gets. The order found is the one that keeps the account check's
  claim true at the point it runs.
- **What neither check sees:** R1-2. A fabricated `:subject/account` row after a text's array is not a row, so the
  account check never reads it, and reach serves it. Measured on the trial merge: a request naming `a7` whose `:a/f0` text carries a
  `:subject/account "b8"` row after its array, client clock: stored, `/v1/read` shows `a7`, **reach shows `b8`**; with
  the server clock the commit function's rewrite drops it.

## 2. Question 1: does it close R6-1, R6-3 and R6-4 on every route and mode?

**For what the three findings showed: yes. For the rule the fix states ("the stored text must equal the checked
row"): no** (R1-2).

| Check | Pin (on `65a851d1b`) | Trial merge (on `060ad0fdd`) |
| --- | --- | --- |
| `s5/rawtext6.clj`, unchanged (R6-1, R6-3, R6-4) | 3 tests, **21 passed, 0 failed** in each of every option off, the card, group commit | the same: **21 passed, 0 failed** in each of the three |
| `s5/attack6_gate.clj` (needs the save line's code; R6-1's account case, R5-5 bodies) | not runnable (no save line code) | the five account settings (`accounts-on`, `-nopred`, `-general`, `-serial`, `group-accounts`): **36 passed, 3 failed** each. R6-1's account case (rows mode, the row `:a/f0`, the text B's account) **refused `400` in 20 of 20** (setting on and off, slash escaped or not), nothing stored; every non-object body `400`. The 3 failures are R6-2 (a named and an unnamed request for one command both commit: 2 ordered cases and 10 of 10 simultaneous pairs), open on the one branch with the setting on, not this fix's. Every option off: 9 passed, 5 errors; each error is an attack that turns the account setting on, refused `409 AccountIdsNeedPredecessorLookup` because that setting needs predecessor lookup: the test's setup, not the fix |
| Two rows' texts swapped in one request | `400` "A row text's header must be its row's" | the same |
| A second row with the same ID and another value | `400` "A row text must decode to the row sent beside it"; nothing stored | the same |

**The rule attacked** (`rt1r/attack.clj`, every option off, the card and group commit on the pin; every option off on
the trial merge):

| Edit to one new row's text | Server clock (default) | Client clock (`assignRecordTime: false`) | Reads |
| --- | --- | --- | --- |
| Bytes after the array (`… x`) | stored, the commit function's rewrite drops them (4 of 4 forms) | **stored as sent (4 of 4)**; the reach answer is no longer JSON | `/v1/read` shows the row |
| A row after the array (`…,[…]`) | dropped (4 of 4) | **stored (4 of 4); reach and reach row pages return the extra row** | `/v1/read` shows only the real row |
| An 18th column | **stored (4 of 4)** | **stored (4 of 4)** | the SDK's reach decoder refuses the subject (17 columns required) |
| The marker is `"` | **stored (4 of 4)** | **stored (4 of 4)** | reach starts after the marker, so a business row's reach is unaffected; on a journal row the feed returns it and the SDK refuses it (R1-2 c) |

Number and string spellings (rows mode and compact): `1.50`, `15e-1` beside `1.5` stored as `1.5`; `0` beside `-0`:
rows mode `400`, compact stores `0` (the text is the row); `-0.0` beside `-0` stored; `"-0"` beside `0`: rows mode
`400`, compact stores `-0.0`; a string spelled `ABC` beside `ABC`: stored, read `ABC`; a long integer: R1-6.

**Is "only read availability" (the fix's item 19) true?** No, route by route:

| Route | How it uses a stored text | An 18th column or a marker | A row after the array |
| --- | --- | --- | --- |
| reach, reach row pages (`reach.clj` `on-row`) | splices the body raw | the SDK refuses that subject's reach, and every reach whose closure includes it | **served as a row** of the entity (same entity: accepted by the SDK) |
| journal / change feed (`journal.clj`) | returns each journal text as a JSON string | **the SDK's feed reader throws on that transaction: every feed consumer of the database stops there** | the same (JSON.parse) |
| `/v1/read`, rows, pinned reads, questions (`lean_query`), derived values | decode the first JSON value (17 columns) | not seen | not seen (so reach and read disagree) |
| sweep (`TX2_SWEEP=1` only) | `sweepRows.ts` decodes with `decodeRowText` | the sweep page throws | the same |

## 3. Question 2: 8b

Reproduced and widened (R1-3). Rating High: removal on request is the product's legal promise, and with every option
off a client that writes its own journal rows keeps a plain copy past it. **This merge may go without it:** the fix
does not change `envelope.clj` or the journal, and the paired gate shows nothing else moves. The same shape (client
text stored beside a checked form, not compared with it) exists in three more places, each in the findings: the bytes
after a text's array (R1-2), the change record's other keys and other records (R1-3), and the changed-entity rows
(R1-3).

## 4. Question 3: the neighbours table

| # | Builder's status | Mine |
| --- | --- | --- |
| 1 Rows mode | compared | **Confirmed** for header, frame and 17 columns; **not** for what follows the array (R1-2) |
| 2 Compact map, 3 ordered frame, 4 fresh texts | compared | **Confirmed** for header and frame (`ordered-row-texts` and `expand-fresh` turn both into the map before `input-rows`); **not** for what follows (R1-2, all 4 forms) |
| 5 The stamp at `offset` | compared | Confirmed |
| 6 Retirements | by construction | **Confirmed.** A retirement names an ID and an entity; `[:triplex/retract entity id]` looks the stored text up on that entity ("Missing live row datom" otherwise); the marker text is the gateway's |
| 7 Sealed values | by construction | **Confirmed for the protected row's own text** (rewritten by `privacy/encode`). **Refuted for copies:** a plain copy in another row's tail (R1-2) or in the journal (R1-3) is stored and survives removal |
| 8 Journal text against its row | by construction | **Confirmed for the 17 columns; refuted for the text:** an 18th column or a marker is stored and stops the feed (R1-2 c) |
| 8b | exposed, reported | Reproduced; three more shapes (R1-3); the audit finds 1 of the 3 sealed shapes |
| 9 Per-subject, wide, several-owners, creation writers | by construction | **Confirmed** by reading: `rowTexts` is read only in `storage.clj`, `envelope.clj` (after the check), `ha_shared.clj` (into `store/tx-data`) and `row_text.clj`; the writers take `tx-data`'s output |
| 10 Group commit | by construction | Confirmed (`prepared-for` → `timed-input-rows`, `storage.clj` 655-663); by reading, the race (R1-1) reaches it the same way (not run with group commit) |
| 11 Import, notice, settlement | compared | Confirmed: the same transact route and encoder; the generator's import class: 420 saves, 10,025 new rows, 0 refused, per setting |
| 12 Staged read | compared | Confirmed by the builder's case; not rerun |
| 13 Batch, read, reach | by construction | **Refuted for reach** (R1-2 a); read and batch revisions confirmed |
| 14 Replay | by construction | Confirmed for what this fix stores; a text stored before it replays as it is (the audit's domain) |
| 15 HA lab server | compared, not started | Confirmed by reading (`store/tx-data`); not started |
| 16 Claims | by construction | Confirmed |
| 17 `historyIdentityBounds` | compared in the commit function | Confirmed (unrelated to texts) |
| 18 `protectedWrite` | by construction | Confirmed: the decrypted body goes to the same route; the generator through the envelope (a write key pair made in the container): 372 saves, 10,003 new rows, 0 refused, per setting |
| 19 Marker, bytes after the array, columns past 17 | "read availability only" | **Refuted** (R1-2: a served row, a plain copy past removal, the feed stopped for every account) |
| 19b Number spelling | accepted as the double | Partly refuted (R1-6: `/v1/read` keeps the integer) |
| 20 A body that is not an object | compared | Confirmed (rawtext6 `bodies`) |

## 5. Question 4: no SDK-built save may ever be refused

**With one exception, yes: R1-1.** Until `row_text.clj` is loaded before the first request, a valid SDK-built save can
be refused `400` at a gateway's first saves (4 and 7 of 800 in the race test). Every other SDK-built save I sent was
stored.

**My generator** (`rt1r/sdkgen.ts`, run by `rt1r/gen-run.sh`): the product path (`s2/product.ts` `openProduct`:
`TriplesLive` over the Datomic adapter with `orderedSaves`, `saveSizeRule`, `severalOwners`, `creationSaves`), the SDK's
own encoders, real HTTP to a real gateway on in-memory storage with the trial merge's sources (`ccf2daa9c`). A proxy in
front of the gateway classifies every transact body by wire form and keeps any answer that is not `200`.
- **Values:** every family (string with quotes, backslashes, newlines, tabs, U+2028, emoji, `/`, the text `-0`, JSON-like
  text, strings up to 3,000 characters; integer to both int64 bounds and `9007199254740993`; number with subnormals,
  `2^69`, `MAX_VALUE`, `1e21`; datetime from year 1 to 9999; boolean; JSON; blob; reference), a protected attribute
  (sealed, or plain), updates that retire a live row, saves that only retire, bounded validity, fractional valid times.
- **What the SDK refuses itself, before anything is sent** (so no gateway can refuse it): NUL and lone surrogates in a
  string, `-0` as a number or JSON value (the Datomic value domain), and `-0` as a valid time (`InvalidTripleError`,
  probed once per run). Each generated value passes the SDK's own `invalidValue` first.
- **Large requests:** every 200th save is 520 facts, so its body takes the SDK's large-request encoder (512 rows or more).
- **Read back** through the store at the end: every live row ID and value compared with what the SDK reported stored.

| Mode (each its own process; fast paths read at load) | Saves | New rows | Wire forms seen | Refused | Read back |
| --- | --- | --- | --- | --- | --- |
| compact, sealed | 1,000 | 30,797 | compact 1,005 (with 5 probes) | 0 | 5,050 rows, 0 differences |
| compact, plain, `row,body` fast encoders | 367 | 10,037 | compact 372 | 0 | 1,921, 0 |
| rows mode (the client forgets the layout), sealed | 677 | 20,011 | rows 682 | 0 | 3,557, 0 |
| ordered, sealed, `save-wire` | 685 | 20,003 | ordered 139, compact 551 | 0 | 3,547, 0 |
| fresh texts, sealed, `fresh-texts` | 195 | 20,085 | fresh 195, compact 5 | 0 | 7,800, 0 |
| import write class, plain | 420 | 10,025 | compact 425 | 0 | 1,542, 0 |
| protected-write envelope, sealed | 372 | 10,003 | envelope 377 | 0 | 1,910, 0 |
| **Total, per setting** | **3,716** | **120,961** | | **0** | **25,327, 0** |

Run every option off and on the card (the same seeds, the same counts; on the card 273 of the plain-protection saves
took the per-subject writer, the sealed ones the general writer). **7,432 saves, 241,922 new rows, 0 refused, 0
failures of any other kind, 0 read-back differences.**

**The SDK suite** (`rt1/sdk-suite.sh` from `packages/datomic`; the SDK is byte-identical on the pin, `060ad0fdd` and the
trial): **489 passed, 53 skipped, 0 failed** (76 files passed, 17 skipped).

**The SDK stacks on PostgreSQL under faults** (`rt1/stack.sh` on the trial merge's image `tx2-dxrt1r:ccf2daa9c2bf`,
`sha256:2c87f6e54918…`, built by `rt1r/image-trial.sh` from the commit; the card's options; the audit at the end):

| Stack | Saves | Faults | Outcomes | Violations (4 kinds) | Positions | Read back | Constraints, replay | Audit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| plain | 11,792 | 30 (gateway kills 10, transactor SIGKILL 5, SIGSTOP 5, SIGTERM 10) | 11,792 ok | **0** | contiguous | 1,857 owners, **0 differences** | ok, ok | 2 databases, 127,675 rows, **0 disagreeing** |
| `save-wire` | 4,232 | 28 (gateway kills 10, transactor SIGKILL 5, SIGSTOP 4, SIGTERM 9) | 4,228 ok, 4 unknown (4 stored) | **0** | contiguous | 716 owners, **0 differences** | ok, ok | 2 databases, 46,015 rows, **0 disagreeing** |

Both exit 0. The image was removed by its ID at the end of the lane.

The builder's fuzz (120,068 rows through `input-rows` in process) was not rerun; the generator above is its end-to-end
counterpart.

## 6. Question 5: lazy loading

**Can two first saves at once call it unbound? Yes** (R1-1).
- **How:** `requiring-resolve` returns `(resolve sym)` when it finds a var and takes the load lock only when it does not.
  The compiler interns a `defn`'s var when it reads the form and binds the body after compiling it. A second save that
  arrives during that window gets the interned, unbound var and calls it: `IllegalStateException: Attempting to call
  unbound fn`. This is the shape LR1 found on the answer path (4 of 657,579 oracles there).
- **Measured** (`rt1r/attack.clj`, every option off, the namespace unloaded before each round): pin 22 of 2,400 calls
  and trial merge 16 of 2,400 calls of `input-rows`; through the transact route, pin 4 of 800 and trial merge 7 of 800
  valid saves answered `400 TransactionRejected`, with the gateway's fixed commit message (it does not name the cause).
- **The test unloads the namespace each round**, so it shows the mechanism and fails with any fix that loads the file
  once at start. It is not a standing check. The standing check is LR2's: its inventory (every lazily resolved symbol
  classified) and its served start (no listed symbol unbound at Jetty's first accept).

**With LR2** (`f260936bb`), on the moved one branch, three local commits (never pushed): `ccf2daa9c` (the pin on
`060ad0fdd`), `de5c35e3a` (LR2 merged onto it, no conflict), `eb2c2c343` (the addition below). And `7fb559f60`: LR2 on
`060ad0fdd` without the pin.

| Tree | LR2's `lr2c/inventory.py` |
| --- | --- |
| `7fb559f60` (`060ad0fdd` + LR2, no RT1) | **FAILED**: 10 lazily resolved symbols the save line added are not in LR2's list: `account-claims/check-row-accounts!`, `close-window!`, `general-hash`, `guard!`, `unnamed-check!`; `commit/code`, `load-profile`, `source-hash`; `predecessor/enabled`; `schema/attr`. **The LR2 merge must classify them, whatever RT1 does.** All are in namespaces `main` or the hook already load |
| `de5c35e3a` (+ RT1) | **FAILED**: the same 10, and `row-text/frame!`, `row-text/rows-mode!` |
| `eb2c2c343` (+ the addition) | **OK**: 77 sites, 46 symbols, list 46 |

The addition (`evidence: lr2-trial/T2-hook-and-list.diff`): `triplex.gateway.row-text` appended to
`main/answer-path-namespaces` (the docstring names it), and the 12 symbols added to `lr1/review1/common.clj`
`lazy-syms`.

**LR2's own standing gate on `eb2c2c343`** (`b2-keys/gate.sh` phases `paired lr1` against `060ad0fdd`, 22:11 to 22:22 UTC): **exit 0.**

| Part | Result |
| --- | --- |
| Paired log (removals and none, unsealed and sealed) | native log, replies, key store **identical** |
| Inventory and its plants | `OK`; 9 of 9 planted listeners and lookups caught |
| Load race, base (no hook) | the lost race breaks the answer (as LR2 expects): lost-always a Jetty HTML 500 with the exception text; lost-once 500; the two-thread loop 7 of 1,600 escaped |
| Load race, this tree (hook) | lost-always and lost-once answer the typed `409`; the loop 1,600 of 1,600 typed |
| Inventory after the hook | only `layout-replay/run!` unbound (LR2's named exception); **the hook loaded `row-text`** |
| Served start (2 fresh JVMs) | **0 listed symbols unbound at Jetty's first accept**; 64 answers, 0 wrong |
| Every entry point (main, observer, fleet, shared, reader, erase1, seed-smoke) | 46 tracked symbols, **0 unbound at `run-jetty`** in each |
| The hook's lock (60 rounds × 2 arms) | no file loaded twice |
| Last answers when a reply throws | fixed JSON text, no exception text (4 + 8 + shared cases) |
| **Identities after a served start**, 11 writer settings plus import | **75 of 75 equal** in each of 12; stored functions equal in the lean and legacy layouts; account-claims first against the hook's order: equal |

So the addition makes the race impossible at start on every entry point, and moves no identity.

**Without LR2,** a one-line `require` in `serve!` would cover the main entry point only; LR2 exists because the other
entry points (failover observer, shared gateway, the engine's reader) start Jetty without `serve!`. Merge RT1 after
LR2, with the addition.

## 7. Question 6: unchanged behaviour against the base

| What | Pin against `65a851d1b` | Trial merge against `060ad0fdd` |
| --- | --- | --- |
| Paired gate (`b2-keys/gate.sh` paired): native log, every reply, key store after a shred pass; removals and none, unsealed and sealed | **identical** in all four | **identical** in all four |
| Gateway suites (the same gate's suites phase) | 92 tests, 236,380 passed, 0 failed, **1 error** (the known `feed-test` `http-route`), both sides; `sweep-shapes-test` 89 of 89 | the same, both sides |
| Stored-function identities (`s3/idents.sh`, 8 writer settings, `s3/compare-idents.py`) | **70 of 70 equal** in each; 0 new, 0 missing | **70 of 70 equal** in each; 0 new, 0 missing |
| SDK suite | 489 passed, 53 skipped, 0 failed | the same SDK |
| Default scorecard step | **not run**: `v01/mac.ts` asserts its holder is `DX-V01` or `DX-THIN1` | not run, the same reason |

The identity script does not see lazily loaded namespaces (R6-6). `row_text.clj` holds no keyword, 64-hex string or
quoted code, so it would add no identity even when loaded; LR2's identities after a served start (section 6) cover
the loaded state.

## 8. Question 7: which wire form each product save path uses

| Save path | Wire form | Check it pays |
| --- | --- | --- |
| First save after a store opens | compact map: the adapter's `initialize` calls `client.create`, which records the lean layout before any save (`DatomicStorageAdapter.ts` 1630-1637); measured: the first save after open was compact in every compact-default mode of the generator | text mode (header, about 1 µs per row) |
| Per-subject, wide, several owners, creation (`orderedSaves`) | compact map; the gateway chooses the writer | text mode |
| `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` | ordered frame when the save is assertions-first and every new row has a text, else compact map (measured: 139 ordered frames and 551 compact maps in 690 saves) | text mode |
| `fresh-texts` fast path, 32 or more new rows, nothing retired | fresh texts | text mode |
| Import (`transactBulkFrames`, write class `import`) | the same encoder: compact map (fresh texts under the fast path) | text mode |
| Settlement (`activation` and `notice` frames, the lab's release writer through `TriplesLive`) | compact map | text mode |
| A client that never opened the scope (`new DatomicClient(url)` and `transact`), or a legacy scope | **rows mode** | the 17-column decode, about 9 µs per row (the fix's table) |

So the product's saves pay the text-mode cost, as the fix's page says. Rows mode is a client that skipped `create`.

## 9. Question 8: the audit tool

- **Read-only: yes.** It calls no transact; `privacy/cut` reads the erasure authority (file or PostgreSQL) and fills an
  in-memory cache; the report's basis t before and after shows only that nothing else wrote meanwhile.
- **Does it find what it claims?** For its eight rules, yes (the builder's planted rows). It misses R1-2's texts, 2 of
  the 3 sealed shapes of R1-3 and the unsealed journal shapes. It silently drops the `sealed` rule when the
  declaration cannot be read (R1-4).
- **The 11 of 26.** True for the store alone for columns with no other stored witness (`created_by`,
  `schema_version`, a legacy value, `value_type` without a change record). Not true for all: a row's value and
  attribute have a witness in the journal change record that names its `tripleId`, `tx_id` in the journal entity of
  the same Datomic transaction, and `recorded_at` in the commit's record clock under the server clock. The audit
  uses none of them. Even with them, a client that forges a text and its journal record consistently leaves nothing
  to find.
- **So: a database written by any client other than the SDK cannot be proven clean by this audit.** "0" means none of
  eight internal contradictions, not that every text is what its request's row said. For a database written only by
  the SDK the argument is by construction (the SDK builds row and text from one object), confirmed by the fuzz, the
  generator (section 5) and the stacks.

## 10. Question 9: verdict, conditions, standing gate

**Verdict: not fit to merge as pinned; fit with one condition.**

**Condition (blocking):** `triplex.gateway.row-text` is loaded before the first request: merged after LR2, with the
namespace in `main/answer-path-namespaces` and its two symbols in LR2's lazy-symbol list (section 6). Shown by:
LR2's inventory `OK` on the merged tree, LR2's served-start check with the two symbols in its list, and the
identities equal (70 of 70 by `s3/idents.sh`, 75 of 75 after a served start by LR2's gate). All three held on the
trial (section 6).

**Not conditions of this merge, each its own fix branch, rated:**
1. R1-2 (High): `frame!` refuses anything after the 17-column array and any marker other than `-` (or `P` on
   `:_tx/position`). Must be fixed before any client other than the SDK writes, and before the feed is relied on by
   more than one account's reader.
2. R1-3 (High): the journal rule (change records and changed-entity rows equal the save's facts). Must be fixed
   before removal on request is promised to a customer against a client the gateway does not control.
3. R1-4 (Medium): the audit's two new rules and its failure when the declaration cannot be read.
4. R1-6 (Low): integer spelling in a double column.

**Standing gate (one command, one exit code):**

    DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label <name> -- \
      bash lab/experiments/EXP-DX1/rt1/gate.sh <new dir under /Users> [<gateway tree>]

It must exit 0, and on the merged branch it needs one more part: LR2's `python3 -I
lab/experiments/EXP-DX1/lr1/lr2c/inventory.py <repo> <dir>` (static, seconds; fails when a lazily resolved symbol is
not classified, so it fails if `row-text` is missing from the hook's list). **Run on the trial merge's gateway**
(22:28 to 22:30 UTC): **exit 0**; rawtext6 21 of 21 every option off and on the card; neighbours 136 of 136 (43 cases)
every option off, on the card and with group commit. LR2's inventory on the trial with LR2 and the addition: `OK`.
When R1-2 is fixed, `rt1r/attack.clj` `tails` and `tails2` join it.

## 11. Not tested

- **A real gateway restart with concurrent first saves.** R1-1 was shown in process, with the namespace unloaded before
  each round; the timing on a real start (Jetty accepting while the first saves arrive) was not reproduced.
- **The generator with group commit, the account setting on, or on PostgreSQL.** It ran every option off and on the
  card, on in-memory storage; the SDK stacks (PostgreSQL, faults) used the stack driver, not the generator.
- **A legacy-layout scope through the product path.** Rows mode was sent to a lean scope by a client that forgot the
  layout; the builder's neighbour cases cover the legacy layout.
- **Sweep (`TX2_SWEEP=1`), pinned reads with either read option, derived values and question routes against R1-2's
  texts:** by reading the code only (section 2's route table).
- **Why the ordered frame fell back to the compact map in 551 of 690 saves:** not analysed; both are text modes with
  the same check.
- **R1-2's and R1-3's fixes:** not written (the review changes no gateway code); each finding states what its test
  must show.
- **The default scorecard step and the REAL2 production database:** not run (holder rules), as on the fix's page.
- **The real merges.** Every trial merge here is local and unpushed. After LR2 and RT1 merge for real, the standing
  gate and LR2's gate must run on the merged head.
- **Scale:** toy sizes only; every time is diagnostic.

## 12. Cleanup

Removed:
- **Images:** `tx2-dxrt1r:ccf2daa9c2bf` (`sha256:2c87f6e5491864db…`), by its ID at the end of lane e; its base tag
  `tx2-dxrt1r-base:ccf2daa9c2bf` by the script's exit trap. No other image was built.
- **Containers:** every run used `--rm`; one generator container left running when I stopped the first generator run
  (`tx2-dxrt1r-gen-39339-alloff`) was removed by its exact name. Checked at 17:32 EST: 0 containers and 0 images
  named `*dxrt1r*` in the lab VM.
- **Worktrees:** `.claude/worktrees/dx-rt1r-lr2` (the trial merges; their diffs are in the evidence); the sixth
  review's `.claude/worktrees/dx-s5` (its branch pushed at `28bfa1dea`).
- **Evidence folder:** archived as `evidence/DX-RT1R-2026-11-30.tar.gz` (5.6 MB, SHA-256
  `e1554097417a8d8275f2650929ea13b1fbd41e6eb6351e0d9635917459d735b4`), then the folder removed.

Kept: the worktree `.claude/worktrees/dx-rt1r` (this branch) with its built `dist`.
