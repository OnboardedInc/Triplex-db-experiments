# Measured results and known limits

The decision to ship Triplex 0.1 accepts the earlier performance results as close enough for internal use. Open performance targets move to 0.2. The results below include earlier tests on dedicated physical servers and the 3 December 2026 session on one rented server with the one-billion-record archive. That session used tags `v0.1.0-rc3`, `v0.1.0-rc4` and `v0.1.0-rc5`, all with the same product code as `v0.1.0-rc2`.

A matched scorecard at both database sizes remains open. The measurement is planned for after the release candidate.

## Fresh and one-billion-record workloads

The fresh database held about 430 million Datomic records and ten deep accounts of 100,000 subjects each. Deep accounts have many facts per subject. The aged copy held 1,000,251,169 records. Aging added many saves to a subset of subjects, so rereading the same subject and reading randomly selected subjects could do different work.

**Definitions of the measures.** `p50` is the median time, and `p99` is the time at or below which 99 percent of observations fell. Goodput counts correct reads completed per second. Each row has several targets. A result can meet one and miss another or still need a different workload or more samples.

## Nine performance priorities at both sizes

The verdicts are in fresh and one-billion-record order. Each row links to the full target, measurements and next check.

| Priority                                                                | Bar                                                                       | Fresh                                     | 1 billion                                                                     | Verdict               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------- | --------------------- |
| [P1 Pinned reads](#p1-pinned-reads)                                     | 256 readers sustain the 64-reader rate                                    | 893.2 reads/s at 256                      | 18.3 reads/s at 256                                                           | Missed / Missed       |
| [P2 Commits](#p2-commits)                                               | p50 ≤ 10 ms, p99 ≤ 50 ms (100 ms provisional for saves of 26 to 50 facts) | 5.60 / 22.53 ms on the reference workload | 8.575 / 14.399 ms on the fixed repeated-field tape at 256 readers (210 saves) | Partial / Partial     |
| [P3 Ordered feed](#p3-ordered-feed)                                     | Durable p99 ≤ 250 ms at 256 readers                                       | 98.303 ms observed p99                    | 30.6 ms observed p99 at 256                                                   | Partial / Partial     |
| [P4 Current pulls](#p4-current-pulls)                                   | p99 ≤ 25 ms for the weighted mix                                          | 50.175 ms p99                             | 44.543 ms p99                                                                 | Partial / Partial     |
| [P5 Apply policy to account](#p5-apply-policy-to-account)               | Durable answers within 1 s, live p99 ≤ 1.5×                               | Saves at 1.7 to 2.3×                      | 120 of 120 calls within 1 s, worst read p99 ratio 1.54×                       | Missed / Partial      |
| [P6 Quiet account](#p6-quiet-account)                                   | Loaded p99 ≤ 1.25× alone or within the absolute bar                       | 43.91 to 61.79 ms save p99                | 12.159 to 21.247 ms save p99                                                  | Missed / Partial      |
| [P7 Cost at rest](#p7-cost-at-rest)                                     | ≤ 64 bytes per untouched subject, cold p99 ≤ 100 ms                       | 66.559 ms cold p99                        | 86.015 ms cold p99                                                            | Partial / Partial     |
| [P8 Imports during live traffic](#p8-imports-during-live-traffic)       | ≥ 3,000 facts/s, live p99 ≤ 1.5×                                          | 3,671 facts/s, save p99 3.05×             | 3,266.074 facts/s                                                             | Missed / Partial      |
| [P9 Machine loss and planned moves](#p9-machine-loss-and-planned-moves) | Zero lost saves, resume in 60 s, move in 30 s                             | First protected save after 603.4 s        | No qualifying drill                                                           | Missed / Not measured |

### P1 Pinned reads

**Target.** At 256 readers, require zero wrong reads, at least the 64-reader goodput, writer p99 ≤ 1.25× the no-reader baseline, and no save wait over 2 s. At one billion, require read p99 ≤ 100 ms in memory and ≤ 300 ms out of memory. At 1,024 readers, require at least 0.9× the 256-reader goodput, writer p99 ≤ 2× baseline, zero wrong reads and recovery within 60 s. Pinned reads are described in [Positions and pinned reads](/pinned-reads).

**Measured.** Fresh goodput fell from 1,560.8 reads/s at 64 readers to 893.2 reads/s at 256, with p99 of 860.16 ms at 256 and 2,375.68 ms at 1,024. The aged one-core reader completed 18.3 reads/s with p99 of 13,584.375 ms at 256. A separate aged test with tuning, 256 readers and saves measured p99 of 99.33 ms on repeated reads at an old position and 112.13 ms near the latest commit. Neither the main aged card nor the separate tuned test grouped reads by whether the data was already in memory, so neither establishes the two one-billion-record latency targets; the fresh card did not group them either.

**Likely cause and next check.** The old lookup read commits written after the requested position, and the one-core reader allowed only one read at a time. Repeat the reader load levels with both pinned options on. Group results by whether reads need storage and check sustained saves and recovery.

### P2 Commits

**Target.** With 256 readers, aim for p50 ≤ 10 ms and p99 ≤ 50 ms for saves of 5 to 10 or 11 to 25 facts, and report p99 against a provisional 100 ms for saves of 26 to 50 facts. Require exact immediate readback, the original receipt on retries and a limit on how many saves can wait in the queue. Saves and retries are described in the [SDK reference](/sdk).

**Measured.** The fresh reference workload with a bounded save queue and active readers recorded 5.60 ms p50 and 22.53 ms p99. A separate subject-save run at 394 offered rows/s had 41.5 ms p99 in its second half. The separate tuned test with 256 readers recorded save p99 of 52.48 and 64.77 ms at two pinned positions.

At one billion on 3 December, the fixed repeated-field tape under 256 readers recorded 8.575 ms p50 and 14.399 ms p99. All 210 saves matched the journal, and the runner checked two of those receipts against stored operation records. This observation falls below the qualification floor of 500 saves per size band. Across the entire fixed-tape run, which included other reader loads, 1,470 saves matched the journal, 16 receipts were checked against stored operation records and latency was 8.959 ms p50 and 36.351 ms p99.

The production-tape comparison used 300 s windows on 3 December and 90 s windows on 26 November. On 3 December the quiet account offered 3.5 saves/s in each window. The loaded windows added a production tape without bursts for the other accounts. The nominal row rate labels identify the workload, and the next column gives the offered rate from the production tape alone.

| Nominal rows/s | Production rows/s, 3 Dec | Quiet account alone, 3 Dec p50 / p99 (ms) | All saves under load, 26 Nov p50 / p99 (ms) | All saves under load, 3 Dec p50 / p99 (ms) | Other accounts, 26 Nov p50 / p99 (ms) | Other accounts, 3 Dec p50 / p99 (ms) |
| -------------: | -----------------------: | ----------------------------------------: | ------------------------------------------: | -----------------------------------------: | ------------------------------------: | -----------------------------------: |
|             50 |                     46.5 |                           13.567 / 37.119 |                              5.663 / 57.599 |                             9.471 / 53.247 |                       14.911 / 66.559 |                      14.975 / 57.855 |
|            235 |                    231.5 |                           11.391 / 30.463 |                              8.959 / 40.959 |                            13.055 / 62.719 |                       11.647 / 43.007 |                      16.255 / 65.535 |
|            394 |                    390.5 |                           11.903 / 38.143 |                              9.343 / 44.031 |                            13.759 / 59.647 |                       10.687 / 45.311 |                      15.039 / 60.415 |
|            620 |                    616.5 |                           12.095 / 38.655 |                             11.391 / 46.591 |                            15.679 / 86.527 |                       12.095 / 48.639 |                      16.511 / 87.551 |

All 1,050 saves in each quiet window received acknowledgements before the cutoff, and the runner checked 12 receipts against stored operation records. Every completed save in the fixed and rated windows matched the journal, and no save was refused, expired, retried or recovered. The read-back checked saved fields at the end of each loaded window.

| Nominal rows/s | Loaded saves offered | Completed | Acknowledged before cutoff | Receipts checked against stored records | Fields checked | Subjects checked |
| -------------: | -------------------: | --------: | -------------------------: | --------------------------------------: | -------------: | ---------------: |
|             50 |                1,884 |     1,884 |                      1,884 |                                      20 |         10,482 |              209 |
|            235 |                5,061 |     5,061 |                      5,061 |                                      52 |         53,457 |            1,056 |
|            394 |                7,969 |     7,969 |                      7,969 |                                      81 |         91,327 |            1,844 |
|            620 |               11,619 |    11,619 |                     11,617 |                                     118 |        144,194 |            2,886 |

**Cause and next check.** Under production-tape load, p50 across all saves was about 4 ms slower than on the 26 November card. The cause remains open. A wait behind earlier saves explained much of the fresh reference delay. On the 26 November card, the lowest aged offer rate exceeded 50 ms at p99 and the highest exceeded 10 ms at p50. The rated windows on 3 December measured whole workloads. Qualification still needs enough saves in each size band under the specified reader load, immediate read-back and checks for lost replies.

### P3 Ordered feed

**Target.** With 256 readers, require zero gaps or changes out of order for a subject, exact resume without duplicate effects, and p99 ≤ 250 ms to durable processing. Processing is durable once the consumer saves its work and the position it will resume from. The feed is described in [Change feed](/change-feed).

**Measured.** At each age, 1,260 ordered changes matched. Fresh time from request dispatch to feed observation had p99 of 98.303 ms across the workload. At one billion it was 30.6 ms at 256 readers and 288.767 ms across the whole workload. Durable processing and resume after a crash were unmeasured at both sizes.

**Likely cause and next check.** The feed and notices share resources with reads and saves, and the aged fixture includes irregular old journal entries. Measure time to save progress and replay after a crash while reads, saves and notices run together.

### P4 Current pulls

**Target.** A pull reads a subject and its related facts, such as a placement and its forms. The weighted mix uses different pull sizes at set proportions. Require p50 ≤ 5 ms, p99 ≤ 25 ms, large-pull p99 ≤ 50 ms, and 4,400 correct pulls/s on the reference 8-CPU machine. Latency and bytes at history depth 10 must be at most 1.1× depth 1.

**Measured.** The fresh card's 1,000 pulls recorded p50 and p99 of 4.543 and 50.175 ms. The aged card's 1,000 pulls recorded 4.351 and 44.543 ms. Each measured p99 exceeds 25 ms. The weighted throughput and history-depth comparison remain unmeasured.

**Likely cause and next check.** Reads left in the queue after the stress test and pauses in the reader likely raised p99. Run the weighted mix after the queue drains and compare matched history depths of 1, 3 and 10.

### P5 Apply policy to account

**Target.** For each 100,000-subject account, within 1 s of the policy activation position, the permanent record must fix the notices owed and every read must return the new answers. Live read and save p99 must stay within 1.5× a run without a policy run. The original sweep target allows 100 s for evaluating every subject and storing every answer. Time to finish writing the background answers and notices is measured separately. The account action, with its activation position, when answers become available and how they are stored in the background, is described in [Applying a policy to an account](/entity-types-at-runtime#applying-a-policy-to-an-account).

**Measured.** A separate fresh run returned correct answers within 1 s for 100 of 100 small policy runs and 120 of 120 large ones. At 39.4 saves/s, save p99 rose to 1.7 to 2.3× the comparison run. The held fresh card had no measurement of policy runs. The 26 November aged card had no qualifying window for live ratios, time to the first correct answer or background completion.

At one billion on 3 December, all 120 calls to Apply policy to account met the one-second first-correct and deadline read checks for an account of 100,000 subjects. Each ratio below compares p99 with the account action running to p99 in a matched window without it. The save rate is for the account receiving the policy. At the two higher rates, the combined offer rates were 235 and 394 saves/s across all accounts. The two save modes send batches of up to six or keep up to six saves in flight.

| Account saves/s | Save mode | First correct p50 / p99 (ms) | Read p99 without / with (ms) | Read p99 ratio | Save p99 ratio, applied account | Save p99 ratio, all accounts |
| --------------: | --------- | ---------------------------: | ---------------------------: | -------------: | ------------------------------: | ---------------------------: |
|             3.5 | Batches   |                  40.4 / 54.1 |                   11.3 / 7.3 |          0.64× |                           0.29× |                        0.29× |
|             3.5 | Rolling   |                  32.3 / 37.7 |                    3.3 / 2.7 |          0.80× |                           0.83× |                        0.83× |
|            23.5 | Batches   |                 59.9 / 171.3 |                    4.0 / 3.6 |          0.91× |                           0.82× |                        0.85× |
|            23.5 | Rolling   |                 60.0 / 443.2 |                    3.5 / 5.4 |          1.53× |                           0.84× |                        0.06× |
|            39.4 | Batches   |                103.8 / 233.3 |                    5.6 / 8.6 |          1.54× |                           1.19× |                        1.19× |
|            39.4 | Rolling   |                104.6 / 333.9 |                    7.6 / 7.1 |          0.94× |                           1.04× |                        2.25× |

The read p99 ratios of 1.53× and 1.54× exceeded the 1.5× target. Their status for 0.1 is **measured, accepted by the owner**. The low-rate save ratios use 350 in-window saves per side, below the 500-sample floor. At the top rate, the applied account's save p99 was 1.19× in batches and 1.04× in rolling mode. Across all accounts the ratios were 1.19× and 2.25×, respectively, and both modes still had saves outstanding when their control windows ended.

**Cause and next check.** Short pauses affected the whole store, including comparison runs. At 23.5 saves/s in rolling mode, the control's opening save queue accounts for most of the long wait across all accounts. The cause of that backlog remains open. The run checked when correct answers first became available. The time to finish the full sweep and write the background answers and notices remains unmeasured.

### P6 Quiet account

**Target.** With other accounts busy, require the quiet account's p99 to be ≤ 1.25× its p99 alone or within the absolute target for the metric, such as 50 ms for saves. Wrong reads and expired commands must both be zero. An expired command ran past its allowed completion time.

**Measured.** Fresh quiet-account save p99 was 43.91, 54.00 and 61.79 ms at 235, 394 and 620 offers/s. The first met the absolute save target and the next two missed both clauses. At one billion, save p99 was 12.159, 20.735, 17.535 and 21.247 ms at 50, 235, 394 and 620 offered rows/s, with 315 samples per side in each comparison versus the required 500. The aged card did record paired read and feed observations for the quiet account. In its four headline cells, at 50, 235, 394 and 620 offered rows/s, it counts 5,120, 5,186, 5,144 and 5,129 read errors or misses, and the quiet account's read p99 was between 3,096.575 and 3,424.255 ms both alone and under load. Neither age has a qualifying paired read and feed result.

**Likely cause and next check.** A quiet account can wait for earlier saves or a turn on the shared reader. Compare the same account alone and under load with at least 500 saves per side, and count missed offers and time reads and feed lag.

### P7 Cost at rest

**Target.** Keep memory outside PostgreSQL to ≤ 64 resident bytes per untouched subject. Resident bytes are bytes actually held in memory. Require cold first-read p99 ≤ 100 ms and report idle memory and thread counts separately for each process.

**Measured.** Cold first-read p99 was 66.559 ms fresh and 86.015 ms aged. Comparing a restored database with an empty stack estimated 142.6 bytes fresh and 695.792 bytes aged per subject in the fixture across three processes. Neither run measured how much memory each extra untouched subject costs.

**Likely cause and next check.** The estimates include memory used by the processes themselves and their caches. Hold activity constant and measure the added memory between matched runs with different subject counts.

### P8 Imports during live traffic

**Target.** Import 16 million facts for a deep account and 4.5 million subjects for a wide account. Reach at least 3,000 facts/s and keep other accounts' read and save p99 within 1.5× of the same workload without an import.

**Measured.** A separate paced fresh run reached 3,671 facts/s. The worst read ratio was 1.46× and the busy account's save ratio was 3.05×. At one billion the card reached 3,266.074 facts/s, with worst per-account save and read p99 of 19.982 and 6.271 ms, respectively. Neither age ran the full deep and wide imports, and the aged run lacked a matched comparison for the ratios.

**Likely cause and next check.** Database index work coincided with slow saves in the busy account during the fresh run. Run both full imports under the same live workload and compare against a run with no import.

### P9 Machine loss and planned moves

**Target.** Lose zero acknowledged saves, resume writes within 60 s, keep pinned reads running and pause one account's writes for at most 30 s during a planned move. Old receipts, read positions and feed cursors must still work.

**Measured.** A separate fresh drill with option B lost zero of 2,830 acknowledged saves and kept reads running. The first save protected by two copies took 603.4 s. In the same drill, option A, which accepts saves on one copy, lost zero of 4,885 acknowledged saves, and its first one-copy save came 19.5 s after the fault. A separate planned move took 14.1 s and lost zero acknowledged saves. There was no qualifying two-machine drill at one billion, so loss, recovery time, read continuity and move duration remain unmeasured at that size.

**Likely cause and next check.** Option B waits for a second copy and spent most of the time copying and checking the starting data. Repeat the two-machine drill at both sizes and check that old receipts, read positions and feed cursors still work. The failover options are listed in the [Roadmap](/roadmap).

## Source and settings for the measured runs

- **Fresh card.** Source `92f8e6c30` used an ordered writer with six save credits, which allow up to six saves in flight. The main profile used a Java 25 transactor, one read core and a separate device for the write-ahead log, which PostgreSQL uses to recover committed writes.
- **Aged card.** Source `090c189a8`, with results formatted by `6c4f9e4fe`, used the `server-32` profile with one read core and a 32 GiB transactor object cache. The main run used 90 s windows, returning save credits as writes completed, and one commit per subject's save.
- **Tuned pinned reads at one billion.** The separate `RD3` test used both pinned options, three read cores, a 3 GiB reader cache and about 23 subject saves/s. The pinned options are described in the [0.1 runtime settings](/profile).
- **Separate fresh tests.** The policy-run test used the `f5f8c09ff` runner, the import comparison used `0f12be1de`, and the two-machine drill used `b03e806fd`.

## Protected reads and feed recovery

Read protected values by subject or assertion ID on a supported route. A protected value is never looked up by value. The playground branch configures its removal demo, and a clean-clone run returned HTTP 200 with a receipt and checked the marker at the original position. This result covers one invented value in the demo database. Removal is described in [Protected fields and removal on request](/removal).

Replay through the aged database's older irregular journal still needs a recovery check. Run it before relying on a saved feed cursor from before the end of the aging load. The replay check is listed in the [Roadmap](/roadmap).

### Removal on request at 1 billion

Declaring protection on the lab's test archive took 1,220.257 s, including a full history check because the archive predates the attribute catalogue. A new lean database created with the attribute catalogue configured, with its incarnation ID and a removal authority, records the first use of each tracked field, so a later protection declaration can check the catalogue instead of scanning the old history. Selecting the 0.1 profile does not add a catalogue to an existing database.

The rule-off and rule-on phases each ran saves at 235 offered rows/s, followed by a separate run with 256 readers. The removal window ran saves at the same offered rate alongside 256 readers for five minutes.

| Per-account removal rule          | Saves completed | Save p50 (ms) | Save p99 (ms) | Read p50 (ms) | Read p99 (ms) | Reads/s |
| --------------------------------- | --------------: | ------------: | ------------: | ------------: | ------------: | ------: |
| Off                               |           4,079 |         12.53 |         59.20 |        173.00 |        324.02 | 1,382.9 |
| On                                |           4,079 |         11.75 |         67.71 |        272.89 |        483.15 |   920.8 |
| On, during one removal under load |           4,079 |         41.67 |        240.87 |        303.85 |        519.70 |   818.3 |

The removal took 179.6 ms. No saves or reads were refused in any of these windows. Neither gateway returned a removed value at the head or at a position before the removal. At that earlier position each gateway returned two removal markers. The read-back after turning the rule on found zero differences across 52,465 fields on 1,082 subjects.

The notices check recorded a read error before the removal, and the step ended after measuring the removal. Whether notices continue after a removal has no result at one billion. The small-database merge gates passed this check. The cause of the read error remains open.

## Questions across subjects at 1 billion

The session compared the index route and the slow exact route 11 times for one account at one stored position and two valid times. The table gives the time for each answer.

| Question                                                                 |               Answer size | Index time (s) | Slow-route time (s) |
| ------------------------------------------------------------------------ | ------------------------: | -------------: | ------------------: |
| Count profiles with a pending background check, later valid time         |                    33,333 |          0.560 |              29.244 |
| Count profiles with a pending background check, earlier valid time       |                    33,333 |          0.270 |              23.313 |
| List IDs of profiles with a pending background check, later valid time   |                33,333 IDs |          0.436 |              23.121 |
| List IDs of profiles with a pending background check, earlier valid time |                33,333 IDs |          0.373 |              22.556 |
| Count profiles starting on 2 or 3 November 2026, later valid time        |                    20,000 |         22.999 |              24.885 |
| Count profiles starting on 2 or 3 November 2026, earlier valid time      |                    20,000 |         25.406 |              24.631 |
| Count subjects, later valid time                                         |                   100,000 |         26.822 |              23.157 |
| Count subjects, earlier valid time                                       |                   100,000 |         26.588 |              23.005 |
| Count complete tasks with progress of at least 10                        |                   309,413 |         29.581 |             101.350 |
| Count tasks per status                                                   | 570,000 tasks in 2 groups |         37.124 |             102.210 |
| Count tasks with no status                                               |                   216,600 |         32.763 |              99.560 |

All counts agreed. For tasks counted per status, both routes returned 353,400 complete tasks and 216,600 with no status, with the groups in a different order. Group order is unspecified in 0.1, so callers should avoid relying on it. The comparison ended before the question-serving timings under load because the check treated the different order as a difference. The separate step for measuring the index's cost on saves stopped at startup, and its cause remains open.

The offline backfill added 17,934,000 entries in 4,483 batches. The comparison found zero differences across 10,000 subject samples, with 1,000 from each of 10 accounts.

| Backfill step                             |  Time (s) |
| ----------------------------------------- | --------: |
| Build entries                             | 2,032.172 |
| Wait for the index to include the entries |    32.021 |
| Compare the samples                       |   204.950 |
| Check a dry run of the rebuild            | 1,820.826 |

The rebuild dry run found zero entries to add or remove.

## Not measured at 1 billion in 0.1

| Check                                                           | Reason                                                                                                                                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notices after a removal                                         | The notices check had a read error before the removal and the step ended after measuring the removal.                                                                   |
| Index cost on saves and question serving under load             | The save-cost step stopped at startup for an undiagnosed reason, and the question comparison ended before the under-load timings because of the group order difference. |
| Attribute catalogue cost on saves                               | The release candidate tag had no measurement driver for it.                                                                                                             |
| Machine loss on two machines                                    | The session left out the two-machine drill.                                                                                                                             |
| SDK resubmission of a pending declaration with the catalogue on | The session did not exercise this SDK path live.                                                                                                                        |

## Known limits

| Limit                                        | Effect in 0.1                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Derived copies option                        | Removal from stored copies such as notice and delivery records requires separate verification. The option is outside the 0.1 profile. See [Roadmap](/roadmap).                                                                                                                                                                                                                                                       |
| Removal suite 7 under the database-wide rule | Some database-wide completion cases leave the removal acknowledgment record incomplete. The profile sets `TX2_REMOVAL_WORKER_DATABASE_WIDE=0` and `TX2_REMOVAL_WORKER_COMPLETE_MS=0`. The reported suite 7 result used the per-account rule. See [0.1 runtime settings](/profile).                                                                                                                                        |
| Stored-function identity                     | The stored save functions are named by a hash of their generated code. Before you open an existing database with a new gateway build, compare the stored-function identifiers the old and new builds install. The order in which gateway code loads can change generated names and therefore the identifier even when behavior stays the same, and a changed identifier can change which save path the gateway uses. |
| Counted questions                            | Group order is unspecified.                                                                                                                                                                                                                                                                                                                                                                                          |
| Accounts                                     | The host application must check accounts because the store does not enforce them.                                                                                                                                                                                                                                                                                                                                    |
| Playground protected-code field              | The protected-code field in the main data set is ordinary text, and only the separate removal example declares protection.                                                                                                                                                                                                                                                                                           |
| Console edits                                | Console edits can change the stored subject name or status. The playground's `subjects` action still lists the names from the fixture and does not return status, so it does not show those edits; the other views read the stored values.                                                                                                                                                                           |
| Playground reads                             | A future position in the playground's `earlier` action returns HTTP 500 `BackendError` after the two-second wait for that position. The `native` action returns HTTP 400 `BasisNotAvailable` for the same condition.                                                                                                                                                                                                 |
| Unit test timing                             | The time-limited `read-busy` unit test is sensitive to machine load.                                                                                                                                                                                                                                                                                                                                                 |
