# The derived copies line on the one branch, every option off (DX-ERA8)

Builder DX-ERA8, 2026-12-01. Branch `exp/DX-ERA8-derived-copies-on-one-branch` from the one branch
`origin/exp/DX-INT1` at `53f131393` (the removal line merged, every option and switch off). The line brought over is
`exp/DX-ERA4-derived-copies` at `8ad6ede88` (code `843d96ecb`); its fourth review is `era5/REVIEW-4.md` on
`origin/exp/DX-ERA5-derived-copies-review` at `0f934157a`. The option is `TX2_DERIVED_SEAL` (default off); its design
is `era4/DERIVED-COPIES.md`.

Every time on this page is from `date` on the Mac; Mac numbers are correctness only, never results.

## 0. Answer

- **Brought over by re-applying this line's own commits, not by a merge** (section 1): 67 files, the one branch's
  side kept for everything that is the removal line's, the Publish line's or the account tickets' (section 2).
- **With every option off nothing changes** (section 3): the stored log, every reply and the key store identical to
  `53f131393` in every paired run; 72 of 72 stored-function keys equal in 11 settings and 81 of 81 identity variables
  equal after a served start in 12, nothing moved or missing, no stored function added; both load fix commands exit 0;
  the SDK suite 509 passed plain and with `save-wire`; the request differential 152 requests EQUAL in every pairing.
  The one cost: one `d/entid` per routed request (section 4).
- **The option-on findings of the fourth review stay open, unchanged** (section 5): F1 (high), F3 to F7 (medium), F8
  (low, test). Nothing of them is fixed here.

## 1. What was brought over, and why re-applied

**Why not a merge.** `8ad6ede88` is this line on top of DX-ACT9 (account tickets: `TX2_ACCOUNT_TICKETS`, `main.clj`
`source-ticket!` and `touched-fields`, `actv-lazy/join/account-tickets.ts`, `act9/`; 17 commits), which the one branch
does not hold and which is not this line's. A merge would record those 17 commits as merged; leaving their content out
in the resolution would then say ACT9 is on the one branch while it is not, and a later merge of ACT9 would find
nothing to bring. So each of this line's own commits was applied again, and only those.

**How.**
1. The 50 files only this line changed since the merge base `eba14e02d` (neither the one branch nor an ACT9 commit
   touched them) were taken whole from `8ad6ede88`: `era4/` (17 files), `era5/` (20: the reviewer's pages and tests of
   rounds one to three, and this line's `b4.ts`, `deep-remove.ts`, `ledgers.ts`, `forms.ts`), `actv-lazy/join/`
   `deep.ts`, `frames.ts`, `material.ts`, `recorded-split.test.ts`, `lab/bench/lib/` `deep-activation.ts`,
   `derived-seal.ts`, `derived-seal.test.ts`, the domain oracle (`lab/oracles/domain/README.md`, `w0.py`), W0-1.2
   (`packages/w0/src/kernel.ts`, `ops.ts`, `schema.ts`) and the gateway's `derived_seal.clj`.
2. The other files took each commit of this line (subject `DX-ERA4 ...`, `eba14e02d..8ad6ede88`, no merges) as its own
   diff, applied three-way against that commit's own pre-image, one file at a time; every conflict was resolved by hand
   (section 2). The merge commits of the line that carried hand resolutions in these files (`read.ts`,
   `datomic-erasure.ts`, `stack/up.sh`, the gateway's four) were ported from `8ad6ede88`'s final text instead.
3. The gateway's `main.clj`, `storage.clj`, `privacy.clj` and `erase.clj` are the one branch's files with this line's
   hunks added (diff lines against `53f131393`: `main.clj` 52, `storage.clj` 16, `privacy.clj` 9, `erase.clj` 2); ACT9's
   hunks in them are not here.

**What is new on this branch (not in `8ad6ede88`).**
- `derived-seal.ts` `servedCurrent(source, stamp)`: where ACT9's checks stood under the option (`copyCheck`,
  `settledCurrent`, `markerCurrent` return the frontier instead of refusing, since the copies are sealed), the one
  branch's own `recheckErasure` call goes through it: with the option, `readErasure(source)`; without, exactly
  `recheckErasure(source, stamp)`. Seven sites: `archive.ts` (stored in counted frames, stored in bytes, the stream's
  end), `recorded.ts` (each packet read), `account.ts` (the release marker), and the settlement's and recorder's
  authority reads (`derivedSealOn() ? readErasure : recheckErasure`, as the line had).
- `read.ts`: the held reader's removal key (the second review's N6) without ACT9's account: `removal()` and `stamp()`
  are the one branch's `readErasure(comp)` and `f?.seq` with the option off.
- `datomic-erasure.ts` `readErasure(source, account?, stampOnly?)`: the line's `stampOnly` (`?stampOnly=1`) as an
  optional third argument (ACT9's `since` is not here); absent, the request is the one branch's.
- `recorded.ts`: **`TX2_DERIVED_SEAL` or `TX2_SUBJECT_STOP` together with the Publish line's notice archive (U9, the
  account settings' `archive`) is refused** (an assertion before the archive is read). The sealed path and the stop
  path were written before the archive existed and neither reads nor writes its rows; with both options off the
  archive's path is the one branch's line for line.
- The load fix (DX-LR1): `triplex.gateway.derived-seal` is the last entry of `main.clj` `answer-path-namespaces`, so
  `serve!` loads it before the first request; its 8 lazily resolved symbols (`check-rows!`, `declare-boundary!`,
  `handle!`, `install!`, `preview-ok?`, `removal-tx-id`, `require!`, `start-resweep!`) and `stats/bump!` (resolved from
  it) are in `lr1/review1/common.clj`'s list: 113 symbols. Its load creates no thread, transacts nothing and defines
  no stored function.

**Not brought over:** ACT9 (`account-tickets.ts` and its test, `act9/`, `ACCOUNT-TICKETS.md`, `imp2/`, its `main.clj`
hunks, `TX2_ACCOUNT_TICKETS` in `stack/up.sh`, its holders in `engine.mjs`, `runtime.mjs`, `ha1/local.ts`,
`scale2/mini.ts`, `era2/gate.clj`, `era2/gate.sh`); the fourth review's own files (they stay on the review branch).

## 2. The conflicts and the side taken

### 2.1 The review's 16 files (`git merge-tree 65a851d1b 8ad6ede88`)

| File | Whose | Side taken |
| --- | --- | --- |
| `envelope.clj`, `failures.clj`, `reply.clj`, `subject_save.clj` | the removal line's (as of `eba14e02d`) | the one branch's whole file; this line has no change in them |
| `packages/datomic/src/DatomicStorageAdapter.ts` | the removal line's SDK (the client stamp read, `GET erasure-frontier?stampOnly=1` before a client's first optimistic commit) | the one branch's whole file; this branch changes nothing in `packages/datomic/src` |
| `b2r/REVIEW.md`, `s5/attack3_gate.clj`, `s5/clj-run3.sh` | the removal line's | the one branch's |
| `lab/bin/engine.mjs`, `lab/config/datomic/runtime.mjs`, `ha1/local.ts` | ACT9's (its image holders) | the one branch's |
| `main.clj` | both | the one branch's file plus this line's hunks (section 1, item 3); ACT9's `source-ticket!` and `touched-fields` left out |
| `storage.clj` | both | the one branch's file plus this line's three hunks (`derived-ops` in `tx-data`; the preview's option-on branch in `read-db` and `read-rows`) |
| `privacy.clj` | both | the one branch's file plus this line's three `def`s (each `nil` unless the option is on) |
| `ledger-parts.ts`, `recorded.ts` | the Publish line's archive and cap, and this line | below |

At `53f131393` a plain merge would conflict in 8 files: `engine.mjs`, `runtime.mjs`, `ha1/local.ts`, `account.ts`,
`ledger-parts.ts`, `recorded.ts`, `main.clj`, `storage.clj`.

### 2.2 Each conflict met while re-applying

| File | Commit | Block | Side taken |
| --- | --- | --- | --- |
| `actv-lazy/join/bulk.ts` | `76fb99147` | the claim's type and wire | the one branch's `SourceTicket` type and claim shape; this line's `derivedAccount` added (in `workByClaim`, `bulkClaim`'s optional sixth parameter, the wire field) |
| `notify1/receiver.ts` | `ea878e58f` | `receiveOrdered`'s parameters | ACT9's `accounts` parameter left out (not on the one branch); this line's `sealSource` |
| | | the state check | this line's, on the one branch's line: `!state \|\| (!sealOn && state.seq !== p.erasureSeq)` |
| `stack/up.sh` | `11ffbc425` | the gateway switches | ACT9's `DX_ACCOUNT_TICKETS` left out; this line's `DX_DERIVED_SEAL` (`TX2_DERIVED_SEAL=1`) |
| `actv-lazy/join/ledger-parts.ts` | `7cccd77d6` | the head's part count | the one branch's (`h.parts >= 1`, the Publish line's fourth review Z1), which admits a units head of one part too |
| | | the end of the file | both: the one branch's ledger capacity (`ledgerCapacity`, `worstLedgerChars`, `noticeItems`), then this line's `ledgerChangeUnits`, `noticeCandidateUnits`, `ledgerChunkBytes`, `ledgerPartValueMax` |
| `actv-lazy/join/archive.ts` | `ea878e58f` | imports | ACT9's `account-tickets` import left out; this line's `derived-seal` (with `servedCurrent`) |
| | | the settlement's authority | the one branch's `recheckErasure(s.comp, m.erasureSeq)`, with this line's option-on branch `readErasure(s.comp)`; ACT9's `narrowed` left out |
| | | `stored` in byte frames | this line's `openChanges`; the one branch's recheck through `servedCurrent` (ACT9's `copyCheck` under the option) |
| | | `storedStream`'s two yields | the one branch's `if (open) yield open`, with this line's opening of sealed units; ACT9's per-subject check left out |
| | | (outside the blocks) | the recheck at the end of `stored` in counted frames and of `storedStream` through `servedCurrent` |
| | `76fb99147` | `bulkClaim`'s fifth argument | the one branch's `authority` (ACT9 passes its `ticket`), then this line's `derivedAccount` |
| | `f72c90629` | the page window's key | the one branch's (`authority?.seq`; ACT9 keys it on the account's fingerprint), with this line's `stops` in the window |
| `actv-lazy/join/recorded.ts` | `ea878e58f` | imports | the one branch's (the Publish line's archive: `epochMax`, `foldInput`, `readRetired`, `retiredWanted`; the account settings), plus this line's (`type Ledger`, `derived-seal`, `servedCurrent`); ACT9's left out |
| | | the frontier before the cursor | the one branch's read; with the option it is read after the cursor instead (this line's; ACT9's `account` left out) |
| | | the cursor's removal sequence | the one branch's check, after this line's option-on line (`readErasure(a.s.comp)`, which is ACT9's `frontierFor` with no account); ACT9's `cursorAuthority` left out |
| | | the candidates (two blocks) | the one branch's archive fold (U9) kept on the clear path, inside this line's `record` helper; this line's sealed path; the new refusal of the option with the archive |
| | | `receiveOrdered`'s call | ACT9's `accounts` left out; this line's `sealSource` |
| | | (outside the blocks) | each packet's recheck in `orderedPackets` through `servedCurrent` |
| | `7cccd77d6` | imports from `ledger-parts.ts` | both |
| | `f72c90629` | imports from `derived-seal` | both |
| | | the archive read and the stop rows | both; the refusal moved before the archive read and widened to `TX2_SUBJECT_STOP`, whose clear path ignores the archive too |
| | | the clear candidates | the one branch's archive fold whenever the subject stops are off (so with every option off it is the one branch's), this line's stops otherwise |
| | `d26f0da66` | `noticeFrame`'s event options, and the call | both: the one branch's `archive`, then this line's `stops` |
| | `843d96ecb` | the cursor change in `noticeFrame`'s build | the one branch's Y1 bound check kept, then this line's (the cursor row passed in, so the split check prices its retraction) |
| `actv-lazy/read.ts` | `e46dda740`, `7cccd77d6` | the reader's removal key | ACT9's `removalAccount`, `removal()` and `stamp()` are not on the one branch: ported without the account (section 1), used at the one branch's six frontier reads; `removed` widened to `number \| string` |
| `lab/bench/lib/datomic-erasure.ts` | `7cccd77d6` | `readErasure`'s arguments | the one branch's function, plus this line's optional `stampOnly` (third here; ACT9's `since` left out) |
| `actv-lazy/join/account.ts` | `ea878e58f` | imports | ACT9's left out; this line's `derivedSealOn`, `servedCurrent` |
| | | (outside the block) | the release marker's recheck through `servedCurrent` (ACT9's `markerCurrent` under the option) |
| | `accc8053b` | the account's calendar (three blocks) | the one branch's bounded calendar (the Publish line's Y9: `calendarPuts`, `CalendarWork`) kept; this line's T7 rule written in it: at enrolment the next end of day added and no document date, at a deadline the next end of day inserted after an end of day, at an expiry edit no document date. With the option off, the one branch's code |
| `main.clj`, `storage.clj`, `privacy.clj`, `erase.clj` | the line's gateway commits | hand-ported | section 2.1 |
| `lr1/review1/common.clj` | (new here) | the load fix's symbol list | the one branch's 104 symbols plus this line's 9 |

## 3. The gates, every option off

Head `adb0e550a` against the one branch `53f131393`, one ordinary heavy slot per step (labels `DX-ERA8-<step>`),
before each step a check that no `heavy.mjs` with a `DX-INT` label waited without a slot; run 2026-12-01 00:32:48 to
00:43:27 EST (Mac, diagnostic). The chain is `gates.sh` in the private evidence folder; the commands are those of
section 6 with `H=adb0e550a`, `ONE=53f131393`.

| Gate | Result | Expected (the removal merge's readiness page) |
| --- | --- | --- |
| `idents7.sh` (the 70-key check; 72 keys on `53f131393`) | **72 of 72 equal in each of 11 settings; 0 differ, 0 missing, 0 new keys**; `DX-S3_IDENTS_COMPARE equal` | no key of this line |
| `idents9.sh` (after a served start, 12 settings, with the removal keys) | **81 of 81 common equal in all 12; 0 moved, 0 missing; installed functions equal (lean, legacy); replies equal.** 2 new variables: `derived-seal/boundary-attr` and `setting-attr`, the attribute names `:triplex.scope/subject-boundary` and `:triplex.scope/derived-sealed` held by vars of `derived_seal.clj`, seen because the hook now loads it at start; neither attribute is installed with the option off, and neither is a stored function | 0 moved, 0 missing |
| `paired7.sh` (`ONE`, then `H` as A and B) | **every datom identical and every reply identical**, every option off (the one branch twice, stable); per account with the subject check and with the commit boundary identical with 0 decline datoms; the source-less save identical, 409 `ErasureReplayDeclined` twice on both; 653 datoms unsealed, 698 sealed | identical |
| Key gate, `paired` phase (after a served start) | **native log, replies and key store after a shred pass identical**: with removals 651 datoms unsealed and 696 sealed (keys 0 and 5); without 647 and 697 (keys 0 and 10) | 651/696, 647/697 |
| Load fix, `race` step, control `060ad0fdd` | **exit 0**: the control broken (`lost-once` planted 500 `GatewayError`; `lost-always` the exception escapes and Jetty answers 500 HTML; `loop` 2 wrong of 1,600); this head every case the typed 409 `ProtectionPolicyMismatch`, `loop` 0 wrong of 1,600 | exit 0 |
| Load fix, the other steps vs `53f131393` | **exit 0**: static inventory **199 sites, 113 symbols, the list 113, new [], no longer resolved []**, listeners 9 files and 10 sites; 9 plants each caught; after the hook only `layout-replay/run!` unbound, the hook starts no thread, `derived-seal` among the namespaces it loads; served 0 unbound at the first accept, 64 of 64 answers right in 2 of 2; entry points 7 of 7, 113 tracked, 0 unbound at `run-jetty`; hook2 0, 0, 0 (both arms); throws 4 and 8 JSON answers, leaking []; idents as `idents9.sh`, stored functions equal in every setting | exit 0; the list grows by this line's 9 (104 to 113) |
| `sdk-suite.sh` | **509 passed, 53 skipped, 0 failed; build and `tsc` exit 0** | 509, 53 |
| `sdk-suite.sh` with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` | **509 passed, 53 skipped, 0 failed; build and `tsc` exit 0** | |
| `sdkdiff.sh` (the one branch's SDK and the head's, on the one branch's gateway and the head's, plain and `save-wire`) | **152 requests a run; requests, answers and step outcomes EQUAL in every pairing (20 lines), and what a caller sees EQUAL (6 lines).** Calls per request, head minus one branch: `d/entid` +1 on every routed request (2,651 against 2,775 over 148 requests, 124 routed), nothing else in total. In one of the 12 runs (the one branch's gateway, its own first run) a removal entry was applied 2 times instead of 3, so 8 `privacy` calls show on the head's side of that pairing; every other run, on both gateways, applies it 3 times | 152, all EQUAL |

**Mac checks, no gateway** (the dx-era8 worktree, 2026-12-01 00:28 to 00:31 EST): the join and notify unit tests and
`derived-seal.test.ts`, 20 files, 0 failed (`held.test.ts` with `--experimental-transform-types`: its import
`prep1/deadline-order.ts` has parameter properties; `relay.test.ts` runs now that `packages/sqlite` is built);
`recorded-split.test.ts` 8 of 8; W0 174 of 174; the oracle cases 133 of 136 (`C91`, `C92`, `C128` fail, as on the one
branch) and its unit tests 175 with the same 5 failures as before; `removed-oracle.ts` 24 of 24 agree. The changed
writer modules type-check with no error of their own (`keptOf`, section 5, item 5, as on `8ad6ede88`).

**Not run here.**
- **The 13 live files and the request comparison (`da01`).** They run on a fresh dev stack per side, which is the
  shared dev slot; the coordinator ruled it out for this task. This branch changes nothing in `packages/datomic/src`
  and the gateway answers every request of the differential identically, so the recording should be equal under the
  names-only mask, with `da01` compared with the writers' names exchanged when its order flips (the standing rule).
  The merge agent's run is the check.
- **The rest of the ninth review's standing gate** (r9one on both sources, the removal gate's suites and `plainonly`,
  R2-2 on each writer): not in this task's list; proposed in section 6.
- **The lab writers' option-off path beyond the unit tests** (the held gate, ACT6's gate at 200 forms, the SDK stack):
  the merge agent's standing set.
- **Anything with the option on against a gateway on this branch.**

## 4. What every option off costs

- **One `d/entid` per request** on the gateway: `derived-required?` asks whether the database holds the attribute
  `:triplex.scope/derived-sealed`, so that a gateway without the option refuses (503 `DerivedSealRequired`) a database
  a gateway with it has marked. On a database never marked, that is all; the attribute is installed only with the
  option on.
- **`derived_seal.clj` is loaded at start** by the hook (one namespace more; no thread, no transaction, no stored
  function). Its re-sweep thread starts only with the option on.
- **Nothing in the SDK** (`packages/datomic/src` is the one branch's) and **nothing in the stored functions**
  (section 3).
- The writers' option checks are one environment read each (`derivedSealOn()`, `subjectStopsOn()`).

## 5. Open, unchanged (the fourth review's findings)

These are option-on findings; none is fixed on this branch, as the coordinator ruled (each gets its own fix and review
on the one branch). Quoted from `era5/REVIEW-4.md` section 8 (`0f934157a`):

| # | Severity | Finding | Where | Reproduction, numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- | --- |
| F1 | High | **A subject can be stopped for good.** Every change of a sealed ledger in parts retracts all its old parts in the head's frame, beside the generation, kept-set and stop changes that ride with it; `ledgerPartsMax()` (10) is sized for a different piece. At a large account's counters a subject with 9 or more parts at its first removal (8 at its second) is refused at every later event; at any counters a subject with 9 or more parts when its document expires (its first held notice), or 8 when that comes with a first removal. The Publish that brought it there was accepted; nothing answers it | `ledger-parts.ts` 37-58, 164-199; `recorded.ts` 256-269, 716-731 | `cap.ts` (section 3; the end-to-end runs at test counters agree with it: 7, 8 and 9 parts recorded after a removal, 9 parts at 3 us under the bound) | section 3: the retired-item archive on under the option, `ledgerPartsMax()` priced with the real closing piece and its extras, the cap enforced at the Publish; or deferred retraction under its four conditions |
| F3 | Medium | **A deep database that never declared its boundary seals a subject's records under none of its values.** Without a declaration the gateway applies W0's rule (the subject ID's own entities), which finds nothing of a deep subject; the record is stored under the setting, still opens after the subject's value is removed, and decodes with no key at all. Only a held deep store that writes under the option declares the boundary (`actv-lazy/store.ts` 148-149) | `derived_seal.clj` 361-365 | `attack9.clj` u1 (`r4/cases9-commit`, `cases9b-*`): names 0; stored 200; after the removal `:value`; decoded outside with no key | under the setting, refuse a deep place (`<scope>\|<account>\|<subject>` with an account) on a database without a declared boundary, or refuse a placed seal that finds no protected value of its subject and names none |
| F4 | Medium | **A protected value written before the declaration lies outside every subject.** The declaration checks only later writes; a record computed from such a value is sealed under its subject's own values only and survives the value's removal. A value written after is refused 409 `ProtectedValueOutsideSubject` | `derived_seal.clj` 296-314 (`declare-boundary!`) | `attack9.clj` u3: record names 2 (the subject's), stored 200, the site value removed: the record opens | the declaration refused (409) while any protected value lies on an entity no pattern gives to a subject (one pass over the protected-entity index at declaration) |
| F5 | Medium | **A write's account is the account it claims.** With the boundary declared, a unit must be placed in the write's `derivedAccount`, which the writer states; a write claiming account b stores, in any page, a record of a7's content sealed under b7's values, and after both of a7's values are removed it still opens for b's place (a reader of a's place gets 409 `DerivedRecordMisplaced`). A seal call that names no account is not refused either (the builder's 15.7 item 2) | `derived_seal.clj` 698-713, 965-969; 476-489 | `attack9.clj` u2: `claims-b` stored 200, after the removal `:value`; `claims-a` and `claims-none` refused 409 | bind `derivedAccount` to the document (a held account's documents carry its namespace) and require it on every seal call of a database whose boundary has accounts |
| F6 | Medium | **The re-sweep's pass is bounded in records, not in the values they name.** 64 values a removal: up to 524,288 key checks and 30 s a pass on the Mac (a pass is scheduled every second, one thread for every database); the restored-key bound "two cycles" then stretches in time with the values | `derived_seal.clj` 566-592 | `attack9.clj` r9 (section 2, T5) | take records until a fixed number of values (4,096), carrying the position inside a record |
| F7 | Medium | **`TX2_NOTICE_LEDGER=whole` is accepted under the option** and serves no subject owing 200 forms (all three `LedgerFull`; one at 178) | `ledger-parts.ts` 26-30 | `forms.ts` P (section 5) | refuse it under the option (`ledgerMode`) |
| F8 | Low (test) | **The series' 409 `OperationDuplicate` is, most likely, the gate's own double send.** `fire!` checks and marks a point in two steps from two threads; the gateway answers a second send of a committed operation exactly so, and sends nothing twice on that path | `era4/races.clj` 98-100, 110 | section 4: 4 instrumented runs, 4,000 schedules, 0 duplicates, 0 second requests | make `fire!` atomic; record sends and the operation's receipt on that answer |

F2 (High, merge) is what this branch answers.

**Further open items from the move (option on only):**
1. **The option's in-process and stack drivers that use ACT9's helpers do not run on this branch:** `era4/inproc.sh`,
   `era5/inproc.sh`, `era5/cost.sh` and `era4/races.clj` load `act9/tickets.clj` (`k/after?`, `k/doc-of`,
   `k/recipient-checks!`) and set `TX2_ACCOUNT_TICKETS=1`; `era4/server.sh` sets it too. They need ACT9 on the one
   branch or those helpers moved.
2. **The option with the notice archive is refused** (section 1). The fourth review's smallest fix for F1 turns the
   archive on under the option, so that fix has to teach the sealed path the archive's rows.
3. **The sizing:** the one branch's `ledgerPartsMax()` now prices the fifth Publish review's Y1 (a 64-character epoch,
   the longest subject, safe-integer counters); this line's `ledgerPartValueMax()` still prices its own 26-character
   epoch and the units head's `"form":"units"` is priced by neither. F1 covers it.
4. **The held reader under the option needs the gateway's `removalStamp`,** which the one branch sends only where the
   replay rule runs or the database is guarded per account (the removal line's seventh pass (a)); elsewhere the reader
   refuses with "TX2_DERIVED_SEAL's held reader needs a gateway that sends removalStamp".
5. `recorded.ts` `keptOf` is typed for `W0.WorkItem` and given `RecordWorkItem`: a type error only (the same on
   `8ad6ede88`; it reads `id`, `rule` and `kind`, which both have).

## 6. The proposed standing gate for the merge

Proposed for the merge of this branch (and for each later fix of F1 and F3 to F8 on the one branch): the ninth
review's standing gate (`era3/REVIEW-9.md`, "The standing gate's exact commands") with `H` this head and `ONE` the one
branch's head, plus this line's own Mac checks. `OUT` is a new absolute directory per command; `PRE` is `060ad0fdd`.
`ONE_SDK` is an untracked copy of `ONE`'s `packages/datomic/src` at `packages/datomic/era3-sdk-one/src`, its `SOURCE`
naming `ONE` (this branch changes no SDK file, so the head's SDK is `ONE`'s).

```
export DOCKER_HOST=unix://<the lab VM socket>
x=lab/experiments/EXP-DX1; heavy="node lab/bin/heavy.mjs --label <name>-<step> --"
# 1. stored-function identities: no key new, moved or missing
$heavy bash $x/era3/idents7.sh OUT $ONE $H
$heavy bash $x/era3/idents9.sh OUT $ONE $H origin/exp/DX-LR1R-answer-path-review
# 2. stored log, replies, key store: identical, with and without removals, sealed and unsealed
$heavy bash $x/era3/paired7.sh OUT $ONE $H $H $H
B2_GATE_PHASES=paired $heavy bash $x/b2-keys/gate.sh OUT $ONE
# 3. the load fix: the race control on PRE, every other step on ONE (the symbol list holds this line's 9)
B2_GATE_PHASES=lr1 LR1_STEPS=race $heavy bash $x/b2-keys/gate.sh OUT $PRE
B2_GATE_PHASES=lr1 LR1_STEPS="static inventory served entries hook2 throws idents" $heavy bash $x/b2-keys/gate.sh OUT $ONE
# 4. what a caller sees
$heavy bash $x/era3/sdk-suite.sh
TRIPLEX_DATOMIC_FAST_PATHS=save-wire $heavy bash $x/era3/sdk-suite.sh
ONE_GW_REF=$ONE ERA3_HOLDER=<name> $heavy bash $x/era3/sdkdiff.sh OUT $ONE $H $PWD/packages/datomic/era3-sdk-one/src
# 5. the rest of the ninth review's standing gate (r9one on both sources, the removal gate's suites and plainonly,
#    R2-2 on each writer), and the merge agent's 13 live files with the request comparison (da01's rule)
# 6. this line's gateway-free checks (no slot): the join and notify unit tests, derived-seal.test.ts,
#    recorded-split.test.ts (node --test each; held.test.ts with --experimental-transform-types), W0's vitest,
#    python3 -I lab/oracles/domain/cli.py cases, node era4/removed-oracle.ts OUT.json
```

**Pass marks:** every command exits 0; `idents7.sh` equal in every setting with 0 new keys, 0 differing, 0 missing;
`idents9.sh` and the `idents` step 0 moved, 0 missing, installed functions equal, and no new variable beyond the two
attribute names of section 3; the paired runs identical; `compare.txt` of `sdkdiff.sh` every line EQUAL; the static inventory's list equal to the sites' symbols; the unit
tests 0 failed; the oracle cases 133 of 136 with exactly `C91`, `C92`, `C128` failing (as on the one branch);
`removed-oracle.ts` 24 of 24 agree; W0 174 of 174.

## 7. After the one branch moved

Fetched before the push at 00:44 EST, 2026-12-01: `origin/exp/DX-INT1` was still `53f131393`, so there was nothing to
merge and the gates of section 3 are on the head pushed (`adb0e550a` plus this page). When the one branch moves (the
row-text fix, then the test repairs and the read options), the merge forward is: merge `origin/exp/DX-INT1` into this
branch, then rerun the identities and the paired runs with the same chain,
`ONE=<the new head> STEPS="idents7 idents9 paired7 b2paired" bash gates.sh <new dir>`, against the new head.
