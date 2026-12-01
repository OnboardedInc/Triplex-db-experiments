# Independent review of DX-TH1, the one branch's test hygiene (DX-ACT10, 2026-11-30)

Reviewer DX-ACT10, branch `exp/DX-TH1R-test-hygiene-review` (from the pin). Under review:
`origin/exp/DX-TH1-test-hygiene` pinned to `35ed1d86f` (read from the remote at 21:08 EST), which has the one branch's
`b75d15488` merged in; base `b75d15488` (`origin/exp/DX-INT1`'s head at 21:08). The builder's task file, its pages
(`TEST-HYGIENE.md`, `IDENTITY-CHECKS.md`) and the diff `b75d15488..35ed1d86f` were read before any run; its numbers
were not taken as evidence. One private image at a time, each used by ID: the pin's (`81ceca8ad0b8`, build inputs
`921a6a5272b1`) for the identity, suite and mutation runs, with the base's gateway tree mounted on it where a run compares
the two; then, after the Publish merge moved the one branch to `f3d229a76` (22:20 EST), the pin's image removed and one
built from my local merge of the pin onto `f3d229a76` (`40b748f01`, not pushed; image `95efe8e7fee8`), for the live suite
and the merge's checks (section 2.6). Mac only; every time is
diagnostic and taken from `date`. Page written 2026-11-30 23:32 EST, with the save-wire live run still to rerun.

## Verdict

**Fit to merge onto the one branch? Yes, with two conditions.** Nothing a running gateway or the SDK loads changes
(only `feed_test.clj` under a source directory, and nothing loads it); every stored-function identity equals
`b75d15488`'s (70 of 70 main-only in 8 settings, 75 of 75 served in 12 settings with their installed bodies, the new full
collector's 78 equal in 3 settings); the gateway's Clojure suite ends 92 tests, 236,383 passes, 0 failures, **0
errors**; the SDK suite passes 489 from the package directory and from the repository root; and on my merge onto the
one branch's new head `f3d229a76` (clean) **the full live suite ran to its end in one go, plain: 17 files passed and 1
skipped (`record-time-peer`, no read gateway), 65 tests, 0 failed**, with class memory peaking at 462.4 MiB in the
transactor and 357.4 MiB in the gateway (the old cap was 160). The save-wire run was stopped by the coordinator for
the removal merge at 517 passed and 0 failed; I rerun it after that merge is pushed.

**Conditions:**

1. **T2, before the merge:** the `commit-fast` timing assertion as changed no longer ties the reported duration to the
   call (35 s whatever the call took). Replace it with a bound that grows with the call (`elapsed * 1.02 + 5`), or keep
   the old assertion with "rerun a miss on a fresh stack" in the gate. A ten-line change; no rerun of anything else.
2. **T1, on the page and in the standing gate:** the dev cap is in the branch's `slots.json`, which the lab does not
   read (it reads the main checkout's). After the merge the dev stack still starts at 160 MiB unless a run sets
   `TX2_SLOTS_FILE` (or `TX2_CONFIG_DIR`) to the one branch's checkout; whether the shared resident itself is raised in
   the main checkout is the owner's decision (it costs 2.25 GiB more of the pool while the resident runs).

**What the merge's standing gate gains:**

- the gateway suites at **0 errors** (the key gate's suites phase reports a mismatch on this one merge: base 1 error,
  head 0, passes +3; section 2.5);
- **the full live suite as one command**, with T1's variable: `vitest run --no-file-parallelism` over every file that
  reads `DATOMIC_INTEGRATION`, on a fresh dev stack; it covers 17 of the 18 files, since `record-time-peer` needs a
  read gateway the dev slot does not have (T5), and the files must run one at a time on the dev stack's 2 CPUs;
- the SDK suite from either directory;
- a complete stored-function inventory (78 keys) to compare across a merge, with T3's caveat for `layout-replay/c-code`.

**Also found:** T3 (Low: one key of the new collector moves with unrelated code), T4 (Low, an existing comparison
reports "equal" on an empty base), T5 (Low, the gate's command), T6 (Low: the transactor's new cap leaves about 6 %
of room).

## 1. Findings

| # | Severity | Finding | Reproduction and numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- |
| T1 | **Medium (the item the branch exists for)** | **The dev cap does not reach the lab's dev stack.** The lab reads `slots.json` from the main checkout, not from the worktree (`lab/bin/lib.mjs` 25-32: `CONFIG_DIR` is the main checkout unless `TX2_CONFIG_DIR` is set; `SLOTS_FILE` likewise with `TX2_SLOTS_FILE`), and the main checkout is on `main`, where the dev slot still has `MaxMetaspaceSize=160m` for both JVMs and a 2.75 GiB container. Merging this branch onto the one branch changes neither. So after the merge `engine.mjs up --lane datomic --slot dev` still starts the 160 MiB JVMs, and the full live suite still cannot finish on it. The page says "The dev defaults live under `slots.datomic.dev` in slots.json" without this | My first start from the pin's checkout, the pin's image by ID: `tx2-datomic-dev` came up with `-XX:MaxMetaspaceSize=160m` on the transactor and the gateway and a 2,952,790,016-byte container; with `TX2_SLOTS_FILE=<checkout>/lab/config/slots.json` it came up with 512m, 768m and 5,368,709,120 bytes. With those caps both JVMs passed 160 MiB of class memory in every run that got far enough (files in parallel: 222.4 and 210.6 MiB within 7 minutes; the full plain run: 462.4 and 357.4 MiB), and at 160 the whole suite lost a JVM to Metaspace in `reach.test.ts` in my sixth review | Say it on the page and in the standing gate: the full live suite runs with `TX2_SLOTS_FILE` naming the one branch's `slots.json` (or `TX2_CONFIG_DIR` its checkout), as my runs did. Raising the shared dev resident in the main checkout's `slots.json` is the owner's decision (it is shared by every worktree, and a different config hash makes other worktrees fail closed on that slot, as `lib.mjs` 25-29 intends); the 5 GiB container also takes 2.25 GiB more of the 19 GiB pool while the resident runs |
| T2 | **Medium (a weakened test)** | **`commit-fast`'s timing assertion no longer protects what it was written for.** The test is "binds a new indexing job and timing samples to this database and attempt" ("timings must cover actual gateway calls"). Old: the gateway's reported index duration is at most the client's own elapsed time for that call plus 5 ms, so the reported interval belongs to this call. New: the duration is at most 35,000 ms, the client's request timeout, whatever the call took. A reply reporting a 30 s job for a 2 s call passes | The three misses I measured today (R7-1, all between 15:03 and 15:18): 2,071 against 2,059.6 ms elapsed, 2,035 against 2,025.0, 2,025 against 2,016.6, that is the gateway's interval longer by 0.42 % to 0.55 % (8.4 to 11.4 ms): a clock-rate difference between the VM's wall clock and the Mac's monotonic clock, proportional to the duration | Keep the client stopwatch and let the slack grow with the call: `completedAtMs - requestedAtMs <= elapsed * 1.02 + 5` (covers each miss above with about four times its excess; a 2 s call can no longer report more than about 2.05 s). Keep the new safe-integer check |
| T3 | Low (the new collector) | **One key of the full collector moves with the reader, not with the code.** `triplex.gateway.layout-replay/c-code` is a quoted form with a `#(assign-change % ...)` literal; the reader names its parameter from Clojure's global counter (`p1__N#`), so the hash changes whenever anything read before `layout_replay.clj` adds or removes a function or literal. That is the builder's unexplained change of `c-code` across the save-line merge (the file was byte-identical; the merge added code to `account-claims`, which the collector loads before it). The 25 code hashes the main-only and served collectors share (for example `predecessor/normalization`, which holds `#(get ids % %)`) have the same property: in the same setting, tree and environment, those two collectors' maps differ on exactly those 25 keys, each a code form holding a `#()` literal or built from one (`index-hints/general-code` extends `general-prefetch/code`), or an ident or source hash taken from one; the served harness reads other code first | My probe: the pin's tree with one unused line, `(def ^:private th1r-probe #(inc %))`, appended to `ids.clj` (loaded by `main`): the full map differs from the pin's in exactly `layout-replay/c-code`; two trials of each tree are identical. The served map against the main-only map, same setting, same tree: 25 of 70 common values differ | Print code forms with generated names replaced by stable ones (rename every `p\d+__\d+#` and `__\d+__auto__` in order of appearance) before hashing, in the new collector; or compare `c-code` by its source text. It only ever adds false differences, never hides a real one |
| T4 | Low (an existing check; found while running it) | `int5/compare-idents.py` prints "equal" and exits 0 when the base's output is empty: it loops over the base's settings only | My first base run failed to mount its tree (my error), leaving `idents-base.jsonl` empty; the comparison printed `DX-XQ10_IDENTS_COMPARE equal` | Fail when either side has no setting or the two sides' setting lists differ |
| T5 | Low (the standing gate) | **The full live suite as one command covers 17 of the 18 live files on the dev stack.** `record-time-peer.test.ts` needs `DATOMIC_READ_URLS`, a separate read gateway; the dev slot has none (a dedicated reader exists only for slots with `readerPort`, which `engine.mjs` admits only on exclusive slots; no slot in `slots.json` has one). The builder's runs used a private three-role stack with a read gateway. And the files must run one at a time on the dev stack: in parallel, on its 2 CPUs, cold scope opens pass vitest's 5 s default | My parallel attempt on the dev stack (the pin's caps): 5 tests timed out within 7 minutes (`layout-unsupported`, `head-version`, `layout-differential`'s neighbor case, two of `position-regularity`), none of them the branch's; I stopped it and ran files one at a time | The gate's command: `vitest run --no-file-parallelism` over every file that reads `DATOMIC_INTEGRATION`, with `TX2_SLOTS_FILE` as in T1; `record-time-peer` in a separate step on a stack with a read gateway, until a slot provides one |
| T6 | Low (headroom, the item's own ask) | **The transactor's new cap leaves about 6 % of room.** The task asked for the full suite's need "with headroom". The transactor's class memory grows with every database the suite creates (each one's stored functions are compiled there; few are unloaded) and ends near its new 512 MiB cap; the gateway, at 768, has half its cap free | Mine, plain on the merge: 462.4 MiB used, 482.6 committed, 29.4 MiB below the cap; 108,539 classes loaded, 8,798 unloaded. The builder's: 25.5 to 28.9 MiB below it in all four of its runs. A few more live files that create databases would stop the suite again, at the transactor | Give the transactor the gateway's 768 MiB (the plain run's container peak was 4.32 GiB of the 5), or show the margin another way before the suite grows |

## 2. Question by question

### 2.1 No product change (question 1)

`git diff --stat b75d15488 35ed1d86f -- 'packages/*/src' packages/datomic/gateway/src`: one file,
`packages/datomic/gateway/src/triplex/gateway/feed_test.clj` (2 lines added, 1 removed). No file outside it loads the
namespace `triplex.gateway.feed-test` (searched: only `feed_test.clj` names it). My base and pin gateway trees
(`git archive`) differ in that file only (`diff -rq`). Everything else in the diff is tests (`commit-fast`,
`history-grouping`, `layout-differential`, `writer-heap`), lab code (`lab/bench/lib/replica-reads.ts`: an optional
per-host request timeout), lab configuration (`lab/config/slots.json`, the dev slot only) and the `th1/` pages and
collector. **Confirmed: nothing a running gateway or the SDK loads differs.**

| Identity check (both trees on the pin's image by ID) | Result |
| --- | --- |
| Main-only, `int5/idents.sh` in 8 writer settings, `int5/compare-idents.py` | **70 of 70 equal in every setting; 0 differ, 0 missing, 0 new keys** (8 settings on each side) |
| Served, the key gate's `lr1` phase, `LR1_STEPS=idents` (`lr1/review1/idents-served.clj` after a served start, 12 settings, `review1/compare.py`) | **75 of 75 equal in all 12 settings**; installed bodies equal in both layouts (base 3 lean and 1 legacy; `several` 5 and 3; `server-wide-hints`, `owner-head` and `create` 6 and 4; the other seven 4 and 2); `LR1R_COMPARE OK`; `account-claims` loaded first against loaded by the hook: equal (5 keys) |
| The new full collector (`th1/full-idents.clj`), settings `base`, `server`, `accounts`, two trials each | **78 keys in every run; base equal to pin in all three settings; each tree's two trials identical** |

### 2.2 Each changed expectation (question 2)

**`feed_test` `http-route`.** What it checks, before and after: the gateway's real handler answers
`GET /v1/db/s2-Zg/log?fromT=100&limit=2&waitMs=0` (a fake peer with transactions 101 and 102) with status 200, the
database name and the continuation `nextT` `"102"`. It began erroring when the handler started returning the JSON as UTF-8
bytes: `json/read-str` was handed a `byte[]` and threw before any assertion ran (`json.clj:82`). The repair decodes the
bytes as UTF-8 and asserts the same three things. **Accepted.** Mutation check (`th1/review1-feed-mutants.clj`, the test var alone,
the handler's reply changed after the route answers):

| Reply | Result |
| --- | --- |
| unchanged | 3 pass |
| `nextT` `"103"`; `nextT` missing; database `s2-Zh`; status 500 | each 1 failure |
| the body a string again; the body not JSON | each 1 error |

So the repaired test fails on a wrong body, a wrong status and a changed body type.

**`commit-fast`'s timing assertion.** Old: `completedAtMs - requestedAtMs <= performance.now() - started + 5`, the
stopwatch started after the basis read and stopped after the reply. New: both timestamps safe integers, the duration at
least 0 and at most 35,000 ms. **Not accepted as is**: weakened (T2). The fix I would accept is in T2.

**`layout-differential` in slices.** The 300 scenarios run as three `it.each` cases of 100 (`DX_B5_SCENARIO_START` and
`DX_B5_SCENARIOS` still select a range; the slices cover it exactly: `ceil(count / 100)` cases, the last one shorter),
each with the old 900 s limit. Each slice skips the RNG stream to its first scenario (`firstScenario * drawsPerScenario`
draws), and every scenario still asserts `randomDraws === (scenario + 1) * drawsPerScenario`, so a slice runs exactly
the scenarios the one-go run did. A failing scenario fails its case and so the file. The per-range checks
(`fast > 0`, `rowClosures === fast`) now hold per slice: stricter, not weaker. The neighbor case's timeout goes from
vitest's 5 s default to 30 s. **Accepted.** In my plain run on the merge (section 2.6): the neighbor case 414 ms; the three slices 378, 405 and 424 s; each slice's input RNG state is the previous slice's final state (428278297, -711779450, 1425974214, -1699957524), with 31,660, 31,684 and 31,684 comparisons (95,028) and 1,880, 1,892 and 1,892 fast reaches each equal to its row closures (5,664).

**`history-grouping`'s seed.** `batchFacts` 2,000 to 500: `seed.ts` cuts the same facts into commands of at most that
many (shared worlds by slice, subjects by whole subject), so the data is the same and only the transaction boundaries
move; the seed's 600 s budget could now stop it earlier, but the test asserts `seed.complete` and no failures, so a
short seed fails. Also changed: both scopes open in the lean layout from the start (`vi.stubEnv`), which the test already
asked for after seeding (`client.create(scope, "lean", true)`), where an existing scope keeps its layout; the replica
client gets 30 s per request; the test's limit goes from 900 s to 1,800 s. **Accepted**: same data, the test's own
layout request now effective, and only deadlines widened. In my plain run on the merge: passed in 1,137 s, the seed complete (1,000 subjects in each arm).

**`writer-heap`**: the helper is resolved from the test file (`new URL(..., import.meta.url)`), the same file either way.
**Accepted**: from the repository root, 6 of 6 pass; the SDK suite passes 489 (55 skipped) from both directories.

### 2.3 The dev stack's class-memory cap (question 3)

**Where and to what:** `lab/config/slots.json`, `slots.datomic.dev` only: the gateway's `MaxMetaspaceSize` 160m to
768m, the transactor's 160m to 512m, the container 2,952,790,016 to 5,368,709,120 bytes. **The measuring stacks
(`s1` to `s3`, 160m each) and the scorecard profiles (`jvm1/launch.mjs`, not in the diff) are unchanged.** But see T1:
the lab reads the main checkout's `slots.json`, so none of this applies unless a run names the file.

**The full live suite to its end on my own stack** (`engine.mjs up --lane datomic --slot dev --fresh` with
`TX2_SLOTS_FILE` naming the checkout's `slots.json`, the pin's image and then the merge's, by ID; one vitest process; class
memory from each JVM's own counters, `sun.gc.metaspace.*` in its hsperfdata file, read every 15 s):

| Run (a fresh dev stack each) | Result | Peak class memory used (committed), MiB |
| --- | --- | --- |
| Without `TX2_SLOTS_FILE` (21:17) | the stack came up with the main checkout's dev caps, 160 MiB for both JVMs and a 2.75 GiB container (T1); stopped at once | — |
| The pin's caps, every file at once (vitest's default), 21:18 to 21:25 | 5 tests timed out at 5 s within 7 minutes on the 2 CPUs (T5); stopped | transactor 222.4 (230.0), gateway 210.6 (224.0): both past 160 within 7 minutes |
| The pin's caps, one file at a time, 21:26 to 21:49 | 34 of 34 passed in 8 files (`predecessor`, `adapter`, `cache-budget`, `clock-order`, `commit-fast`, `concurrent-commits`, `head-version`, and `history-grouping` under way); **stopped at the coordinator's request**: the merge agent needed the dev slot | transactor 112.2 (114.1), 11,056 classes unloaded; gateway 77.0 (81.9) |
| The same, 22:04 to 22:06 | **stopped at the coordinator's request**: the lab's memory pool was full and the Publish merge's gates were refused | — |
| **On the merge onto `f3d229a76` (`40b748f01`, section 2.6), plain, one file at a time, 22:23 to 23:18** | **17 files passed, 1 skipped (`record-time-peer`: no read gateway); 65 tests passed, 1 skipped; 0 failed**; `history-grouping` 1,137 s, `layout-differential` 378 + 405 + 424 s, `reach` (200 scenarios) 467 s, `commit-fast`'s index case 2.6 s; the container's `memory.peak` 4,633,354,240 bytes (4.32 GiB of 5), `oom` and `oom_kill` 0 | **transactor 462.4 (482.6)** of 512: 29.4 MiB of headroom by committed (T6); 108,539 classes loaded, 8,798 unloaded. **Gateway 357.4 (375.0)** of 768 |
| The same, with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, the whole SDK test folder from the repository root | **stopped by the coordinator at 23:31 (not failed)**: the removal merge's last lane needed the dev slot. By then 517 tests had passed and 0 failed in 78 of the 93 files, among them 7 of the live files complete (`predecessor`, `adapter`, `cache-budget`, `clock-order`, `commit-fast`, `concurrent-commits`, `head-version`: 34 tests) and `history-grouping` under way. To be rerun after the removal merge is pushed | transactor 100.0 (101.5), gateway 76.9 (81.8) at the stop |

So the full live suite runs to its end in one go on the dev stack with the raised caps, files one at a time; with the old
ones it cannot: over the full plain run the transactor's class memory reached 462 MiB, nearly 3 times the old cap.

### 2.4 The new complete identity check (question 4)

**It changes no existing check**: it is a new file (`th1/full-idents.clj`), no runner calls it, and the existing
collectors and comparisons are untouched (the diff adds nothing under `s3/`, `int5/`, `xq10/`, `lr1/` or `b2-keys/`).
It loads `main` first, then names the 14 gateway namespaces that hold `:db/fn` or `d/function`; my search finds exactly
those 14 (`account_claims`, `commit`, `erase`, `general_prefetch`, `group`, `group_prepare`, `ha_shared`,
`layout_replay`, `main`, `owner_layout`, `subject_create`, `subject_hints`, `subject_owners`, `subject_save`).

**Its key set, against the other two:** main-only 70 is a subset of served 75, which is a subset of full 78.

- **Served minus main-only (5):** `account-claims/hash-attr`, `hash2-attr`, `setting-attr`, `setting-guard`,
  `setting-guard-code`: `account-claims` is loaded lazily, so `(require main)` alone never sees it; a served start's
  hook loads it.
- **Full minus served (3):** `ha-shared/control-code` (the failover gateway's shared namespace, which a served start does
  not load) and `layout-replay/base-code`, `layout-replay/c-code` (replay tooling, not loaded by a served gateway:
  "LR1R_NOT_LOADED (triplex.gateway.layout-replay)" in the served run).
- **Served minus full, main-only minus full:** none. The five other answer-path namespaces a served start loads
  (`reply`, `outcome`, `failures`, `key-pool`, `import-bound`) hold no identity value, so not loading them costs nothing.
- **Values:** equal to the main-only collector's on all 70 common keys (same setting and environment). Against the served
  collector's, 25 of the common values differ in the same setting and environment, as the served collector's do
  against the main-only one's: its harness reads other code first, and those 25 code forms hold reader-generated names
  (T3). So the three maps can be compared with themselves across revisions, never with each other.

**So the key set is right, and one value (`c-code`) is not a property of the code (T3).**

### 2.5 The key gate's suites phase on this merge (question 5)

My run of `b2-keys/gate.sh` with `B2_GATE_PHASES=suites`, base `b75d15488`, the worktree at the pin:

```text
B2_SUITES base B2_SUITES {:test 92, :pass 236380, :fail 0, :error 1}
B2_SUITES base sweep-shapes-test B2_SUITES {:test 1, :pass 89, :fail 0, :error 0}
B2_SUITES this B2_SUITES {:test 92, :pass 236383, :fail 0, :error 0}
B2_SUITES this sweep-shapes-test B2_SUITES {:test 1, :pass 89, :fail 0, :error 0}
B2_SUITES differ from the base
```

**What the merge agent must expect on this one merge:** the suites phase fails with exactly this difference and no
other: the plain line's tests equal (92), passes **+3** (the `http-route` test's three assertions, which never ran on
the base), failures 0 on both, errors **1 on the base and 0 on the head**; the sweep-shapes line equal. The base's log
shows the one `ERROR in (http-route) (json.clj:82)`; the head's shows none. Any other difference is a real one. In my
run of the suites phase and the served identity step together, the suites phase was the only failure; I did not run the
gate's other phases.

**How to read it from then on:** once this is on the one branch, the standing count is **0 errors**, and the rule stays
"this worktree's suites end exactly as the base's", with the one branch's head at the time as the base. Two cases to
expect: a branch that has merged the one branch after this merge compares clean (0 and 0); a branch based before this
merge that has not merged the one branch since shows the opposite difference (base 0 errors, its head 1): the fix is to
merge the one branch, not to accept the error. Every page that names "the one known error" (`feed-test`'s
`http-route`) as the expected count, such as earlier review gates and readiness pages, no longer applies after the merge.

### 2.6 Onto the one branch's new head, `f3d229a76` (the coordinator's question)

**It merges cleanly.** `git merge-tree --write-tree f3d229a76 35ed1d86f` reports no conflict; the Publish line's
changes since `b75d15488` (the gateway's page bound and its `journal-page-test`, the SDK's page reading and its
`journal-bounds` and `replica-source` cases) touch none of this branch's files. My local merge is `40b748f01`.

| Check on the merge (`40b748f01`, its own image by ID) | Result |
| --- | --- |
| The SDK suite from the package directory and from the repository root | **494 passed, 55 skipped, from both** |
| The key gate's suites phase, base `f3d229a76` | base `{:test 93, :pass 236387, :fail 0, :error 1}`, merge `{:test 93, :pass 236390, :fail 0, :error 0}`; sweep-shapes equal (1, 89); `B2_SUITES differ from the base`: the same shape as on the pin (passes +3, errors 1 to 0), now with `journal-page-test` in both |
| The full live suite, plain and with save-wire | plain: **17 files passed, 1 skipped (`record-time-peer`), 65 tests passed, 0 failed**, 55 minutes (section 2.3); save-wire: stopped by the coordinator at 517 passed and 0 failed, rerun pending |

### 2.7 What the builder did not do, did differently, or did beyond what was asked (question 6)

| Item | Asked | Done |
| --- | --- | --- |
| 1 feed route | repair, 0 errors, say what it checks | as asked |
| 2 dev class memory | measure the full suite's need with headroom, set the dev cap, keep the measuring and scorecard caps, show the full suite to its end plain and save-wire | **differently**: the cap is set in the branch's `slots.json`, which the lab does not read (T1); the runs shown used a private three-role stack with a read gateway, not the dev slot; the transactor's cap (512 MiB) was raised too (needed: it ran out first) with 25.5 to 28.9 MiB of headroom in the builder's own runs (29.4 MiB in my plain run: T6) |
| 3 history seed | batches that fit, same data | as asked, **and beyond**: lean from the first open, a 30 s replica request timeout (a lab change, `replica-reads.ts`), the limit doubled to 1,800 s |
| 4 writer heap | pass from both directories | as asked |
| 5 index timing | the smallest change that keeps what the test protects, without comparing two clocks so tightly | **not as asked**: the new bound no longer ties the duration to the call (T2) |
| 6 layout differential | slices that fit, no scenario dropped | as asked, and beyond: the neighbor case's 30 s timeout |
| 7 identity checks | page; a separate complete collector; no existing count changed | as asked; the unexplained `c-code` change is T3 |
| 8 holder lists | report and propose | as asked (proposal only); I did not test the proposal |

## 3. What I did not test

- **`record-time-peer.test.ts`**: skipped in my runs (no read gateway on the dev stack, T5); the builder ran it on its
  private stack.
- **The holder-list proposal** (item 8): read, not built or run.
- **The base's failures, by my own runs**, other than the feed test (the gate's suites phase) and R7-1 (today's
  seventh review): the base's history seed refused as too large, the base's `writer-heap` from the root and the base's
  300 scenarios at 900 s are the builder's reproductions, read in the diff, not rerun.
- **The proposed T2 bound on a stack**: computed against the three misses I measured, not run.
- **A raised dev resident in the main checkout's config**, and the pool's behaviour with a 5 GiB dev resident beside the
  other agents' stacks: not tried (T1 is the owner's decision).
- **The builder's earlier memory attempts** (only the gateway raised, then 4 GiB with the read peer): not repeated.

## 4. How to run

```sh
# The full live suite on the dev stack (the one branch's caps), files one at a time:
TX2_SLOTS_FILE=$PWD/lab/config/slots.json node lab/bin/engine.mjs up --lane datomic --slot dev --holder <you> --fresh
(cd packages/datomic && DATOMIC_INTEGRATION=1 DATOMIC_GATEWAY_URL=<url> npx vitest run --no-file-parallelism \
  $(git grep -l DATOMIC_INTEGRATION -- test))
```

The private scripts (`agents/DX-ACT10/th1r/`): `prep.sh`, `slotA.sh` to `slotA3.sh` (identities, the key gate's
suites and served identities, the full collector and its probe), `live.sh` with `sampler.sh` and `perfdata.py` (the
full live suite with class memory from each JVM's own counters), `feed-mutants.clj` with `mutants.sh`,
`compare-full.py`.

## 5. Cleanup

From a listing at 23:31 EST (`docker ps -a --filter label=tx2.holder=DX-ACT10`, and by the names `tx2-dxact10-*`,
`tx2-dxint5-idents-*`, `tx2-datomic-dev`): no container. Removed earlier by exact name: `tx2-dxint5-idents-38906`
(stopped; left by my failed base identities run, which never started). Removed by ID: the pin's image `81ceca8ad0b8`
(no container used it). Kept for the save-wire rerun: the merge's image `95efe8e7fee8`; to be removed by ID after it.
The dev slot's lock and pool reservation are released (23:31:06); the volume `tx2-datomic-dev-data` (created 23:18:38 by
my last `--fresh` start) is left to the next `--fresh` start, since the merge agent was starting the slot. The run
checkout (`dx-act10-run`) is on the local branch `local/dx-th1r-merge` (`40b748f01`, not pushed). Evidence in
`agents/DX-ACT10/th1r/`; the stopped runs are kept under `parallel-attempt-*`, `seq1-*`, `seq2-*` and
`stopped-by-coordinator-*`.
