# DX-ERA7: the protected-transport check on every save path (the ninth review's V6)

Branch `exp/DX-ERA7-transport-check`, from the one branch `origin/exp/DX-INT1` at `53f131393` (removal on request
merged, every option and switch off). One fix, its test and its gates; Mac, toy sizes, every time diagnostic.

| Commit | What |
| --- | --- |
| `e3cd9f4fd` | the test (`era7/transport.clj`, `transport.sh`, `compare.py`), before the fix |
| `f295ef957` | the fix: one check in `main.clj` |
| `df80567b5` | the test keys its probes on the protection a database holds (a legacy scope refuses the declaration) |
| the last commit | `era7/sdkdiff-wire.sh`, `mask_wire.py` and `nokey_check.py` (the request differential where the check moved), this page |

## 0. What changes with every option off (read this first)

**The fault, on the one branch with every option off.** A gateway that requires the protected transport
(`TRIPLEX_GATEWAY_WRITE_PRIVATE_KEY` set) must refuse a sealed database's save sent over the plain transport: 400
`ProtectedWriteRequired`. That check sits only in `main.clj`'s locked path. A save takes the unlocked path when the
per-subject writer is on (`TX2_SUBJECT_SAVE=1`, the production profile's setting) or the database is guarded per
account, and for a sealed database only with the shared key store (the PostgreSQL authority, `TRIPLEX_ERASURE_JDBC`).
There the plain save was answered 200 and stored.

**The answers that change, exactly.** On a gateway that requires the protected transport and keeps its keys in the
shared store, a save sent over the plain transport to a sealed database, on the unlocked path:
- **the per-subject writer** (`TX2_SUBJECT_SAVE=1`), per-account option off or on;
- **any writer** on a database guarded per account (the option on).

Each was answered 200 and stored; each is now refused 400 `ProtectedWriteRequired` and stores nothing. That holds for
a save of a protected field, of an unprotected field and of a new subject alike: the rule is the database's, as on the
locked path.

**Nothing else changes:**
- **A save over the protected transport:** answered and stored as on the one branch (the paired runs, below).
- **A gateway that does not require the transport** (no private key): the new check reads `write-wire/required?`
  first, which is false, so it never refuses. Every standing gate runs this way and is unchanged.
- **An unsealed database, or one without protection:** the rule does not apply (`:sealed` is false).
- **A legacy scope:** it cannot be protected (the declaration answers 409 `ProtectedScopeNeedsMigration`), so the rule
  never applies to it.
- **A sealed database with keys on the gateway's own disk** (the file authority): its saves already took the locked
  path and were already refused; unchanged.
- **Derived writes, replays and deliveries** (`erasureSeq`, `erasureReplay`, `erasureSourceDatabase`): always the
  locked path; unchanged.
- **The SDK:** with `TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY` set it seals every `/transact` (`DatomicClient.ts`), so its saves
  meet the rule and never reach the new refusal (section 4). Without the key against a gateway that requires the
  transport (a configuration mismatch), its plain saves to a sealed database were already refused on the general
  writer's path; now they are refused on the per-subject path too.

**The gates:** section 5. Every one passed.

## 1. The fault (`era3/REVIEW-9.md` section 11, LK1; V6, Medium)

The setup the review gives: a sealed database, a shared key store, a required protected transport, a plain save.
- The one branch, every option off: through the subject writer (the unlocked path), 200 and stored; through the
  general writer, 400 `ProtectedWriteRequired`.
- Per account: both 200 and stored. `main.clj` sends every managed write of a database guarded per account down the
  unlocked branch (`(or subject/enabled per-account)`).
- The review's smallest fix: check the transport before the path.

**Reproduced on `53f131393`** by `era7/transport.sh` (section 3): the one branch's runs print 32 violations, 8 in each
of the four settings where a sealed database's save takes the unlocked path with the shared store; each is a plain save
answered 200 and stored (`ERA7_VIOLATION`, the rule "a plain save of a sealed database is refused 400
ProtectedWriteRequired" and "a refused plain save stores nothing"). The head's runs print none.

## 2. The fix (`f295ef957`)

One check in `main.clj`, in the request's `let`, after the unlocked path's cut is read and before the path is chosen:

```clojure
_ (when (and (:sealed independent) (write-wire/required?) (not protected-wire))
    (privacy/failure! 400 "ProtectedWriteRequired" "Use the configured protected save transport"))
```

- `independent` is the unlocked path's cut, nil when the save takes the locked path; there the check under the lock
  stays as it was (its cut is read under the lock).
- The order of checks matches the locked path's: per account, the per-account checks (`request-cut`,
  `check-writes!`) come first on both paths; then the transport; then the data check and the decline check.
- No new namespace, no new lazily resolved symbol (`write-wire` and `privacy` are `main`'s own requires), so the load
  hook and the review's symbol list are unchanged.

## 3. The test (`era7/transport.clj`, `transport.sh`, `compare.py`)

**One JVM per setting and source**, in-memory Datomic, the protected transport required (a fresh RSA key pair per
run, generated by the runner and never written):
| Setting | Writer | Key store | Per account |
| --- | --- | --- | --- |
| `subject-shared-off`, `-on` | per-subject (`TX2_SUBJECT_SAVE=1`) | PostgreSQL (shared) | off, on |
| `general-shared-off`, `-on` | general (`TX2_SUBJECT_SAVE=0`, `TX2_GROUP_COMMIT=0`) | PostgreSQL | off, on |
| `group-shared-off`, `-on` | general, group commit (`TX2_GROUP_COMMIT=1`) | PostgreSQL | off, on |
| `subject-file-off`, `-on` | per-subject | the file authority (keys on the gateway's disk) | off, on |
| `general-file-off`, `-on` | general | the file authority | off, on |

**In each JVM, nine databases:** lean and legacy layouts, strict record clocks on and off, unsealed and sealed, and
one lean database without protection as a control. On each:
- **PAIRED:** the key gate's paired workload (`b2-keys/paired.clj`: seeds, saves on the per-subject and the general
  writer, two removals, a ticketed derived write, a stale one, a replay, reads), every save sent over the protected
  transport exactly as the SDK's `protectWrite` encodes it. Printed: every reply, the native log's digest (the key
  gate's normalisation), the key store after one shred pass (the file authority's key files, or the PostgreSQL key
  table's row count for the database) and the reads' digest.
- **PROBE,** after the digest: three saves over the plain transport (a new subject's protected value, an existing
  subject's unprotected field, a derived write). On a database that holds sealed protection each must be refused 400
  `ProtectedWriteRequired` and store nothing.

**Result on `53f131393` against `f295ef957`** (`run1`, every setting, 00:14 to 00:19 EST):
| Setting | Paired (9 databases) | Replies | Plain saves refused now | Other differences | Violations: one branch, head |
| --- | --- | --- | --- | --- | --- |
| `subject-shared-off` | equal | equal | 4 | 0 | 8, 0 |
| `subject-shared-on` | equal | equal | 4 | 0 | 8, 0 |
| `general-shared-off` | equal | equal | 0 | 0 | 0, 0 |
| `general-shared-on` | equal | equal | 4 | 0 | 8, 0 |
| `group-shared-off` | equal | equal | 0 | 0 | 0, 0 |
| `group-shared-on` | equal | equal | 4 | 0 | 8, 0 |
| `subject-file-off`, `-on` | equal | equal | 0 | 0 | 0, 0 |
| `general-file-off`, `-on` | equal | equal | 0 | 0 | 0, 0 |

- **The 16 plain saves refused now** are, in each of the four settings, the new subject and the unprotected field on
  the two sealed lean databases (strict clocks on and off). The derived write was already refused on the locked path.
- **Legacy:** every legacy database's declaration answers 409 `ProtectedScopeNeedsMigration` on both sources, so its
  plain saves are an unprotected database's (200, stored) on both. Its paired runs are equal.
- `ERA7_COMPARE_SUMMARY OK: 10 settings, 16 plain saves refused now`.

## 4. The SDK

**How the SDK meets the rule.** With `TRIPLEX_DATOMIC_WRITE_PUBLIC_KEY` set, the SDK seals every `/transact` request
(`DatomicClient.ts`, `protectWrite`); every other route goes plain, and the rule covers only `/transact`. So a
deployment that requires the transport and gives the SDK its key never meets the new refusal.

**Shown where the check moved** (`era7/sdkdiff-wire.sh`: the reviewer's request differential, `era3/sdkdiff.sh`,
copied with the transport required, the PostgreSQL key store and the per-subject writer, so the sealed phase's saves
take the unlocked path; the one branch's gateway `53f131393` against the head's, each with the one branch's SDK source,
the head's and the one branch's again, plain and with the `save-wire` fast path):
- **The SDK with its key:** every requests, answers and step outcomes line EQUAL, on both gateways and both variants,
  and what a caller sees EQUAL. 52 of each run's 152 requests went sealed (every save); no answer anywhere is
  `ProtectedWriteRequired`. The head adds no call per request. The sealed parts of each request are random, so they are
  masked before the comparison (`era7/mask_wire.py`); the clear request is the same SDK code's on both sides.
- **The SDK without its key** (a configuration mismatch, `SDK_KEY=0`): 10 of the workload's 102 steps change, all in
  its sealed phase, each to 400 `ProtectedWriteRequired` on the head (`era7/nokey_check.py`): A's first saves, A's and
  X's renames, U's two saves, S's and F's saves and resaves, X's save of the name. On the one branch 8 of them were
  stored and 2 were refused `ErasureReplayDeclined`. The unsealed phase, the phase whose declaration leaves `sealed`
  out (unsealed by default) and the phase without protection are identical. Each gateway's stability and differential
  lines are EQUAL.

**The SDK's own suite and the reviewer's plain differential** (no transport key, so the check never runs): section 5.

## 5. Gates on the head

On `df80567b5` (its gateway source is `f295ef957`'s), against the one branch `53f131393`, one heavy token per step,
each step after checking that no merge agent's heavy job was waiting (2026-12-01, 00:14 to 00:33 EST). Evidence in the
lab's private evidence folder `DX-ERA7/` (`run1`, `gates-df80567b5`, `sdkwire-*`).

| Gate | Result |
| --- | --- |
| `era7/transport.sh`, 10 settings, both sources | `ERA7_COMPARE_SUMMARY OK`: paired and replies equal on all 90 databases; 16 plain saves refused now, each the stated case; 0 other differences; the head 0 violations, the one branch 32 (the fault) |
| `era7/sdkdiff-wire.sh`, the SDK with its key | every line EQUAL; 52 sealed requests per run; no `ProtectedWriteRequired` |
| `era7/sdkdiff-wire.sh`, `SDK_KEY=0` | `NOKEY_CHECK OK`: 10 of 102 steps changed per variant, all on the sealed database, all `ProtectedWriteRequired` |
| `era3/sdkdiff.sh` against `53f131393` (the reviewer's, no transport key) | every requests, answers and step outcomes line EQUAL (152 requests, plain and `save-wire`), what a caller sees EQUAL |
| `era3/sdk-suite.sh` | build 0; 509 passed, 53 skipped, 0 failed; `tsc` 0 |
| `era3/paired7.sh` | every datom and reply identical (`a-off`, `b-off`), without the decline datoms identical, the source-less case identical |
| The key gate's paired phase (`B2_GATE_PHASES=paired`) | native log, replies and key store after a shred pass identical, with removals and with none |
| `era3/idents7.sh` | 72 of 72 equal in all 11 settings (the one branch's 70 and the removal fence's 2), 0 new |
| `era3/idents9.sh` (after a served start) | 81 of 81 equal in all 12 settings, 0 moved, 0 missing; installed functions equal, lean and legacy |
| The load fix's race control (`LR1_STEPS=race` at `060ad0fdd`) | exit 0: the base breaks (`lost-once` 500, `lost-always` reaches Jetty), the head answers the typed 409 everywhere |
| The load fix's other steps (`static inventory served entries hook2 throws idents` against `53f131393`) | exit 0: inventory 186 sites, 104 symbols, none new; plants OK; only `layout-replay/run!` unbound after the hook; served 0 unbound at first accept, 64 of 64 twice; entries 7 of 7; hook2 0; throws none leaking; idents 81 of 81 |

## 6. The proposed standing gate

From a checkout of the head (`H`), against the one branch's head (`ONE`), the race control at the one branch before the
load fix (`PRE`, `060ad0fdd`); `OUT` a new absolute directory per command; `ONE_SDK` the one branch's
`packages/datomic/src` copied to `packages/datomic/era3-sdk-one/src` with a `SOURCE` file naming `ONE`:

```
export DOCKER_HOST=unix://<the lab VM socket>
x=lab/experiments/EXP-DX1; heavy="node lab/bin/heavy.mjs --label DX-ERA7-<step> --"
# the fix: every path, writer, key store, layout, clock and per-account setting, the one branch against the head
$heavy bash $x/era7/transport.sh OUT $ONE $H
# the SDK where the check moved: sealed saves on the per-subject path over the protected transport, and without the key
$heavy bash $x/era7/sdkdiff-wire.sh OUT $ONE $H $PWD/packages/datomic/era3-sdk-one/src
SDK_KEY=0 $heavy bash $x/era7/sdkdiff-wire.sh OUT $ONE $H $PWD/packages/datomic/era3-sdk-one/src
# the reviewer's standing gate (era3/REVIEW-9.md): what a caller sees, the SDK suite, stored log and key store, identities
$heavy bash $x/era3/sdkdiff.sh OUT $ONE $H $PWD/packages/datomic/era3-sdk-one/src
$heavy bash $x/era3/sdk-suite.sh
$heavy bash $x/era3/paired7.sh OUT $ONE $H $H $H
B2_GATE_PHASES=paired $heavy bash $x/b2-keys/gate.sh OUT $ONE
$heavy bash $x/era3/idents7.sh OUT $ONE $H
$heavy bash $x/era3/idents9.sh OUT $ONE $H origin/exp/DX-LR1R-answer-path-review
# the load fix's two commands
B2_GATE_PHASES=lr1 LR1_STEPS=race $heavy bash $x/b2-keys/gate.sh OUT $PRE
B2_GATE_PHASES=lr1 LR1_STEPS="static inventory served entries hook2 throws idents" $heavy bash $x/b2-keys/gate.sh OUT $ONE
```

**Pass mark:** every command exits 0, except `SDK_KEY=0 sdkdiff-wire.sh`, which is the list of changed answers: its
"what a caller sees" lines may differ only on the sealed database's saves, each the one branch's success against the
head's 400 `ProtectedWriteRequired`. `sdkdiff.sh` and `sdkdiff-wire.sh` (with the key) pass when every "requests",
"answers" and "step outcomes" line of `compare.txt` is EQUAL.

## 7. Not covered

- **A real deployment's key handling:** the transport keys are generated per run; the PostgreSQL store is a
  container on a tmpfs.
- **Failover option B's fleet gateways** (`ha-observer` with `HA1_FLEET_HTTP=1`) pass every route but `/health` and
  `/ha1/*` to `main/handler`, so they run the same check; not run here.
