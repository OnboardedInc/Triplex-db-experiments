# Recorded notices after a removal on request (DX-ACT11), part (a)

Branch `exp/DX-ACT11-notices-after-removal`. Its base is `7b593a01c`: `exp/DX-ACT12-sdk-removal-tx-id` at `690cdda1b`
(the SDK reads a removal's transaction) merged with the one branch `origin/exp/DX-INT1` at `756bea034` (the test
repairs), so this commit contains `756bea034`. Every option and switch off. The fault: section 9 of the sixth review
(`lab/experiments/EXP-DX1/era9/REVIEW-6.md` on `exp/DX-ERA5-derived-copies-review-6` at `64d656ad4`), filed High.
This commit is part (a); part (b), the way on, is the next commit and rewrites this page. Every time on this page is
from `date` on the Mac; Mac times are diagnostic only.

## 0. What part (a) does, and what it does not close

**Part (a), the per-account removal rule.** Under `TX2_REMOVAL_PER_ACCOUNT=1`, a removal in one account no longer stops
another account's recorded notices, deliveries or settlement: the four checks read the frontier for the account and
compare in the narrow form (section 2).

**What it does not close:**
1. **Under the database-wide rule (every option off), one removal still stops every account's writers for good.** Part
   (b) is the way on.
2. **Under the per-account rule, the account the removal touched** (and every account, for a removal outside every
   account) still stops for good. Part (b) is the way on.
3. **Earlier packets and ledgers stay stored** and can hold a removed value in clear; part (a) writes nothing new for
   an account the removal touched.

## 1. The starting point

- **A database with plain protection runs the line until the first removal on request.** One removal of any value in
  any account moves the database's removal sequence. From then on every account's writers refuse with
  `ErasureFrontierChanged`, for good:
  - reading its recorded packets (`recorded.ts` 410), and so delivering them;
  - a recipient taking a packet (`receiver.ts` 20-23);
  - settling a release published before the removal (`account.ts` 946, the release record; `archive.ts` 306);
  - recording notices (`recorded.ts` 198-199).
- It fails closed and loses nothing. Under `TX2_REMOVAL_PER_ACCOUNT=1` it is the same: the checks compare with the
  database's whole sequence.

## 2. Part (a): the per-account rule

- **The account.** A held account's subjects live under `acct/<account>/`, the gateway's bucket for them
  (`removal_scope.clj` `bucket`). `removalAccount(s)` names it; a store that is not a held account has none.
- **The four checks** read the frontier for that account and compare with `stampCurrent`, the narrow form
  `recheckErasure` already used for an account: a stamp is current while no removal published after it touched the
  account or an entity outside every account (`sequence <= seq`, `accountSeq <= sequence`, `unscopedSeq <= sequence`).
  - the notice cursor (`recorded.ts` `turn`);
  - each recorded packet (`orderedPackets`);
  - the receiver (`receiver.ts`; `deliver` reads the frontier for the account);
  - the release's stamp: the release record (`account.ts` `marker`) and every settlement check (`archive.ts`).
- **The frames' tickets.** On a database guarded per account, a held account's settlement and notice frames name the
  account (`ticketOf`, carried by `bulkClaim`), so the gateway refuses such a frame only for a removal that reaches the
  account or the unscoped entities.
- **Unchanged.**
  - Database-wide rule, or a store that is not a held account: the same comparison as before. The one request that
    changes: a held account's frontier read carries `?account=<account>`; on a database-wide database the answer has
    the same fields.
  - The account's own removals still make its stamps stale.
  - A Publish (its ticket is the database-wide one) and a cross-database delivery's commit.

## 3. Results

`act11/notices.ts` (part (a)'s own driver at this commit) through `act11/run.sh`, both rules, in the same heavy step as
part (b)'s runs, which ended at 09:15:06 EST (evidence `agents/DX-ACT8/act11/runs-f/`, outside the repository:
`status`, `<run>.txt`, `heads`). The base `7b593a01c` runs part (b)'s driver, which reproduces the fault the same way.
**Pass mark: the exit status**: 0 exactly when `ACT11_FAULT ABSENT` and `ACT11_ISOLATION` not `FAIL` are printed.

| Run | Exit | `ACT11_FAULT` | `ACT11_ISOLATION` | `ACT11_WAYON` | `ACT11_R3` |
| --- | --- | --- | --- | --- | --- |
| base `7b593a01c`, wide | 1 | REPRODUCED | N/A | FAIL w0 A B | refused w0 A B |
| base, account | 1 | REPRODUCED | FAIL | FAIL w0 A B | refused w0 A B |
| part (a), wide | 1: the fault remains under this rule; part (b) is the way on | REPRODUCED | N/A | FAIL w0 A B | refused w0 A B |
| part (a), account | **0** | ABSENT | PASS | FAIL w0 A; B pass | refused w0 A; B ok |

- **Under the per-account rule, B (untouched by both removals) goes on.** It reads its packets, delivers, records R2,
  settles R2 to `stored` (9 values), publishes, settles and records R3, and a second delivery takes nothing. Its
  notices equal the fold: 45 deliveries of 45, ledgers equal, no removed value (`runs-f/a-account.txt`).
- **A (touched by its own removal) and the W0 account (its own database) stay stopped,** as before: part (b) is the
  way on.
- **Nothing removed is written after the removal:** the dump finds A's note only in datoms written before it (`before
  1`, `after 0`).
- The run before the merge (`runs-b5`, at `4a43bc510` on ACT12's `400d7c905`) gave the same verdicts.

## 4. Gates

Every option and switch off unless the gate sets its own (as the one branch runs it). Rerun every gate that reads a
file this commit changes; cite the earlier run of every gate whose inputs are unchanged, with the inputs shown
unchanged (the coordinator's ruling). Evidence paths are under `agents/DX-ACT8/act11/` (outside the repository) unless
named. Whether a TypeScript-driven gate reads a changed file is decided by its imports: `closure.py` (evidence folder)
follows every static, dynamic, `require` and `new URL(…, import.meta.url)` import from the gate's entry files, workspace
packages into their sources, read from the commit with `git show`.

### 4.1 Rerun on this commit (`22d5519f1`)

| Gate | Why rerun | Pass mark | Result | Evidence |
| --- | --- | --- | --- | --- |
| `act11/notices.ts`, both rules | this commit's gate | exit 0 under `account` | `account` **exit 0**; `wide` exit 1 (by design, section 3) | `runs-f/status` |
| The in-process files (`inproc.sh`: the 15 `act10` files, the 11 `actv-lazy/join` files, `datomic-erasure.test.ts`) | they import the changed `actv-lazy/join` files and `datomic-erasure.ts` | exit 0 (every file exit 0) | **exit 0**: 27 files, 137 pass, 0 fail, 5 skipped, "files failed: 0" (the 5: V2, V2b, V2c of `review5` need `OLD_ROOT`, a tree of round `a6f89a409`; W8c, W8d of `review4` are diagnostics run only with `W8C=1` or `W8D=1`) | `inproc-fa/t-summary.log` |
| ACT12's route gate (`act12/routes.ts`, both rules, and its two unit files) | its closure reaches every code file this commit changes | exit 0, `ACT12_VERDICT PASS` | **exit 0**, both rules: `ACT12_ROUTES 32/35 answered, 3 unsupported on the lean layout as before any removal, clear=0`, `ACT12_VERDICT PASS`; unit files "Tests 6 passed (6)", "Tests 5 passed (5)"; the base `7b593a01c` the same | `routes-f/status` |
| The load fix's lazy-resolution and layout-replay steps (INT13 `b2-lr1rest`), against `756bea034` | its static step reads every tracked code file, this commit's among them | exit 0 | **exit 0**: `LR2C_INVENTORY OK` (`fa-lr1rest.out:4`), `LR1R_COMPARE OK` (`:60`) | `held.status` |
| The held gate, every option and permission off, with the ID scan, on s3 | it runs the Publish line | exit 0, `[act8] PASS {… "notices":6764}` and `[act10-idscan] {… "duplicates":[],"intrusions":0 …}` | **exit 0** (10:08 to 10:17 EST): `[act8] PASS {"between":{"publishes":49,"positions":529,"reads":4232},"racing":{"before":120,"after":17,"reads":137},"notices":6764}` (line 17); `[act10-idscan] {… "transactions":49122,"orderedSaves":47862,"generalIds":4539,"duplicates":[],"intrusions":0,"inRange":0 …}` (18) | `held-fa-g4off.log` |
| 200 forms, on s3 | it runs the Publish line | exit 0, `{"forms":200,"subjects":72,… "stops":4,… "notices":{"release2":14400,"release3":7200,"all":21672},"deliveredTwice":[21672,0]` | **owed**: not run yet. The held stack's admission refused it at 10:27 to 10:33 EST (the pool had 2.19 GiB of room under the 15 GiB cap; it needs 2.67), and the work then moved to the next builder | `held-fa-r3c.log` |

The held gates ran on the image built from part (b)'s `942278073` (`sha256:dea9c2c5561e…`, receipt
`image-942278073.json`); `srccheck.mjs` confirms this commit's Datomic sources equal the image's.

### 4.2 Cited, not rerun: their inputs are unchanged

**(1) No product file changes.** `git diff --stat 7b593a01c 22d5519f1 -- packages demo` prints nothing (0 files), and so
does `git diff --stat 22d5519f1 942278073 -- packages demo` (`citations-fa.txt`, `cite-a.txt`).

**(2a) The gateway-level gates,** cited from the one branch's INT14 run at `3eb11bb23` (`evidence/DX-INT14/gates/`), an
ancestor of `756bea034`. "The gateway" is `packages/datomic/gateway` and `packages/datomic/src/codec-spec.json`.

| Gate | The files it reads or mounts (count at `22d5519f1`) | `git diff --stat 3eb11bb23 22d5519f1 -- <those files>` | The cited line |
| --- | --- | --- | --- |
| `era3/idents7.sh` | `era3/idents7.sh`, `era3/idents7_cmp.py`, `s3/idents.clj`, `s3/compare-idents.py`, the gateway (103) | empty | `a-idents7-t1.out:19` `IDENTS7_VERDICT OK` |
| `era3/idents9.sh` | `era3/idents9.sh`, `era3/idents9_cmp.py`, `lr1/review1`, the gateway (112) | empty | `a-idents9-t1.out:39-40` `IDENTS9_SUMMARY settings 12 with a moved, missing or differently installed identity: 0`, `IDENTS9_VERDICT OK` |
| `era3/paired7.sh` | `era3/paired7.sh`, `era3/paired7_cmp.py`, `era2/paired.clj`, `wfix1/regression.clj`, the gateway (103) | empty | `a-paired7-t1.out:55` `PAIRED7_VERDICT OK` |
| The key gate, paired and suites | `b2-keys/gate.sh`, `paired.clj`, `lines.clj`, `wfix1/regression.clj`, `lr1/race.clj`, `lr1/idents-hook.clj`, `lr1/review1`, `lr1/review2`, `lr1/lr2c`, `erase1/erase1.clj`, `w1/group/seed-smoke.clj`, the gateway (131) | empty | `a-b2-ps-t1.out:12,17` `B2_PAIRED_COMPARE removals native log identical \| replies identical \| key store after a shred pass identical` (and `none`); `:34-38` the suites, `this` `{:test 93, :pass 236390, :fail 0, :error 0}` against the base's `{… :error 1}`, "B2_SUITES differ from the base" (the one expected difference) |
| The load fix's race step | the same (131) | empty | `a-race-060-t1.out:14` the control `:wrong 4`; `:32` the hook `:wrong 0` |

**(2b) The SDK gates,** cited from part (b)'s runs at `942278073`. Ten files differ between this commit and
`942278073`, all under `lab/experiments/EXP-DX1` (the five `act11` files, four `actv-lazy/join` files,
`notify1/receiver.ts`). None of them is in these gates' import closures at this commit (`cite-a.txt`; the closures in
`closure/*-a.txt`), and none is under `packages`.

| Gate | What it reads | Closure at `22d5519f1` | Cited run at `942278073` |
| --- | --- | --- | --- |
| The SDK suites and type checks | `packages/core` and `packages/datomic` sources, tests and configs, and their imports | 445 files, 0 of the 10 | core "Tests 865 passed (865)", datomic "Tests 514 passed \| 55 skipped (569)", each exit 0; type checks datomic, cli, host 0 errors, core the one branch's 6 (`suites-f-head/status`) |
| The request differential | `era3/sdkdiff.ts` and the SDK it drives, the gateway | 127 files, 0 of the 10 | exit 0, the ten lines `EQUAL` (`sdkdiff-f/compare.txt`) |
| The 13 live files, plain and save-wire | the 13 test files and their imports, the image's inputs, `engine.mjs` | 178 files, 0 of the 10 | **owed**: the live files have not run at `942278073` yet (to run on a private 3.5 GiB slot, `live13p.sh`) |

### 4.3 At the pushed head

**Work in progress.** This commit is `22d5519f1` with this page added: `git diff --stat 22d5519f1 <this commit>` lists
only `lab/experiments/EXP-DX1/act11/NOTICES-AFTER-REMOVAL.md`. Every gate in 4.1 ran at `22d5519f1`; a page is in no
gate's inputs, so the rows of 4.2 hold at this commit. It contains `756bea034`. Still owed for part (a): the 200-form
gate on s3 and the live files (cited from part (b)'s run, which has not happened yet).
