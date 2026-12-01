# Confirming pass on DX-TH1's conditions at 2d2260a0c and 14def2828 (DX-ACT10, 2026-11-30 to 2026-12-01)

**Verdict: fit to merge.** Both conditions hold on a trial merge onto the one branch (`53f131393`) at `14def2828`.

- **T2:** `commit-fast`'s new bound passes on three fresh stacks with 48 to 49 ms to spare, and fails my 1,000 ms
  mutation.
- **T1:** the live gate refuses a 160 MiB stack. With `14def2828`'s `DATOMIC_URL` line it runs the 18 live files to
  the same counts as my plain and save-wire runs: 17 files passed, 1 skipped; 65 tests passed, 1 skipped.
- **T4:** as asked.

I found one defect this round (R2-1, the gate's missing `DATOMIC_URL`), and it is fixed at `14def2828`. Nothing
new blocks.

Reviewer DX-ACT10, branch `exp/DX-TH1R-test-hygiene-review`. Under review: `origin/exp/DX-TH1-test-hygiene` at
`2d2260a0c` (read from the remote at 23:41 EST), one commit on `35ed1d86f`, which my first page (`REVIEW-1.md`) ruled
fit with two conditions (T2, T1) and four lower findings; then `14def2828` (read at 02:25 EST, and again at 02:28: still
the branch's head), which adds one line to `live-gate.mjs` after my first run of the gate failed (R2-1 below). The one
branch at the time of the trial merge: `53f131393` (the removal merge, read at 00:05, 00:57 and 02:28 EST). One private
image at a time, by ID; one heavy slot at most; nothing before the removal merge was pushed. Mac only; times from
`date`. Finished 2026-12-01 03:28 EST.

## 1. The numbers

| # | Check | Result |
| --- | --- | --- |
| 1 | `git diff --stat 35ed1d86f 2d2260a0c` | **four files and nothing else**: `packages/datomic/test/commit-fast.test.ts` (+3 -1 lines of logic and comment), `lab/experiments/EXP-DX1/th1/live-gate.mjs` (new, 43 lines), `lab/experiments/EXP-DX1/int5/compare-idents.py` (41 lines changed), `lab/experiments/EXP-DX1/th1/TEST-HYGIENE.md` (the standing gate as commands) |
| 1 | `git diff 2d2260a0c 14def2828` | **one file, one line of code**: `live-gate.mjs` passes `DATOMIC_URL: slot.endpoint` beside `DATOMIC_GATEWAY_URL` (+2 -1 with its comment); against `35ed1d86f` still the same four files |
| 2 | Trial merge onto `53f131393` | **clean** (`git merge-tree` reports no conflict); my local merge `434ff6d8f`, then `645701eab`, which takes in `14def2828` (also clean); against `53f131393` each differs in exactly the branch's 13 files (the first round's 11, `live-gate.mjs` and `compare-idents.py`); its image `f7b3487c5efb` (build inputs `a249b63b3336`), used by ID for every run below (the lab accepted its receipt on `645701eab` too: the line changes no build input). The suites, SDK and identity rows ran on `434ff6d8f`; `645701eab` differs from it only in the gate script, which none of them runs |
| 2 | The gateway suites (the key gate's suites phase, base `53f131393`) | base `{:test 93, :pass 236387, :fail 0, :error 1}`, merge `{:test 93, :pass 236390, :fail 0, :error 0}`; sweep-shapes `{:test 1, :pass 89}` on both; `B2_SUITES differ from the base`: **exactly the one expected difference** (passes +3, errors 1 to 0; the base's error is `http-route` at `json.clj:82`) |
| 2 | The SDK suite from the package directory and from the repository root | **509 passed, 55 skipped, from both** (the removal merge added cases since the first round's 489 and 494) |
| 2 | Main-only identities, `int5/idents.sh`, 8 settings, both trees on the merge's image, compared with the revised `compare-idents.py` | **72 of 72 equal in every setting; 0 differ, 0 missing, 0 new keys**, exit 0 (the main-only set is 72 keys at `53f131393`: the removal merge added `removal-scope/fence-code` and `fence-ident` since the first round's 70; in the base setting the other 70 values equal those of my first round) |
| 3 | `commit-fast` on three fresh stacks, and each run's margin against the new bound | **3 of 3 tests pass on each of three fresh stacks**, straight to the gateway (02:02 to 02:04). Each stack was my own, `s3` given the branch's dev settings (5 GiB, 512/768 MiB, two CPUs) on CPUs 6 and 7, to keep off the shared dev slot. The margins, from a second run on each stack through `timing-proxy.mjs`, which logs the index reply and its own elapsed time for the call (a lower bound on the client's, so the margins are lower bounds too): reported 2,026, 2,032 and 2,030 ms against bounds of 2,073.9, 2,080.6 and 2,078.8: **margins 47.9, 48.6 and 48.8 ms**. On this quiet stack the gateway's duration was 2 to 3 ms shorter than the elapsed time; the misses of R7-1 (2,071 against 2,059.6 elapsed) would pass the new bound by 35 ms |
| 3 | My mutation: the index reply's `requestedAtMs` moved earlier by the proxy (a reported duration longer than the call), on a fourth fresh stack | **1,000 ms earlier: fails**, at exactly the new assertion (`expected 3044 to be less than or equal to 2097.97`, line 187), the other 2 tests pass. **60 ms earlier: passes**: that call's honest duration was 2,076 ms against 2,091.4 elapsed, so 2,136 still fit under its bound of at least 2,138.2. That is the rule as I set it: the bound accepts a reported duration up to 2 % plus 5 ms past the call's own elapsed time (about 45 ms on a 2 s call) and refuses anything longer; a duration that does not belong to the call (a stale or unrelated job) is seconds off and is refused |
| 4 | `live-gate.mjs` on a dev stack started with the main checkout's `slots.json` (160 MiB) | **refused before Vitest**, exit 3: `REFUSED: tx2-datomic-dev transactor started with -XX:MaxMetaspaceSize=160m, expected -XX:MaxMetaspaceSize=512m. Ask the slot owner to start a fresh dev stack with TX2_SLOTS_FILE=lab/config/slots.json.` Twice, the same line: on `434ff6d8f` at 02:04:37 and on `645701eab` at 02:26:33, each on a fresh stack started without `TX2_SLOTS_FILE`, from an environment holding only what `engine.mjs up` exports; Vitest never started |
| 4 | `live-gate.mjs` at `2d2260a0c` (on `434ff6d8f`) on a fresh dev stack started with the branch's slot file | **failed**: `history-grouping` in 0.43 s (R2-1); stopped at 02:25 by the coordinator, void |
| 4 | `live-gate.mjs` at `14def2828` (on `645701eab`) on a fresh dev stack started with the branch's slot file | **ran to its end, exit 0: 17 files passed, 1 skipped; 65 tests passed, 1 skipped; 0 failed**. These are the same file and test counts as my plain run on the first round's merge (17 and 1; 65 and 1) and as the 18 live files' share of my save-wire run (row below). It ran 02:26:34 to 03:21:11 (Vitest's duration 3,260 s); `commit-fast` passed in it on the dev slot itself. I started it as a merge agent would: a fresh dev stack from `engine.mjs up` with `TX2_SLOTS_FILE` naming the branch's slot file, then the gate from an environment holding only `DATOMIC_GATEWAY_URL` and `DATOMIC_INTEGRATION` (no `DATOMIC_URL`, `TX2_SLOTS_FILE` or `TRIPLEX_DATOMIC_FAST_PATHS`). The Vitest worker's environment (`ps -E`, 02:31): `DATOMIC_INTEGRATION=1`, `DATOMIC_GATEWAY_URL=http://127.0.0.1:8470`, `DATOMIC_URL=http://127.0.0.1:8470`, `TX2_SLOTS_FILE=lab/config/slots.json`. Nothing listened on port 8526 before or after. The container's `memory.peak` was 5,008,117,760 bytes (4.66 GiB of 5); `max`, `oom` and `oom_kill` 0. Class memory: **transactor 462.5 MiB used, 481.1 committed of 512**; gateway 369.6 (388.2) of 768 |
| 5 | T4: the revised `compare-idents.py` (`int5/compare-idents.py` at `2d2260a0c`) | **as asked**, my own inputs: base and pin outputs from my first pass: exit 0, "equal"; an empty base or an empty head: exit 2, "no settings in input"; a missing file: exit 2; a line that is not JSON: exit 2; a head with 7 of the base's 8 settings: exit 2, "settings differ; before-only ['prefetch']"; a setting with an empty identity map: exit 2; one value changed: exit 1, "1 differences" |
| — | The save-wire live run owed from the first pass, now on this trial merge (the coordinator's instruction: one run for both) | **ran to its end: 95 files passed, 1 skipped (`record-time-peer`, no read gateway); 563 tests passed, 1 skipped, 0 failed**; the 18 live files' share: 17 passed, 1 skipped; 65 tests passed, 1 skipped. It ran 01:02 to 02:02 on my own stack (`s3` with the branch's dev settings, CPUs 6 and 7, `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`, the whole SDK test folder from the repository root, one file at a time); `layout-differential` 532 + 396 + 471 s; the container's `memory.peak` 4,859,760,640 bytes (4.53 GiB of 5), `max`, `oom`, `oom_kill` 0. Class memory: **transactor 463.4 MiB used, 481.9 committed of 512 (30.1 MiB to spare: T6 as before)**; gateway 364.9 (383.3) of 768 |

## 2. The conditions, by reading

**T2 (`commit-fast`).** `const started = performance.now()` just before `client.request("POST", .../request-index)`,
`const elapsed = performance.now() - started` just after it, and
`expect(event.completedAtMs! - event.requestedAtMs).toBeLessThanOrEqual(elapsed * 1.02 + 5)`: my formula, with the
stopwatch around the same call (the span the original's stopwatch covered). The safe-integer and
`completedAtMs >= requestedAtMs` checks stay. **As ruled.**

**T1 (`live-gate.mjs`).** It sets `TX2_SLOTS_FILE=lab/config/slots.json` (the checkout's) before loading the lab's
library, requires a running dev stack managed by `engine.mjs`, refuses before Vitest when either JVM's
`MaxMetaspaceSize` is 160m, missing, or not the slot file's, checks the published port, then runs
`vitest run --no-file-parallelism` over every file that reads `DATOMIC_INTEGRATION`, with `DATOMIC_INTEGRATION=1` and
`DATOMIC_GATEWAY_URL` set to the slot's endpoint. It does not start the stack (the caller starts it with the same
variable). **As ruled, with `14def2828`.**

- **R2-1, found and fixed this round.** At `2d2260a0c` the gate passed `DATOMIC_GATEWAY_URL` only. Two live files
  read `DATOMIC_URL` instead: `history-grouping` (`process.env.DATOMIC_URL!`) and `strict-order`
  (`process.env.DATOMIC_URL ?? "http://127.0.0.1:8526"`). `engine.mjs up` does not export it. `14def2828` passes
  `DATOMIC_URL: slot.endpoint` as well, and with it the gate ran clean (row 4).
- **Which mode the gate runs.** It runs in whatever mode the caller's environment sets: it passes `process.env`
  through and adds only `DATOMIC_INTEGRATION`, `DATOMIC_GATEWAY_URL` and `DATOMIC_URL`. My rerun was plain: the Vitest worker's environment had no
  `TRIPLEX_DATOMIC_FAST_PATHS`. The page's plain command makes that explicit
  (`env -u TRIPLEX_DATOMIC_FAST_PATHS ...`).
- **A save-wire form.** It should exist, and the page already has it, as a second command on a separately started
  fresh dev stack:

  ```sh
  TX2_SLOTS_FILE=lab/config/slots.json TRIPLEX_DATOMIC_FAST_PATHS=save-wire \
    node lab/bin/heavy.mjs --label "$HOLDER" -- node lab/experiments/EXP-DX1/th1/live-gate.mjs
  ```

  It covers the live files only; R2-3 asks for one stack-free line beside it. I did not run the gate in this form.
  The same 18 files under the same variable passed in my save-wire run (65 passed, 1 skipped).
- **`strict-order` reads the dev stack, not its fallback.** In the rerun:
  - the worker's `DATOMIC_URL` was `http://127.0.0.1:8470`, the dev slot's endpoint;
  - nothing listened on 8526 before or after;
  - `strict-order`'s 4 tests are among the 65 that passed. No test failed and only one was skipped (in my verbose
    runs, `record-time-peer`'s single test), so none of `strict-order`'s four was skipped. The gate's own output
    prints only failing files, so this is read from its totals, not from a per-file line.

  A call to 8526 would have been refused and would have failed the test.

**T4 (`compare-idents.py`).** Exit 2 on a missing, empty or invalid input, a duplicate or empty setting, an empty
identity map, or setting sets that differ; otherwise as before. **As ruled** (row 5).

## 3. Findings

### This round

| # | Severity | Finding | Reproduction and numbers | Smallest fix I would accept |
| --- | --- | --- | --- | --- |
| R2-1 | **Blocking as built at `2d2260a0c`; fixed at `14def2828`** | **The gate did not pass `DATOMIC_URL`**, which `history-grouping` and `strict-order` read, so the gate failed on a correct merge | My first run of the gate, on `434ff6d8f`, 02:04 to 02:25: a fresh dev stack with the branch's slot file, then the gate from a merge agent's environment. `history-grouping` failed in 0.43 s (`× keeps 1,000 worlds and pinned cuts exact at depths 1, 3 and 10 ...`) because `process.env.DATOMIC_URL!` was undefined. `strict-order` would have sent its calls to `http://127.0.0.1:8526`. My own live runs set `DATOMIC_URL` by hand, and so did the builder's (theirs passed `history-grouping`), so none of them could see it. The coordinator stopped the run at 02:25 | Done at `14def2828`: `DATOMIC_URL: slot.endpoint`. The rerun confirms it (row 4) |
| R2-2 | Low (as ruled; recorded) | **The new bound passes a reported duration up to 2 % plus 5 ms past the call's own elapsed time** | My 60 ms mutation passed: 2,136 ms reported against a bound of at least 2,138.2 (row 3) | None. A tighter rule fails R7-1's honest misses (0.42 % to 0.55 % over). Recorded so that a pass is not read as "within 5 ms" |
| R2-3 | Low (the option-on line; not a merge condition) | **The page's save-wire command runs the live files only.** The save-wire run the page reports, and mine, took the whole SDK folder (96 files). The rest of the folder loads the SDK with the variable set (`src/fastPaths.ts` reads it when the module loads) and needs no stack, but no command on the page runs it that way | My stack-free run of that half, on `645701eab` at 03:21:52, from the repository root, files in parallel as the page's SDK step runs them (`TRIPLEX_DATOMIC_FAST_PATHS=save-wire DATOMIC_INTEGRATION=0 vitest run packages/datomic/test`, 12 s): 78 files passed, 1 failed, 17 skipped; 508 tests passed, 1 failed, 55 skipped. The failure: `read-busy.test.ts`, "gives up with the busy error when the read's deadline would pass", got `Gateway deadline exceeded` where it expects a `DatomicHttpError` (line 52). Alone, that file passed 3 of 3 times with save-wire and 2 of 2 plain (03:25:57). It passed in my save-wire run on `s3` (files one at a time) and in every plain SDK run I made. Neither the file nor `packages/datomic/src` differs between the trial merge and `53f131393`, so it is not the branch's | One stack-free line in the page's SDK step, from the repository root: `TRIPLEX_DATOMIC_FAST_PATHS=save-wire DATOMIC_INTEGRATION=0 node lab/bin/heavy.mjs --label "$HOLDER" -- node_modules/.bin/vitest run packages/datomic/test`. The `read-busy` deadline case goes to the save-wire line's own fault list (options-off first, option-on faults afterwards). One failure in one run is not enough to call it save-wire's |

### The first round's findings, now

| # | Status | Numbers this round |
| --- | --- | --- |
| T1 (dev cap does not reach the lab's dev stack) | **Closed for the gate**: it sets `TX2_SLOTS_FILE` and refuses a 160 MiB stack. The main checkout's `slots.json` still starts 160 MiB dev JVMs for anyone who omits the variable; raising the shared resident is the owner's decision | Row 4 |
| T2 (`commit-fast`'s bound) | **Closed** | Row 3 |
| T3 (`c-code` moves with the reader) | Open, unchanged: not in this round's conditions, and the branch did not touch the collector | Not re-tested |
| T4 (`compare-idents.py` on empty input) | **Closed** | Row 5 |
| T5 (17 of 18 live files; one at a time) | **Half closed**: the gate runs files one at a time, and the page says `record-time-peer` skips on the dev stack. No standing command runs `record-time-peer` anywhere | Skipped in all three of my live runs this round |
| T6 (transactor headroom) | Open, unchanged: the cap is still 512 MiB | Transactor class memory: 462.5 MiB used and 481.1 committed in the gate run; 463.4 and 481.9 in the save-wire run (30.9 and 30.1 MiB of committed space to spare). The container's peak in the gate run was 4.66 GiB of 5 (the builder's plain run: 4.94 GiB), never at its limit |

## 4. What I did not test

- **The page's save-wire gate command itself.** The same 18 files under the same variable passed in my save-wire run
  on `s3`.
- **`record-time-peer`.** It skipped in every run here; neither the dev slot nor my `s3` stack has a read gateway.
- **`commit-fast` margins on the dev slot.** The three fresh-stack runs and the mutations used my own `s3` stack with
  the dev settings on CPUs 6 and 7. On the dev slot it ran once, inside the gate, and passed. The gate prints no
  per-test lines, so that run gives no margin.
- **The `read-busy` repeat.** I stopped it after 5 of its 6 single-file runs, before the folder run with files one at
  a time, because merge-agent steps were queuing for heavy slots.
- **The suites, SDK and identity checks on `645701eab`.** They ran on `434ff6d8f`; the only difference is the gate
  script.
- **Anything else.** The key gate's other phases, the scorecard, and any Linux server were not run. The main
  checkout's `slots.json` was not changed.

## 5. Cleanup

From `docker ps -a`, `docker volume ls` and `docker images` on the lab VM at 03:22 EST:

- **Containers:** none of mine. Every stack went down through `engine.mjs down`, and the dev slot's lock is gone.
- **Volumes:** removed by name, after `docker ps -a --filter volume=` showed no user:
  - `tx2-datomic-s3-data`, made at 02:03:46 by my mutation stack;
  - `tx2-datomic-dev-data`, made at 02:26:35 by the gate's fresh stack.
- **Image:** removed by ID, after `--filter ancestor=` showed no user: `f7b3487c5efb`
  (`tx2-dxact10-jre21:a249b63b33368d3c`).
- **Files:** deleted my five extracted source trees by path.
- **Kept:** the local trial-merge checkout (branch `local/dx-th2r-merge`, not pushed) and my evidence folder.
- **Not mine, untouched:** every other container, volume and image.
