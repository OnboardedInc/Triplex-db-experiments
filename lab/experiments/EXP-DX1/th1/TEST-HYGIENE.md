# DX-TH1 test hygiene

**North star.** Correctness coverage for the one branch. The standing tests exercise the exact writes, reads, history
and change feed described in [scope](../../../SCOPE.md), [north star](../../../NORTH-STAR.md) and
[targets](../../../TARGETS.md).

The starting reference was `65a851d1b0fa38efd2809d98b149bc789aca1df2`. This branch incorporates both
`060ad0fdd656b124c60944bf74f35e3a54b316d2` and the subsequent gateway startup merge at
`b75d154886d35eb01f9f0dc08d21f15fbdc0155f`. Mac durations are diagnostic.

| Item                          | Before                                                                                                                                                                       | Change                                                                                                   | After                                                                                                                                                                                                                                                        | Files                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| 1. Feed HTTP route            | 92 tests, 236,381 assertions, 0 failures and 1 error. The baseline threw at `json.clj:82` on a byte array.                                                                   | Decode the byte body as UTF-8 before parsing it.                                                         | Merged image, 92 tests, 236,383 assertions, 0 failures and 0 errors. The separate sweep-shapes setting was 1 test and 89 assertions, also clean.                                                                                                             | `feed_test.clj`                         |
| 2. Dev JVM Metaspace          | The all-160 MiB run lost the stack with Metaspace exhaustion during the 200-scenario reach case. The writer's last GC sample was 151,787 KiB used and 160,128 KiB committed. | Use 768 MiB for the gateway, 512 MiB for the transactor and a 5 GiB container in the dev slot.           | Raising only the gateway caps still lost the stack during layout differential. Role-separated logs show the 160 MiB transactor terminated. Raising both JVM caps cleared that failure. The three-role live runs required a higher container limit as well.   | `lab/config/slots.json`                 |
| 3. History seed size          | The original first subject seed frame, for subjects 0–53, was rejected eight times with HTTP 400 `InvalidValue`.                                                             | Use a 500-fact seed bound and open both replica fixtures as lean from the start.                         | Both complete 1,000-subject arms passed the exact history and replica comparisons. The final plain case took 1,131.695 s and save-wire took 1,063.653 s.                                                                                                     | `history-grouping.test.ts`              |
| 4. Writer heap helper import  | Repository root gave `ERR_MODULE_NOT_FOUND`, with 1 failed and 5 passed. All 6 passed in the package directory.                                                              | Resolve the helper relative to the test module.                                                          | All 6 passed from each directory. The unit SDK runs each reached 489 passed, with the live cases disabled.                                                                                                                                                   | `writer-heap.test.ts`                   |
| 5. Index timing               | A fixed 5 ms tolerance missed when the gateway reported 2,071 ms for a 2,059.6 ms call. The interim 35 s budget allowed durations unrelated to the call.                    | Bound the reported duration by the caller's elapsed time with 2% plus 5 ms tolerance.                     | The test checks both timestamps are safe integers and the reported interval is ordered and fits the bound for this call.                                                                                                                                      | `commit-fast.test.ts`                   |
| 6. Layout differential        | The exact original test on the starting image hit its 900 s deadline. The full all-160 MiB attempt had lost its stack earlier, so the isolated baseline control ran later.   | Register successive cases of up to 100 scenarios with the existing timeout per case.                     | Both complete invocations passed the cold-neighbor case and all 300 scenarios, with 95,028 comparisons and 5,664 accepted reach/row-closure pairs per mode.                                                                                                  | `layout-differential.test.ts`           |
| 7. Stored-function identities | The existing collectors returned 70 keys each in 43 settings across their five runners.                                                                                      | Add a separate all-installer collector and document each runner.                                         | All 43 standard maps matched exactly before and after the upstream merge. Five additional readiness arms also matched. The new maps report two added keys and one changed value across the upstream merge. See the [identity inventory](IDENTITY-CHECKS.md). | `full-idents.clj`, `IDENTITY-CHECKS.md` |
| 8. Standing check holders     | `DX-TH1` is outside the scorecard and production allow-lists. The production and downstream scorecard guards rejected it before creating an attempt.                         | Propose caller-owned fixtures and a separate read-only verification step.                                | Proposal only.                                                                                                                                                                                                                                               | This page                               |

## Test acceptance for independent review

- The feed route must still return 200, database `s2-Zg` and continuation point `"102"` for the same mock peer and
  GET request with `fromT=100`, `limit=2` and `waitMs=0`. The test decodes the response's UTF-8 byte body before
  checking those exact fields.
- The history fixture still seeds the same worlds in both attempt-scoped databases. The seed transaction
  size changes from at most 2,000 facts to at most 500. Both scopes now use the lean layout from first open, as
  required by the replica journal the test exercises. The assertions on seed completion, growth operations, pinned
  positions, replica row bytes and semantic fingerprints run against the actual receipts and reads.
  A focused save-wire run on the lean fixture reached the replica bootstrap and reproduced a 5 s client deadline
  on `POST /reach-many`. This fixture now gives its replica client 30 s per request, with other lab callers
  retaining the 5 s default. The retry advanced past that request and hit the 900 s outer deadline. The test now
  allows 1,800 s for both arms while retaining all per-request checks, worlds, cuts and repeat reads.
- The writer-heap test starts a fresh Node subprocess from either working directory. The imported helper comes
  from the test file's location. The measured writer and worker heap bounds stay the same.
- The caller starts its monotonic stopwatch immediately before the index POST and reads it immediately after
  the reply. The assertion checks that the gateway's reported duration fits inside that call's measured elapsed
  time, allowing 2% for clock-rate drift and 5 ms of fixed slack. The test also requires safe-integer timestamps,
  an ordered interval, a completed reply on the fresh database, a job ID matching the existing pattern, a requested
  basis at least as recent as the observed basis, valid timing samples and readback of the marker.

  ```diff
  +const started = performance.now(); // immediately before the index POST
  +const elapsed = performance.now() - started; // immediately after the reply
  -expect(event.completedAtMs! - event.requestedAtMs).toBeLessThanOrEqual(requestTimeoutMs);
  +expect(event.completedAtMs! - event.requestedAtMs).toBeLessThanOrEqual(elapsed * 1.02 + 5);
  ```

  A temporary Vitest control copied the assertion and supplied the review's example of a 2,071 ms gateway duration
  for a 2,059.6 ms call. It passed. Changing only the reported duration to 4,120 ms failed against the 2,105.792 ms
  bound. The temporary test was removed. This control exercised the matcher with fixture values.
- The layout test runs the same scenario indexes and advances the same RNG stream to each case's first scenario.
  The default cases cover 0–99, 100–199 and 200–299, with 900 seconds each. The `DX_B5_SCENARIO_START` and `DX_B5_SCENARIOS` overrides still select the requested range. Each case now requires at least one
  accepted fast reach and an equal row-closure count. Previously those two conditions covered the entire selected
  range. Fresh lean and legacy scopes and every per-scenario assertion remain part of each test.
  The small journal-neighbor case now allows 30 s for two cold scope opens. It previously used Vitest's 5 s default
  and hit that timer in the first higher-cap run. Its journal comparisons stay the same.
- The identity collector emits the current JVM's sorted key/value map without opening a database. The existing
  `int5/compare-idents.py` now exits 2 for empty or missing inputs on either side. A matching pair still exits 0,
  and an identity change still exits 1. Fixture runs with a valid file opposite an empty file or a missing file
  returned 2 in both argument orders, with no equality line.

## Run configuration and source checks

The dev defaults live under `slots.datomic.dev` in [slots.json](../../../config/slots.json). The dev JVM flags
are `-XX:MaxMetaspaceSize=768m` for the gateway and `-XX:MaxMetaspaceSize=512m` for the transactor. The dev slot
has one gateway and a transactor. The engine normally reads the main checkout's `slots.json`, where both dev JVMs
have a 160 MiB cap. The standing gate sets `TX2_SLOTS_FILE=lab/config/slots.json` from the repository root and
checks the running container's launch flags before it starts Vitest. Raising the dev cap in the main checkout
costs another 2.25 GiB of the lab's memory pool while the resident runs. That change is up to the coordinator.

The two original live-suite attempts used those JVM caps and a 5 GiB container, with a
separate read gateway to cover `record-time-peer.test.ts`. Both earlier 4 GiB attempts with the extra peer
recorded a cgroup OOM kill. The writer and transactor together reached 3.45 GiB proportional set size during
the final plain run, with another 0.58 GiB for the read peer in the same sample. The 5 GiB dev default adopts
the tested container limit. The resident was left parked. The exclusive slots, pair slots and scorecard profiles
retain their caps.

The plain run selected every SDK file returned by `git grep -l DATOMIC_INTEGRATION HEAD -- packages/datomic/test`
in one Vitest process from `packages/datomic`. The save-wire run collected the entire SDK directory from the
repository root in one Vitest process with `TRIPLEX_DATOMIC_FAST_PATHS=save-wire`. Both used `DATOMIC_INTEGRATION=1`,
fresh databases and a live read endpoint. The recorder retained discovered file names, exact Vitest verdicts and
the test blob index for each run. It checked the gateway source digest against the image-build receipt and verified
the launched container's immutable image ID and reservation holder. Class-memory records came from each gateway's
in-process `Metaspace` MXBean peak and the transactor's GC log. Container peak and OOM events were captured independently.

`git diff --name-status b75d1548 -- 'packages/*/src' packages/datomic/gateway/src` reports only
`M packages/datomic/gateway/src/triplex/gateway/feed_test.clj`, the Clojure test in item 1. The same diff
excluding that test is empty. The acceptance contract and its pinned files are unchanged. Q64e leaves
`slots.json` unhashed, and the lane image pins checked under Q61i are unchanged.

## Standing gate

Run from the repository root with the lab Docker environment and a gateway image built from the tested revision.
Use a fresh output directory and one ordinary heavy slot at a time. Set `HOLDER` to the assigned lab holder,
`BASE` to the exact integration base, `IMAGE_ID` to the verified gateway image ID and `OUT` to a new absolute
evidence directory.

### Gateway suites

```sh
B2_GATE_PHASES=suites DX_B2_IMAGE_ID="$IMAGE_ID" \
  B2_GATE_HOLDER="$HOLDER" B2_GATE_PREFIX="tx2-$(printf '%s' "$HOLDER" | tr '[:upper:]' '[:lower:]')-suites" \
  node lab/bin/heavy.mjs --label "$HOLDER" -- bash lab/experiments/EXP-DX1/b2-keys/gate.sh "$OUT" "$BASE"
```

Check the head's plain and sweep-shapes summaries for zero failures and zero errors. On this merge the key
gate's suites phase reports one expected difference. The plain suite has **1 error on the base, 0 on the head,
and 3 more passes on the head**. The test count and failure count agree, and the sweep-shapes summary agrees
in full. The `http-route` repair reaches the three assertions that the base's JSON decoding error prevented.
The phase returns 1 on that difference. Once the repair is on the integration branch, expect zero errors on
both sides and the usual exact comparison.

### Full live suite

Arrange a fresh dev stack for each mode with the coordinator. Use the assigned holder and the image receipt
for the tested revision. Start and stop the slot through `engine.mjs`. Run these commands once per mode.

```sh
# Start the fresh dev slot when the coordinator has made it available to this holder.
TX2_SLOTS_FILE=lab/config/slots.json \
  node lab/bin/heavy.mjs --label "$HOLDER" -- node lab/bin/engine.mjs up --lane datomic --slot dev --holder "$HOLDER" --fresh

# Plain run on its own fresh stack.
env -u TRIPLEX_DATOMIC_FAST_PATHS TX2_SLOTS_FILE=lab/config/slots.json \
  node lab/bin/heavy.mjs --label "$HOLDER" -- node lab/experiments/EXP-DX1/th1/live-gate.mjs

# Save-wire run on a separately started fresh stack.
TX2_SLOTS_FILE=lab/config/slots.json TRIPLEX_DATOMIC_FAST_PATHS=save-wire \
  node lab/bin/heavy.mjs --label "$HOLDER" -- node lab/experiments/EXP-DX1/th1/live-gate.mjs

# After each run, including failures, stop and remove only this holder's stack and volume.
TX2_SLOTS_FILE=lab/config/slots.json \
  node lab/bin/engine.mjs down --lane datomic --slot dev --holder "$HOLDER" --remove-volume
```

Each run calls `vitest run --no-file-parallelism` once over every `packages/datomic/test` file that reads
`DATOMIC_INTEGRATION`. The dev stack has no read peer, so `record-time-peer.test.ts` skips in that topology.

### SDK suite from both directories

```sh
ROOT=$(pwd)
(cd packages/datomic && DATOMIC_INTEGRATION=0 node "$ROOT/lab/bin/heavy.mjs" --label "$HOLDER" -- ../../node_modules/.bin/vitest run test)
DATOMIC_INTEGRATION=0 node lab/bin/heavy.mjs --label "$HOLDER" -- node_modules/.bin/vitest run packages/datomic/test
```

### 78-key stored-function inventory

On each revision's own fresh managed dev stack, set `STACK_ID` to its container ID and `INVENTORY` to a new
evidence filename. The base example below uses the option-off writer setting. Use the same collector, Java and
writer settings on each side. Repeat for the writer settings being compared. The reviewed 78-key reference
and load-order caveat are described in the [identity inventory](IDENTITY-CHECKS.md).

```sh
CLASSPATH=$(docker exec "$STACK_ID" bin/classpath)
node lab/bin/heavy.mjs --label "$HOLDER" -- docker exec -i -e TX2_SUBJECT_SAVE=0 "$STACK_ID" \
  java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json \
  -cp "$CLASSPATH" clojure.main - < lab/experiments/EXP-DX1/th1/full-idents.clj > "$INVENTORY"
sed -n 's/^DX-TH1_IDENTS //p' "$INVENTORY" | jq -se 'length == 1 and (.[0] | length == 78)'

# After capturing both revisions in that setting.
sed -n 's/^DX-TH1_IDENTS //p' "$BASE_INVENTORY" | jq -se 'length == 1 and (.[0] | length == 78)' &&
  sed -n 's/^DX-TH1_IDENTS //p' "$HEAD_INVENTORY" | jq -se 'length == 1 and (.[0] | length == 78)' &&
  cmp <(sed -n 's/^DX-TH1_IDENTS //p' "$BASE_INVENTORY") <(sed -n 's/^DX-TH1_IDENTS //p' "$HEAD_INVENTORY")
```

## Gate results after the first upstream merge

The gateway image, `sha256:e39d0e6dabd28962ab942dd58fa6db37913749ed02a244aca2ecdb41ef41a6e0`, was built
from merge commit `7c5855ef81c1e1f57f6bc7cdeb244979d165a83d`. Later commits change only SDK tests, lab settings,
lab replica-client configuration and reporting. Both live launch checks matched the image's baked gateway source
digest to the checkout. Both SDK test indexes were captured at `bc6a78c2e0c3ca08a9bb870273929ba6428416fa`.
The last slot edit sets the dev container to the 5 GiB limit that both private runs already used.

- Gateway Clojure suites. The standard run finished 92 tests and 236,383 assertions, with zero failures and zero
  errors. The separate sweep-shapes run finished 1 test and 89 assertions, also clean.
- Package-directory plain live run. All 18 integration files passed, with 66 tests. Vitest's name filter also
  selected `historical-reach.test.ts`, bringing the total to 19 files and 68 tests. Zero failures or skips.
  The 300 layout scenarios passed in 370.667 s, 357.549 s and 349.663 s per slice. Their RNG boundary states
  join exactly, with 95,028 comparisons and 5,664 accepted reach/row-closure pairs in total. The history case
  passed in 1,131.695 s. The run included the 5,000-commit reader visibility check.
- Package-directory unit invocation. All 489 enabled cases passed. With integration disabled, 55 cases
  skipped across the 93 collected files.
- Original layout control. The exact test blob from the starting reference ran against its baked gateway image.
  A dedicated writer and transactor with the higher JVM caps isolated the timer from the original Metaspace failure.
  The cold-neighbor case passed and the original 300-scenario case stopped at 900.004 s on its 900 s deadline.
  Cgroup `oom` and `oom_kill` were both zero. This isolated reproduction followed the fix.
- Repository-root save-wire run. All 93 SDK files and all 544 tests passed, with zero failures or skips. This
  includes the same 18 integration files and 66 tests in those files. The three layout cases finished in
  419.189 s, 428.289 s and 431.643 s, with the same RNG states and exact comparison counts as plain. The
  history case passed in 1,063.653 s.

The peak cgroup charges were 5,307,768,832 bytes (4.943 GiB) plain and 4,873,699,328 bytes (4.539 GiB)
with save-wire. Both reported zero `max`, `oom` and `oom_kill` events. Metaspace headroom is the configured
per-JVM cap minus observed committed peak. The read gateway used a smaller heap and object cache than the
writer, while both had the same Metaspace cap.

| Mode      | Role            | Used MiB | Committed MiB | Cap MiB | Headroom MiB |
| --------- | --------------- | -------: | ------------: | ------: | -----------: |
| Plain     | Writer gateway  |  364.345 |       383.250 |     768 |      384.750 |
| Plain     | Read gateway    |   70.385 |        74.750 |     768 |      693.250 |
| Plain     | Transactor (GC) |  467.297 |       486.500 |     512 |       25.500 |
| Save-wire | Writer gateway  |  302.268 |       318.562 |     768 |      449.438 |
| Save-wire | Read gateway    |   71.586 |        76.000 |     768 |      692.000 |
| Save-wire | Transactor (GC) |  464.718 |       484.500 |     512 |       27.500 |

## Rerun after the gateway startup merge

The next upstream fetch brought in the gateway startup hook and the served identity checks. The rerun uses image
`sha256:09929c4e7b58376a30c5563d0a3e763da56ac565a0844e0c4ac2bc2617825064`, baked from hygiene merge
`172fb82469004c3f3ecc1018a351e937775c435a`. The Clojure suites again completed 92 tests and 236,383 assertions
plus the 1-test, 89-assertion sweep-shapes run, with zero failures and errors. The writer-heap test passed all
six cases separately from each directory. From the package directory, the unit invocation passed all 489 enabled
cases, with the 55 live cases skipped as configured.

All 48 main-only maps still match the original base. Comparing the two freshly built images at
`b75d1548` and `172fb824` also gives exact equality for all 12 served 75-key maps and the installed bodies in
both layouts, plus the two startup-hook settings. Details are in [IDENTITY-CHECKS.md](IDENTITY-CHECKS.md).

The plain package-directory invocation passed 68 tests in 19 files. The save-wire invocation from the repository
root passed all 544 tests in 93 files. Each zero-skip invocation covered all 18 files that read
`DATOMIC_INTEGRATION`, with 66 passing tests across those files.

The plain and save-wire history tests passed in 1,251.331 s and 1,093.345 s. Both repeated all 300 layout
scenarios with the same 95,028 comparisons and 5,664 fast reach/row-closure pairs per mode. The rechecked
plain slice durations were 355.061 s, 387.086 s and 390.685 s. The save-wire durations were 453.987 s,
410.589 s and 355.028 s.

The cgroup peaks were 4,978,221,056 bytes (4.636 GiB) plain and 4,907,659,264 bytes (4.571 GiB) with save-wire.
Each run had zero `max`, `oom` and `oom_kill` events.

| Mode      | Role            | Peak used MiB | Peak committed MiB | Cap MiB | Headroom MiB |
| --------- | --------------- | ------------: | -----------------: | ------: | -----------: |
| Plain     | Writer gateway  |       359.141 |            376.812 |     768 |      391.188 |
| Plain     | Read gateway    |        70.543 |             75.000 |     768 |      693.000 |
| Plain     | Transactor (GC) |       464.188 |            483.062 |     512 |       28.938 |
| Save-wire | Writer gateway  |       321.408 |            338.188 |     768 |      429.812 |
| Save-wire | Read gateway    |        70.524 |             74.875 |     768 |      693.125 |
| Save-wire | Transactor (GC) |       464.802 |            485.500 |     512 |       26.500 |

## Holder lists

- [v01/mac.ts](../v01/mac.ts) takes `DX_V01_MAC_HOLDER`, defaults to `DX-V01`, and accepts `DX-V01` and
  `DX-THIN1`. It forwards the holder to [thin1/managed.ts](../thin1/managed.ts), which checks it again and has
  separate `DX-RD1` handling for its prepared read study. The runner uses the holder for reservation ownership,
  guest fixture admission and image cleanup. The default fixture stages a clean checkout and writes a toy tape in
  an owned volume.
- [prep1/manage.py](../prep1/manage.py) takes `DX_CHK1_HOLDER` in production mode, defaults to `DX-REAL2`, and admits
  `DX-REAL2`, `DX-THIN1`, `DX-W3`, `DX-W4`, `DX-S1`, `DX-S2`, `DX-S3`, `DX-IMP2`, `DX-S4` and `DX-XQ4`. The holder
  selects the image tag and engine reservation and also authorizes specific experiment flags. For example, only
  the `DX-W4` and `DX-S1` production holders can set `DX_W4_SUBJECT_HINTS`.
  [production-gate.ts](../prep1/production-gate.ts) creates and seeds a toy database, writes the tapes and compares
  the committed fields with the tape-derived oracle.

Both standing runs can preserve read-only access to the shared inputs by taking any syntactically valid caller holder
for the **default** profile, deriving a fresh private tag and volume from the attempt, and keeping the engine owner,
source and cleanup checks. The special profiles can keep their current admission rules. The complete runs require
writes to their private fixtures. For a strictly read-only check, expose the field and receipt verification against
an immutable fixture and its source-bound tape as a separate step, with a database client limited to read routes.
That step can verify the saved result. A fresh standing run still needs to submit the tapes. This change is a proposal.

## Evidence and remaining review

[SHA256SUMS](SHA256SUMS) indexes three compressed archives in the private DX-TH1 evidence directory.

| Archive                         | Contents                                                                                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dx-th1-diagnostics.tar.gz`     | Starting-image failures, focused reproductions, holder guard refusals, gateway suite logs, primary identity comparisons and the earlier memory attempts.                        |
| `dx-th1-final.tar.gz`           | Terminal Vitest reports, input and source receipts, role and cgroup measurements, the original layout control, the five extra identity settings and the prefix cleanup listing. |
| `dx-th1-load-race-merge.tar.gz` | Rerun reports, image and source receipts, the paired served identity maps from the new upstream and hygiene images, memory evidence and the final prefix listing.               |

The index timing counterexample was replayed using the values from the brief. The original assertion passed in
the fresh focused run, so the timing failure itself was not observed again. The change in accepted duration
is recorded above for an independent ruling. The holder runs stopped at their admission guards because this
task asked for a proposal. The scope of execution was Mac correctness on private stacks, with the shared dev
resident and measuring stacks left alone.

The historical [B2 suite phase](../b2-keys/gate.sh) compares the complete `B2_SUITES` count lines to its chosen
reference. A reference with the old feed error gives a count mismatch against the clean suite. The Clojure
runs here execute the same standard and optioned test groups and check their own failure and error totals.

Final cleanup yielded `tx2-dxth1- containers 0` and `tx2-dxth1- volumes 0` in the prefix listing.
The owned images were removed after checking for containers referencing their image IDs.
