# DX-LR2C: the start-up load race closed on every gateway entry point (review F1 to F4)

Branch `exp/DX-LR2-answer-path-entry-points`, on the first fix `c0baf88f5` and the review `61aa52079`
(`lr1/REVIEW-1.md`, brought in unchanged). Against the one branch `65a851d1b`. Work on 2026-11-30 from 12:17 EST.

## Verdict

**Update after review 2 (section 9): fit to merge. Review 2's condition F6 is closed (no exception class or message
reaches a caller through `ha-observer`'s or `ha-shared`'s own routes) and F5 too (the inventory's four blind spots are
now tests that fail it). On `2a60ceaf2` the key gate as one command (`paired suites lines lr1`) exits 0, 73 of 73
identities are equal in 12 settings, and the restart loop is 0 of 4,800.**

The verdict as first written, on `0e49305ff`:

**Fit to merge after the reviewer's re-review of this commit range; every gate below passed on the head.**

- **F1 closed on every entry point I found** (seven that start Jetty for gateway code, table in section 3). Each runs the
  hook before its first accept: `serve!` as before, and now `ha-observer/-main` (first line, both modes), `ha-shared/-main`,
  the dedicated reader's body in `engine.mjs`, and two lab servers (`erase1.clj`, `seed-smoke.clj`).
- **The race loop on the failover gateway: 0 wrong of 4,800 on the head; 27 wrong of 4,800 on `c0baf88f5`** (12 of them
  Jetty's HTML page with `Attempting to call unbound fn: #'triplex.gateway.reply/message`). One difference from the
  review's loop, for its ruling: the gateway is restarted each round instead of having namespaces unloaded under it
  (section 2, F1, and section 6).
- **A standing check catches an entry point added later**: `lr2c/inventory.py` fails on any new web server start in the
  repository until it is classified, and `lr2c/entry-points.clj` runs every classified one.
- **F2**: the `lr1` phase goes through `serve!` and fails when `(load-answer-path!)` is deleted from `serve!` (14 symbols
  unbound at the first accept in 2 of 2 served trials; 27 at `-main`'s start); the paired phase starts through `serve!`.
- **F3**: two threads in the hook: a double load in 0 of 60 rounds. **F4**: R1 and R2 now answer the fixed JSON text.
- **Nothing moved**: 73 of 73 identities and every installed stored function equal to `65a851d1b` in 12 writer
  settings; the paired native log, replies and key store identical with and without removals, unsealed and sealed.
- **The draft**: the code changes were kept except where `ha_observer.clj` put the hook; every rewrite of the
  reviewer's tests, the `gate.sh` rewrite, the `runtime.mjs` change and the new `engine.mjs` command were reverted.

## 1. Audit of the draft (three commits left by two stopped runs)

The draft (`775f18ace`, `2b5edcb67`, `a2251197b`) was treated as untrusted. Every file it touched, against the reviewer's
original (`61aa52079`) for `review1/` and against `c0baf88f5` for the rest. My commits on top: `907165290` (reverts and
the code), `0e49305ff` (the checks and the gate), and this page. Nothing was squashed; the draft's commits stay in the
history.

| File | What the draft did | Decision |
| --- | --- | --- |
| `main.clj` `load-answer-path!` | the requires under `clojure.lang.RT/REQUIRE_LOCK` | **kept** (F3); comment and docstring rewritten |
| `main.clj` `handler` | outer catch answers a literal fixed JSON text, logs through `failures/note!` inside its own `try` | **kept** (F4); the `[DX-N1R F1]` comment it deleted restored |
| `ha_observer.clj` | the hook inside the `fleet?` branch, inside `with-redefs` | **redone**: first line of `-main`, before `with-redefs`, as the review asks (covers both modes; `serve!` calling it again is a no-op) |
| `ha_shared.clj` | the hook first in `-main` | **kept** |
| `lab/bin/engine.mjs` (775f18ace) | the hook line in the dedicated reader's body | **kept** (the same line, the body stays inline) |
| `lab/bin/engine.mjs` (2b5edcb67, a2251197b) | the body moved to a new `lab/config/datomic/dedicated-reader.clj`; a new `lr2-gate` command (+90 lines: its own pool admission, container naming, `spawn` of the key gate); holder `DX-LR2` added to the isolated Java image builds | **reverted**. `lab/config/datomic/` is hashed into every Datomic build's source inputs and copied into the build context (`datomicSources`, `stageDatomicContext`), so a new file there changes what every image build stages; the fix needs one line. The gate command and image holder were plumbing for the draft's own runs |
| `lab/config/datomic/runtime.mjs` | `DX-LR2` added to the receipt holders `readVariantReceipt` accepts, and its tag repository `tx2-dxlr2-jre` | **reverted**. For any other user it only widened the accepted holder list (no existing holder's receipt changed); nothing needs it now |
| `lab/config/datomic/dedicated-reader.clj` | new | **removed** (above) |
| `erase1/erase1.clj` | the hook before `envelope/start!` in its arm that starts Jetty without `serve!` | **kept** |
| `w1/group/seed-smoke.clj` | the hook before its `run-jetty` | **kept** |
| `b2-keys/gate.sh` (a2251197b, 107 lines) | see the next table | **redone** from `c0baf88f5`'s version |
| `review1/*` (2b5edcb67 and a2251197b) | the reviewer's tests rewritten | **reverted**: `review1/` is byte for byte `61aa52079`; the checks the draft wanted are in `lr1/lr2c/`, beside them |
| `review1/entry-points.clj`, `review1/entry-points.py` | new, in the reviewer's folder | **removed**; redone as `lr2c/entry-points.clj` and `lr2c/inventory.py` |

**What the draft's `gate.sh` rewrite changed for any other user of the key gate** (all reverted):

1. The codec spec moved from `/opt/spec/codec-spec.json` to `/opt/gateway/codec-spec.json` in every run (`-Dtriplex.codec.spec`).
2. With `DX_LR2_CONTAINER` set, the worktree arm ran the image's own gateway files instead of the worktree's source (so
   "this" was not necessarily the worktree), with 2 GiB and a 1,152 MiB heap, under one container name for every run.
3. The paired comparison moved to a rewritten `review1/compare.py` with a new signature (`compare.py paired DIR`).
4. The `lr1` phase lost its account-claims order check (`claims-first`) and ran `idents-served.clj` in place of
   `idents-hook.clj`.
5. The source copies were no longer deleted at the end; a failed listener inventory ended the whole gate (`exit 1`)
   before the other phases.

**What the reviewer's files were changed to** (all reverted; listed because they would have weakened or replaced the
review's tests):

| File | Draft's change | Effect |
| --- | --- | --- |
| `fleet.clj` | the live-unload loop replaced by a loop that restarts the failover gateway each round; the dedicated reader's first-accept check dropped; `ok` inverted | the review's evidence file no longer reproduced the review's numbers; one entry point fewer checked |
| `hook2.clj` | the third thread (the lookup beside the hook), the `locked` arm, the account-claims double count and the wrapper-layer count removed; only file loads counted | weaker |
| `served.clj` | expected answers fixed literals instead of measured; asserts and an exit code added | changed the test's method |
| `common.clj` | `lazy-syms` derived at run time by a regex over `/opt/gateway/src`, `layout-replay/run!` dropped from it, install sites added | changed what every case using it counts |
| `reply-throws.clj` | its summary inverted to require the fixed reply | the review's evidence file turned into a gate |
| `idents-served.clj`, `serve-first.clj` | asserts added; the hook and not-loaded print dropped | changed the evidence |
| `run.sh`, `steps.sh`, `compare.py` | rewritten for the draft's `lr2-gate` command | the review's runs no longer reproducible as written |

## 2. The review's four findings, each with its test

How these ran: images by ID. The head image `tx2-dxlr2c:head-0e49305ff` (`sha256:fec859df…`) is the runtime image
`tx2-datomic:1.0.7745-da00` (`sha256:21a67288…`) with `/opt/gateway` replaced by this branch's gateway directory (tree
`9b530971…`, the same at `907165290`, `0e49305ff` and this page's commit), built as the review built its images. The
pin is the review's image `tx2-dxlr1r:pin-c0baf88f5` (`sha256:1ed3c99e…`). The key gate mounts the worktree's and
`65a851d1b`'s gateway sources on the head image. Every case in a fresh JVM, `datomic:mem`, one ordinary heavy token per
step, containers named `tx2-dxlr2c-…` with holder label `DX-LR2C`. Times are diagnostic.

### F1 (high): every entry point that starts a web server for gateway code calls the hook before its first accept

- **Change:** `ha-observer/-main` calls `main/load-answer-path!` as its first line (before `with-redefs`; in the mode
  without `HA1_FLEET_HTTP` it then goes through `main/-main` and `serve!`, whose second call is a no-op);
  `ha-shared/-main` first; the reader body `engine.mjs` writes, after its `require`; `erase1.clj`'s arm without
  `DX_ERASE2_SCOPE`, before `envelope/start!`; `seed-smoke.clj`, before its `run-jetty`.
- **Test 1, the race loop on the failover gateway** (`lr2c/fleet-restart.clj`, `-e HA1_FLEET_HTTP=1`, 300 rounds × 16
  client threads, the review's four failing requests, real HTTP). Round 0 is the process's first start; each later
  round stops the gateway, unloads `reply`, `outcome` and `failures` (the review's three) and starts it again through
  `ha-observer/-main`.

  | Build | Starts with a lazily resolved symbol unbound at `run-jetty` | Answered otherwise (of 4,800) |
  | --- | --- | --- |
  | head | **0 of 300** | **0**: 1,200 × each typed refusal |
  | pin `c0baf88f5` | 300 of 300 (27 each) | **27**: 12 reads answered Jetty's HTML page `Attempting to call unbound fn: #'triplex.gateway.reply/message`, 2 reads 500 `GatewayError`, 8 fences and 5 saves 503 `OutcomeUnknown` (decided 400s) |

  Round 0 answered 16 of 16 as expected on both. Expected answers (taken after the rounds, and required to equal the
  review's typed list): 409 `ProtectionPolicyMismatch`, 400 `GatewayError`, 400 `InvalidValue`, 400
  `TransactionRejected`.
- **Test 2, the standing check** (`lr2c/entry-points.clj`, one JVM per entry point; section 3 and section 5). On the
  head 7 of 7 hold (none unbound at `run-jetty`, none at the key-shred worker's start where one starts); on the pin,
  `fleet` 27, `reader` 27 and `shared` 14 unbound at `run-jetty`, `main` and `observer` 0.
- **The review's own `fleet.clj`, unchanged, on the head** (diagnostic): first accept on the failover gateway and on the
  reader, only `layout-replay/run!` unbound (the named exception; the file counts it, so it prints 1); then 19 of
  4,800 answered otherwise (13 reads and 1 declaration 500 `GatewayError`, 3 fences and 2 saves 503 `OutcomeUnknown`),
  **none of them HTML or carrying an exception's text** (F4). This loop unloads namespaces under a gateway that has
  already started, which recreates the lazy state no start-time hook can reach; section 6 asks the reviewer to rule on
  the restart form above as the loop's standing form.

### F2 (medium): the `lr1` phase goes through `serve!`; the paired phase starts through it

- **Change:** the key gate's `lr1` phase now runs `review1/served.clj` (requests while `serve!` starts) and
  `lr2c/entry-points.clj`'s `main` and `observer` cases (`-main` → `serve!`); the paired phase loads
  `review1/serve-first.clj` before `paired.clj` and its verdict now includes the key stores.
- **Test, with the hook's call deleted from `serve!`** (`mutation.sh`: the line removed in the worktree, the gate copied
  it, the line restored before the gate's first container; the gate's `dirty` file shows the change; phase `lr1`,
  steps `served entries`): **the phase failed (exit 1)**. `served.clj` 14 symbols unbound at Jetty's first accept in 2 of
  2 trials (`:ok false`); entry `main` 27 unbound at `run-jetty` and at the worker's start. `observer` still held: it
  now calls the hook itself. Every other entry point held. Restored: the worktree's `main.clj` matched git right after
  the copy, and every run in section 4 used the unmutated source.
- **The paired phase after `serve!`:** `LR1R_SERVED_FIRST {:hook true, :not-loaded ("triplex.gateway.layout-replay")}` on
  this side, `{:hook false, …7 namespaces}` on the base: the head's hook ran before the workload's first request.

### F3 (low): the hook's requires under `clojure.lang.RT/REQUIRE_LOCK`

- **Test:** `review1/hook2.clj` on the head, 60 rounds per arm (two threads in the hook and a third resolving
  `reply/message`, together at a barrier). Arm `hook` (the head's own hook): **a file loaded twice in 0 of 60 rounds**,
  `account_claims.clj` twice in 0 of 60, the third thread lost 0 of 60, one wrapper layer. Arm `locked`: the same. (The
  review's numbers on the pin's plain `require`: 60 of 60 and 35 of 60.)

### F4 (low): the handler's last guard answers a fixed literal text and logs inside its own `try`

- **Change:** `handler`'s outer catch calls `failures/note!` (place `handler`) inside its own `try` and returns the
  literal `{"code":"GatewayError","message":"The gateway could not complete the request"}`, status 500, the
  `response` function's content type; it no longer calls `reply/message`.
- **Test:** `review1/reply-throws.clj` on the head: **R1 (`failures/note!` throws) and R2 (`reply/message` throws) answer
  500 JSON `GatewayError` with the fixed text**, no marker, no class name (the review on the pin: Jetty's HTML page with
  `IllegalStateException: note failed MARKER-R1-NOTE` and `reply failed MARKER-R2`). R0 and R3 400 JSON, the fixed text,
  as before. 4 of 4 answers JSON. The key gate's `lines` phase (`n1-keys/replies2.clj` J1 and J2: an Error from a route
  and an exception from the trace wrapper, through Jetty) holds on both authorities.

## 3. Entry points (my search, `0e49305ff`)

Searched: every `run-jetty`, `ServerSocket`, `HttpServer/create` and `run-server` in the repository's Clojure,
TypeScript, JavaScript, shell and Python files; every `-main` in the gateway sources; every `-m triplex.gateway.…` and
`bin/run -i …` in the launchers. 10 sites in 9 files outside `lab/verify/` (frozen DF01 copies of an old `main.clj`,
never launched) and `lr1/` (test harnesses).

| Entry point | Started by | Hook before the first accept | Checked by |
| --- | --- | --- | --- |
| `-m triplex.gateway.main` | every stack's `gw-w` and `gw-r`, the question reader (`TX2_QUESTION_READER=1`), `wfix1/sql_gate.clj` | goes through `serve!` | case `main` |
| `thin1/slot.ts` secondary (`read-port.clj`) | the compact Mac stack | goes through `serve!` (its `with-redefs` of `run-jetty` changes the port only) | through `serve!` (manifest) |
| `-m triplex.gateway.ha-observer` without `HA1_FLEET_HTTP` | `ha1/stack.ts` | **hook called** first in `-main`, then `serve!` | case `observer` |
| `-m triplex.gateway.ha-observer` with `HA1_FLEET_HTTP=1` | failover option B: `hasync1/pair.ts` (full-size and combined), `hasync1/v2/fleet.ts`: write, read and standby gateways | **hook called** (was: none) | case `fleet`; the race loop |
| `-m triplex.gateway.ha-shared` | the HA lab's shared mode (`ha1/stack.ts`) | **hook called** (was: none) | case `shared` (run to its `run-jetty`, after its scope and stored function) |
| the dedicated reader (`bin/run -i /config/dedicated-reader.clj`) | `lab/bin/engine.mjs`, a slot with a reader port | **hook called** (was: none) | case `reader`: the body extracted from `engine.mjs` byte for byte |
| `erase1.clj -main "gateway"` without `DX_ERASE2_SCOPE` | the erasure lab's diagnostic server (falls through to `main/handler`) | **hook called** (was: none); with the scope it is `serve!` | case `erase1` |
| `w1/group/seed-smoke.clj` | the seed smoke (the real handler for an SDK client) | **hook called** (was: none) | case `seed-smoke` |
| `n1-keys/replies2.clj`, `n1r/replies2.clj` | the reply attack tests | not gateway entry points: test servers that inject failures | manifest (not run) |
| `selftest/-main` and the tool `-main`s (`idle_refusal`, `transaction_shape`, `layout_input_audit`, `sql_pair_probe`) | tests and one-shot tools | start no server | not listeners |

Other threads that run gateway code (from the review, unchanged): the key-shred worker starts in `envelope/start!`, after
the hook on every entry point that starts it (`main`, `observer`, `erase1`: 0 unbound at its start); the pools and feed
threads run only after requests arrive.

## 4. Gates (head `0e49305ff`; base `65a851d1b`)

| Gate | Result |
| --- | --- |
| Race loop on the failover gateway (`lr2c/fleet-restart.clj`) | head **0 of 4,800** wrong, 0 of 300 starts with a symbol unbound; pin `c0baf88f5` **27 of 4,800** wrong, 300 of 300 starts with 27 unbound |
| Stored-function identities after a served start (`review1/idents-served.clj`, compared by `review1/compare.py`), base, server, server-wide, server-wide-hints, serial-retire, owner-head, several, create, questions, index, accounts, import | **73 of 73 equal in each of the 12; 0 differ, 0 missing, 0 new**; installed stored functions equal in every scope (lean 3 to 6, legacy 1 to 4, as the review's table); `LR1R_COMPARE OK` |
| account-claims loaded first (base) against loaded by the hook (head) | its 3 keys equal |
| Every option off, after `serve!` (`b2-keys/paired.clj`, file authority, shred grace 0) | with removals: 651 and 696 datoms, native log `e81759e2…` / `1b8f96c1…`; none: 647 and 697, `c4e1b6b9…` / `1d30d5f1…`; **native log, replies and key store after a shred pass identical** in both pairs (0 and 5, 0 and 10 key files); read digests `394f4f90…`, `502a3e9b…` (the review's values) |
| Key gate `lr1` phase, all steps | static: 10 listener sites in 9 files all classified, 62 lazy sites / 34 symbols all in the review's list; race: every `race.clj` case on both as expected (base loop 2 of 1,600 wrong, head 0 of 1,600); inventory: after the hook only `layout-replay/run!` unbound, the hook loads exactly the six, starts no thread; served: 2 of 2 trials 0 unbound at the first accept, 64 of 64 answers as expected (903 and 1,580 refused connections before the accept); entries: 7 of 7; hook2: 0 of 60; throws: 4 of 4 JSON, none with an exception's text |
| Key gate `lines` phase | `lines.clj` 10 checks, 0 failed; `replies.clj` 9 (file) and 15 (PostgreSQL), 0 failed; `replies2.clj` 17 and 17, 0 failed |
| Gateway unit suites (key gate `suites` phase) | base and head identical: 92 tests, 236,380 assertions, 0 failures, 1 error (feed-test `http-route`, the known one); `sweep-shapes-test` with its options 1 test, 89 assertions, 0 and 0 |
| SDK suite (`packages/datomic`, `vitest run`, after building its workspace dependencies and testkit, w0, qualification) | **489 passed, 53 skipped, 0 failed** (76 files passed, 17 skipped). A first attempt failed 4 files on missing builds (`dist`), not on code |
| F2 counterfactual (`(load-answer-path!)` deleted from `serve!`) | the `lr1` phase **failed**, as it must (F2 above) |

Key gate parts ran as `B2_GATE_PHASES="paired lr1"`, then `lr1` with `LR1_STEPS=idents`, then `suites lines`.
Not run: its `b2`, `scenarios`, `fuzz` and `n1` phases (the removal key paths; this change does not touch them).

## 5. How the standing check catches an entry point added later

1. **`lr2c/inventory.py`** (the `lr1` phase's `static` step, on the host) counts every web server start in the
   repository's source files per file and compares the counts with its manifest, which says for each file how its
   listener is covered. A new `run-jetty` (or `ServerSocket`, `HttpServer/create`, `run-server`) in any file, or a
   second one in a listed file, fails the phase until someone classifies it, and if it serves gateway code, adds a case
   to `entry-points.clj`. Tried: a `run-jetty` appended to `question_reader.clj` failed it (`found 1, manifest 0 (NOT
   CLASSIFIED)`).
2. It also fails when the gateway gains a lazily resolved symbol outside the review's list, so the run-time checks
   (`inventory.clj`, `served.clj`, `entry-points.clj`) never count against a stale list. Tried: a new
   `(requiring-resolve 'triplex.gateway.newthing/g)` failed it, and so did a `(requiring-resolve (quote …))` form.
3. **`lr2c/entry-points.clj`** starts each classified entry point as its launcher does, with `run-jetty` and
   `envelope/start!` wrapped after `main` loads, and fails when any lazily resolved symbol is unbound when the entry point
   calls `run-jetty` or starts the key-shred worker. Nothing accepts before `run-jetty` and nothing unloads a namespace,
   so the state there is the state at the first accept. A control (the state after `main` loads, before the entry point
   runs: 27 unbound) shows the check is not vacuous. On the pin it finds the three entry points the review named.

## 6. Differences from the reviewer's tests, for the reviewer's ruling

`lr1/review1/` and `lr1/REVIEW-1.md` are byte for byte `61aa52079` (`git diff 61aa52079 -- lab/experiments/EXP-DX1/lr1/review1`
is empty). The differences are in how they are used and in the files beside them:

1. **The race loop's standing form restarts the gateway each round** (`lr2c/fleet-restart.clj`) instead of unloading
   namespaces under a running gateway (`review1/fleet.clj`). Reason: the review's loop recreates the lazy state after
   the start, which no start-time fix can reach (19 of 4,800 on the head, all JSON). Everything else is the review's:
   requests, threads, rounds, unloaded namespaces, answer classes. Ruling asked: is the restart form the race loop's
   standing form, with the review's loop kept as the evidence it was?
2. **`fleet.clj`'s first-accept check "with its `ok` inverted"** is `lr2c/entry-points.clj`, which covers seven entry
   points rather than two and takes the state at the `run-jetty` call instead of at the first connection (section 5,
   point 3, for why they are the same state).
3. **The gate reads the review's summary lines rather than their `:ok`**, which is `true` by construction in
   `hook2.clj` and `reply-throws.clj`: hook2 arm `hook` must show `:double 0`, `:claims-double 0`, `:c-lost 0`;
   reply-throws must show `:json-answers 4` and `:html-or-exception-text []`; `inventory.clj` must print exactly
   `{"triplex.gateway.layout-replay/run!" :not-loaded}` after the hook.
4. **`served.clj` runs 2 trials in the gate** (`LR1_SERVED_TRIALS`, default 2), not the review's 4.
5. **`idents-served.clj` replaces `idents-hook.clj` in the gate's eleven settings, plus import**; `idents-hook.clj` stays
   for the account-claims order check only. The comparison is `review1/compare.py` on links named as it expects (its
   "pin" side is this worktree).
6. **On the pin, the lab entry points `erase1` and `seed-smoke` ran the head's lab files** (which call the hook), so
   they held there too; their `c0baf88f5` versions were not run.

## 7. Not tested

- The race loop with the PostgreSQL authority (the review's harness mounts no PostgreSQL; `n1-keys/run.sh` does not mount
  the review's helpers). The paired workload on PostgreSQL (the key gate's `n1` phase) was not run.
- `ha-shared` and `erase1` were run up to their `run-jetty`, not served (their HTTP routes took no request).
- The launchers themselves (`hasync1/pair.ts`, `hasync1/v2/fleet.ts`, `ha1/stack.ts`, `engine.mjs`'s reader slot): the
  entry points were started in process as those launchers start them, not through the launchers.
- Removing the lock from the hook (F3's counterfactual): the review's pin numbers (60 of 60) stand for it.
- The key gate's `b2`, `scenarios`, `fuzz` and `n1` phases; tracing on; the Java 25 runtime; a real transactor.
- The removal branch (left alone, as asked).

## 8. Log and cleanup

- 2026-11-30 12:17 EST start; image built 12:28; key gate parts 12:28 to 12:52; race loops 12:33 and 12:39; mutation
  12:52 to 12:54; SDK suite 12:56. No wait for a heavy slot passed 30 minutes and no gate failed except the expected
  mutation run, so no line went to the orchestrator.
- Removed the stopped run's image `tx2-dxlr2-jre21:297d9140c012eafa` (`sha256:fedf5163…`) by ID after a listing showed
  no container using it.
- Cleanup at 12:57 EST: `docker ps -a --filter name=tx2-dxlr2` lists 0 containers; 0 with holder label `DX-LR2C`, 0
  volumes, 0 networks (every case ran with `--rm`). One image of mine stays for the re-review:
  `tx2-dxlr2c:head-0e49305ff` (`sha256:fec859df…`). Evidence (every log, the build context, the scripts) is one
  compressed archive in the private evidence folder.

## 9. After review 2 (`lr1/REVIEW-2.md`, `b8be72fe0`): F6 and F5 closed

Review 2 ruled `9810097d1` fit to merge on one condition (F6) and accepted the restart loop as the standing form, the
check at the `run-jetty` call, the two served trials and the summary fields. `lr1/review2/` and `REVIEW-2.md` are on
this branch unchanged. Commit `2a60ceaf2` (gateway tree `33147118…`); image `tx2-dxlr2c:head-2a60ceaf2`
(`sha256:09d408a2…`), built as before; the previous image `sha256:fec859df…` removed after a listing showed no container
using it. Work from 14:11 EST.

### F6: no exception class or message from a handler Jetty is given outside `main/handler`'s last guard

- **Change:** `main/last-answer` (new): the last guard's literal fixed JSON (byte for byte
  `(response 500 {:code "GatewayError" :message reply/fixed})`), logging at its place inside its own `try`. `handler`
  uses it; `ha-observer`'s wrapper (`/health`, `/ha1/<db>/(state|sync|operations)`, then `main/handler`) is now one
  `try` whose `catch Throwable` answers it (place `ha1-observer`); `ha-shared`'s Jetty handler is wrapped the same way
  (place `ha1-shared`; its own `catch Exception` and its 409 answers are unchanged). `operations` refuses an `ids` that
  is not a list of 1 to 512 strings with a typed 400 `InvalidValue` instead of `assert`.
- **Every handler or route table outside `main/handler`'s last guard (my search):**

  | Where | Routes | Before (review 2 on `9810097d1`) | After (`2a60ceaf2`) |
  | --- | --- | --- | --- |
  | `ha-observer`'s wrapper (both modes: failover option B's gateways, `ha1/stack.ts`'s observers) | `/health`, `/ha1/<db>/state`, `sync`, `operations` | O1 malformed `ids`: 500 HTML `java.lang.AssertionError: Assert failed: …`; O2 `failures/note!` throwing under `reply/hidden`: 500 HTML `IllegalStateException: note failed MARKER-NOTE`; O3 an `Error` from storage: 500 HTML `StackOverflowError: MARKER-O3` | **O1 400 JSON `InvalidValue`; O2 and O3 500 JSON, the fixed text**; G1, G2, R1, R2, R5 through the same gateway JSON as before; 8 of 8 JSON, `:leaking []`, G1's body byte for byte the product's |
  | `ha-shared`'s handler (the HA lab) | `/health`, `/ha1/shared/<op>`, `/v1/db/<name>/transact` | `failures/note!` throwing under `reply/hidden`: 500 HTML `IllegalStateException: note failed MARKER-SHARED` | **500 JSON, the fixed text, no leak**; the 16-request burst 16 of 16 409 `SharedTransactionError` with the fixed text; `/health` 200, state 200, typed 409 `AdminRequired`; 0 unbound at the first accept |
  | the dedicated reader's `read-peer` (`engine.mjs`) | `/transact`, `/delete`, `/request-index`: a literal 405; everything else `main/handler` | no own code that can throw on a request Jetty builds (a string test on the URI) | unchanged; covered by `main/handler`'s guard |
  | the question reader (`TX2_QUESTION_READER=1`) | its guard `qr/guard` | runs inside `route-handler`, so inside `route-handler-guarded` and the last guard | unchanged; covered |
  | `main`'s own routes (health, admin, every `/v1`, `/v2` route) | `route-handler` | inside both guards | unchanged; covered (review 1 R0 to R3, review 2 G1, G2, R5) |
  | `erase1.clj`'s `handle` (the erasure lab's diagnostic server, `/erase1/<op>` behind the `x-erase1-token` header; everything else `main/handler`) | `/erase1/clock`, `observe`, `gc`, … | `catch Throwable` answers 500 `{"error": <the exception's message>}` and prints the stack | **reported, not changed**: lab tooling, reachable only with the run's token; its driver (`erase1/run.ts` 121) fails its waiter with that message, which is what the diagnostic is for. For the orchestrator |

- **Test:** the key gate's `throws` step now also runs `review2/observer-throws.clj` (unchanged; `HA1_FLEET_HTTP=1`;
  requires `:product-shape true`, `:leaking []`, `:ok true`) and `review2/shared-serve.clj` (unchanged; requires
  `:note-throws [500 true false]` and `:ok true`).

### F5: the inventory reads code, and its blind spots are tests

- **Change (`lr2c/inventory.py`):** Clojure is read as code: comments (from `;`) and string literals are dropped and
  nothing else, so a line beginning `#(` counts; a Jetty `Server.` constructed directly (fully qualified or imported)
  is a listener; `requiring-resolve` is matched anywhere, and any use other than `(requiring-resolve '<symbol>)` must
  be in an allow-list (today: account-claims' install loop, 1); every other dynamic lookup or load (`resolve`,
  `ns-resolve`, `find-var`, `find-ns`, `require` outside an `ns` form, `load`, `load-file`, `load-string`) and every
  unload or unbind (`remove-ns`, `ns-unmap`, `.unbindRoot`, `:reload`) is counted per file against an allow-list of
  today's 9 sites, each with its reason (review 1's table). Baseline unchanged: 9 files and 10 listener sites; 62 lazy
  sites, 34 symbols; 1 indirect; 9 other dynamic sites.
- **Test (`lr2c/plants.py`, in the gate's `static` step):** each plant is added in memory and must fail the inventory
  for its own reason; the tree without plants must pass.

  | Plant | Result |
  | --- | --- |
  | review 2's caught two: a new gateway file with `run-jetty`; a new lazily resolved symbol | caught, caught |
  | **review 2's four missed: `#(jetty/run-jetty …)` on its own line in `ha_shared.clj`** | **caught** (listener count) |
  | **a new gateway file with `(doto (org.eclipse.jetty.server.Server. 8090) (.start))`** | **caught** (listener count) |
  | **`(map requiring-resolve '[…])` in `storage.clj`** | **caught** (indirect `requiring-resolve`) |
  | **`(require 'x)` then `((resolve 'x/f))` in `storage.clj`** | **caught** (dynamic lookup) |
  | added: an imported `(Server. 8090)`; `(remove-ns 'triplex.gateway.reply)`; `(.unbindRoot #'…/message)` | caught, caught, caught |

  9 of 9 caught; baseline passes.

### Gates on `2a60ceaf2`

| Gate | Result |
| --- | --- |
| The key gate as one command: `B2_GATE_PHASES="paired suites lines lr1"`, every `lr1` step, against `65a851d1b`, worktree source on the new image | **exit 0**, 14:19 to 14:39 EST (diagnostic, including the wait for a slot) |
| paired | with and without removals, unsealed and sealed: native log (651/696, 647/697 datoms; `e81759e2…`, `1b8f96c1…`, `c4e1b6b9…`, `1d30d5f1…`), replies and key store identical; `LR1R_SERVED_FIRST :hook true` on this side |
| suites | base and head identical: 92 tests, 236,380 assertions, 0 failures, 1 error (feed-test `http-route`, the known one); `sweep-shapes-test` 1, 89, 0, 0 |
| lines | `lines.clj` 10 checks, 0 failed; `replies.clj` 9 (file) and 15 (PostgreSQL), 0 failed; `replies2.clj` 17 and 17, 0 failed |
| lr1 static | inventory OK; plants 9 of 9 caught |
| lr1 race, inventory, served, entries, hook2, throws | every `race.clj` case as expected (the base `loop` control 0 of 1,600 this time; review 2 noted it is a control, not a gate); after the hook only `layout-replay/run!` unbound; served 2 of 2, 0 unbound at the first accept, 64 and 64 answers as expected; entries 7 of 7, 0 unbound (control 27); hook2 0, 0, 0; reply-throws 4 of 4 JSON; observer-throws 8 of 8 JSON, `:leaking []`, product shape; shared-serve note-throws 500 JSON, no leak |
| lr1 idents (12 settings) | **73 of 73 equal in each of the 12; 0 differ, 0 missing, 0 new**; installed stored functions equal in every scope (lean 3 to 6, legacy 1 to 4); `LR1R_COMPARE OK`; account-claims' 3 keys equal in either order. Nothing moved: `ha_observer.clj` and `ha_shared.clj` load after every stored function, and `main/last-answer` holds no keyword, hash or quoted code |
| Restart loop on the failover gateway (`main.clj` changed) | **0 of 4,800** wrong, 0 of 300 starts with a symbol unbound |

Not rerun: the SDK suite (no TypeScript or SDK-visible change since `0e49305ff`); the F2 mutation (`serve!` unchanged).

**The one branch:** `origin/exp/DX-INT1` was still at `65a851d1b` at 14:39 EST (fetched before the push): it has not moved; nothing merged here.

**Cleanup at 14:39 EST:** `docker ps -a --filter name=tx2-dxlr2` lists 0 containers; 0 containers with holder label `DX-LR2C`, 0 volumes, 0 networks (every case ran with `--rm`). One image of mine: `tx2-dxlr2c:head-2a60ceaf2` (`sha256:09d408a2…`). Evidence: a second compressed archive in the private evidence folder; the build context and run trees deleted.
