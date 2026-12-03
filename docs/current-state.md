# Measured results and known limits

The decision to ship Triplex 0.1 accepts the earlier performance results as close enough for internal use. Open performance targets move to 0.2. The results below came from earlier tests on dedicated physical servers.

The matched scorecard at both database sizes has not been measured. The measurement is planned for after the release candidate.

## Fresh and one-billion-record workloads

The fresh database held about 430 million Datomic records and ten deep accounts of 100,000 subjects each. Deep accounts have many facts per subject. The aged copy held 1,000,251,169 records. Aging added many saves to a subset of subjects, so rereading the same subject and reading randomly selected subjects could do different work.

**Definitions of the measures.** `p50` is the median time, and `p99` is the time at or below which 99 percent of observations fell. Goodput counts correct reads completed per second. Each row has several targets. A result can meet one and miss another or still need a different workload or more samples.

## Nine performance priorities at both sizes

The verdicts are in fresh and one-billion-record order. Each row links to the full target, measurements and next check.

| Priority                                                                | Bar                                                 | Fresh                                     | 1 billion                          | Verdict               |
| ----------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------- | ---------------------------------- | --------------------- |
| [P1 Pinned reads](#p1-pinned-reads)                                     | 256 readers sustain the 64-reader rate              | 893.2 reads/s at 256                      | 18.3 reads/s at 256                | Missed / Missed       |
| [P2 Commits](#p2-commits)                                               | p50 ≤ 10 ms, p99 ≤ 50 or 100 ms by size             | 5.60 / 22.53 ms on the reference workload | 57.599 ms p99 at 50 offered rows/s | Partial / Partial     |
| [P3 Ordered feed](#p3-ordered-feed)                                     | Durable p99 ≤ 250 ms at 256 readers                 | 98.303 ms observed p99                    | 30.6 ms observed p99 at 256        | Partial / Partial     |
| [P4 Current pulls](#p4-current-pulls)                                   | p99 ≤ 25 ms for the weighted mix                    | 50.175 ms p99                             | 44.543 ms p99                      | Partial / Partial     |
| [P5 Apply policy to account](#p5-apply-policy-to-account)               | Durable answers within 1 s, live p99 ≤ 1.5×         | Saves at 1.7 to 2.3×                      | No qualifying run                  | Missed / Not measured |
| [P6 Quiet account](#p6-quiet-account)                                   | Loaded p99 ≤ 1.25× alone or within the absolute bar | 43.91 to 61.79 ms save p99                | 12.159 to 21.247 ms save p99       | Missed / Partial      |
| [P7 Cost at rest](#p7-cost-at-rest)                                     | ≤ 64 bytes per untouched subject, cold p99 ≤ 100 ms | 66.559 ms cold p99                        | 86.015 ms cold p99                 | Partial / Partial     |
| [P8 Imports during live traffic](#p8-imports-during-live-traffic)       | ≥ 3,000 facts/s, live p99 ≤ 1.5×                    | 3,671 facts/s, save p99 3.05×             | 3,266.074 facts/s                  | Missed / Partial      |
| [P9 Machine loss and planned moves](#p9-machine-loss-and-planned-moves) | Zero lost saves, resume in 60 s, move in 30 s       | First protected save after 603.4 s        | No qualifying drill                | Missed / Not measured |

### P1 Pinned reads

**Target.** At 256 readers, require zero wrong reads, at least the 64-reader goodput, writer p99 ≤ 1.25× the no-reader baseline, and no save wait over 2 s. At one billion, require read p99 ≤ 100 ms in memory and ≤ 300 ms out of memory. At 1,024 readers, require at least 0.9× the 256-reader goodput, writer p99 ≤ 2× baseline, zero wrong reads and recovery within 60 s. Pinned reads are described in [Positions and pinned reads](/pinned-reads).

**Measured.** Fresh goodput fell from 1,560.8 reads/s at 64 readers to 893.2 reads/s at 256, with p99 of 860.16 ms at 256 and 2,375.68 ms at 1,024. The aged one-core reader completed 18.3 reads/s with p99 of 13,584.375 ms at 256. A separate aged test with tuning, 256 readers and saves measured p99 of 99.33 ms on repeated reads at an old position and 112.13 ms near the latest commit. The fresh card and the separate tuned test did not group reads by whether the data was already in memory, so they cannot be used to judge the two separate latency targets.

**Likely cause and next check.** The old lookup read commits written after the requested position, and the one-core reader allowed only one read at a time. Repeat the reader load levels with both pinned options on. Group results by whether reads need storage and check sustained saves and recovery.

### P2 Commits

**Target.** With 256 readers, aim for p50 ≤ 10 ms and p99 ≤ 50 ms for saves of 5 to 10 or 11 to 25 facts, and p99 ≤ 100 ms for saves of 26 to 50 facts. Require exact immediate readback, the original receipt on retries and a limit on how many saves can wait in the queue. Saves and retries are described in the [SDK reference](/sdk).

**Measured.** The fresh reference workload with a bounded save queue and active readers recorded 5.60 ms p50 and 22.53 ms p99. A separate subject-save run at 394 offered rows/s had 41.5 ms p99 in its second half. The aged 90 s subject-save test reported p50 and p99 pairs of 5.663 / 57.599, 8.959 / 40.959, 9.343 / 44.031 and 11.391 / 46.591 ms at 50, 235, 394 and 620 offered rows/s, respectively. The separate tuned test with 256 readers recorded save p99 of 52.48 and 64.77 ms at two pinned positions.

**Likely cause and next check.** A wait behind earlier saves explained much of the fresh reference delay. The lowest aged offer rate exceeded 50 ms at p99 and the highest exceeded 10 ms at p50. The short aged windows leave the cause of sustained delays open, and neither age establishes steady results by save size. Keep the same subject-save shape, run longer with enough commits in each size band and check lost replies.

### P3 Ordered feed

**Target.** With 256 readers, require zero gaps or changes out of order for a subject, exact resume without duplicate effects, and p99 ≤ 250 ms to durable processing. Processing is durable once the consumer saves its work and the position it will resume from. The feed is described in [Change feed](/change-feed).

**Measured.** At each age, 1,260 ordered changes matched. Fresh time from request dispatch to feed observation had p99 of 98.303 ms across the workload. At one billion it was 30.6 ms at 256 readers and 288.767 ms across the whole workload. Durable processing and resume after a crash were unmeasured at both sizes.

**Likely cause and next check.** The feed and notices share resources with reads and saves, and the aged fixture includes irregular old journal entries. Measure time to save progress and replay after a crash while reads, saves and notices run together.

### P4 Current pulls

**Target.** A pull reads a subject and its related facts, such as a placement and its forms. The weighted mix uses different pull sizes at set proportions. Require p50 ≤ 5 ms, p99 ≤ 25 ms, large-pull p99 ≤ 50 ms, and 4,400 correct pulls/s on the reference 8-CPU machine. Latency and bytes at history depth 10 must be at most 1.1× depth 1.

**Measured.** The fresh card's 1,000 pulls recorded p50 and p99 of 4.543 and 50.175 ms. The aged card's 1,000 pulls recorded 4.351 and 44.543 ms. Each measured p99 exceeds 25 ms. The weighted throughput and history-depth comparison remain unmeasured.

**Likely cause and next check.** Reads left in the queue after the stress test and pauses in the reader likely raised p99. Run the weighted mix after the queue drains and compare matched history depths of 1, 3 and 10.

### P5 Apply policy to account

**Target.** For each 100,000-subject account, within 1 s of the policy activation position, the permanent record must fix the notices owed and every read must return the new answers. Live read and save p99 must stay within 1.5× a run without a policy run. The original sweep target allows 100 s for evaluating every subject and storing every answer. Time to finish writing the background answers and notices is measured separately. Publish is described in [Entity types and versions](/entity-types-and-versions).

**Measured.** A separate fresh run returned correct answers within 1 s for 100 of 100 small policy runs and 120 of 120 large ones. At 39.4 saves/s, save p99 rose to 1.7 to 2.3× the comparison run. The held fresh card had no measurement of policy runs. The aged card had no qualifying window for live ratios, time to the first correct answer or background completion.

**Likely cause and next check.** Short pauses affected the whole store, including comparison runs. Repeat with the same live workload with and without a policy run. Record how long background answers and individual notices take to finish writing.

### P6 Quiet account

**Target.** With other accounts busy, require the quiet account's p99 to be ≤ 1.25× its p99 alone or within the absolute target for the metric, such as 50 ms for saves. Wrong reads and expired commands must both be zero. An expired command ran past its allowed completion time.

**Measured.** Fresh quiet-account save p99 was 43.91, 54.00 and 61.79 ms at 235, 394 and 620 offers/s. The first met the absolute save target and the next two missed both clauses. At one billion, save p99 was 12.159, 20.735, 17.535 and 21.247 ms at 50, 235, 394 and 620 offered rows/s, with 315 samples per side in each comparison versus the required 500. Neither age has a qualifying paired read and feed result.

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

**Measured.** A separate fresh drill with option B lost zero of 2,830 acknowledged saves and kept reads running. The first save protected by two copies took 603.4 s. A separate planned move took 14.1 s and lost zero acknowledged saves. There was no qualifying two-machine drill at one billion, so loss, recovery time, read continuity and move duration remain unmeasured at that size.

**Likely cause and next check.** Option B waits for a second copy and spent most of the time copying and checking the starting data. Repeat the two-machine drill at both sizes and check that old receipts, read positions and feed cursors still work. The failover options are listed in the [Roadmap](/roadmap).

## Source and settings for the measured runs

- **Fresh card.** Source `92f8e6c30` used an ordered writer with six save credits, which allow up to six saves in flight. The main profile used a Java 25 transactor, one read core and a separate device for the write-ahead log, which PostgreSQL uses to recover committed writes.
- **Aged card.** Source `090c189a8`, with results formatted by `6c4f9e4fe`, used the `server-32` profile with one read core and a 32 GiB transactor object cache. The main run used 90 s windows, returning save credits as writes completed, and one commit per subject's save.
- **Tuned pinned reads at one billion.** The separate `RD3` test used both pinned options, three read cores, a 3 GiB reader cache and about 23 subject saves/s. The pinned options are described in the [Release profile](/profile).
- **Separate fresh tests.** The policy-run test used the `f5f8c09ff` runner, the import comparison used `0f12be1de`, and the two-machine drill used `b03e806fd`.

## Known limits

| Limit                                        | Effect in 0.1                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Derived copies option                        | Removal from stored copies such as notice and delivery records requires separate verification. The option is outside the 0.1 profile. See [Roadmap](/roadmap).                                                                                                                |
| Removal suite 7 under the database-wide rule | Some database-wide completion cases leave the removal acknowledgment record incomplete. The profile sets `TX2_REMOVAL_WORKER_DATABASE_WIDE=0` and `TX2_REMOVAL_WORKER_COMPLETE_MS=0`. The reported suite 7 result used the per-account rule. See [Release profile](/profile). |
| Stored-function identity                     | The order in which gateway code loads can change generated names and therefore the hash of a stored function, even when its behavior is unchanged. Check function identities before using a new gateway build with an existing database.                                      |

### Protected reads and feed recovery

Read protected values by subject or assertion ID on a supported route. A protected value is never looked up by value. The playground branch configures its removal demo, and a clean-clone run returned HTTP 200 with a receipt and checked the marker at the original position. This result covers one invented value in the demo database. Removal is described in [Protected fields and removal on request](/removal).

Replay through the aged database's older irregular journal still needs a recovery check. Run it before relying on a saved feed cursor from before the end of the aging load. The replay check is listed in the [Roadmap](/roadmap).
