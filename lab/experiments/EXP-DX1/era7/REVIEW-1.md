# Review 1 of the transport check (DX-ERA7R, 2026-12-01)

**Under review:** `origin/exp/DX-ERA7-transport-check` pinned at `46eac5955` (read from the remote at 00:35 EST), from the
one branch `53f131393`. The product change is `f295ef957`: five lines in `main.clj` that make the protected-transport
check (400 `ProtectedWriteRequired`) as soon as the unlocked path's cut is read, before the path is chosen. It is the
fix for my finding V6 (`era3/REVIEW-9.md`). The page under review is `era7/TRANSPORT-CHECK.md`.

**Reviewer branch `exp/DX-ERA7R-transport-check-review`,** from the pin. Tools added this pass, all in `era7/review/`:
- `review.clj`, `review.sh`, `compare.py`: every kind of save the `/transact` route takes, over the plain and the
  protected transport, on every writer, key store and per-account setting, on both sources. Also each refused save's
  traces, and the declaration racing a plain save.
- `sdkdiff-fleet.sh`: the builder's `sdkdiff-wire.sh` with both gateways started as failover option B's fleet
  gateways.

No code under review was changed. The builder's gates are taken as claims; every result below is from my own runs.

**Conditions:**
- Mac only, toy sizes, one heavy slot.
- Each step first checked that no merge agent's heavy step was waiting.
- Every container ran the review's own image `sha256:8e1dd874ef50...` (`tx2-dxera7r-pin:46eac5955`: the lab runtime
  image `21a67288007d...` with the pin's gateway source), each side's source mounted over it.
- Every time on this page is a Mac diagnostic.
- Written 2026-12-01, 00:35 to 01:28 EST. Paused from 01:08 to 01:12 at the coordinator's word, while the merge agent's
  held gate waited for room.

## Verdict

**Fit to merge onto the one branch with every option off: yes.** The fix closes V6 on every product path, refuses
nothing it should not, leaves nothing behind when it refuses, and changes nothing with every option off.

- **V6 closed.**
  - Every path a plain save of a sealed database can take, from the source: on the unlocked path the new check
    refuses it; on the locked path it was already refused; or the database cannot be sealed there.
  - My runs cover both writers, group commit on and off, per account off and on, both key stores, lean and legacy, and
    both clock rules.
  - They cover every kind of save: new subject, unprotected field, replay, the replay flag sent as text, derived write,
    delivery, held handle, retry.
  - On the fleet gateways too.
  - On `53f131393` 32 plain saves of a sealed database were stored; on the head none (40 answers change in all, 850
    cases).
- **Nothing refused that should not be.** Every save over the protected transport, every save to an unsealed or
  unprotected database, every read, fence, derived write and delivery answers as on `53f131393`. The SDK with its key
  never meets the refusal (request differentials EQUAL, `serve!` and fleet). The SDK suite passes, plain and save-wire.
- **The race:** a sealed declaration landing between the check and the commit. The commit function refuses the save
  (409 `CasConflict`), on every writer and key store; 0 of 100 free rounds left a plain save on a sealed database.
- **A refused save leaves nothing.** 140 of 140 left the native log, the key store, the claim and the operation as they
  were, and named no value and no exception text. A protected retry with the same IDs was stored.
- **Every option off, against `53f131393`:** the paired stored log, replies and key store are identical, both in my
  standing gate and on 90 databases over the protected transport. No identity moves: 72 of 72, and 81 of 81 after a
  served start. The load fix's two commands exit 0.
- **Findings, none holding the merge:**
  - **T1, Low:** the page's set of changed answers is narrower than the code's.
  - **T2, Low:** with the replay-rule option on, a refused save can still turn the rule on (predates the fix).
  - **T3, a note:** the HA lab's shared mode writes with no protection at all; it is outside option B.

## 1. Does it close V6 everywhere?

**Yes, on every product path.** A client's values reach a database through one route only, `POST /v1/db/<s2-…>/transact`.
`route-handler-routed` decides that route's path in one `let`, and the new check sits in that `let`. Every other route
stores no value the client sends. Each path, from the source:

| Path | How it is decided (`main.clj`) | Plain save to a sealed database, transport required |
| --- | --- | --- |
| Per-subject writer (`TX2_SUBJECT_SAVE=1`), shared key store, per account off or on | `independent` is the cut: managed write, no source, no `erasureSeq`, `erasureReplay` not `true`, and `(or (not sealed) (envelope/shared?))` | **checked by the fix:** 400, nothing stored (runs: `subject-shared-off`, `-on`) |
| General writer, group commit off or on, per account **on** | the same `independent` (`(or subject/enabled per-account)`) | **checked by the fix** (`general-shared-on`, `group-shared-on`) |
| General writer, group commit off or on, per account off | `independent` nil, so the locked path | already refused under the lock (`general-shared-off`, `group-shared-off`: equal on both sources) |
| Any writer, the file key store (keys on the gateway's disk) | `independent` nil for a sealed database, so the locked path | already refused (`*-file-*`, 4 settings: equal) |
| A replay (`erasureReplay` true), a derived write (`erasureSeq`), a delivery (`erasureSourceDatabase`) | always the locked path | already refused (cases `replay`, `derived`, `delivery`: 400 on both sources) |
| `erasureReplay` sent as anything but JSON `true` (the string `"true"`) | not `(true? …)`, so the unlocked path | **checked by the fix** (case `replay-flag-text`: stored on the one branch, 400 now) |
| A save on a held handle (`snapshot`, then `/transact` with `handle` and `release`) | same `let` | **checked by the fix** (case `held`: stored on the one branch, 400 now) |
| The plain retry of an operation stored over the protected transport | same `let` | **checked by the fix** (409 `OperationDuplicate` on the one branch, 400 now) |
| The command route (`transactCommand`), Publish (settlement, `triples.transact`), imports | the SDK's `/transact`, with the SDK's key sealed | the same rule as any save (the SDK sends them sealed when it holds the key) |
| Lean and legacy scopes | a legacy scope's declaration answers 409 `ProtectedScopeNeedsMigration`, so it is never sealed | not applicable (case `legacy-sealed-asked`) |
| Strict record clocks on and off | decided after the path | checked on both (`lean-sealed-strict`, `lean-sealed`) |
| Failover option B's fleet gateways | `ha-observer` with `HA1_FLEET_HTTP=1` passes every route but `/health` and `/ha1/*` to `main/handler` | **checked by the fix,** over HTTP (`sdkdiff-fleet.sh`, below) |
| Databases named `s-<32 hex>` (the old names) | `route-handler-routed` matches `s2-` only; there is no protection route for them | not applicable: they cannot be sealed |
| Staged rows (`staged` on the read routes) | a `d/with` preview, never stored | already refused on a sealed database (409 `ProtectedPreviewUnavailable`; read) |
| The removal routes (`protection`, `erase`, `restore-erasure`, `removal-*`) | selectors and commands, no value of a subject | not saves |
| `fence`, `settings`, `begin`, `claim`, `command`, `index-declaration`, `index-backfill`, `request-index`, `snapshot`, `release` | an operation ID, a flag, reads, or index data derived from stored data | not saves |
| The HA lab's shared mode (`ha-shared`, its own `/v1/db/<name>/transact`) | writes `storage/tx-data` with no protection binding at all: no cut, no envelope, no transport rule | **open, outside V6:** it is the HA lab's shared mode (`ha1/stack.ts`), not option B (read, not run). If it is ever pointed at a protected database it stores values unprotected whatever the transport (finding T3) |

**By my runs** (`era7/review/review.sh`, 10 settings, both sources, 850 cases):
- **Counts:** 40 answers change, all plain saves to the two sealed lean databases on the 4 unlocked-path settings (10
  each). 32 of the 40 were answered 200 and stored on the one branch; the other 8 are the plain retries (409
  `OperationDuplicate` before). The head answers all 40 with 400 `ProtectedWriteRequired`, and it stores none of the 32.
- **On the coordinator's "32 such saves stored":** the builder's 32 are 32 violation lines: 16 saves (new subject and
  unprotected field, 2 databases, 4 settings), each printed twice, once per rule (the answer, then "stores nothing").
  My 32 are 32 distinct saves, because I probe two more unlocked kinds (held handle, the replay flag as text).
- **The value itself:** on the one branch these plain saves of a protected value were still stored sealed (the gateway
  sealed them with its cut; my scan of every datom found none in clear). The fault was the transport: the value
  crossed the network in clear while the rule said it must not.

## 2. Is anything refused that should not be?

**No.** On the head, the answers that change are exactly the plain saves to a sealed database on the unlocked path of a
gateway that requires the transport. They are refused whatever they were answered before.

**The builder's set is right but narrower than the code.** Section 0 lists a protected field, an unprotected field and
a new subject; my runs add three more:
- a save on a held handle;
- a replay flag sent as anything but JSON `true` (both answered 200 and stored before);
- the plain retry of an operation already stored (409 `OperationDuplicate` before).

The same holds for any refusal the unlocked path would have given later (the data check, the decline check). Each now
answers 400 first, as the locked path already did. The fix's description should say "every plain save on the unlocked
path" (finding T1).

**Nothing else changes, by my runs:**
- **Saves over the protected transport:** every kind, on every database and setting, equal on both sources.
- **Unsealed and unprotected databases:** every kind, plain and protected, equal.
- **Reads and fences:** equal.
- **Derived writes, replays and deliveries:** already 400 under the lock on both sources, equal.
- **The legacy scope:** equal.
- **The file key store:** all four settings equal.
- **Gateways that do not require the transport:** `write-wire/required?` is false, so the check never refuses. Every
  standing gate runs that way: `sdkdiff.sh` against `53f131393` has every line EQUAL (152 requests, plain and save-wire), and
  the head adds no `datomic.api` call to any request.

**The SDK with its key never meets the refusal:**

| Run | Result |
| --- | --- |
| `sdkdiff-wire.sh` (the transport required, PostgreSQL key store, per-subject writer; the SDK with its key) | every requests, answers and step outcomes line EQUAL (20), and what a caller sees EQUAL (6); 52 of each run's requests sealed; no answer anywhere is `ProtectedWriteRequired`; the head adds no call per request |
| The same without the SDK's key (`SDK_KEY=0`) | `NOKEY_CHECK OK`. 10 of 102 steps change per variant, all on the sealed database, all to 400 `ProtectedWriteRequired`: 8 were stored on the one branch and 2 were refused 409 `ErasureReplayDeclined` (S's and F's first saves of a1's protected value). Those 2 are T1's "refused before with another code". Every stability and differential line is EQUAL (20) |
| The same on fleet gateways (`sdkdiff-fleet.sh`), with and without the key | with the key: every line EQUAL (26), no `ProtectedWriteRequired`, 52 sealed requests per run. Without it: `NOKEY_CHECK OK`, the same 10 steps changed. The fleet entry ran: `/health` was answered by `ha-observer`'s wrapper (0 counted `/health` requests on the fleet gateways, 1 in `serve!` mode) |
| SDK suite, plain ; `TRIPLEX_DATOMIC_FAST_PATHS=save-wire` | 509 passed, 53 skipped, 0 failed, `tsc` 0 ; the same (509, 53, 0, `tsc` 0) |

**`da01`:** the readiness page's named order difference belongs to the merge agent's recorded request comparison on a
dev stack, which I may not use (the shared dev slot). That comparison runs without a transport key, so the new check
cannot refuse anything there. The SDK source is identical on both sides (`packages/datomic/src` has no difference
between `53f131393` and the pin), so its requests cannot change either. `da01` stays the one named difference by
construction; I did not rerun the recording.

## 3. A declaration landing between the check and the commit

**The sealed flag cannot change under a save, except from unprotected to sealed:**
- A declared policy is immutable (409 `ProtectionPolicyMismatch`).
- A declaration needs an empty database, checked at the serial point (`erase/declare-code`).

**A save whose path was chosen while the database was unprotected:**
- **Its path:** it carries no cut, takes the plain `:else` path, and no transport check runs.
- **What stops it:** the commit function (`commit.clj`, "an operation prepared before protection was enabled must fail
  at the serial cut") refuses any save of a database whose removal ledger is on unless the save's operations carry the
  removal sequence's compare-and-set.

**Tried on every writer and key store** (`review.clj` RACE, 10 settings per source):

| Order | Result on the head, every setting |
| --- | --- |
| Declaration first: the plain save held inside `storage/commit!` (after its path was chosen) until a sealed declaration has answered | declaration 200, save **409 `CasConflict`**, nothing stored, the value nowhere in clear (10 of 10 settings) |
| Save first: the save committed, then the declaration | save 200, declaration **409 `ProtectedScopeNeedsMigration`**: the database stays unprotected (10 of 10) |
| Together: both started by one latch, 10 rounds per setting | 100 rounds: 75 save first (as above), 24 declaration first (409 `CasConflict`), 1 where the save already saw the database sealed (**400 `ProtectedWriteRequired`**); **0 rounds leave a plain save on a sealed database** |

**The commit-time rule catches it.** The one branch shows the same, with one round (`subject-shared-off`) in which the
save saw the database already sealed and was stored. That round is V6 itself (no transport check on the unlocked path),
not a gap in the commit-time rule; the head answers the same timing 400.

## 4. A refused save leaves nothing

On the head, around each of the 140 refused plain saves of a sealed database (14 per setting), my test checked:

| Check | Result |
| --- | --- |
| The native log (basis t, every datom of history) | unchanged, 140 of 140 |
| The key store: every PostgreSQL key row of the database (a digest of all columns), or the file authority's key files | unchanged, 140 of 140 (no key taken from the pool) |
| The save's command claim, its operation | neither stored, 140 of 140 |
| The same operation sent again over the protected transport, same operation, attempt and command IDs | 200 and stored, 140 of 140: no record of the refused attempt is served or blocks the retry |
| The reply | names no value and carries no exception text, 140 of 140: `{"code":"ProtectedWriteRequired","message":"Use the configured protected save transport"}` |
| The JVM's whole output (each of the 20 runs) | 0 occurrences of any protected value outside the test's own lines |

**What runs before the check** (from the source): the transport is opened, then the cut is read. On a database guarded
per account, `request-cut` and `check-writes!` also run first, the same order as the locked path. With the
replay-rule permission on (`TX2_REMOVAL_REPLAY_RULE=1`), `ensure-replay-rule!` turns the database's replay rule on
before the check. That is the line's own one-way step for any protected save, the same on the locked path, and it
predates this fix (finding T2, option on).

## 5. With every option off, against `53f131393` (my runs)

| Check | Result |
| --- | --- |
| The builder's `era7/transport.sh`, run by me (the paired workload over the protected transport on every writer, key store, layout, clock and per-account setting; then the plain probes) | `ERA7_COMPARE_SUMMARY OK`: 10 settings. Every `ERA7_PAIRED` line (the native log digest, the key store after a shred pass, the reads) and every `ERA7_REPLIES` line is byte-identical on both sources (90 databases). 16 plain saves refused now; one branch 32 violation lines, head 0 |
| `paired7.sh 53f131393 46eac5955` | every datom and reply identical (`a-off`, `b-off`); without the decline datoms identical (subject, commit; 0 decline datoms); the source-less case identical, both 409 `ErasureReplayDeclined` twice |
| The key gate's paired phase (after a served start) | native log, replies and key store after a shred pass identical, with removals and with none; both sides served first, only `layout-replay` unloaded |
| `idents7.sh` | 72 of 72 equal in all 11 settings (the one branch's 70 and the removal fence's 2), 0 new, 0 differ, 0 missing |
| `idents9.sh` (after a served start) | 81 of 81 equal in all 12 settings, 0 moved, 0 missing, 0 new; installed functions equal, lean and legacy; replies equal |
| The load fix's race control at `060ad0fdd` | exit 0: the control breaks (`lost-once` planted, 500 `GatewayError`; `lost-always` reaches Jetty, 500 with the exception's text; `hooked` loads three namespaces during requests; `loop` 2 of 1,600 escaped); the head every case the typed 409, `loop` 0 of 1,600 wrong |
| The load fix's other steps against `53f131393` | exit 0: inventory 186 sites, 104 symbols, the list 104, nothing new; plants 9 of 9 caught; only `layout-replay/run!` unbound after the hook; served 0 unbound at first accept, 64 of 64 twice; entries 7 of 7; hook2 0 loaded twice; throws none leaking (4 and 8 JSON answers); the shared mode 0 unbound at accept; idents 81 of 81 in every setting; `account-claims` loaded first against loaded by the hook equal (5 keys) |
| `sdkdiff.sh` (no transport key) | every requests, answers and step outcomes line EQUAL (152 requests, plain and save-wire, both gateways), what a caller sees EQUAL; `datomic.api` calls per request: no difference |

## 6. Verdict, conditions, the standing gate

**Fit to merge onto the one branch: yes,** on `53f131393` as pinned. Nothing holds it. One condition, wording only:
section 0 of `TRANSPORT-CHECK.md` should state the changed set as T1 says. It is the set my runs measured; the code is
right.

**The standing gate** (from a checkout of the review branch; `H` the merged head, `ONE` the one branch's head before
the merge, `PRE` `060ad0fdd` for the race control only; `OUT` a new absolute directory per command; `IMG` an image by ID
holding the lab runtime, for example the runtime image `21a67288007d...` itself; each tool mounts its own sources over
it; `ONE_SDK` the one branch's `packages/datomic/src` copied to `packages/datomic/era3-sdk-one/src` with a `SOURCE` file
naming `ONE`):

```
export DOCKER_HOST=unix://<the lab VM socket> DX_ERA3_IMAGE_ID=$IMG DX_B2_IMAGE_ID=$IMG
x=lab/experiments/EXP-DX1; heavy="node lab/bin/heavy.mjs --label DX-ERA7R-<step> --"; SDK1=$PWD/packages/datomic/era3-sdk-one/src
# the rule on every kind of save, writer, key store and per-account setting; a refused save's traces; the race
ERA7R_IMAGE_ID=$IMG $heavy bash $x/era7/review/review.sh OUT $ONE $H
# the paired workload over the protected transport, and the builder's probes
$heavy bash $x/era7/transport.sh OUT $ONE $H
# the SDK where the check moved: with its key, without it, and on fleet gateways
$heavy bash $x/era7/sdkdiff-wire.sh OUT $ONE $H $SDK1
SDK_KEY=0 $heavy bash $x/era7/sdkdiff-wire.sh OUT $ONE $H $SDK1
$heavy bash $x/era7/review/sdkdiff-fleet.sh OUT $ONE $H $SDK1
SDK_KEY=0 $heavy bash $x/era7/review/sdkdiff-fleet.sh OUT $ONE $H $SDK1
# what a caller sees with no transport key, the SDK suite, stored log, key store, identities
$heavy bash $x/era3/sdkdiff.sh OUT $ONE $H $SDK1
$heavy bash $x/era3/sdk-suite.sh
TRIPLEX_DATOMIC_FAST_PATHS=save-wire $heavy bash $x/era3/sdk-suite.sh
$heavy bash $x/era3/paired7.sh OUT $ONE $H $H $H
B2_GATE_PHASES=paired $heavy bash $x/b2-keys/gate.sh OUT $ONE
$heavy bash $x/era3/idents7.sh OUT $ONE $H
$heavy bash $x/era3/idents9.sh OUT $ONE $H origin/exp/DX-LR1R-answer-path-review
# the load fix's two commands
B2_GATE_PHASES=lr1 LR1_STEPS=race $heavy bash $x/b2-keys/gate.sh OUT $PRE
B2_GATE_PHASES=lr1 LR1_STEPS="static inventory served entries hook2 throws idents" $heavy bash $x/b2-keys/gate.sh OUT $ONE
```

**Pass mark:** every command exits 0. `review.sh` exits 0 only with `ERA7R_COMPARE OK`, which requires:
- every answer is equal on both sources except plain saves of a sealed database refused 400 `ProtectedWriteRequired` on
  the head;
- every head hygiene line is clean, and no head race round leaves a plain save on a sealed database;
- 0 protected values in any log.

The two `SDK_KEY=0` commands pass on `NOKEY_CHECK OK`. The differentials pass when every "requests", "answers" and
"step outcomes" line of `compare.txt` is EQUAL. The recorded request comparison keeps `da01` as its one named
difference.

**What a merge onto the newer one-branch head must recheck** (the row-text fix is merging now, the journal-text branch
next):
1. **Read `route-handler-routed` again on the merged source.**
   - The check must still sit after `independent` is bound and before the `cond` that picks the path.
   - Any new route, or new branch of that `cond`, that stores a value the client sends must be under the rule.
   - A conflict in `main.clj`'s request `let` is the likely place for both to go wrong.
2. **The whole standing gate above,** with `ONE` the newer one-branch head and `H` the merged head:
   - `review.sh` first: its hygiene lines include the native log and its race the commit function, and the row-text
     and journal-text changes touch what a save writes.
   - If either branch changes the SDK's `/transact` body, the request differentials with the key
     (`sdkdiff-wire.sh`, `sdkdiff-fleet.sh`) carry the change. Their sealed bodies are masked, so the clear request must
     still be the same SDK code's on both sides, or the comparison must be read as a list of the expected changes.
3. **The identities** (`idents7.sh`, `idents9.sh`) against the newer head: this fix moves none, and a merge must not.

## Findings

| ID | Severity | Holds the merge | Finding | Smallest fix |
| --- | --- | --- | --- | --- |
| T1 | Low | no | The page's set of changed answers is narrower than the code's: every plain save to a sealed database on the unlocked path changes, including held-handle saves, a replay flag sent as text, plain retries of a stored operation (409 `OperationDuplicate` before) and saves a later check would have refused with another code | Say "every plain save of a sealed database on the unlocked path, whatever it was answered before" |
| T2 | Low | no (option on; predates) | With `TX2_REMOVAL_REPLAY_RULE=1` a refused plain save still turns the database's replay rule on (`ensure-replay-rule!` runs before the path, on both paths) | Move the rule's turning-on after the transport check, or accept it as the line's one-way step |
| T3 | Note | no (outside option B) | `ha-shared`'s own `/transact` stores rows with no protection binding at all (no cut, no envelope, no transport rule) | Refuse a protected database there before that mode serves one |

## Not tested

- **The recorded request comparison** (`da01`): it needs the shared dev slot.
- **A real deployment's keys:** the transport keys are generated per run, and the PostgreSQL store is a container on a
  tmpfs.
- **Imports** (`IMP2`) and account-scoped saves: not sent as their own kinds. They take the same `let`; the check reads
  no field of theirs.
- **`ha-shared`:** read, not run.

## Tests, evidence, cleanup

**Commands:** section 6's standing gate, every line of it run on the pin against `53f131393`. The chains that ran them
are `chainG.sh` and `chainH.sh` in the evidence folder. Before each step the chain checked that no merge agent's heavy
step was waiting, and from 01:08 also that the merge agent's held gate had been admitted.

**Evidence:** `DX-ERA7R.tar.gz` in the project's private evidence folder: every run's directory and log, and the
chains. The transport key pairs and the PostgreSQL secrets were generated per run and never written.

**Cleanup (the lab VM listed at 01:28 EST):** `docker ps -a`, `docker volume ls` and `docker network ls`, filtered on
`tx2.holder=DX-ERA7R` and on names holding `dxera7r`, list nothing.
- **Kept:** one image of mine, `tx2-dxera7r-pin:46eac5955` (`sha256:8e1dd874ef50...`), for the next review on this
  branch; it is removed by ID when that ends.
- **Left in the review worktree, untracked:** `packages/datomic/era3-sdk-one/` (`53f131393`'s SDK) and the build
  output.
- **Free disk on the Mac:** 24 GiB.
