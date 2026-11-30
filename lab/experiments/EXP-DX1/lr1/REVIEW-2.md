# DX-LR1R, second review: the load race fix completed on every entry point (DX-LR2)

Reviewed: `origin/exp/DX-LR2-answer-path-entry-points` at `9810097d1`, against the one branch `65a851d1b`. It answers
`lr1/REVIEW-1.md`'s F1 to F4. Work on 2026-11-30 from 12:59 EST. Tests in `lr1/review2/`; `lr1/review1/` reused
unchanged (byte for byte the same on the pin).

## Verdict

**Fit to merge into the one branch on one condition (F6, three lines in a file this branch already touches). The load
race is closed on every entry point, and nothing else changed.**

- **F1 closed.** My own search finds the same entry points as the builder. Each one I ran has every lazily resolved
  symbol bound at its first accept: the failover gateway, the dedicated reader, `serve!` (2 of 2 fresh JVMs) and a
  deployment-style `bin/run -m triplex.gateway.ha-observer` (3 processes, 48 of 48 typed answers). The gate's entries
  step holds for all seven: 0 unbound at `run-jetty`, 27 in the control. The check at `run-jetty` is as strong as mine
  at the first connection, and stricter.
- **Ruling on the loops: the restart form is the right standing form.** In product code, nothing unloads a namespace or
  unbinds a var after start. My unloading loop's wrong answers on the head (13 of 4,800 here, 19 for the builder, all
  JSON) are an artifact of the loop. The restart loop: 0 of 4,800, also on the PostgreSQL authority. Load-race 503s to
  decided refusals cannot occur on the head; the one future source is the removal line's lazy namespaces until they
  join the hook.
- **F2 closed.** With `(load-answer-path!)` deleted from `serve!`, the `lr1` phase exits 1: 14 unbound at the first
  accept in 2 of 2 trials, and the `main` entry fails. Clean, it exits 0.
- **F3 closed.** 0 of 100 rounds with a double load (was 60 of 60).
- **F4 closed on `main/handler`.** Its last guard answers byte for byte the product's error JSON, even when the logger
  throws inside it.
- **F6 (medium, not introduced here): F4 is not closed on `ha-observer`'s own routes.** One malformed request to
  `/ha1/<db>/operations` on a failover B gateway gets Jetty's HTML page with `java.lang.AssertionError: Assert failed:
  (and (vector? ids) …)`, with no injection.
- **Unchanged behaviour:** 73 of 73 identities and every installed stored function equal in 12 settings. Native log,
  replies and key store identical after a served start, in all four pairs. Suites identical to the base: 92 tests,
  236,380 assertions, 0 failures, 1 error (feed-test `http-route`, the known one); `sweep-shapes-test` 1 test, 89
  assertions, 0 and 0.

**Condition (F6):**
1. In `ha-observer/-main`, its wrapper answers the same literal fixed JSON for any `Throwable` its `/ha1` branch
   throws, and logs inside its own `try`.
2. `operations` refuses a bad `ids` with a typed 400 instead of `assert`.
3. `review2/observer-throws.clj` joins the gate's `throws` step, with `:leaking []` required.

**Recommended, may follow (F5, low):** the static inventory's four blind spots.

**The standing gate the merge agent adds** (one command, one exit code; run in a checkout of the merged head, in the
main checkout's lab VM):

```
DOCKER_HOST=unix://<lab VM socket> B2_GATE_PHASES="paired suites lines lr1" \
  node lab/bin/heavy.mjs --label DX-LR-gate -- bash lab/experiments/EXP-DX1/b2-keys/gate.sh <new absolute dir> 65a851d1b
```

It exits 0 only when:
- **paired:** native log, replies and key store are identical after `serve!`;
- **suites:** the suites end exactly as the base's;
- **lines:** the reply checks pass on both authorities;
- **lr1** (all eight steps by default): static, race, inventory, served, entries, hook2, throws (with F6's case
  added) and idents.

About 30 minutes on the Mac, about 55 JVMs. I ran `lr1` (without `idents`) through this script, clean and mutated.
Its `idents` and `paired` files I ran through my own steps, and `suites` through the same form.

## How this review ran

- **Images by ID.** `tx2-dxlr1r:pin-9810097d1` (`sha256:0f6bd20d1ad0…`): the runtime image `tx2-datomic:1.0.7745-da00`
  (`sha256:21a67288…`) with `/opt/gateway` replaced by the pin's gateway directory (tree `9b530971…`, the same tree as
  the builder's `0e49305ff`). The base `tx2-dxlr1r:base-65a851d1b` (`sha256:d7c61ac1…`) from review 1, reused; the
  base's identities and paired logs from review 1's archive (same image, same files) were reused, not rerun.
- **The key gate itself** ran from a detached checkout of the pin, as the merge agent will run it (it mounts source on
  the runtime image).
- One fresh JVM per case, `datomic:mem` unless stated, one ordinary heavy token per step, containers
  `tx2-dxlr1r-…`, holder label `DX-LR1R`. Times are diagnostic. None of the builder's gate results is used as
  evidence.

## Findings

### F6 (medium; not introduced by this branch, but F4 is not closed without it): `ha-observer`'s own routes answer Jetty's page

- **What:** `ha-observer/-main` hands Jetty its own wrapper of `main/handler`. Its `/ha1/<db>/(state|sync|operations)`
  routes are answered outside `main/handler`'s new last guard, by a `(catch Exception …)` that calls `reply/hidden`.
  Three things leave the handler, and each time Jetty answers its HTML page with the exception's class and message:
  - an `Error`, such as the `assert` in `operations`, or an `Error` from storage;
  - `reply/hidden` throwing;
  - `failures/note!` throwing under it.

  This holds in both modes, so it covers every failover option B gateway and `ha1/stack.ts`'s observer gateways.
- **Reproduce:** `review2/observer-throws.clj` on the pin image with `-e HA1_FLEET_HTTP=1`. Case O1 needs no injection:
  `POST /ha1/<db>/operations` with `{"ids":"x"}`.
- **Numbers:** O1, O2 and O3 each answered 500 `text/html`. The titles were `java.lang.AssertionError: Assert failed:
  (and (vector? ids) (<= 1 (count ids) 512) (every? string? ids))`, `java.lang.IllegalStateException: note failed
  MARKER-NOTE` and `java.lang.StackOverflowError: MARKER-O3`. The other five cases through the same gateway (G1, G2,
  R1, R2, R5) answered JSON.
- **Smallest fix I would accept:**
  - in `-main`, catch `Throwable` around the wrapper's `/ha1` branch and answer the same literal JSON as `handler`'s last
    guard, logging inside its own `try`; one shared function in `main` for that literal is better than a copy;
  - replace the `assert` with a typed 400;
  - add the case to the gate's `throws` step.

### F5 (low): the static inventory has four blind spots

- **What:** `lr2c/inventory.py` caught a new `run-jetty` file and a new lazily resolved symbol. It missed four other
  plants (Q1):
  - a `#(jetty/run-jetty …)` on a line that begins with `#`, which it skips as a comment;
  - a Jetty `Server.` started directly;
  - `(map requiring-resolve …)`;
  - `(require …)` followed by `(resolve …)`.
- **Smallest fix:**
  - in `.clj` files, skip only lines that begin with `;`;
  - add `jetty.server.Server` construction to the listener pattern;
  - match `requiring-resolve` anywhere, not only in call position;
  - fail on `resolve`, `ns-resolve`, `find-var` and a `require` inside a function in the gateway's non-test sources,
    outside an allow-list of today's sites (review 1's table).

  Optionally, also fail on `remove-ns`, `ns-unmap`, `.unbindRoot` and `:reload` in the gateway sources. That turns the
  assumption both run-time checks rest on ("nothing unbinds") into a checked one.

### Seen, outside this review's scope (for the orchestrator)

- **Option B's fleet gateways never start the key-shred worker.** In fleet mode `ha-observer` runs Jetty without
  `serve!`, and `envelope/start!` is called only from `serve!` (and `erase1.clj`). So option B's gateways never start
  the worker that deletes a published removal's keys after the grace and refills the key pool. The gate's entries step
  shows it too: `fleet` has `:worker-started false`. The code is the same at `65a851d1b`. Unless another process of an
  option B deployment runs that worker, keys of removals on request would outlive their grace there. Worth a look by the
  removal line.
- **A request body that is not JSON, sent to `/transact`, answers 503 `OutcomeUnknown`** (`race.clj`'s `hooked` case,
  `:bad-json`). Nothing reached Datomic, but `outcome/decided?` does not recognise a parse failure, so it is answered as
  unknown by the S6 rule. The behaviour predates this branch and is unchanged by it.

## Q1 (F1). Every entry point, the check at `run-jetty`, and the static inventory

**My own search finds the builder's set and nothing more.** I searched the pin for `run-jetty`, `ServerSocket`,
`HttpServer`, `run-server`, `jetty.server.Server`, aleph, http-kit and undertow in Clojure, TypeScript, JavaScript,
shell and Python files. I also listed every `-m triplex.gateway.…`, `bin/run -i …` and `"-i"` in the launchers, every
`-main` in the gateway sources, and every caller of `envelope/start!`:

- **`serve!`, reached three ways:** `-m triplex.gateway.main`, `ha-observer` without `HA1_FLEET_HTTP`, and
  `thin1/slot.ts`.
- **Five places that start Jetty for gateway code themselves:** `ha-observer`'s fleet branch, `ha-shared`, the engine's
  reader body, `erase1.clj`'s arm without a scope, and `seed-smoke.clj`. All five now call the hook first. These are the
  builder's seven cases, counting `serve!` and the observer's non-fleet mode as one each.
- **Two test servers:** `n1-keys/replies2.clj` and `n1r/replies2.clj`.
- **The other `-main`s and `-m` launches are tools and tests.** Some of the namespaces launched do not exist (`retention`,
  `field-probe`, `native-cost`: `w1/group/local.ts`'s own). None starts a server.
- **The TypeScript `HttpServer` hits are Effect's.** No REPL server (nREPL, `clojure.server.repl`) exists anywhere.
- **Three test harnesses start the key-shred worker without the hook:** `imp2/removal_gate.clj`, `n1-keys/pool.clj` and
  `b2r/scenarios.clj`. These are tests, not entry points. Their worker can meet the lazy path beside their own calls,
  which is a source of flakiness, not of product answers. Not a finding.

**`ha-observer`'s hook is first in `-main` on both paths.** `(main/load-answer-path!)` is the first form, before the
`let` and `with-redefs`. The fleet path calls `run-jetty` right after. The other path calls `main/-main` → `serve!`,
whose own call is a no-op. Checked at run time below.

**The check at the `run-jetty` call is at least as strong as mine at the first connection, and stricter.** Nothing
accepts before `run-jetty`, and nothing in the gateway unbinds a var (Q2). So a symbol bound at the call is bound at
every accept. The reverse does not hold: the check would also fail a design that loads between `run-jetty` and the
first accept, which mine would pass. It has two limits:
- it sees only servers started through the `ring.adapter.jetty/run-jetty` var;
- it fails safe when an entry point never reaches that call (`:ok` needs `:stopped-at-run-jetty`).

The static inventory is what has to catch a server started another way. Below, it does not always.

**My run-time results on the pin** (image built from `9810097d1`):

| Entry point, started as its launcher starts it | Lazily resolved symbols unbound at the first accept | Requests |
| --- | --- | --- |
| failover gateway, `ha-observer/-main`, `HA1_FLEET_HTTP=1` (`review1/fleet.clj`) | only `layout-replay/run!` (the named exception) | below |
| dedicated reader, the body `engine.mjs` writes (`review1/fleet.clj`) | only `layout-replay/run!` | — |
| `-m triplex.gateway.main` via `serve!` (`review1/served.clj`, 2 fresh JVMs) | 0 (excluding `layout-replay/run!`) | 128 of 128 as expected |
| **`bin/run -m triplex.gateway.ha-observer 8080` in its own JVM, `HA1_FLEET_HTTP=1`, `v2/fleet.ts`'s Java options (`review2/deploy-start.sh`, 3 fresh processes)** | (from outside) | **48 of 48 typed JSON**, the same answer per kind in every process |

The deployment-style start used `v2/fleet.ts`'s environment, which sets no removal authority. So the protection
declaration answers 503 `ErasureFrontierUnavailable` in every one of its 12 answers: typed, with `cause`
`clojure.lang.ExceptionInfo` (the by-design class name of S5 R2-8). Fence answered 400 `InvalidValue`, read 400
`GatewayError` and save 400 `TransactionRejected`, 12 each. No HTML.

**Static inventory (`lr2c/inventory.py`), planted on an export of the pin (`review2/plants.sh`):**

| Plant | Caught? |
| --- | --- |
| a new gateway file with `(jetty/run-jetty …)` | **yes** (exit 1, NOT CLASSIFIED) |
| a new lazy symbol, `(requiring-resolve 'triplex.gateway.reply/lr1r2-new)` in `storage.clj` | **yes** (exit 1, new symbol) |
| in `ha_shared.clj`, a second server written `(def start` / newline / `  #(jetty/run-jetty …))` | **no** (exit 0): a line that begins with `#` is skipped as a comment, and in Clojure `#(` starts an anonymous function |
| a new gateway file starting Jetty directly, `(doto (org.eclipse.jetty.server.Server. 8090) (.start))` | **no**: not in the pattern |
| `(map requiring-resolve '[triplex.gateway.x/f])` | **no**: only `(requiring-resolve ` in call position is matched |
| `(require 'triplex.gateway.x)` then `((resolve 'triplex.gateway.x/f))` inside a function | **no**: `require` and `resolve` are not checked |

The baseline on the same export passes (9 files, 10 sites; 62 sites, 34 symbols), and so does the export after every
plant is undone. This is F5 below (low).

## Q2. Ruling on the two race loops

**Ruling: no. Once a gateway has started, nothing in the product can unload one of those namespaces or unbind a var
again. My loop's wrong answers on the head are an artifact of the loop. The restart form is the right standing form,
and `review1/fleet.clj` stays as evidence of what it measured.**

The case for each path the question names:
- **Reload.** The gateway sources contain no `remove-ns`, `ns-unmap`, `.unbindRoot`, `:reload` or REPL server (grep of
  the pin), and no launcher starts a socket REPL. Even a `(require … :reload)` would not unbind anything: loading a file
  again re-binds vars that are already bound, so only a var new to that file could be met unbound.
- **A failover promotion in the same process.** There is none. Option B's standby writer is another process
  (`pair.ts`: `this.nextWriter ||= await this.gateway("write-b", …)`, started with `-m triplex.gateway.ha-observer`),
  so it runs the hook at its own start.
- **A redefinition by a lab tool.** `with-redefs` and `alter-var-root` replace a root; they never unbind it.
  `ha-observer` redefines `main/handler` for its whole life, and the option namespaces re-point hooks at load. The only
  code that unloads is test code (`race.clj`, `review1/fleet.clj`, `lr2c/fleet-restart.clj`), never in a served
  process.
- **The removal line's later namespaces: yes, until its second commit.** `removal-commit`, `removal-repair` and
  `removal-ack` load lazily at first use on a running gateway. Their first concurrent use can meet a var unbound: the
  same race in new namespaces. The pinned head has none of them. Review 1's Q8 conditions stand for that commit.

**Measured on the pin** (300 rounds × 16 threads, the same four failing requests):

| Loop | Wrong answers of 4,800 | Of which HTML or exception text |
| --- | --- | --- |
| `review1/fleet.clj` (unloads `reply`, `outcome`, `failures` under the running gateway) | 13: 10 reads and 1 declaration 500 `GatewayError`, 1 fence and 1 save 503 `OutcomeUnknown` | 0 |
| `lr2c/fleet-restart.clj` (restarts the gateway through `-main` each round) | 0, and 0 of 300 starts with a symbol unbound | 0 |

Round 0, the process's genuine first use, was right in both: 16 of 16. The builder's 19 and my 13 are the same
artifact: a namespace removed under a live server is loaded again by the next concurrent lookup, which is the lazy race
itself and can only be reached by removing the namespace. The last guard now turns every such case into JSON (F4), so
none carries text.

**Can the 503 `OutcomeUnknown` answers to decided refusals still occur on the head?**
- **By the load race, on no path.** On the pin, `fence!`, `route-status` and `decided?` (and `account-claims/check-ids!`
  under `fence!`) could be met unbound at first use. The resulting `IllegalStateException` has no status, so
  `write-status` ruled it unknown. On the head, every entry point binds all of them before its first accept, and
  nothing unbinds them.
- **What remains is the product's own rule (S6).** A failure that `outcome/decided?` does not recognise is answered 503
  by design. That does not depend on load order.
- **The one future path:** the removal line's namespaces, until they join the hook.

## Q3 (F2). With the hook's call deleted from `serve!`, the `lr1` phase fails

`review2/gates.sh` runs the key gate from a detached checkout of `9810097d1`, on the gate's own runtime image with
mounted source, as the merge agent will:

| Run | Steps | Result |
| --- | --- | --- |
| clean, 13:09 to 13:19 EST | `static race inventory served entries hook2 throws` | **exit 0**. static: 9 files and 10 listener sites, all classified; 62 lazy sites and 34 symbols, none new. race: every case as expected on both. inventory: only `layout-replay/run!` unbound after the hook. served: 0 unbound at first accept, 64 of 64 in 2 of 2 trials. entries: 7 of 7 with 0 unbound at `run-jetty` (control: 27 unbound after `main` loads). hook2: 0, 0, 0. throws: 4 JSON, none with text |
| `(load-answer-path!)` deleted from `serve!`, 13:40 to 13:41 EST | `static served entries` | **exit 1**. served: 14 unbound at the first accept in 2 of 2 trials (`:ok false`). entry `main`: unbound at `run-jetty`. observer, fleet, shared, reader, erase1 and seed-smoke held (they call the hook themselves). static passed, as it should: it checks listeners and lazy symbols, not the call. Restored afterwards; the checkout was clean again |

**Two trials instead of four: acceptable.** The check that decides is structural. The set of symbols unbound at the
first accept follows from the order of the code, not from timing: 14 on the mutation in every trial, 0 on the pin in
every trial. One trial would already decide; the request burst in the same file is a bonus, not the test.

**Reading summary fields instead of `:ok`: acceptable.**
- `lr1_fields` takes the first line with the exact prefix. An empty line fails every field, so a crashed run fails.
- The fields are exact text with their separator (`:double 0,`, `:claims-double 0,`, `:c-lost 0,`,
  `:json-answers 4,`, `:html-or-exception-text []`). Only arm `hook`'s line is read for hook2.
- `served.clj` and `entry-points.clj` are still read by `:ok`, which in those two files is not true by construction.

Two notes for whoever maintains it:
- **The race step's base `loop` case passes whether or not the race shows.** In the clean run it answered 0 wrong of
  1,600 on the base. It is a control, not a gate.
- **`static` passes on the mutation by design:** it cannot see a deleted call. The run-time steps are what catch it.

## Q4. F3 (the lock) and F4 (the last guard)

**F3 holds.** `review1/hook2.clj` on the pin, 100 rounds per arm. In each round two threads run the hook while a third
resolves and calls `reply/message`, all three released together:

| Arm | A file loaded twice | `account_claims.clj` loaded twice | Third thread found the var unbound | Wrapper layers after a two-thread pair |
| --- | --- | --- | --- | --- |
| the pin's own hook (`REQUIRE_LOCK`) | 0 of 100 | 0 of 100 | 0 of 100 | 1 |
| review 1's `locked` arm | 0 of 100 | 0 of 100 | 0 of 100 | 1 |

On `c0baf88f5`'s plain `require` it was 60 of 60 and 35 of 60 (review 1).

**F4 holds on `main/handler`.** `review1/reply-throws.clj`, R0 to R3: four answers, all JSON with the fixed text. R1
(`failures/note!` throws) and R2 (`reply/message` throws) now answer 500 JSON `GatewayError`; on `c0baf88f5` they got
Jetty's HTML page. `review2/observer-throws.clj` sends requests through the failover gateway's real Jetty:

| Case | Answer |
| --- | --- |
| G1 `trace/handler` throws, so the last guard answers | 500, body **byte for byte** `(main/response 500 {:code "GatewayError" :message reply/fixed})`'s: `{"code":"GatewayError","message":"The gateway could not complete the request"}` (Jetty sends the header as `application/json;charset=utf-8` for every answer, this one included) |
| G2 the same, and `failures/note!` throws inside the guard | the same fixed JSON |
| R1, R2 through the failover gateway | 500 fixed JSON |
| R5 a typed refusal (an `ExceptionInfo`) whose `getMessage` throws | 400 fixed JSON |
| **O1 `POST /ha1/<db>/operations` with `"ids": "x"`, no injection** | **500 `text/html`, Jetty's page titled `java.lang.AssertionError: Assert failed: (and (vector? ids) (<= 1 (count ids) 512) (every? string? ids))`** |
| O2 `GET /ha1/<missing db>/state` with `failures/note!` throwing (its catch calls `reply/hidden`) | 500 `text/html`, `java.lang.IllegalStateException: note failed MARKER-NOTE` |
| O3 `/ha1/<db>/operations` where the storage lookup throws an `Error` | 500 `text/html`, `java.lang.StackOverflowError: MARKER-O3` |

**O1 to O3 are F6 below.** `ha-observer` wraps `main/handler` in its own function (`with-redefs`), and Jetty is handed
that wrapper. This holds in both modes: the fleet branch passes `main/handler`, and `serve!` gets `handler`, both read
inside the `with-redefs`. The `/ha1/<db>/(state|sync|operations)` routes are answered by the wrapper itself, outside
`main/handler`'s last guard. Their catch is `(catch Exception …)` and calls `reply/hidden`. An `Error` (O1's `assert`,
O3), or a throwing `reply/hidden` (O2), leaves the handler, and Jetty prints the class and message. O1 needs no
injection: one malformed request on the gateway's own port is enough. The code is the same at `65a851d1b`; this fix
does not introduce it, but its F4 last guard does not cover it.

## Q5. Unchanged behaviour

**Identities.** `review1/idents-served.clj` ran on the pin image in 12 settings: the gate's eleven plus import. The base
side is review 1's runs on the same base image with the same file. Each run does `serve!` first, then a fresh
gateway's first requests, then dumps the variables and the stored functions actually installed.
- **Variables:** 73 of 73 equal in all 12 settings, with 0 differing, 0 missing and 0 new.
- **Installed functions:** equal in every scope (lean 3 to 6 per setting, legacy 1 to 4).
- **Replies:** the same on both sides.
- **The gate's own run:** its `idents` step (24 JVMs) was not repeated. Its files are byte for byte these (`review1/`).

**Every option off, after a served start** (`b2-keys/paired.clj` after `review1/serve-first.clj`, file authority,
shred grace 0):

| Run | Unsealed: datoms, native log | Sealed: datoms, native log | Replies | Key store after a shred pass |
| --- | --- | --- | --- | --- |
| removals, base / pin | 651 / 651, `e81759e2…` both | 696 / 696, `1b8f96c1…` both | identical | identical (0 and 5 key files) |
| no removals, base / pin | 647 / 647, `c4e1b6b9…` both | 697 / 697, `1d30d5f1…` both | identical | identical (0 and 10 key files) |

Read digests `394f4f90…` and `502a3e9b…` on both. On the pin `LR1R_SERVED_FIRST` shows the hook ran before the
workload; on the base, seven namespaces were still unloaded.

## Q6. What the builder did not test

- **The race loop on the PostgreSQL authority** (`review2/steps.sh pg`: postgres by ID on its own network, tmpfs,
  `TRIPLEX_ERASURE_JDBC` and a throwaway wrapping key). `lr2c/fleet-restart.clj` gave **0 wrong of 4,800 and 0 of 300
  starts with a symbol unbound**. Its expected answers are the typed four; the first declaration was accepted through
  the SQL authority, since `privacy` takes the SQL path whenever `TRIPLEX_ERASURE_JDBC` is set. `review1/served.clj`,
  one trial: 0 unbound at the first accept, 64 of 64 as expected.
- **`ha-shared` serving real requests** (`review2/shared-serve.clj`, `-main` as `ha1/stack.ts` starts it):
  - 28 lazily resolved symbols unbound before `-main`, 0 at its first accept;
  - `/health` 200, a state read 200, and a typed refusal 409 `AdminRequired`;
  - **16 untyped failures at once, the process's first: 16 of 16 answered 409 `SharedTransactionError` with the
    fixed text**;
  - with `failures/note!` throwing under `reply/hidden`, the answer was 500 `text/html`, `java.lang.IllegalStateException:
    note failed MARKER-SHARED`. That is F6's mechanism in the HA lab's own handler, whose catch is also
    `(catch Exception …)` with no outer guard. It is the lab, not option B, so it is not a condition; the same small
    fix applies.
- **A real failover option B start:** `bin/run -m triplex.gateway.ha-observer 8080` in its own JVM, in three fresh
  processes, driven from outside by 16 concurrent `curl` processes: 48 of 48 typed JSON (Q1). This is the command and
  Java options `hasync1/v2/fleet.ts` gives its gateways. I did not run `pair.ts` or `fleet.ts` themselves. They bring up
  a two-site stack (PostgreSQL replication, two transactors, the supervisor), which is not cheap on the Mac. Their
  gateway command is the one above (`pair.ts` 715-734, `v2/fleet.ts` 224-235).

## The draft (`775f18ace`, `2b5edcb67`, `a2251197b`): what survives, and whether it is wrong

Surviving in the final tree:
- the hook's requires under `REQUIRE_LOCK`;
- the last guard's literal fixed text (the builder turned the draft's `(response 500 …)` into a literal map with the
  same body and content type);
- the hook first in `ha-shared/-main`;
- the line in the engine's reader body;
- the hooks in `erase1.clj` (before `envelope/start!`, in the arm without a scope) and `seed-smoke.clj` (before
  `run-jetty`).

Rebuilt by the builder: the `ha-observer` placement, now first in `-main`; `gate.sh`; and `review1/`, now byte for
byte `61aa52079`. **None of what survives is wrong.**
- **Lock and literal:** I tested both (Q4). G1 shows the literal is byte for byte what `main/response` would produce.
- **The hook lines:** each runs before its file's first accept or worker start. The gate's entries step shows this for
  all seven, and my own runs for the failover gateway, the reader, `serve!` and a deployment-style start.
- **One change of behaviour, intended and harmless:** the last guard no longer passes a typed refusal's own message.
  Only an exception thrown by the trace wrapper, or by `route-handler-guarded`'s own catch, reaches it, so a typed
  refusal there now answers the fixed text.
- **The draft's lab changes that were reverted are absent from the final tree:** `lab/config/datomic/` is the same as
  the base's.

## Not tested

- **The launchers `hasync1/pair.ts` and `hasync1/v2/fleet.ts` themselves.** Their gateway command was run in its own
  JVM instead (Q6).
- **The key gate's `lines` phase.** I recommend it in the standing gate, but did not run it. Its replies files are
  unchanged by this branch, and Q4 covers the same answers through Jetty. Nor did I run the gate's `b2`, `scenarios`,
  `fuzz` or `n1` phases.
- **The gate's own `idents` and `paired` steps.** Their files ran through my steps, and the base side came from review 1
  on the same image.
- **`erase1` and `seed-smoke` outside the gate's entries step.** They are lab servers.
- **The paired workload on the PostgreSQL authority.** The PostgreSQL run covered the race loop and one served trial.
- **Tracing on, Java 25, a real transactor.** Everything ran on `datomic:mem`.
- **The removal branch merged with this one.** Review 1's Q8 conditions stand.

## Log and cleanup

- **Timeline:** 2026-11-30 12:59 EST start; pin image built 13:04; cases 13:09 to 13:13; clean gate 13:09 to 13:19;
  PostgreSQL step to 13:22; identities and paired to 13:27; suites to 13:40; mutated gate 13:40 to 13:41; `ha-shared`
  to 13:51. Two of my runs failed on my own script (an arity slip in `shared-serve.clj`, then a leftover name); both were
  fixed and rerun.
- **Waits:** no wait for a slot passed 30 minutes, so no line went to the orchestrator.
- **Cleanup at 13:51 EST:**
  - no container, network or volume with holder label `DX-LR1R` or name prefix `tx2-dxlr1r`;
  - the detached checkout of the pin is removed (`git worktree remove`);
  - review 1's `tx2-dxlr1r:pin-c0baf88f5` was removed at 13:02 after a listing showed no container using it;
  - two images stay for reuse: `tx2-dxlr1r:pin-9810097d1` (`sha256:0f6bd20d1ad0…`) and `tx2-dxlr1r:base-65a851d1b`
    (`sha256:d7c61ac15c1c…`);
  - the builder's `tx2-dxlr2c:head-0e49305ff` was not touched.
- **Evidence:** one compressed archive in the private evidence folder. The build context and the exported trees are
  deleted.

## Confirmation on `f260936bb` (code `2a60ceaf2`), 2026-11-30 14:40 to 15:05 EST

**Verdict: fit to merge into the one branch. F6 is closed. My REVIEW-2 condition is met. F5 is closed for the six plants
named; five more blind spots remain, low, and may follow. The key gate as one command exits 0.**

How this ran:
- **Images.** One new image from the pin, `tx2-dxlr1r:pin-f260936bb` (`sha256:0ad030ba5714…`, gateway tree `33147118…`,
  the same at `2a60ceaf2`); `tx2-dxlr1r:pin-9810097d1` was removed first. The kept base image was not needed: the gate
  mounts each side's source on the image it is given.
- **The gate:** run from a detached checkout of `f260936bb` with `DX_B2_IMAGE_ID` set to that image.
- **My `review2/` files on the pin** are byte for byte `b8be72fe0`'s (`git diff b8be72fe0 f260936bb` on them is empty).

1. **The product diff, read line by line** (`main.clj` +12/-9, `ha_observer.clj` +11/-3, `ha_shared.clj` +5/-1):
   - **`last-answer` is the old last guard, moved.** Its status 500, its header
     `{"Content-Type" "application/json; charset=utf-8"}` and its body
     `{"code":"GatewayError","message":"The gateway could not complete the request"}` are byte for byte `9810097d1`'s
     inline catch. Its log call (`failures/note!` inside its own `try`, place `handler` for the main gateway) is the same.
     So `handler` answers exactly as before, for a request that reaches the guard and for one that does not: its `try`
     body is unchanged.
   - **Against `65a851d1b`** (the one branch, whose guard called `reply/message`): an untyped throwable got the same
     bytes then, because `response` of the fixed text is what G1 compares, byte for byte.
   - **A typed refusal now gets the fixed text instead of its own message, but only if it reaches the guard.** Only the
     trace wrapper or `route-handler-guarded`'s own catch can throw past it, and neither throws typed refusals.
   - **`ha-observer`:** `(base req)` never throws, since it has its own guard. `/health` and the `/ha1` catch of
     `Exception` (503 `ObservationUnavailable`) are unchanged. Only what escaped before (an `Error`, a failing catch)
     changes, from Jetty's page to `last-answer`. A malformed `ids` changes from Jetty's 500 page to a typed 400
     `InvalidValue`.
   - **`ha-shared`:** its handler and its 409 answers are unchanged; only escapes now get `last-answer`.
2. **F6's cases, by the gate's `throws` step on the pin:**
   - **O1, the malformed `ids`, needs no injection:** 400 JSON `InvalidValue`, `ids must be a list of 1 to 512
     strings`.
   - **O2 (the logger throws under `reply/hidden`) and O3 (an `Error` from storage):** 500 JSON `GatewayError`, fixed
     text.
   - **G1:** byte for byte the product's error body.
   - **`ha-shared` with the logger throwing:** 500 JSON, the fixed text.
   - Nothing carries a class name or a message (`:leaking []`, 8 of 8 JSON).
   - **Eight malformed requests of my own on the three `/ha1` routes** (`review2/observer-malformed.clj`, no injection),
     all 8 answered JSON with no class name or message:

     | Route | Request | Answer |
     | --- | --- | --- |
     | state | body not JSON | 503 `ObservationUnavailable`, fixed text |
     | state | array nested 200,000 deep (the JSON reader overflows its stack: an `Error`, which on `9810097d1` reached Jetty's page) | 500 `GatewayError`, fixed text |
     | sync | database that does not exist | 503, fixed text |
     | sync | empty body | 503, fixed text |
     | operations | numbers as `ids` | 400 `InvalidValue` |
     | operations | 513 `ids` | 400 `InvalidValue` |
     | operations | the 200,000-deep array as `ids` | 500, fixed text |
     | operations | no body | 503, fixed text |
3. **F5:**
   - The inventory passes on the clean tree. `lr2c/plants.py` catches all nine plants, my four former blind spots among
     them.
   - **Five more plants of my own (`review2/plants3.py`, through its `check()`) all pass it unseen:**
     - a Jetty server built with `(new Server 8090)`;
     - `(clojure.core/requiring-resolve 'triplex.gateway.x/f)`;
     - `(map #'requiring-resolve …)`;
     - `(clojure.core/require 'triplex.gateway.x)` inside a function;
     - `(clojure.lang.RT/load "triplex/gateway/x")`.
   - **Why:** its word pattern refuses a preceding `/` or `'`, so the fully qualified and var-quoted forms are not
     counted, and `new` and `RT/load` are not in its patterns.
   - **Severity: low.** This is a tripwire for code not yet written, not a fault of the product.
   - **Smallest fix:**
     - let `clojure.core/` precede a form;
     - count `#'` references;
     - add `(new …Server` to the listener pattern and `RT/load` to the dynamic forms;
     - add these five to `plants.py`.

   This may follow the merge.
4. **The key gate as one command:**

   ```
   DX_B2_IMAGE_ID=<pin image> B2_GATE_PHASES="paired suites lines lr1" node lab/bin/heavy.mjs -- bash lab/experiments/EXP-DX1/b2-keys/gate.sh <dir> 65a851d1b
   ```

   It exits **0**:
   - **paired:** native log, replies and key store identical, with removals and without.
   - **suites:** base and this the same, 92 tests, 236,380 assertions, 0 failures, 1 error (feed-test `http-route`);
     `sweep-shapes-test` 1, 89, 0, 0.
   - **lines:** 10 of 10; `replies.clj` 9 (file) and 15 (PostgreSQL); `replies2.clj` 17 and 17; 0 failed.
   - **lr1:**
     - static: inventory OK, plants 9 of 9;
     - race: as expected;
     - served: 0 unbound at first accept, 64 of 64, in 2 of 2 trials;
     - entries: 7 of 7, 0 unbound at `run-jetty`;
     - hook2: 0, 0, 0;
     - throws: reply-throws 4 JSON, observer-throws `:leaking []`, ha-shared JSON;
     - idents: 73 of 73 equal, 0 differ, missing or new, with every installed function equal, in all 12
       settings (`LR1R_COMPARE OK`); account-claims' 3 keys equal loaded first and loaded by the hook. The gate's
       `dirty` file is empty and its source is `f260936bb`.

**`erase1.clj`'s `{"error": <message>}`: acceptable as a lab diagnostic.**
- Its `/erase1/*` routes answer only a POST carrying the run's token. Anything else gets 404 `NotFound`.
- Every other path falls through to `main/handler`, which has the guard.
- It binds to the loopback interface on bare metal (`DX_ERASE_BIND_HOST`).
- It is started only by the erasure lab's own driver (`erase1/local.mjs`), which reads the message. No v0.1 stack,
  playground or failover launcher starts it.
- **The ruling would change** if a product launcher ever started `erase1` or served its routes. The inventory's
  manifest names it, so that change would be seen.

**Cleanup at 15:05 EST:**
- no container, network or volume with holder label `DX-LR1R` (either key) or name prefix `tx2-dxlr1r`;
- the detached checkout is removed;
- two images stay: `tx2-dxlr1r:pin-f260936bb` (`sha256:0ad030ba5714…`) and `tx2-dxlr1r:base-65a851d1b`
  (`sha256:d7c61ac15c1c…`);
- evidence: one compressed archive in the private evidence folder;
- no slot wait passed 30 minutes.
