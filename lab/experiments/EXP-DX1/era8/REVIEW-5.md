# Fifth review of `TX2_DERIVED_SEAL`: the derived copies line re-applied on the one branch (`ed7df9601`)

Reviewer DX-ERA5, 2026-12-01 (started 00:45 EST). Pin `origin/exp/DX-ERA8-derived-copies-on-one-branch` at
`ed7df9601` (code `adb0e550a`), cut from the one branch `origin/exp/DX-INT1` at `53f131393`. The line as reviewed in the
fourth review: `exp/DX-ERA4-derived-copies` at `8ad6ede88` (code `843d96ecb`, `era5/REVIEW-4.md` on
`origin/exp/DX-ERA5-derived-copies-review` at `0f934157a`). This review branch is cut from the pin; no line under
review was changed (this page and one test file of the fourth review, `era5/cap.ts`, copied byte for byte from
`0f934157a`). Mac, toy sizes, every time diagnostic. The builder's page and gates were read, never taken as evidence:
every number below is from a run or a reading of this review. Evidence: the lab evidence folder, `DX-ERA5/r5.tar.gz`
(SHA-256 `40ea5a50bcb84555…`; the `r5/` paths below are inside it, the run tools in `r5/tools`).

## Verdict

**Fit to merge into the one branch with every option off: yes.** With every option off the merged state is the one
branch's, by every check I ran against `53f131393`:

- **What was re-applied is the line I reviewed** at `8ad6ede88`, without DX-ACT9, on the one branch's files: every line
  of the line's own commits is in the pin or replaced by an equivalent I name; nothing of the removal line's, the
  Publish line's or the load fix's is overwritten (section 1).
- **Stored log, replies, reads and key store identical**, with and without removals, unsealed and sealed, both writers;
  per account and with the commit boundary identical too; suites equal (section 2).
- **72 of 72 stored-function keys equal in 11 settings; after a served start 81 of 81 identity variables equal in 12,
  nothing moved or missing, installed functions equal.** The 2 new variables are two attribute names held by
  `derived_seal.clj`; nothing is installed and no stored function added (section 2).
- **The load fix holds**: 13 new lazily resolved sites, 9 new symbols, all in the hook and the list (113), none reached
  with the option off; both commands exit 0 (section 3).
- **The one cost: 0.1 us a routed request** (`derived-required?`, one `d/entid`), on every route of every `s2-`
  database, on gateways without the option; no reply changes. It need not, and cannot usefully, be made conditional on
  the option (section 4).
- **What a caller sees is the same**: the SDK is unchanged; the request differential equal in all 26 lines; the SDK
  suite 509 passed plain and with `save-wire`; the 13 live files 53 of 53 both ways, the recording equal to the one
  branch's under the named masks with `da01` equal by the standing rule; `w0` 174 of 174 and the same with no options
  (section 5).

**Conditions** (section 7): the held gate and ACT6's gate at 200 forms with every option off on the merged head (the
held writers' code changed; I read every line but did not run them), the rest of the ninth review's standing gate, and,
on a newer head, the rechecks of section 7.

**Option on, open, not holding the merge:** F1 (High) and F3 to F8 as in the fourth review, none made worse in kind
(F1's cap is one part lower: 9); two added, A1 (Medium: the option and the Publish line's notice archive exclude each
other, and the archive is on for every account with settings) and A2 (Low, test: the option's in-process gates need
DX-ACT9's helpers, absent here) (section 6).

## 1. Is what was re-applied the line I reviewed? (question 1)

**Yes. The pin is the fourth review's line with DX-ACT9 taken out, on the one branch's files: every line the line's own
commits left in `8ad6ede88` is in the pin or replaced by an equivalent named below, nothing of the one branch's is
overwritten, and ACT9's hunks are gone.**

How I checked it, with no use of the builder's tables:

1. **Which commits are the line's.** `eba14e02d..8ad6ede88` holds 122 commits that are not merges: 74 with a subject
   `DX-ERA4 ...` or `DX-ERA5 ...` (the line and my own review pages), 17 of DX-ACT9 that are not on the one branch,
   and 31 of DX-ACT8 and the release limits work, all already ancestors of `53f131393` (the Publish line's merge). The
   merge base of `8ad6ede88` and `53f131393` is `eba14e02d`.
2. **Files.** The line's 74 commits touch 67 files; the pin changes 68 against `53f131393`. One file of the line's is
   not in the pin: `actv-lazy/join/account-tickets.ts` (ACT9's file; the line's three hunks in it put ACT9's
   `copyCheck`, `settledCurrent` and `markerCurrent` on the frontier under the option, and are ported as
   `derived-seal.ts` `servedCurrent`, below). Two files of the pin are not the line's: the builder's page and
   `lr1/review1/common.clj` (the load fix's symbol list, question 3). `packages/w0/src/release.ts`, which differs
   between `eba14e02d` and `8ad6ede88`, is not the line's change (the release limits commit `410a39151`) and is equal on
   the pin and on `53f131393`.
3. **Each of the 68 files, by four blobs** (`eba14e02d`, `53f131393`, `8ad6ede88`, the pin):

   | Class | Files | Meaning |
   | --- | --- | --- |
   | the one branch left it alone since `eba14e02d`, the pin has `8ad6ede88`'s bytes | 48 | taken whole, nothing of the one branch's in them to lose |
   | the one branch changed it, the pin has `8ad6ede88`'s bytes | 1: `actv-lazy/decision.ts` | `8ad6ede88` already holds the one branch's change (DX-ACT6's release by reference, `prefetchWinner`); the pin against `53f131393` only adds the line's hunks |
   | the one branch left it alone, the pin differs from `8ad6ede88` | 6 | `derived_seal.clj` (its docstring only: loaded at start by the hook), `derived-seal.ts` (`servedCurrent` added), `datomic-erasure.ts`, `bulk.ts`, `receiver.ts` (ACT9's `since`, `accounts` and ticket shape taken out), the builder's page |
   | the one branch changed it, the pin differs from `8ad6ede88` | 13 | the gateway's `main.clj`, `storage.clj`, `privacy.clj`, `erase.clj`; the writers' `account.ts`, `archive.ts`, `ledger-parts.ts`, `recorded.ts`, `read.ts`, `store.ts`, `journal.ts`; `stack/up.sh`; `lr1/review1/common.clj` |

4. **Nothing of the line's dropped.** For the 16 product and writer files that are not taken whole, I took every line
   of `8ad6ede88` that `git blame` gives to one of the line's 74 commits, and looked for it in the pin. Absent: 0 in
   `store.ts`, `journal.ts`, `bulk.ts`, `derived-seal.ts`, `up.sh`, `storage.clj`, `privacy.clj`, `erase.clj`; the
   rest are each one of these:
   - ACT9's names the line wrote around (`account`, `narrowed`, `frontierFor`, `cursorAuthority`, `removalAccount`,
     `fingerprint`, `since`, `accounts`): `recorded.ts` 3 lines (and 1 comment line reworded), `read.ts` 3,
     `archive.ts` 1, `receiver.ts` 1, `datomic-erasure.ts` 1. Each is replaced by the same thing without the account:
     `readErasure(comp)` where ACT9's `frontierFor` stood, the one branch's `recheckErasure(comp, seq)` with the option
     off.
   - The line's T7 calendar rule rewritten into the one branch's bounded calendar (`account.ts`, 3 lines, and its
     import): `calendarPuts` and `CalendarWork` (the Publish line's Y9) instead of one list; the same rule (the next
     end of day at enrolment and after each end of day, no document date), `CalendarWork.insert` ignoring a day already
     held as the line's `new Set` did.
   - Lines the one branch reworded or reindented: `yield` in `archive.ts` (2), `main.clj`'s `subject-hints/install!`
     (indentation) and the derived block's comment (2), `read.ts`'s comments (5) and `stampOnly` (1).
   - `ledger-parts.ts`'s head check `h.parts >= (form === "units" ? 1 : 2)`: the one branch's `h.parts >= 1` (the
     Publish line's Z1) admits the same heads and more.
   - `recorded.ts`'s clear candidate (1): written as the one branch's archive fold, which is the line's line when the
     archive is off (below, A1).
5. **Nothing of the one branch's overwritten.** The pin removes 145 lines of `53f131393` in 22 files; I read every one.
   Each is a line the line replaces with a version that is the same with every option off: a call given a new optional
   argument (`evaluateWorld`, `reconcileWorld`, `indexWorld`, `checkValue`, `bulkClaim`, `readErasure`, `work`), a
   `recheckErasure(comp, seq)` replaced by `servedCurrent(comp, seq)` (which is exactly that call without the option),
   a `ledgerMode` or `frameMode` default that keeps its old value without the option, an assertion widened to admit the
   option's values, a frame builder taking the cursor as a parameter defaulting to the old one, or a closing bracket
   moved (`main.clj`'s open function and hook list). No removed line belongs to the removal line, the Publish line or the
   load fix without such a replacement; the 13 files the one branch changed keep every one of its hunks (for the four
   gateway files: the pin's diff against `53f131393` is 50, 12, 9 and 1 added lines, 2, 4, 0 and 1 removed).
6. **The conflict table's sides** (the builder's section 2): I checked the gateway's three-way results myself
   (`git merge-file` of `53f131393`, `eba14e02d` and `8ad6ede88`, then against the pin). `main.clj`: two conflict
   blocks, the open function (the one branch's install list kept, the line's `install!` added after the cross-index
   fence) and `route-handler` (the one branch renamed it `route-handler-routed`; the line's clauses sit first in its
   `cond`); everything else that differs is ACT9's (`account-tickets`, `touched-fields`, `source-accounts`,
   `source-ticket!`, `source-named`, the lock list's middle branch, the frontier's `touched` fields), all taken out,
   with the one branch's Z6 source check restored byte for byte. `storage.clj`: one block, the one branch's
   `check-row-accounts!`, `validate-write!` on the framed input and `frame-check!` kept, the line's `derived-ops` after
   them. `privacy.clj` and `erase.clj`: no conflict, merge result equal to the pin. The writers' sides I read as diffs
   against `53f131393` (item 5); each side matches the builder's row.

**Evidence:** `r5/q1-filetable.txt` (the four-blob classes), `r5/line-commits.txt`, `r5/q1-dropped/` (the absent lines
per file).

## 2. Every option off, my own paired runs against `53f131393` (question 2)

**Identical.** Every run below started the pin's gateway source and the one branch's in containers of the runtime
image `sha256:21a67288…` (by ID, sources mounted, in-memory Datomic, the file removal authority), each in its own JVM,
every option unset except where the arm names one.

| Run | Result | Tool |
| --- | --- | --- |
| Native log, every reply, the reads, the key store after one shred pass, after a served start, both writers (the per-subject writer and the general writer), with removals | **identical**: unsealed 651 datoms, keys 0; sealed 696 datoms, keys 5; the reads' digest equal (`394f4f90…`) | the key gate, phase `paired` (`b2-keys/gate.sh`, base `53f131393`), `r5/b2paired` |
| The same with every removal left out | **identical**: unsealed 647, keys 0; sealed 697, keys 10; reads `502a3e9b…` equal | the same |
| The gateway's suites, both sides | **equal**: 93 tests, 236,387 assertions, 0 failures, 1 error (`feed-test` `http-route`, the known `ClassCastException`); `sweep-shapes-test` 1 test, 89 assertions, clean, on both | the key gate, phase `suites` |
| Every datom and every reply, the one branch twice and the pin as A and B, every option off | **identical** (653 datoms unsealed, 698 sealed, the same SHA-256 on every arm; the one branch stable across its two runs) | `era3/paired7.sh`, `r5/paired7` |
| Per account with the subject check, and with the commit boundary (removal options on, this line's option off) | **identical** without the decline records, **0 decline datoms** on every arm, replies identical | the same |
| A save that names no frame (`PAIRED_SOURCELESS=1`) | every datom identical, replies identical, the case `409 ErasureReplayDeclined` twice on both | the same |

**The identities.**

| Check | Result | Tool |
| --- | --- | --- |
| Stored-function identities, 11 writer settings (base, server, server-wide, hints, serial-retire, owner-head, several, create, questions, index, accounts) | **72 of 72 equal in every setting; 0 differ, 0 missing, 0 new keys**; `DX-S3_IDENTS_COMPARE equal` | `era3/idents7.sh` (`s3/idents.clj` from `53f131393`), `r5/idents7` |
| After a served start (`serve!` first, the first requests over HTTP, then every `triplex.gateway` variable holding a triplex keyword, a 64-hex string or quoted code, and the functions actually installed per scope), 12 settings (the 11 and import) | **81 of 81 common equal in all 12; 0 moved, 0 missing; installed functions equal, lean and legacy, in all 12; replies equal in all 12**; 24 runs, every one exit 0. **2 new variables**, the same in every setting: `derived-seal/boundary-attr` (`:triplex.scope/subject-boundary`) and `derived-seal/setting-attr` (`:triplex.scope/derived-sealed`) | `era3/idents9.sh` with `lr1/review1` from `origin/exp/DX-LR1R-answer-path-review` (`9627d0a8c`), `r5/idents9` |

**The two new variables install nothing and add no stored function.** They are two private `def`s of
`derived_seal.clj` (lines 242 and 610) holding attribute names; the check sees them now because the hook loads the
namespace at start. The two attributes are transacted only by `derived-seal/install!` (called from `main.clj`'s open
function only when `TX2_DERIVED_SEAL=1`) and `declare-boundary!` (reached only through the `subject-boundary` route,
which answers only under the option); no other gateway file names either attribute (grep). The runs agree: the
installed functions are equal in every setting, `idents7` finds no new key, and the native log above holds no datom the
one branch's does not (an installed attribute would be a datom).

## 3. The load fix (question 3)

**The new lazily resolved sites, listed myself** (`git grep "requiring-resolve '"` over `packages/datomic/gateway/src`
on both commits): `53f131393` has 186 sites and 104 distinct symbols, the pin 199 and 113. The 13 new sites:

| File | Symbol | Sites | Runs with every option off? | Covered by |
| --- | --- | --- | --- | --- |
| `main.clj` | `derived-seal/install!` | 1 (the open function) | no: behind `(= "1" (System/getenv "TX2_DERIVED_SEAL"))` | hook (the namespace) and list |
| `main.clj` | `derived-seal/start-resweep!` | 2 (`serve!`, `derived-seal!`) | no: `serve!`'s is behind `derived-seal-on`, `derived-seal!` is reached only by a route behind it | hook and list |
| `main.clj` | `derived-seal/handle!` | 1 (`derived-seal!`) | no | hook and list |
| `main.clj` | `derived-seal/require!`, `declare-boundary!` | 1 each (their routes) | no: each route clause is `(if derived-seal-on ... false)` | hook and list |
| `main.clj` | `derived-seal/preview-ok?`, `removal-tx-id`, `check-rows!` | 1 each (the three wrappers) | no: the wrappers are installed into `privacy` by `alter-var-root` only under the option; without it the three `privacy` vars stay `nil` and every caller tests them first | hook and list |
| `derived_seal.clj` | `stats/bump!` (new symbol), `failures/note!`, `main/connection`, `main/db-uri` (already listed) | 1 each | no: inside the re-sweep thread and `note!`, which start only under the option | `stats` is required by `main` (loaded before the first request); the other three were already in the list |

So every new site is in the hook (`derived-seal` is the last entry of `answer-path-namespaces`, after
`removal-commit`; `stats` and `main` are loaded by `main` itself) and in the symbol list (`lr1/review1/common.clj`, 104
plus the 9 new symbols = 113); and with every option off none of them runs at all, so none can race.

**The two commands, my runs:**

| Step | Result |
| --- | --- |
| `race`, control `060ad0fdd` (`B2_GATE_PHASES=lr1 LR1_STEPS=race`) | **exit 0.** The control broken as it must be: `lost-always` escapes (`Attempting to call unbound fn: #'triplex.gateway.reply/message`, Jetty's HTML page), `lost-once` the planted 500 `GatewayError`, `hooked` loads `failures`, `outcome`, `reply` during requests (its `loop` had 0 of 1,600 wrong this run; the step does not require a count). The pin: `loop` 1,600 of 1,600 the typed 409 `ProtectionPolicyMismatch`, `lost-always` and `lost-once` the typed 409 with nothing planted, nothing loaded during requests |
| `static inventory served entries hook2 throws idents` against `53f131393` | **exit 0.** Static: **199 sites, 113 symbols, the review's list 113, new [], no longer resolved []**, listeners 9 files and 10 sites; plants 9 of 9 caught. Inventory: after the hook only `layout-replay/run!` unbound (as on the one branch), the hook starts no thread, `derived-seal` among the namespaces it loads. Served: 0 unbound at the first accept, 64 of 64 answers right, in 2 of 2 JVMs. Entries 7 of 7, 113 tracked, 0 unbound at `run-jetty`. `hook2` 0 double loads, 0 lost, in both arms. Throws: 4 and 8 JSON answers, `:leaking []`; the shared gateway 16 of 16 typed. Idents: 81 equal, 0 differ, 0 missing, the 2 new variables, stored functions equal in every setting, `LR1R_COMPARE OK`; account-claims first against the hook's order equal (5 keys) |

Evidence: `r5/lr1race`, `r5/lr1rest`.

## 4. What every option off costs: one `d/entid` a routed request (question 4)

**Where.** `main.clj` `route-handler-routed`, the first clause of its `cond`:
`(if derived-seal-on false (derived-required? db))`. It runs on a gateway *without* the option (with it, the clause is
`false` and costs nothing), on every request whose path matches `/v[12]/db/(s2-…)/(.+)` and that the question reader's
guard lets through (with every option off the guard answers nil for every request): every save, read, query, journal,
frontier, removal, protection and import route of every database, GET or POST. Not on `/health`, not on a path that
names no `s2-` database. It runs after the connection and `d/db` the routed handler already took, and before any
route's own work. `derived-required?` is `(d/entid db :triplex.scope/derived-sealed)`; only when that attribute exists
does it read two `d/datoms` (the scope entity's value), inside a `try` that answers `false` on any exception.

**Does it change a reply?** Only on a database that holds `:triplex.scope/derived-sealed` with the value true, which only
`derived-seal/install!` writes, and only under the option. With every option off no such datom can exist (the paired
native logs of section 2 hold none), so the clause is `false` on every request and no reply changes: the paired runs'
replies, the 152 requests of the SDK differential and the 26,687 recorded requests of the live files (section 5; under
the named masks, `da01` by its rule, every status equal) are all equal. (On a database a gateway *with* the option has marked, the clause is the point: a gateway without the option
answers 503 `DerivedSealRequired` instead of writing derived documents in clear.)

**What it costs, measured on the toy** (`r5/cost`, `tools/cost.clj`: one JVM per side, an in-memory lean database with
4 subjects saved, unprotected and then sealed; the pin's routed handler as built and with `derived-required?` redefined
to answer `false` at once, in alternating blocks of 2,000, 20,000 requests each; Mac, diagnostic):

| | Unprotected | Sealed |
| --- | --- | --- |
| `d/entid` of the absent attribute, alone | 18 ns | 23 ns |
| `derived-required?`, the whole function | **109 ns** | **86 ns** |
| GET `erasure-frontier` through the routed handler, median: as built / check removed | 6,292 / 6,334 ns | 11,291 / 11,292 ns |
| POST `v1/read` of one subject, median: as built / check removed | 45,167 / 47,834 ns | 92,209 / 96,834 ns |
| The same two routes on `53f131393`'s gateway, median (another JVM) | 8,375 and 54,125 ns | 12,208 and 105,084 ns |
| Replies of the workload, both sides | equal | equal |

About 0.1 us a request: under 2 % of the cheapest routed request on the toy (the frontier, about 6 us) and under 0.3 %
of a one-subject read; the A/B inside one JVM cannot tell the two arms apart (the medians move by more than that from
block to block in both directions).

**Ruling: it does not have to be made conditional on the option before the merge, and it cannot be.** It exists for the
gateways that run *without* the option, so that a database a gateway with it has marked is refused instead of written in
clear; made conditional on the option it would never run where it is needed. If the cost ever matters it can be made
cheaper without changing what it does (remember per connection, from the basis `t` at which the attribute was seen
absent, and look again only when a transaction has installed an attribute since), but at 0.1 us there is nothing to
win now. This is the same kind of cost the removal merge accepted (its V8: one `d/entid` of an absent attribute on the
frontier of every database).

## 5. The SDK and the `w0` package (question 5)

**The SDK is not changed:** `git diff 53f131393 ed7df9601 -- packages/datomic/src` is empty, so the client's requests
can only differ through the gateway's answers. **`w0` is changed (W0-1.2, opt-in) and is the same without options.**
No package's `package.json` depends on `w0` but its own; its users are the lab's writers and the domain oracle.

| Check | Result | Evidence |
| --- | --- | --- |
| Request differential, every option off (`era3/sdkdiff.sh`: the one branch's gateway and the pin's in one step, against each the one branch's SDK, the pin's and the one branch's again, plain and `save-wire`) | **152 requests a run; requests, answers and step outcomes EQUAL in all 20 pairings, and what a caller sees EQUAL in all 6** (0 lines differ). Calls per request, pin minus one branch, in every one of the 4 runs on each gateway: **`d/entid` +1 on each of the 124 routed requests (2,651 against 2,775) and nothing else**: basis 6, operation reads 8, frontier 4, fence 4, read 28, transact 48, begin 4, erase 4, protection 6, reach 12 | `r5/sdkdiff` (image `21a67288…` on both) |
| SDK suite, plain (`era3/sdk-suite.sh`: build, suite, type check) | **509 passed, 53 skipped, 0 failed; build and `tsc` exit 0** | `r5/sdk-plain.out` |
| SDK suite, `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` | **509 passed, 53 skipped, 0 failed; build and `tsc` exit 0** | `r5/sdk-wire.out` |
| The 13 live files, plain, every request recorded (`rec-proxy.mjs`), a fresh dev stack of the pin's own engine image (`engine.mjs build`, `sha256:3ee7b451b694…`, tag `tx2-dxthin-jre21:ae40f2fc6610a454`, started by its receipt, removed after; holder `DX-ERA5` on the slot) | **53 of 53**, 13 files | `r5/live/plain-t0` (01:20 to 01:25 EST) |
| The same, `save-wire` | **53 of 53** | `r5/live/wire-t0` (01:25 to 01:29 EST) |
| The plain recording against the one branch's (the merge agent's recording of `1bf5ce657`, whose packages equal `53f131393`'s: `DX-INT10/gates/d-e2e-plain-t2`), test by test, under the review's masks (`compare-masked.py`) | **26,687 requests on each side, 23 tests in both, none on one side only; every status equal**: 14 tests equal with run-to-run names masked (`m0`; among them `dxb4`, 5,374 requests, and `dxb10-order`, 10,001), 3 with numbers masked (`m1`: positions, remaining timeouts), 5 with packed IDs masked (`m3`); the 23rd is `da01`. The same profile as the removal merge's comparison (14, 3, 5 and `da01`) | `r5/live/compare-masked.txt` |
| `da01` by the standing rule | 57 requests each side, statuses 55 x 200 and 2 x 409 each; the one branch's recording sent `a` first and stored it (`b` refused first), the pin's the reverse; **as recorded not equal, with the pin's writers `a` and `b` exchanged equal under the names-only mask** | `r5/live/da01-swap.txt` |
| `w0`'s own tests (vitest in `packages/w0`) | **174 of 174** (2 files) | `r5/w0.out` |
| The domain oracle's cases (`python3 -I lab/oracles/domain/cli.py cases`), pin and `53f131393` | **133 of 136 on both, the same three failing** (`C91`, `C92`, `C128`) | `r5/oracle-cases.out`, `oracle-cases-one.out` |

**Why `w0` is the same without options, read from the diff:** `evaluateWorld` and `reconcileWorld` take an optional
fourth argument; absent, `checkOptions` answers null, `indexWorld` gets no removable list (`removed` is null, so
`checkValue` gets `false` and still refuses an `erased` marker on a non-PII attribute), and `evaluateIndexed` gets no
kept list. DOCEXP's new branch runs only when `docType`, `expiresOn` or `reverified` holds an `erased` marker, which
`checkValue` refuses on those three attributes (none is PII) unless the request names them removable: without options
the branch cannot be reached. `ops.ts`'s `obj` now names the keys an object may hold instead of comparing a count: for
every call without optional keys it accepts exactly the same objects (both read the same `Map`: all the named keys and
no other). One thing does widen: `evaluate` and `reconcile` requests carrying `removable` or `kept` were a shape error
and are now read as W0-1.2's options; that is the opt-in itself.

**The writers' gateway-free checks** (no slot): the join and notify unit tests and `derived-seal.test.ts`, 20 files,
**62 of 62 pass** (`relay.test.ts` needs `packages/sql` and `packages/sqlite` built; the first run, before I built
them, failed at its import, `r5/units.out`; built, 1 of 1, `r5/relay2.out`; the other 61 in the first run);
`removed-oracle.ts` **24 of 24 agree** (`r5/removed-oracle.json`).

**Not run by me:** the held gate and ACT6's gate at 200 forms with every option off (they need a stack and the pool
room the merge agent's gates were waiting for). The pin changes the held writers' code (`archive.ts`, `recorded.ts`,
`account.ts`, `read.ts`, `store.ts`, `journal.ts`, `receiver.ts`, `bulk.ts`, `decision.ts`, `material.ts`, `frames.ts`,
`deep.ts`, `ledger-parts.ts`); I read every changed line against `53f131393` (section 1, item 5) and each is behind
`derivedSealOn()` or `subjectStopsOn()` (both read the environment; unset, false), a default that keeps the old value,
or an optional argument absent on the old path. Those two gates are the only end-to-end check of that reading, so they
are a condition of the merge (section 7).

## 6. The option-on findings: none made worse in kind, two added

These stay open and do not hold the merge (the owner's rule of 2026-11-30). For each, whether the re-application
changed it:

| # | Finding (fourth review) | On the pin |
| --- | --- | --- |
| F1 | High: a subject stopped for good at 8 to 10 sealed parts | **Same mechanism, same thresholds; the cap one lower.** `era5/cap.ts` (the fourth review's, byte for byte) on the pin's writer code gives the same estimate for every closing piece as on `8ad6ede88`: 9 parts with a first generation 7,997 us (test counters, fits) and 8,002 us (a large account, does not fit); 8 parts with a later generation 7,997 and 8,002; 9 parts with a first kept set 8,010 and 8,015; 8 with both 8,043 and 8,049. What moved: `ledgerPartsMax()` is **9** on the pin (10 on `8ad6ede88`), because the one branch's version now prices the largest cursor its Y1 check admits (a 64-character epoch, the longest subject, safe-integer counters). So a sealed ledger is now stopped (`LedgerFull`, named) at its 10th unit instead of its 11th, and the most a subject can owe under the option is one part smaller; the window in which a subject already written cannot change again is the same |
| F3, F4, F5, F6 | Medium: the declared boundary, values written before it, the claimed account, the re-sweep's work per pass | **Unchanged**: `derived_seal.clj` differs from `8ad6ede88`'s in its docstring only |
| F7 | Medium: `TX2_NOTICE_LEDGER=whole` accepted under the option | **Unchanged** (`ledgerMode` is `8ad6ede88`'s) |
| F8 | Low (test): the series' 409 most likely the harness's own double send | Unchanged in code; it **cannot run on this branch** (A2) |

**Added by the re-application (option on only):**

| # | Severity | Finding | Where | Smallest fix I would accept |
| --- | --- | --- | --- | --- |
| A1 | Medium | **The option and the Publish line's notice archive exclude each other, and the archive is on for every account with settings.** The recorder asserts `!archive \|\| !(derivedSealOn() \|\| subjectStopsOn())` before it reads the archive. `account-settings.ts` writes `ledger: "parts", archive: true` at every settings transition (`merge`), so any account where `TX2_ACCOUNT_KEYS`, `TX2_SETTLE_FRAME_GUARDS` or `TX2_LEDGER_CAP_AT_PUBLISH` was ever turned on has the archive. With `TX2_DERIVED_SEAL=1` (or `TX2_SUBJECT_STOP=1`) such an account's recorder throws an untyped assertion at every event: its recorded notices stop. It fails closed (nothing is written, no copy in clear), and it is the builder's own open item 2; it is also what blocks F1's accepted fix (the archive on under the option) | `recorded.ts` (the assertion before `readRetired`); `account-settings.ts` `merge` | teach the sealed path and the subject stops the archive's rows (retired items folded into sealed units, as `foldInput` does in clear); until then, refuse the combination where it is chosen (at start, or at the settings transition) with a typed reason, not mid-recording |
| A2 | Low (test) | **The option's in-process gates cannot run on the one branch.** `era4/inproc.sh` and `races.clj` (gate (e), 20,000 schedules), `era4/server.sh`, `era5/inproc.sh` (the reviews' attack suites run through it) and `era5/cost.sh` load DX-ACT9's `act9/tickets.clj` and set `TX2_ACCOUNT_TICKETS=1` (`server.sh` sets the option); neither the file nor the option is on this branch. Every fix of F1 and F3 to F8 needs them to be reviewed | those five files | move the helpers they use (`after?`, `doc-of`, `recipient-checks!` and their callees) into a file of `era4/`, without the ticket option, and rerun gate (e) on the one branch once before the first fix |

The builder's other items (its section 5, items 3 to 5: the part value still priced with a 26-character epoch, the held
reader needing `removalStamp` where the one branch does not send it, `keptOf`'s type) are as on `8ad6ede88`: I checked
that the frontier sends `removalStamp` under exactly the same condition on both (`per-account` or the replay rule).

## 7. Verdict, conditions, the standing gate, and the merge onto a newer head

**Fit to merge with every option off: yes**, on these conditions:

1. **The held gate and ACT6's gate at 200 forms, every option and permission off, on the merged head**, with the one
   branch's counts (the removal merge's: 49 Publishes, 6,764 notices in order, 0 inside a save block, 0 duplicates;
   ACT6: 72 subjects, 4 stops, notices 14,400 / 7,200 / 21,672, 0 twice). They are the only end-to-end check of the held
   writers' changed code with the options off (section 5).
2. **The rest of the ninth review's standing gate on the merged head** (`r9one` on both authorities, the removal gate's
   suites and `plainonly`, R2-2 on each writer): this line changes `erase.clj`'s removal entry and `storage.clj`'s
   transaction data, which those reach.
3. **Every recheck below, if the merge lands on a newer head than `53f131393`.**

The option stays off until F1, F3 to F7, A1 and A2 are dealt with, each with its own fix and review on the one branch.

**The standing gate** (for this merge and every later fix on this line; `ONE` the one branch's head, `H` the merged
head, `PRE` = `060ad0fdd`; one ordinary heavy token per command; pass only on exactly the listed failures):

| Command | Passes when |
| --- | --- |
| `era3/idents7.sh OUT ONE H` | equal in every setting; 0 new keys, 0 differ, 0 missing |
| `era3/idents9.sh OUT ONE H origin/exp/DX-LR1R-answer-path-review` | 0 moved, 0 missing, installed functions and replies equal in all 12 settings; new variables exactly `derived-seal/boundary-attr` and `setting-attr` |
| `era3/paired7.sh OUT ONE H H H` and `B2_GATE_PHASES="paired suites" b2-keys/gate.sh OUT ONE` | every datom, reply, read digest and key store identical; suites equal, with exactly the one `http-route` error on both |
| `B2_GATE_PHASES=lr1 LR1_STEPS=race b2-keys/gate.sh OUT PRE`; the same with `LR1_STEPS="static inventory served entries hook2 throws idents"` and `ONE` | both exit 0; the static list equal to the sites' symbols (`ONE`'s plus this line's 9) |
| `era3/sdk-suite.sh`, plain and with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` | build, suite and `tsc` exit 0; the counts `ONE`'s |
| `era3/sdkdiff.sh OUT ONE H <ONE's SDK copy>` | every line EQUAL; calls per request differ by `d/entid` +1 on each routed request and nothing else |
| The 13 live files, plain recorded and `save-wire`, on an engine image built from `H` | all pass; the recording equal to `ONE`'s test by test under the named masks, every status equal, `da01` by the standing rule (equal with `a` and `b` exchanged when the order flips) |
| The held gate and ACT6's gate at 200 forms, every option off | the one branch's counts (condition 1) |
| The ninth review's remaining commands | as on the one branch (condition 2) |
| Gateway-free: join and notify unit tests and `derived-seal.test.ts` (with `packages/sql` and `packages/sqlite` built), W0's vitest, the oracle's cases, `era4/removed-oracle.ts` | 0 failed; W0 174 of 174; oracle 133 of 136 with exactly `C91`, `C92`, `C128`; 24 of 24 agree |

**If the one branch has moved (the row-text fix, then the journal-text branch, then the test repairs), a merge onto the
newer head must recheck:**

1. **`storage.clj`'s `ns`: nothing of this line's goes there.** The pin adds no `require` to `storage.clj` or to
   `main.clj`'s `ns`; `derived-seal` is loaded only by the hook, as the last entry of `answer-path-namespaces`. The
   row-text fix (`exp/DX-RT1-row-text-equals-row`) and the journal-text branch (`exp/DX-RT2-journal-text-protected`)
   each add one `require` at the end of `storage.clj`'s list, after `removal-scope` (`row-text`, then `journal-rule`,
   each requiring only namespaces storage has loaded). Keep the newer head's `ns` form byte for byte. `derived_seal.clj`
   requires `storage`, so both load before it whatever their order, and no stored function's text can move because of
   this line. If anyone later wants `derived-seal` required instead of hooked, it can only go into `main.clj`'s `ns`,
   last (`storage` cannot require it: it requires `storage`).
2. **`answer-path-namespaces` keeps `derived-seal` last**, after any entry the newer head adds, and
   `lr1/review1/common.clj` holds the newer head's list plus this line's 9 symbols (113 if neither branch adds a lazily
   resolved site; both load by `require`).
3. **`storage.clj`'s `tx-data`:** the journal-text branch binds `{input :input rows :rows}` from `journal-rule/check!`
   right after `timed-input-rows`, before every check; this line's `derived-ops` comes after `frame-check!`. The hunks
   are a few lines apart; whether git merges them or not, `derived-ops` must stay after the journal rule's binding (so
   that, under the option, the setting's check reads the rows as they will be stored) and before `envelope/protect`.
   The row-text fix changes `decode-rows` and the row frame, not `tx-data`'s `let`.
4. **The identities and the paired runs against the new head** (`idents7`, `idents9`, `paired7`, the key gate's
   `paired` and `suites`, the `lr1` steps), then the SDK suite (its count is the new head's after the test repairs),
   `sdkdiff`, and the live files with `da01`'s rule: the standing gate above with `ONE` the new head.
5. **Option on, after the merge, not before it:** the journal rule and the row-text rule are new refusals on every save;
   the line's derived writes under the option (sealed units, ledger parts in units, the receiver's sealed state) have
   never met them. Not a merge condition (the option is off); the first F-fix's review must run the option's writers
   against them (which needs A2 first).

## 8. Run notes

- All heavy steps ran one at a time through `lab/bin/heavy.mjs` (labels `DX-ERA5-r5-*`), each after a check that no
  `heavy.mjs --label DX-INT*` was waiting without a slot. From 01:08 to 01:10 EST no container of mine started while the
  merge's held gate (`e-g4off`) was refused pool room; the live files waited for the dev slot to be free (the merge agent
  had finished its own live files at 00:58) and took it for 01:20 to 01:29.
- Containers: the gate scripts' own (holder labels `DX-ERA3`, `DX-ERA5`, `--rm`), my `tx2-dxera5r5-cost-*`, and the dev
  slot's `tx2-datomic-dev` under holder `DX-ERA5`, brought down after each run. At most two of mine at a time (the
  differential's two gateways, 2 GiB each), never more than 4 GiB.
- The pin's engine image (`sha256:3ee7b451b694…`) was built for the live files and removed by its receipt at 01:29 EST
  (`"removed": true`).
- The key gate's `paired suites` run (`r5/b2paired`) was started by my first lane script, which I stopped to put the
  image and the live files first; the step itself ran to its end, but its exit code was not recorded. Its result lines
  (`B2_PAIRED_COMPARE ... identical` twice, the suites' tallies) are what section 2 reports.
- Times are the Mac's, from `date`; all diagnostic.
