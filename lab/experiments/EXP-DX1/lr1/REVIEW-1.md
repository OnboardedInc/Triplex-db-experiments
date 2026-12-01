# DX-LR1R: adversarial review of the start-up load race fix (DX-LR1)

Reviewed: `origin/exp/DX-LR1-answer-path-load` at `c0baf88f5` (fix commit `cfae0bff9`), against the one branch's
`65a851d1b`. Branch `exp/DX-LR1R-answer-path-review` from `c0baf88f5`; tests in `lr1/review1/`. Work on 2026-11-30 from
10:20 EST (a first attempt on 2026-11-26 stopped before any result).

## Verdict

**Not fit to merge as pinned; fit after one small commit.**

- **On the `serve!` path, the fix is correct and moves nothing.** Every lookup target is bound before Jetty's first
  accept, in every trial (the base: 14 unbound). Loading the six namespaces early has no effect at load beyond
  account-claims' two wrappers. 73 of 73 identities and every installed stored function are equal in 12 writer settings.
  The paired native log, replies and key store are identical after `serve!`, with and without removals, unsealed and
  sealed.
- **It does not close the race everywhere (F1, high).** Failover option B, the failover version 0.1 uses, starts every
  gateway through `ha-observer` with `HA1_FLEET_HTTP=1`, which runs Jetty without `serve!`. So do the HA lab's
  `ha-shared` and the engine's dedicated reader. On the pin, through real HTTP to the failover gateway, 16 of 4,800
  failing requests were answered wrongly. 13 of them got the worst case: Jetty's HTML page carrying `Attempting to call
  unbound fn: #'triplex.gateway.reply/message`.
- **Its gate does not test its call site (F2, medium).** No `lr1` case goes through `serve!`. The paired phase never ran
  the hook.

**Conditions** (one commit, then a re-review of that commit only):
1. F1: `main/load-answer-path!` first in `ha-observer/-main`, `ha-shared/-main` and the reader body `engine.mjs` writes.
2. F2: the standing gate below.
3. F3 (one line): the hook's requires under `clojure.lang.RT/REQUIRE_LOCK`.
4. F4 (three lines; it predates this fix, so it may go separately): `handler`'s outer catch answers a literal fixed text
   without calling `reply/message`.

**The standing gate it needs** (phase `lr1` of `b2-keys/gate.sh`, on the head against the one branch):
- `review1/inventory.clj`: every lazily resolved symbol bound after the hook; the only exceptions are named ones;
- `review1/served.clj`: none unbound at Jetty's first accept, every answer as expected;
- `fleet.clj`'s first-accept check for every entry point that starts Jetty (its `ok` inverted: none unbound);
- `review1/idents-served.clj` in every writer setting;
- the paired phase started by `review1/serve-first.clj`.

**The removal branch's second commit** must show the six points in Q8. Its three lazily loaded namespaces
(`removal-commit`, `removal-repair`, `removal-ack`) hold 57 sites, not one, and `removal-commit` holds a stored function.

## How this review ran

- **Two images, by ID.** `tx2-dxlr1r:pin-c0baf88f5` (`sha256:1ed3c99e…`) and `tx2-dxlr1r:base-65a851d1b`
  (`sha256:d7c61ac1…`): the runtime image `tx2-datomic:1.0.7745-da00` (`sha256:21a67288…`) with `/opt/gateway` replaced
  by that commit's `packages/datomic/gateway` (`images` context in the private evidence folder). Every case ran in its own
  container (`tx2-dxlr1r-<pid>-<case>`, holder label `DX-LR1R`), one fresh JVM per case, `datomic:mem`, under one
  ordinary heavy token. Times are diagnostic.
- **The only source change** between the two is `main.clj` (`answer-path-namespaces`, `load-answer-path!`, the call in
  `serve!`), checked with `diff -r` of the two gateway trees.
- **None of the builder's gates or tables was taken as evidence.** The inventory below is from my own grep of the pinned
  source and my own runs.

## Findings

### F1 (high): the hook is only in `serve!`; failover option B's gateways and the dedicated reader start without it

- **What:** three entry points start Jetty without `serve!`: `ha-observer/-main` with `HA1_FLEET_HTTP=1` (every gateway
  of failover option B in `hasync1/pair.ts`'s full-size and combined modes and in `hasync1/v2/fleet.ts`, including the
  standby writer that takes over after a machine is lost), `ha-shared/-main` (the HA lab), and the engine's dedicated
  reader (`dedicated-reader.clj` in `lab/bin/engine.mjs`). On each, the first failing requests take the lazy path the fix
  closes on `serve!`. A gateway that has just taken over is a fresh process that receives every held request at once:
  the race's own conditions.
- **Reproduce:** `review1/fleet.clj` on the pinned image with `-e HA1_FLEET_HTTP=1` (one container, about a minute).
- **Numbers (pin, diagnostic):** at the first accept, 28 of 34 lazily resolved symbols unbound on both the failover
  gateway and the dedicated reader. 16 of 4,800 failing requests answered wrongly: 13 reads answered Jetty's HTML page
  titled `IllegalStateException: Attempting to call unbound fn: #'triplex.gateway.reply/message` (or `failures/note!`),
  3 fences (a decided 400) answered 503 `OutcomeUnknown`.
- **Smallest fix I would accept:** call `main/load-answer-path!` first in `ha-observer/-main` (before its `with-redefs`;
  `serve!` calling it again is a no-op), first in `ha-shared/-main`, and first in the reader body `engine.mjs` writes;
  and a standing check that runs each entry point and finds no lazily resolved symbol unbound at its first accept
  (`fleet.clj`'s check). Moving the call to the end of `main.clj`'s own load would cover every process that loads `main`
  at once; I would accept that too, with Q4's identities rerun, since it changes when the six load for every tool.

### F2 (medium): no standing test goes through `serve!`, so the fix's one call site is untested

- **What:** every `lr1/race.clj` case and `lr1/idents-hook.clj` call `main/load-answer-path!` themselves. Deleting
  `(load-answer-path!)` from `serve!` leaves the whole `lr1` phase green. The key gate's `paired` phase loads
  `paired.clj` without `serve!`, so the builder's paired comparison ran the pinned build without its hook: it compared two
  runs in which the six namespaces loaded lazily in both.
- **Smallest fix:** in the `lr1` phase, `review1/served.clj` (Jetty's first accept with every lookup target bound; a
  burst of failing requests during start-up, all typed) and the paired phase started by `review1/serve-first.clj`.

### F3 (low): the hook's `require` is not serialised

- **What:** two threads in the hook at once load each file twice (60 of 60 rounds), and `account_claims.clj` twice (35
  of 60), so its `defonce` wrappers can be installed twice. No answer changes (Q2).
- **Smallest fix:** hold `clojure.lang.RT/REQUIRE_LOCK` around the hook's requires (0 of 60 with it).

### F4 (low, not introduced by this fix): the last guard calls the function that failed

- **What:** all three answer-building catches call `reply/message`. When it throws (or `failures/note!` under it), the
  exception leaves `handler` and Jetty answers its HTML page with the exception's class and message (Q7, R1 and R2). The
  hook removes the load race as a cause on `serve!`, not the mechanism.
- **Smallest fix:** `handler`'s outer catch answers a literal fixed text without calling `reply/message`, and logs
  inside its own `try`.

## Q1. Does it close the race everywhere?

### Every lazy lookup in the gateway sources (my grep of `c0baf88f5`)

`requiring-resolve`: 62 call sites, 34 distinct symbols, in 11 namespaces; plus account-claims' own 9 install sites
(`alter-var-root (requiring-resolve sym)` at its load). No `find-var`, `load`, `load-file` or `load-string` anywhere in
the gateway sources; the only dynamic `require` is the hook's own.

State after `(require 'triplex.gateway.main)` and after `load-answer-path!`, measured (`review1/inventory.clj`, both
images): 59 gateway namespaces loaded by `main`; 28 of the 34 symbols unbound after `main` on both builds (their
namespace not loaded); after the hook, 1 (`layout-replay/run!`). Every one of the 43 symbols exists in its namespace
(none missing).

| Target namespace | Sites (file × count) | Loaded by `main`? | Verdict on the `serve!` path |
| --- | --- | --- | --- |
| `reply` (`message`, `hidden`, `commit-message`) | main ×6, storage ×1, ha_observer ×1, ha_shared ×1 | no | covered by the hook |
| `outcome` (`route-status`, `kind`, `fence!`, `decided?`, `unknown`) | main ×3, storage ×2 | no | covered |
| `failures` (`note!`) | envelope ×3 (the key-shred worker), key_pool ×2, reply ×1 | no | covered (the worker starts after the hook) |
| `account-claims` (13 functions) | storage ×12, main ×8, journal ×3, feed, lean_feed, outcome | no | covered |
| `import-bound` (`bound!`, `read-set!`, `removal-families`) | storage ×3, erase, subject_create | no | covered |
| `key-pool` (`provision!`, `take-key-refilled!`) | envelope ×2 | no | covered |
| `subject-create` (3 functions) | privacy, storage, erase | yes | already loaded by `main`'s `ns` form |
| `at-least/await!` | ids, cross_find | yes | already loaded |
| `group/persisted-account` | account_claims, subject_owners | yes | already loaded |
| `datomic.config/prefetch-enabled?` | native_settings | yes (Datomic) | already loaded |
| `layout-replay/run!` | replay_capture | no | single-threaded by construction: one call from the one replay-capture thread (`TRIPLEX_LAYOUT_REPLAY=1`, lab tooling) |
| account-claims' 9 install sites | account_claims (at its load) | yes | already loaded; runs inside the hook, one thread |

The other dynamic forms load nothing: `ns-resolve`/`find-ns` in `commit.clj` 336-337 (stored code, `jfr` loaded by
`trace`), `group_prepare.clj` 68 (quoted code naming a lab namespace), `feed_live.clj` 26 (`datomic.api`),
`native_settings.clj` 18 and `native_counters.clj` 31-32 (Datomic's own namespaces, looked up, never loaded);
`@#'ids/resolve-view` in `sweep.clj` (loaded by `main`); top-level `eval` in `slim`, `packed_journal`, `small_row`
(at their own single-threaded load); the two `delay`s in `layout_replay` (locked by `delay`).

**On the `serve!` path the table is closed:** every target of a lazy lookup that can run in two threads is either in
`main`'s `ns` form or in the hook.

### Entry points that do not go through `serve!`

| Entry point | Who starts it | Hook? |
| --- | --- | --- |
| `-m triplex.gateway.main` | every stack's `gw-w` and `gw-r`, the question reader (`TX2_QUESTION_READER=1`), `thin1/slot.ts`, `wfix1/sql_gate.clj` | yes (`-main` → `serve!`) |
| `-m triplex.gateway.ha-observer` without `HA1_FLEET_HTTP` | `ha1/stack.ts` | yes (`main/-main`) |
| **`-m triplex.gateway.ha-observer` with `HA1_FLEET_HTTP=1`** | **failover option B: `hasync1/pair.ts` (its full-size and combined modes) and `hasync1/v2/fleet.ts` start every gateway this way: write, read, and the standby writer that takes over** | **no: `(jetty/run-jetty main/handler …)` directly** |
| **`-m triplex.gateway.ha-shared`** | the HA lab (`ha1/stack.ts`, shared mode) | **no: its own `run-jetty`; its catch resolves `reply/hidden` lazily** |
| **the engine's dedicated read gateway** (`lab/bin/engine.mjs`, `bin/run -i dedicated-reader.clj`) | an exclusive slot with a reader port | **no: `(jetty/run-jetty read-peer …)` calling `gateway/handler`** |
| `selftest/-main`, test harnesses (`n1-keys/replies2.clj`, `w1/group/seed-smoke.clj`, `erase1.clj` without a server scope) | tests and lab tools | no (test servers) |

**Measured on the pin (`review1/fleet.clj`, `HA1_FLEET_HTTP=1`):** both the failover gateway (port 8080, started by
`ha-observer/-main`) and the dedicated reader (port 8081, the body `engine.mjs` writes) answered their first connection
with **28 of the 34 lazily resolved symbols unbound**: all six namespaces of the hook were unloaded, as on the base.
Then 300 rounds × 16 client threads through real HTTP to the failover gateway, four failing requests in turn (round 0
the process's genuine first use; each later round unloads `reply`, `outcome` and `failures`, a fresh process's state):

| Request | Expected (everything loaded) | Answered otherwise |
| --- | --- | --- |
| second, different protection declaration | 409 `ProtectionPolicyMismatch` | 0 of 1,200 |
| `/read` with `entityIds` 7 (read route) | 400 `GatewayError`, fixed text | **13 of 1,200: 500 `text/html`, Jetty's page titled `java.lang.IllegalStateException: Attempting to call unbound fn: #'triplex.gateway.reply/message`** (or `…failures/note!`) |
| `/fence` with a reserved operation ID (write route, no removal) | 400 `InvalidValue` | **3 of 1,200: 503 `OutcomeUnknown`** (a decided refusal answered as an unknown outcome) |
| `/transact` with `{}` (save route, no removal) | 400 `TransactionRejected` | 0 of 1,200 |

16 of 4,800 in all; round 0 answered 16 of 16 as expected. **The worst case (every lookup losing, Jetty's page with
the exception's text) is not hypothetical: it is the most common wrong answer here**, because the read route's
untyped failure takes two lazy hops (`reply/message`, then `failures/note!`) and all three catches resolve the same
var within microseconds. This is F1.

Threads that run gateway code: the key-shred worker (started by `envelope/start!`, after the hook), the group writer,
prepare and read-prefetch pools and the feed notify threads (they run only after requests arrive), the trace flush
thread and JFR hooks (started at `trace`'s load when tracing is on; they call only `trace`, `jfr` and
`native-counters`, all loaded), the commit-order scheduler (idle until a request schedules on it). The settlement and
import workers are not in the gateway; they reach it over HTTP.

## Q2. Order inside `serve!` and before it

**Nothing runs gateway code beside the hook on the `serve!` path.** Before `load-answer-path!` returns, the live threads
are the main thread, Datomic's two `com.cognitect.Caster` threads (started when `main` loads; measured), and, with
tracing on, the trace flush thread (it calls `trace`, `jfr` and `native-counters` only). The executors created at load
(`commit-order` scheduler, group writer, prepare, read prefetch) run nothing until a request gives them work. The
`defonce`s at load hold atoms or a `delay` (`envelope/shred-worker`, started by `envelope/start!` after the hook). The
shutdown hooks (`trace`, `jfr`) call trace functions only. `serve!`'s first line is the hook, so the key-shred worker,
the start-up sync of every database and Jetty all come after it.

**Two threads in the hook at once** (`review1/hook2.clj`, pin, 60 rounds per arm; each round unloads the six, then two
threads run the hook and a third runs `((requiring-resolve 'triplex.gateway.reply/message) …)`, together at a barrier;
loads counted from Clojure's own `*loading-verbosely*` lines):

| Arm | Rounds with a file loaded twice | Rounds with `account_claims.clj` loaded twice | Third thread found the var unbound |
| --- | --- | --- | --- |
| the hook as pinned (`require`) | **60 of 60** | **35 of 60** | 0 of 60 |
| the same under `clojure.lang.RT/REQUIRE_LOCK` | 0 of 60 | 0 of 60 | 0 of 60 |

- **Why:** `requiring-resolve` loads through `serialized-require`, which holds `RT/REQUIRE_LOCK`; plain `require` (the
  hook's) takes no lock, and `load-lib` adds a namespace to `*loaded-libs*` only after its file has loaded (Clojure
  1.12.5 in the image, source printed by `inventory.clj`). Two hooks at once both load each file.
- **What it costs:** a second load re-binds vars that are already bound, so no thread sees one unbound (0 of 60). Loading
  `account_claims.clj` twice can run its `defonce` wrappers twice when both loads pass the `defonce` check before either
  binds it (in the one pair I counted, it wrapped once). A doubled wrapper of `datomic.api/transact` passes through with
  the setting absent and adds a second setting-guard call (no datoms) with it on. No answer changes; F3, low.
- **Smallest fix:** `(locking clojure.lang.RT/REQUIRE_LOCK (doseq [n answer-path-namespaces] (require n)))`, which also
  serialises the hook with any `requiring-resolve` that runs beside it (the `locked` arm).


Measured (`inventory.clj`, pin): the hook loads exactly the six namespaces and nothing else, starts no thread (the
thread set is the same before and after it), and replaces the root of `datomic.api/transact` (account-claims). Read
from the source:

- **`reply`, `outcome`, `failures`, `import-bound`, `key-pool`:** only `def`s of constants, an atom (`failures/printed`)
  and `defn`s. No connection, no thread, no configuration read at load. `key-pool` reads nothing at load; the
  PostgreSQL URL is `envelope`'s, read when `envelope` loads (before, as before). `import-bound` reads its options
  through `write-policy` at call time.
- **`account-claims`:** reads `TX2_ACCOUNT_CLAIMS` at load (`enabled`, `permitted?`): the environment is fixed for the
  process, so an earlier read gives the same value; tests change these with `with-redefs`, which load time does not
  affect. Its two `defonce`s wrap `datomic.api/transact` (inside `installing` only) and the nine install functions;
  they now run at start instead of at the first scope open or first save. With the setting absent both wrappers pass
  the call through (`install-transact` transacts the given transaction and `repair!` returns the database unchanged);
  no install runs between `serve!` and the first request on the base either, so no install ever ran unwrapped on the
  served path. The stored log is compared in Q5.

**No side effect at load other than account-claims' two wrappers, which the base also installs before its first
install.** The install functions are called only from `create-scope!`, inside `installing`. Not a finding.

## Q4. Stored-function identities, by my own run

`review1/idents-served.clj`, each setting in its own JVM, pin against base: `serve!` first (the pin's hook runs; the
base does what it does), then what a fresh gateway's first requests do over HTTP (open a lean and a legacy scope, declare
protection, a refused second declaration, a refused read, a refused save), then two dumps: `s3/idents.clj`'s map of
every gateway variable holding a triplex keyword, a 64-hex string or quoted code; and the stored functions actually
installed in each scope (ident → SHA-256 of lang, params, requires, imports and code text).

| Setting (b2-keys/gate.sh's eleven, plus import) | Variables (base / pin; equal) | Installed, lean | Installed, legacy |
| --- | --- | --- | --- |
| base (`TX2_SUBJECT_SAVE=0`) | 73 / 73; 73 | 3 = 3 | 1 = 1 |
| server | 73 / 73; 73 | 4 = 4 | 2 = 2 |
| server-wide | 73 / 73; 73 | 4 = 4 | 2 = 2 |
| server-wide-hints | 73 / 73; 73 | 6 = 6 | 4 = 4 |
| serial-retire | 73 / 73; 73 | 4 = 4 | 2 = 2 |
| owner-head | 73 / 73; 73 | 6 = 6 | 4 = 4 |
| several | 73 / 73; 73 | 5 = 5 | 3 = 3 |
| create | 73 / 73; 73 | 6 = 6 | 4 = 4 |
| questions | 73 / 73; 73 | 4 = 4 | 2 = 2 |
| index | 73 / 73; 73 | 4 = 4 | 2 = 2 |
| accounts (`TX2_ACCOUNT_CLAIMS=1`) | 73 / 73; 73 | 4 = 4 | 2 = 2 |
| import (`TX2_IMPORT_WHOLE_SUBJECT=1 TX2_READ_SET_BOUND=1`) | 73 / 73; 73 | 4 = 4 | 2 = 2 |

73 is the 70 of `s3/idents.clj` plus account-claims' 3 (it loads at the first scope open on the base). **Nothing moved,
nothing missing, nothing new, in every setting; the functions written to the database are the same.** Why it holds: none
of the six namespaces carries quoted code with generated names, and every namespace that does loads in `main`'s `ns`
form, before the hook. The options that change when the six load on the base (account IDs, the import bound) are in
the table; replies were the same on both in every setting.

## Q5. Options off: the stored log, the replies and the key store

`b2-keys/paired.clj` (the key gate's workload: seeds, saves on both writers, removals, a ticketed derived write, a
refused one, an import replay refused by its removed field, reads; unsealed then sealed; file authority, shred grace 0),
started after `serve!` (`review1/serve-first.clj`), so the pin's hook had run before the first request and the base had
loaded none of the six. Every option off.

| Run | Unsealed: datoms, native log SHA-256 | Sealed: datoms, native log SHA-256 | Replies | Key store after a shred pass |
| --- | --- | --- | --- | --- |
| with removals, base | 651, `e81759e2…` | 696, `1b8f96c1…` | | 0 and 5 key files |
| with removals, pin | 651, `e81759e2…` | 696, `1b8f96c1…` | identical | identical |
| no removals, base | 647, `c4e1b6b9…` | 697, `1d30d5f1…` | | 0 and 10 key files |
| no removals, pin | 647, `c4e1b6b9…` | 697, `1d30d5f1…` | identical | identical |

The read digests match too (`394f4f90…`, `502a3e9b…`). **Identical in all four pairs.**

## Q6. The test (`lr1/race.clj`)

Read, not rerun (its cases are deterministic and their outcome follows from the code):

- **`lost-once`, `lost-always` on the base** fail for a planted reason, not the race: they create the namespace and
  intern a function that throws the same `IllegalStateException` text an unbound call throws. That is a fair model of
  the state, and the answers it produces (500 `GatewayError`; Jetty's page) are the answers the race produces (my
  `fleet.clj` run below saw both through real HTTP).
- **On the fix the same two cases attack nothing:** the hook loads `reply` first, so `planted` is false and the request
  runs on a loaded namespace. They show only that `reply` is loaded after the hook, which `inventory` already shows.
- **`loop` with `LR1_HOOK=1`** runs the hook in the main thread before the threads start each round, so no thread can
  meet a load; 0 of 1,600 is certain by construction.
- **No case goes through `serve!`.** Every case and `idents-hook.clj` call `main/load-answer-path!` themselves. Remove
  `(load-answer-path!)` from `serve!` and every `lr1` case still passes. The fix is a call site; the gate does not test
  the call site.

What it lacks, and what `review1/` adds:

| Gap | Added |
| --- | --- |
| the race on a read route and on a removal-free write route | `fleet.clj` and `served.clj` send four kinds at once: the protection declaration, a read (`/read`), a fence (`/fence`, a write route with no removal) and a save (`/transact`) |
| the worst case impossible, not merely unobserved | `served.clj` watches `main/jetty-server` (set by Jetty's configurator, before the server starts) and records every lazily resolved symbol not bound at that moment; with the hook it must be none (except `layout-replay/run!`, one thread). A bound var stays bound and nothing in the gateway unloads a namespace, so no lookup after the first accept can find a var unbound |
| a first request while `serve!` is still starting | `served.clj`: client threads hammer the port before `serve!` is called, in a fresh JVM, nothing unloaded or planted |
| the entry points that skip `serve!` | `fleet.clj`: the failover gateway and the dedicated reader, started as their launchers start them |

`served.clj`, 4 fresh JVMs per build, 16 client threads each connecting before `serve!` is called (267 to 1,395 refused
connections per trial before the first accept, so the first requests met the first accept):

| Build | Lazily resolved symbols unbound at Jetty's first accept | Answers | Answered otherwise |
| --- | --- | --- | --- |
| base `65a851d1b` | 14 in every trial (`reply`, `outcome`, `failures`, `key-pool`, `import-bound`; `account-claims` was loaded by the scope's open before `serve!`) | 256 | 0 |
| pin `c0baf88f5` | **0 in every trial** (only `layout-replay/run!`, the named exception) | 256 | 0 |

The base's 256 correct answers show what the builder's page also says: in a genuine start the race is rare (4 trials do
not hit it; `fleet.clj`'s 299 unloaded rounds did). The structural check is what separates the builds: it fails on the
base in every trial and holds on the pin in every trial, and with nothing unloaded afterwards it makes every-lookup-lost
impossible on the `serve!` path rather than merely unobserved.

## Q7. Can an answer still carry an exception's class or message?

`review1/reply-throws.clj` on the pin: a gateway started by `serve!` (hook in force) behind a real Jetty, a lean scope
with a protection declaration, one request per case.

| Case | What fails | Answer |
| --- | --- | --- |
| R0 control | the read's storage call throws an untyped exception carrying a marker | 400 JSON `GatewayError`, the fixed text, no marker |
| R1 | `failures/note!` throws (it is what `reply/hidden` calls for every untyped failure) | **500 `text/html`, Jetty's page titled `java.lang.IllegalStateException: note failed MARKER-R1-NOTE`** |
| R2 | `reply/message` throws, on a typed refusal (the second, different protection declaration) | **500 `text/html`, Jetty's page titled `java.lang.IllegalStateException: reply failed MARKER-R2`** |
| R3 | a route throws `ex-info` with a `:code` that is not a string (an object), so it is not typed | 400 JSON `GatewayError`, fixed text (note! wrote its line) |

R1 and R2 inject the failure (`alter-var-root`); R3, the one failure I could build without injecting into the reply
path, held. So with the hook the load race can no longer produce Jetty's page on the `serve!` path, but the three
catches that build the answer (`route-handler-routed`, `route-handler-guarded`, `handler`) all call the same
`reply/message`. When that function fails, it fails in all three, and the exception leaves the handler: Jetty prints its
class and message. This is the same mechanism as the builder's `lost-always` with a different cause, and it predates
this fix (the code is identical at `65a851d1b`).

Not a finding of this fix, and by design: a 503 `OutcomeUnknown` answer names the failure's class in `cause`
(`outcome/kind`, S5 R2-8).

## Q8. The removal branch's second commit

On `origin/exp/DX-ERA6-stamp-from-answers` (`d76b55e68`, built on `65a851d1b`), the removal line resolves lazily, beside
the six: `removal-commit` (51 sites), `removal-repair` (3), `removal-ack` (3), and `main`, `stats`, `removal-scope`
(loaded by `main`). Several of them run on the key-shred worker (`envelope`: `removal-repair/shred-after-failure!`,
`removal-commit/complete-stale!`). `removal-commit` holds a stored function (`d/function` at its line 505) and says it
is "loaded on first use, so a gateway without the option loads none of this"; the hook would load it always. So "one more
site" understates it: three namespaces, 57 sites. The second commit must show:

1. the hook's list extended to every namespace the merged source resolves lazily and `main` does not load
   (`removal-commit`, `removal-repair`, `removal-ack`), each other exception named with its reason
   (`layout-replay`: one thread);
2. `review1/inventory.clj` on the merged head: every lazily resolved symbol bound after the hook, except the named
   exceptions;
3. the stored-function identities after a served start (`review1/idents-served.clj`: the variables and the functions
   actually installed) against the one branch, in every writer setting and with each removal option on
   (`TX2_REMOVAL_PER_ACCOUNT`, `TX2_REMOVAL_SUBJECT_CHECK`, `TX2_REMOVAL_WORKER_COMPLETE_MS`), in particular
   `removal-commit`'s own stored function loaded at start against loaded at the first removal;
4. no load-time effect of the three namespaces (no `defonce`, `alter-var-root`, thread or connection at load; my grep
   finds none, `removal-commit`'s threads are `future`s inside a request). One change it must state:
   `removal-commit` parses `TX2_REMOVAL_WAIT_MS`, `TX2_REMOVAL_TEST_PAUSE_MS` and `TX2_REMOVAL_WORKER_DATABASE_WIDE` at
   load, so a bad value would stop the gateway at start instead of failing its first removal;
5. the paired native log after `serve!` (Q5's form, not `paired.clj` alone) with removals and without;
6. the same hook call on the entry points of F1, so the removal line's lookups are covered on failover B as well.

## What held

- On the `serve!` path, every lazy lookup's target is in `main`'s `ns` form or in the hook (Q1). Nothing runs gateway
  code beside the hook (Q2). No side effect at load beyond account-claims' wrappers (Q3).
- Identities and installed stored functions are equal in 12 settings (Q4). The paired log, replies and key store are
  identical after `serve!` (Q5). None unbound at first accept on the pin in 4 of 4 trials, 256 of 256 answers as
  expected (Q6).
- A route's untyped exception answers the fixed text (Q7 R0). An exception whose `:code` is not a string is answered
  the same way (R3).
- Every symbol resolved lazily exists in its namespace (none would resolve to nil).

## Not tested

- The PostgreSQL authority: the key-pool path, and the paired workload on PostgreSQL. The file authority only.
- `ha-shared` was not run. F1 for it rests on reading `-main` (`create-scope!` loads `account-claims` only, then
  `run-jetty`).
- The account-ID setting turned on and a scope reopened under it, the path where account-claims' install wrapper
  rewrites. Q4's `accounts` setting opens scopes with the option allowed but the setting absent.
- Tracing on (the trace flush thread), `TRIPLEX_LAYOUT_REPLAY`, the Java 25 runtime, a real transactor. Every run used
  `datomic:mem`.
- `lr1/race.clj` was read, not rerun.
- I counted account-claims' wrapper layers after one concurrent pair only. The 35 of 60 counts double loads of the
  file, not double wrappers.
- The removal branch merged with this fix. Q8 lists what its commit must show; I ran nothing on it.

## Log

- 2026-11-30 10:20 EST start; images built 10:27. Waits for a heavy slot passed 15 minutes three times: the hook case
  waited from about 10:35 to 11:17, the base identities from 11:18 to about 11:42, and the base paired and start-up step
  from 11:44 to about 11:55. Four slots were held by other builders' gates throughout. I had no channel to the
  orchestrator for the one-line notes; they are recorded here instead.
- Cleanup at 11:58 EST: no container and no volume with holder label `DX-LR1R` or name prefix `tx2-dxlr1r` (every case
  ran with `--rm`). The two images stay for reuse: `tx2-dxlr1r:pin-c0baf88f5` (`sha256:1ed3c99e…`) and
  `tx2-dxlr1r:base-65a851d1b` (`sha256:d7c61ac1…`). Every layer below the gateway is the shared runtime image's.
