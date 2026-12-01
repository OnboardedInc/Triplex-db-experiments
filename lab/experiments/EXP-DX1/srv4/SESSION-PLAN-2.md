# The next server session (SRV4): about 18 machine-hours, one machine, predictions before any run

Written 2026-11-30 15:38 EST by the DX-SRV4 preparation builder, before any machine is rented. The owner approved about
20 US dollars on 2026-11-30 for two things the last session (SRV3, 2026-11-25 to 26) did not reach at 1 billion
records: question speed on the backfilled index, and Publish beside saves. The order below is the owner's: questions
across subjects first, Publish second, the read-permit line third. Every command is `srv2/session.sh` from the branch
`exp/DX-SRV4-session-prep` merged onto the one branch; `srv4/PREP-2.md` lists the repairs and what the Mac proved.

## 1. Machine, money and stop rules

- **One machine at a time:** the plan's f4.metal.small at the archive's site (12 cores, 96 GB, two 960 GB NVMe drives),
  USD 1.09 an hour. About 18 machine-hours is USD 19.62 at most.
- **Stop rules (enforced by `session.sh` and by the self-delete timer):** no new step when the spend so far plus the
  step's high estimate plus 30 minutes of cleanup passes **USD 17** (`STOP_NEW_STEP=17`, exit 98); at **USD 19** stop
  what runs, copy evidence and delete (`DELETE_AT=19`, exit 99; the timer's `SPEND_LIMIT=19` deletes the machine
  itself 17 h 26 min after the order whatever any agent does).
- **The end is fixed outside every agent at order time** (the rule of 2026-11-30 10:18): the self-delete timer
  (`srv4/self-delete/`), installed before bootstrap, with its deadline at order time plus 17 h 30 min, 30 idle minutes,
  and the spend limit. **The provider's scheduled deletion is not a known guard** (corrected 18:10): through the tool it
  takes only a server ID and removes the server "at the end of the billing cycle", with no time, and the provider's
  documentation does not say what that means for an hourly server. S0 calls it once at order time, reads back
  `scheduled_deletion_at` and records what it returns in the ledger; if that time is later than the timer's deadline,
  it is not a guard and the timer is the only one (a powered-off or unreachable machine then has no automatic end). The driver's
  delete stays the early path. No rental starts in the last 24 hours of a usage week or with the usage reading above
  80%.
- **Per step:** a step refused before its first offer is retried once on a new copy after reading the refusal; a
  second refusal skips it. A step 25% past its ceiling is stopped. Any wrong value, any difference or any lost save
  stops that step and every step that builds on it.
- **COMMIT is not fixed here.** The session measures the one branch as it stands at order time: the head of
  `exp/DX-INT1` at that moment (on 2026-11-30 16:48 it was `060ad0fdd`; the start-up load fix, the Publish line's
  next round and the pinned-read hardening are expected to merge before it) merged with this branch, lab files only,
  pushed as the session build, as SRV3's was. Every command below runs from that build. If the merge conflicts, or
  `session.sh check` misses a script at it, the session does not start.
- **Options.** The one branch keeps every new option off by default; each step turns on exactly the options in
  section 2.1 and nothing else. A step's run record lists them (`options`), with the code that ran.
- **Order (the owner's, with the 17:40 addition):** questions across subjects (Q1 to Q3), then protection at 1 billion
  (K0 to K4, steps `k1` and `k2`), then Publish beside saves (P1 to P4), then the read-permit line (R1, out when the
  protection block runs).

## 2. Settings (the template `srv2/session.settings.example`, values for this session)

`MACHINE=A`, `MACHINE_A_STARTED`=order time, `STOP_NEW_STEP=17`, `DELETE_AT=19`, `WAL_ROOT=/mnt/wal/srv2`,
`WAL_DEVICE=auto`, `SCALE1_IMAGE=/var/tmp/srv2-scale1/arm-d7-wfix-pool-seed`, `STAGE_CARD_DRY=0`, `CARD_PARTS=2`
(Q3 needs only the save part), `CARD_PERMITS=12`, `VERIFY_SAMPLES=1000`, `REBUILD_DRY_RUN=on`, `DEMO_TRACE=summary` with `DEMO_TRACE_COMPONENTS=gateway`,
`PERMITS_LINE=3,6,12`, `PUBLISH_BESIDE=1` (0 if the one branch does not carry the Publish line's beside-saves settings
the runner names, `TX2_PUBLISH_BESIDE`, `TX2_ENROL_BESIDE_SAVES`, `TX2_ACCOUNT_KEYS`).

### 2.1 The options each step turns on (set by `session.sh`, recorded in each run record)

| Step | Stack and reader | Options turned on |
| --- | --- | --- |
| S1 | demo bring-up (check only) | the demo profile's own: both pinned-read options (`DX_PINNED_SHORTCUT=1`, `DX_PINNED_CUT_LOOKUP=1`), the ID lists and the sweep with all its shapes |
| Q1 | `xq1/server.ts` scale stack, tuned reader, on a copy of the seal | `DX_CROSS_INDEX=1` (`TX2_CROSS_INDEX` on both gateways), `DX_INDEX_QUERY_PERMITS=1`, both pinned-read options, `DX_RD1_READ_FILTER=1`; declaration `xq1/declarations/deep-6.json` |
| Q2 | demo bring-up of the backfilled copy, question reader on cores 10 and 11 | the demo profile's, plus `DEMO_INDEXED_COPY=1`, `DEMO_QUESTION_READER=1`, `DX_QUESTION_MAIN_REFUSES=0`, `DX_READ_IO_COUNTERS=1`, `DX_CROSS_INDEX=1`, the sweep's and the question reader's permits as SRV3's b2, `DEMO_TRACE_LEVEL=summary` with `TRIPLEX_TRACE_COMPONENTS=gateway`; runner `DX_XQ7_PLAN=index` |
| Q3 | the scorecard's part 2, tuned reader, 12 permits | the product's save path `DX_S2_PRODUCT=1 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_HINTS=1 TX2_GENERAL_PREFETCH=1`; `--cross-index off`, then `--cross-index xq1/declarations/deep-6.json` |
| k1, k2 (K0 to K4) | `srv4/protect/stack.ts`: a scale stack on a copy of the seal, tuned reader (3 cores, 3 GiB cache), gateways started as `erase1 gateway` by `stack/up.sh`'s staged-copy path, then `srv4/protect/run.ts` | `TRIPLEX_ERASURE_JDBC` (a `removal_authority` database in the stack's own PostgreSQL: the authority and the key store), `TRIPLEX_ERASURE_WRAPPING_KEY` (fresh, random), `DX_ERASE_TOKEN` (random; the trusted staging route `/erase1/*`), `DX_ERASE2_SCOPE` and `DX_ERASE2_FIELD=:form/government-id,:form/date-of-birth`, both pinned-read options and `DX_RD1_READ_FILTER=1`; the writer's own switches from `v01/profile.ts` `stackOptions` (k1 `per-person-ordered`, k2 `grouped`); after the unprotected half, the declaration `{"attributes": [":form/government-id", ":form/date-of-birth"], "sealed": true}` at the copy's head; k1 one `erase` of one subject's two protected fields |
| P1 | the held runner (`held-server.sh`, server-32) on a prepared copy of the seal | the Publish line's beside-saves options, on the branch and off by default: `TX2_PUBLISH_BESIDE=1`, `TX2_ENROL_BESIDE_SAVES=1`, `TX2_ACCOUNT_KEYS=1`, and `DX_ACT8_UNPAUSED=1` (no pause or drain around a Publish); `DX_ACT3_SETTLE=0`, `DX_ACT3_AT_LEAST=1` |
| P2 | as P1 | P1's beside options, plus `TX2_SETTLE_FRAMES=bytes`, `TX2_SETTLE_CONTROL=1`, `TRIPLEX_DATOMIC_BOUNDED_JOURNAL=1`, `DX_ACT5_LIVE=1`, `DX_ACT5_SERVER=1`, `DX_ACT5_ACCOUNTS=3` and ACT7 (b)'s cases and control |
| P3 | as P1 | P1's beside options, plus `TX2_SETTLE_FRAMES=bytes`, `TX2_NOTICE_LEDGER=parts`, `TX2_SETTLE_PRECONDITION=progress`, `DX_ACT3_RELEASE=forms=200,policies=200,permille=100`, `DX_ACT4_INITIAL=large`, `DX_ACT3_SETTLE=1`, `DX_ACT6_STREAM_CHECK=1` |
| P4 | as P1 | P1's beside options, plus `TX2_RELEASE_DOCS=ref`, `DX_ACT3_RELEASE=forms=5000,policies=5000,permille=100` |
| R1 | `v01/study-server.sh` tuned reader, on a copy of the seal | `DX_RD3_PINNED_SAVES=1`, `DX_RD3_WINDOWS=all`, `DX_RD3_READ_PERMITS` 3, 6, 12, `DX_RD5_READ_PREFETCH=1`, read-ahead as `READ_AHEAD_OFF` (0) |

`PUBLISH_BESIDE=0` runs P1 to P4 without the four beside options (the runner as before), for a branch on which the
Publish line's options are not ready to be turned on; the orchestrator decides it from the readiness page at order
time.

## 3. The first 30 minutes (machine reachable to `stage` started)

| Minute | Command (log in as `ubuntu`) | Predicted | Wrong if |
| --- | --- | --- | --- |
| 0 | (orchestrator, at order) the provider's scheduled deletion for this server, once; read the server back and record its `scheduled_deletion_at` in the ledger | a date at the end of a billing cycle ★ | no date read back: record that the provider's scheduling cannot be relied on; the timer is the only guard |
| 0–2 | copy the private files (settings, storage, self-delete file); `sudo install -m 600 -o root -g root` each into `/root` | — | — |
| 2–4 | `git clone` the public repository at COMMIT into `/var/tmp/srv2-src`, then `sudo bash lab/experiments/EXP-DX1/srv4/self-delete/install.sh` | prints `HTTP 200` from `check`, then the timer listed, next run within 60 s | anything but 200: the key or the outbound path is wrong; stop and fix before anything else |
| 4–6 | `sudo bash lab/experiments/EXP-DX1/srv2/bootstrap.sh $COMMIT /var/tmp/srv2-src` | "bootstrap done: node v22.23.2" in 1–2 min | a digest refusal |
| 6–7 | `sudo bash …/srv2/session.sh check --settings /root/srv2.settings` | 22 page scripts present; spend about USD 0.10 | a missing script |
| 7– | `sudo bash …/srv2/run.sh stage stage` (detached; log `/var/tmp/srv2-logs/stage.log`) | see S1 | — |

From here every step is `sudo bash lab/experiments/EXP-DX1/srv2/run.sh STEP TAG`, with `session.sh spend` read and
written into the driver's log before each.

## 4. The steps, in order

Minutes are machine minutes; dollars at USD 1.09 an hour. Central = the prediction; ceiling = the step's high estimate
in `srv2/lib.sh` (the guard uses it). ★ marks a prediction I am unsure of; the reason is in the note.

| # | Step | Command | Central min | Ceiling min / USD | Prediction (written before any run) | Wrong if | What it decides | If money runs short |
| --- | --- | --- | ---: | ---: | --- | --- | --- | --- |
| S0 | Rent; the provider's scheduled deletion called once and `scheduled_deletion_at` read back and recorded; timer, bootstrap, check | section 3 | 10 | 15 / 0.27 | `check` HTTP 200; the timer runs every minute (`status` shows "triggers: none"); `scheduled_deletion_at` ★ unknown (the end of a billing cycle, no time given) | the timer not listed, or a `status` line with a trigger | that the machine can end its own rental, and whether the provider's scheduled deletion is a second guard (only if its time is at or before the timer's deadline) | never skipped |
| S1 | Stage: WAL drive, build, fetch, digests, extract, tree, bring-up, seal metadata | `run.sh stage stage` | 22 | 40 / 0.73 | 16–25 min (SRV3 machine B: 16.4 after bootstrap); fetch 4–8 min (281 s), digest 1.5–2, extract 3–5 (217 s), tree 1; `DEMO READY head=28309866 records=1000251169`; the tag check passes | over 40 min; any digest, tree or tag refusal | nothing (staging) | never skipped |
| **1** | **Questions across subjects on the index at 1 billion** | | | | | | | |
| Q1 | Backfill the commit-time index on a copy of the seal (deep-6), sample check, rebuild dry run | `run.sh q1 q1` | 74 | 100 / 1.82 | copy 3–6 min; backfill 1,850–2,260 s (2,057 s) with a progress line every 60 s reaching about 4,483 batches; **17,934,000 entries exactly**; index job 20–60 s (32 s); sample check of 10,000 subjects 60–600 s ★; rebuild dry run 1,500–2,100 s ★ adding 0 and retracting 0; 0 mismatches | any mismatch or a non-zero dry run (stop Q1 to Q4); entries not 17,934,000; backfill over 2,700 s | whether the index stays exact and its build time holds on this head | never skipped |
| Q2 | One bring-up of the backfilled copy with the question reader and the index: the agreement gate, then four questions alone at 1, 3 and 6 parts, cold and warm, then each beside 256 pinned re-readers and saves | `run.sh q2 q2` | 80 | 130 / 2.36 | see 4.1 | see 4.1 | how fast questions across subjects are at 1 billion, whether the index is exact against the sweep there, and what the question reader costs live readers and saves | never skipped |
| Q3 | The cost of keeping the index current on a save: card part 2 (the eight save cells) on copies of the backfilled database, index off then on, product save path | `run.sh q3 q3` | 145 | 170 / 3.09 | see 4.2 | see 4.2 | whether the index can be on by default beside the product's save path | runs before Publish by the owner's order; never dropped once Q2 has passed |
| **1b** | **Protection at 1 billion (added 2026-11-30 17:40 from DX-LK1; section 4.5): built and toy-gated 2026-11-30 (`srv4/protect/gate.sh`, PREP-2)** | | | | | | | |
| k1 | K0, K1, K3 and K4 on the per-subject writer (the version 0.1 writer), on one copy of the seal: the card's production tape S at P2's four rates (2.78, 13.37, 23.06, 35.23 commits a second, 300 s each) and the 256-seat read line (60 s), protection off; then K0, the declaration at the copy's head; then the same tape and read line sealed; every field the tape wrote read back; then K4, one removal 100 s into a cell at 13.37 commits a second beside the read line | `run.sh k1 k1` | 60 | 80 / 1.45 | K0 and the sealed tape: see 4.5; at most one guard acquisition per removal and none per save | K0 refused or over a minute; any tape save taking the lock; any read-back difference (stop) | what protection costs the version 0.1 writer's saves and the read line at 1 billion, and how long one removal stops every account | never skipped once Q2 has passed |
| k2 | K0 and K2 on the grouped writer, on its own copy: the same tape and read line off, the declaration, then sealed; read-back | `run.sh k2 k2` | 55 | 70 / 1.27 | see 4.5 | see 4.5 | what the database-wide lock costs where the writer takes it | 4th to go (after P4, P3, P2) |
| **2** | **Publish at 1 billion beside saves** | | | | | | | |
| P1 | Publish at 100,000 subjects in one account, twelve windows (3.5, 23.5, 39.4 saves a second; barrier 6 and rolling 6), the probe reading at least each receipt, the windows publishing while every save keeps running | `run.sh p1 p1` | 65 | 100 / 1.82 | see 4.3 | see 4.3 | whether the one-second Publish and the 1.5 times bar hold at full size with saves never paused | never skipped |
| P2 | Several accounts at once: three accounts settling beside saves (ACT7 (b)) | `run.sh p2 p2` | 135 | 190 / 3.45 | see 4.3 | see 4.3 | whether settlement of three accounts at once keeps neighbours' saves within 1.3 times | 4th to go |
| P3 | A subject owing 200 forms (one subject in ten owes 200 forms; ledgers in parts; settled to the end) | `run.sh p3 p3` | 70 | 150 / 2.73 | see 4.3 | see 4.3 | whether a 200-form subject settles at full size within the frame bound | 3rd to go |
| P4 | A release near the 1.3 MiB ceiling: 5,000 forms (1.25 MiB) by reference, six windows | `run.sh p4 p4` | 30 | 60 / 1.09 | see 4.3 | see 4.3 | whether a near-ceiling release publishes inside one second at full size | 2nd to go |
| **3** | **The read-permit line** | | | | | | | |
| R1 | 256 re-read seats and 256 random seats (study windows "all") at 3, 6 and 12 read permits, one copy each | `run.sh r1 r1` | 75 | 120 / 2.18 | see 4.4 | see 4.4 | which one permit setting meets both read bars (100 ms in memory, 300 ms not) | **out when 1b runs** (moved down to make room); runs only if 1b does not |
| F | Evidence archive and digest, copy to the Mac, delete, confirm 404, ledger row | `session.sh finish`, then the provider's delete | 15 | 20 / 0.36 | archive 0.3–1 GB; the provider answers 404 | — | — | never skipped |
| (Q4) | Optional, only if every step above ran and money remains: the index question bench (xq1 `bench`) | `run.sh q4 q4` | 45 | 60 / 1.09 | SRV1 plan D.5 B7, unchanged | — | — | dropped first |

**Totals with 1b (R1 out).** Central 761 machine minutes, 12.7 hours, **USD 13.82**. Every step at its ceiling: 1,125
minutes, which the stop rule cuts: with S0 to k2 and P1 at their ceilings (705 minutes) the spend before P2 is USD
12.81, so P2 runs (12.81 + 3.45 + 0.55 for cleanup = 16.81, under 17), P3 and P4 are refused, and the session ends
near USD 16.6 after F. If the steps before Publish overrun, the driver drops in this order: P4, P3, P2, k2; never S0,
S1, Q1, Q2, Q3, k1, P1, F.

**What the K block displaces.** R1 always (75 central minutes, USD 1.36; its ceiling 120 minutes, USD 2.18). At every
ceiling it also costs P3 (without the K block the ceilings refuse P4 and R1; with it they refuse P4 and P3). The K
block's own two steps are 115 central minutes (USD 2.09), 150 at their ceilings (USD 2.73). S5 of the study (the
ticketed derived-write stream) is not built and is not in the session.

**Totals without 1b.** Central 721 minutes, 12.0 hours, USD 13.10; at every ceiling the rule refuses P4 and R1 and the
session ends near USD 16.6. Drop order then: R1, P4, P3, P2.

**Disk on the root drive (894 GiB usable):** the sealed original 177 GB, the backfilled copy 177, the demo's working
copy 177 (kept after Q2), one card or held copy 177 at a time: 708 GB at the peak (Q3 and the Publish steps). The WAL
folders are on the second drive.

### 4.1 Q2's predictions

Sources: SRV3 machine B (account-003, 100,000 subjects, the head 28,309,866): the count on the main reader 51.0 s
(1 part) to 45.4 s (6 parts), the count through a child record 217.9 to 235.5 s, the top 100 49.7 s cold and 42.4 s warm,
all with one main-reader core; on the question reader (2 cores) the count took 42.5 s with 1 part and 25.7 s with 3;
256 re-readers 2,356 a second alone, 2,686 and 2,625 with a sweep on the question reader. SRV1's D.5 B6 for the
agreement gate. Q2 runs with the gateway's own trace spans on (SRV3 had tracing off; JFR and PostgreSQL statement logging stay off) ★: every time below may be up to 10% slower for it.

| Reading | Predicted | Wrong if |
| --- | --- | --- |
| Bring-up of the backfilled copy | `[demo] indexed copy of the seal: t +4,487, records +17,934,000` (±10 each), then DEMO READY; 8–15 min with the 177 GB working copy | any identity refusal; the guard's `installed` false in `scan-stats-start.json` when the hardening is on COMMIT |
| Agreement gate (xq10, the index against the exact sweep, account-003, now and 30 days ago) | **0 differences** in every comparison; index answers 0.03–0.5 s warm; the sweeps on the question reader 25–50 s per 100,000 subjects or profiles and 150–300 s per 570,000 tasks ★; 12–25 min | any difference (the index is not exact at 1 billion: nothing built on it ships) |
| Count of the 100,000 subjects on the index (find over the Subject ID list), 10 parts at 1, 3, 6 workers | 100,000 at every width and run; cold 0.5–3 s, warm 0.05–0.5 s ★ (no index count at this size was ever timed; xq10's toy model) | not 100,000; any width differing; warm over 2 s |
| Filter: profiles with background "pending" (index) | one answer at every width and run; cold 0.5–3 s, warm 0.05–0.5 s ★ | answers differ; warm over 2 s |
| Count through a child record (subjects with 3 or more tasks not complete): the index refuses it with `fallback: sweep`, so it runs as a sweep on the question reader | **26,800** at every width (SRV3's sweep answer); route "sweep"; 110–220 s at width 1 and 85–130 s at 3 and 6 (2 cores against SRV3's 1: 164–172 s of processor time) ★ | not 26,800; under 60 s (would mean the index answered it, which `find` cannot); over 260 s at width 3 |
| Top 100 profiles by pay (a sweep: `find` has no top N) | one top 100 at every width and run; 25–50 s cold, 20–45 s warm ★ | answers differ; over 60 s |
| The question reader beside load (each question looped for 120 s at width 3, 256 pinned re-readers at the old pin, saves at 23 a second) | re-readers' reads a second within 10% of the control windows (SRV3: 2,686 and 2,625 against 2,356 for a sweep on the question reader); save p99 within 1.25 times the control; each question's time beside within 1.3 times its warm time alone ★ | re-readers more than 15% under the control; save p99 over 1.5 times; any answer differing from its alone answer |

### 4.2 Q3's predictions (SRV1 D.5 B5, corrected by SRV3's 1 billion card)

The index-off arm repeats the card's save cells of 2026-11-30 (SRV3 A4, product save path, 12 permits) on the
backfilled copy: saves p50/p99 at 50, 235, 394, 620 rows a second were 8.96/51.5, 12.6/60.4, 13.2/62.7 and 14.8/62.7 ms,
every keyed tape save on the per-subject writer.

| Reading | Predicted | Wrong if |
| --- | --- | --- |
| Index off, on the backfilled copy | each cell's p50 and p99 within 15% of SRV3 A4's; 100% of keyed tape saves on the per-subject writer | any cell over 25% from A4 (the backfill changed the writer's cost with the index off) |
| Index on, against off, same tape | commit p50 +0.5 to 2 ms and p99 +0 to 8 ms per cell; datoms per save +1.5 to 2.5; log bytes +300 to 800 B a save | p99 more than 15 ms over off in any cell |
| Per-subject writer share with the index on ★ | under 30% (the toy sent every tape save to the general writer with the index on; SRV1 D.8 item 9). Unsure: no 1 billion run of the index on the product's save path exists | 95% or more: the toy's decline does not occur and the index can be considered for default |
| Durability and read-back | every save durable, every production subject's fields read back equal, 0 lost saves | any lost save or difference (stop) |

### 4.3 Publish's predictions (P1 to P4)

Sources: SRV1 D.6 and D.7 (no Publish ran at 1 billion yet), `actv-lazy/RELEASE-LIMITS.md` section 6, the fresh 430
million measurements. With `PUBLISH_BESIDE=1` the windows do not pause or drain any save around a Publish
(`DX_ACT8_UNPAUSED=1`) and Publishes commit under the account guard; that was gated only on toys ★.

| Step and reading | Predicted | Wrong if |
| --- | --- | --- |
| P1 Publishes inside one second | 24 of 24 (two per window, twelve windows); at least 23 | under 23 (the permanent record's cost grows with the database) |
| P1 first correct answer after Publish, p50 / p99 | 30–80 ms / 60–500 ms | p50 over 120 ms |
| P1 Publishes refused under the account guard | 0 (the runner asserts it) | any |
| P1 live saves' p99, Publish windows over control, 3.5 and 23.5 saves a second | 0.8–1.3 | over 1.5 |
| P1 the same at 39.4 saves a second ★ | 1.3–2.5 over whole windows (the 1.5 bar missed about 60% of the time, as the fresh runs did); 0.8–1.3 outside stall seconds. Unsure: with no drain, the publishing account's own saves now overlap the Publish | over 2.5, or outside stall seconds over 1.5 |
| P1 live pinned reads' p99 ratio | 0.8–1.3 | over 1.5 |
| P2 three accounts settling at once | 0 frames refused; per account 5.94 million changes and 2.00 million notices within 2%; settled in 65–100 min; turns within 10% between accounts; pause and pace obeyed; save p99 within 1.3 times the control ★ (settlement at 1 billion never ran) | any refused frame; settle over 140 min; save p99 over 1.5 times |
| P3 one subject in ten owes 200 forms (10,000 subjects) | settles with every frame within 8,000 µs; 6.9 million changed values and 2.0 million notices (±3%); 22,000 value and 46,000 notice frames (±10%); 20,000 ledger parts; settlement 25–50 min; every change and notice equal to the oracle, streamed ★ (toy-proven at 8 subjects only) | any refusal (`FrameTooLarge` included) or a frame over 8,000 µs; over 90 min; any difference |
| P4 5,000 forms (1.25 MiB) by reference | every Publish record 3.5–3.6 KB and 4 changes; definitions written once ahead (175–190 writes), none after the second Publish; Publish pause-to-durable p50 25–45 ms; 20 of 20 inside one second per window; neighbours' save p99 0.8–1.3 times the control; first correct answer p99 60–200 ms for subjects owing all forms | a record over 5 KB or more than 4 changes; p50 over 60 ms; under 19 of 20 in a window; any difference |

### 4.4 R1's predictions (the read-permit line)

Sources: SRV3 machine A, the tuned reader with three cores, 256 seats: not in memory p99 250–307 ms at 3 permits (A2)
and 553–635 ms at 12 (A2b and the card); reads a second within 4% between them (1,526–1,776); in memory p99 72.2 ms
at 12 permits in the card.

| Reading | 3 permits | 6 permits | 12 permits | Wrong if |
| --- | --- | --- | --- | --- |
| Random seats (not in memory), p99 | 250–320 ms | 350–480 ms ★ | 550–640 ms | 3 over 350, or 12 under 450 (then permits are not the cause of the tail) |
| Random seats, reads a second | 1,450–1,800 | within 6% of 3 | within 6% of 3 | any arm 15% from the others |
| Re-read seats (in memory), p99 at 256 seats ★ | 70–130 ms (fewer permits queue in-memory reads behind misses) | 65–110 ms | 60–90 ms (72.2 ms) | 3 permits under 60 ms with 12 over 90 |
| Every read exact | 0 wrong, 0 errors | | | any wrong value |

Decision: the permit setting for the scorecard is the smallest count that meets both bars; if none does, the next
build is separate permit pools for reads in memory and not in memory (A.5 rank 2 of SRV1's plan), not a permit count.
Unsure: the study's "all" windows were never run at 6 permits, and the step's length is estimated (20–30 minutes per
count against A2's 10 minutes for the random windows alone).

### 4.5 Protection at 1 billion (DX-LK1, `origin/exp/DX-LK1-protected-save-lock` `be54b1077`, `lk1/PROTECTED-SAVE-LOCK.md` sections 3 and 3.4)

Why it ranks here: the 1 billion card of 2026-11-26 ran with no protected attribute and no removal authority (0 of
82,808 traced requests had a protected cut), so every save and read figure at 1 billion leaves out sealing, the
authority read every request makes, and the database-wide lock on the general and grouped writers.

**K0, how the 1 billion copy gets protection (found by reading; not run anywhere at this size).** The public route
refuses a database that already holds saves (`erase.clj` 58-59, 409 `ProtectedScopeNeedsMigration`). The trusted
staging route exists in lab code: `erase1/erase1.clj` wraps the gateway's handler with `/erase1/*` routes behind a
token (`DX_ERASE_TOKEN`); its `server-protection` operation calls `erase/declare!` with the stopped copy's head as the
staged position, on a gateway with the shared PostgreSQL key store (`envelope/shared?`) and a wrapping key
(`TRIPLEX_ERASURE_WRAPPING_KEY`). `erase1/measure-server.ts` (DX-ERASE2) already starts a scale stack that way and
declares a field on a sealed seed (its line 191), then measures removals beside quiet saves and reads.
- **What it changes in the copy's stored state (counted on the toy by `k-tx-diff`):** three Datomic transactions,
  t +8, the logical head unchanged; their datoms are 3 `:db/txInstant`, 2 `:db/ident` and 2 `:db/fn` (two installed
  functions: the cut guard and `:triplex.privacy/declare-v2`), and on the scope entity `:triplex.scope/erasure-ledger`
  and `:triplex.scope/erasure-seq` (0), nothing else; plus the authority's and key store's rows in the
  `removal_authority` database of the copy's own PostgreSQL (not counted). No stored fact changes. It is done on a copy
  (`make_copy`), never on the original or the archive in object storage.
- **How long:** on the toy the declaration answered in 141 and 200 ms (both writers), the reading gateway served a
  pinned read 6 to 10 ms later and the writing gateway 16 to 21 ms later. It reads the head with one reverse seek and
  writes those three transactions; nothing scales with the database's size. **Prediction at 1 billion: 0.2 to 5 s** ★,
  both gateways serving within 1 s after (the gateways' first sync of a 1 billion peer happens at stack start, before
  K0, and is not part of it).
- **What it cannot do:** protect values saved before the declaration. Shown on the Mac toy (2026-11-30): after a
  declaration over `:task/field-0` and `:task/field-1`, which already held clear values, every read of a row holding
  one answered 503 `ErasureFrontierUnavailable` for the whole 60 s retry (`envelope/decode!` refuses a stored value that
  is not a sealed token, and `privacy/masked` sends every protected value through it). So a staged declaration over an
  attribute with a clear history makes the account unreadable until those values are migrated; migration is out of
  scope, and the staging route does not refuse such a declaration (a product finding, reported, not fixed here).
- **The protected attributes (how the tape writes them):** an onboarding form's government ID number and date of
  birth, as `:form/government-id` (nine digits) and `:form/date-of-birth` (`19YY-MM-DD`). They are the tape's slots 0
  and 1: production shape S writes slot 0 in every commit and slot 1 in about three commits of four, so they are
  about 8.5 to 9% of the tape's facts (the toy gate's count is in PREP-2). In the SCALE1 data, slots 0 and 1 are 11.4
  of a subject's 160.4 facts, 7.1%; but those stored values are `:task/field-0` and `:task/field-1` in clear, so the
  copy holds **no** value of the protected attributes before the tape, and the share of the seal that is sealed is 0
  (the 1 billion database is not re-sealed; only what the tape writes after K0 is). Before the declaration the same
  slots are written as `:form/government-id-off` and `:form/date-of-birth-off`, so the off and on halves write the
  same number of facts.
- **The runner (built 2026-11-30, lab files only, no product code):** `srv4/protect/stack.ts` starts one scale stack
  on a copy (`session.sh k1|k2` makes and removes it) with `stack/up.sh`'s staged-copy path: `TRIPLEX_ERASURE_JDBC` on
  the stack's own PostgreSQL, a fresh wrapping key, a random `DX_ERASE_TOKEN`, the gateways started as `erase1
  gateway`. `srv4/protect/run.ts` then plays the halves above. The lock and the authority are counted inside the
  gateway, as DX-LK1's probe did: `erase1.clj` wraps `privacy/guard` (acquisitions, wait, hold) and the authority's
  `read-frontier` (reads, time) and answers them at `/erase1/k-counters`; it counts sealed values with `k-sealed` and
  lists the declaration's transactions with `k-tx-diff`. The toy gate is `srv4/protect/gate.sh` (one command, one exit
  code; `session.sh k1|k2` runs it as the dry run).

**Predictions, copied from the study's section 3.4 (written before any run), with the reads and the removal added:**

| Reading | Predicted | Wrong if |
| --- | --- | --- |
| S2 against S1 (per-subject writer) | save p50 +0.3 to +1.0 ms, p99 at most +5 ms; no lock acquisition by any tape save; at most one authority query a save | S2 p50 more than +3 ms; any tape save in S2 taking the lock |
| S4 against S3 (grouped writer) | commits a second capped near 1 / (mean hold): with the hold at 8 to 14 ms, 70 to 120 a second at most; at 35 commits a second p99 20 to 60 ms over S3; at ten streams the queue grows without bound and saves expire | S4 holding p99 at or under 50 ms at 100 commits a second or more |
| S5 | not built (the ticketed derived-write stream); not in the session | — |
| K0 at 1 billion | `{sealed: true, erasure: {seq: 0}}` in 0.2 to 5 s ★; read back `protected: true, seq: 0`; the logical head unchanged; 3 transactions with the toy's datom counts | over a minute, a 409, any other datom, or the head moved |
| Sealed values and the lock (both writers, counted in the gateway) | sealed values written = protected facts saved (toy: 241 = 241); the per-subject writer takes the lock 0 times for the whole sealed tape; the grouped writer once per save (toy: 126 for 126) | the per-subject writer taking it at all; the grouped writer taking it less than once per save (then the lock's scope is not what the study read) |
| Read-back | every field the tape wrote, protected ones through the route that opens them, equal to the last acknowledged value (toy: 1,972 fields, 94 protected, 0 differences) | any difference (stop) |
| The 256-seat read line, protection sealed ★ | every read does one authority read on PostgreSQL (by reading `main.clj` 590-595), about 12,000 a second on the card's in-memory line. One query costs a local round trip of 0.1 to 0.3 ms plus its execution, so in-memory p99 +0.3 to +2 ms and reads a second within 10%, **if** PostgreSQL's one core keeps up; it also serves the misses' storage reads (0.40 to 0.44 of a core in SRV3's A2). Unsure: 12,000 small queries a second may fill one PostgreSQL core, which would cap the line near 6,000 to 12,000 reads a second | reads a second down more than 15%, or in-memory p99 up more than 10 ms (the authority read needs a cache or its own core before protection is on at 1 billion) |
| K4: one subject's removal during the tape and the read line, database-wide rule | while it is pending every save and read of every account answers 503: the window from intent to publication 0.3 to 3 s ★ (DX-ERASE2's forecast for 100 subjects was 150 to 900 ms to acknowledgement and 250 to 1,800 ms to the route checks); refused requests about the offered rate times the window (at 35 saves and 12,000 reads a second, about 10 to 105 saves and 3,600 to 36,000 reads); after acknowledgement no removed value answered | a window over 10 s; any 503 more than 1 s after the acknowledgement (the reading gateway may lag the writing one by about 100 ms: on the toy one read did, `refused503AfterAck`); any removed value answered after acknowledgement (stop). Toy: acknowledged in 62 ms, 11 reads and 0 saves refused, 21 to 110 ms after the request, 0 refused after |

**What the toy showed about the authority read (diagnostic times).** With the authority configured, the reading
gateway does one authority read per read request in **both** halves (off: 522 for 522 reads; sealed: 764 for 758, the
six extra are the runner's own reads), because the cut is read whenever an authority exists, protected or not. So the
off half is not a baseline without the authority read; that baseline is the 1 billion card of 2026-11-26 (no
authority). The session reads the authority's cost per read directly from the gateway's counter (time per authority
read, and authority reads per read request), and compares the read line with the card's in-memory line. The writing
gateway did 166 authority reads during the 126 sealed saves (the runner's basis reads included).

## 5. What each starred prediction means if it is wrong

1. **Q1 sample check or rebuild dry run outside its range:** SRV3 recorded both as one figure (2,027 s, measured after
   the dry run); the split is inferred. A sample check over 600 s means the brute-force reads, not the index, dominate
   the check, and `VERIFY_SAMPLES` should fall for later runs.
2. **Q2 index counts over 2 s warm:** the index's ID-list path is not the 10 to 100 times win over the sweep the toy
   model gave; the next work is on find's page cost at 1 billion, not on the sweep.
3. **Q2 child count or top 100 not faster on the question reader:** two cores do not help a sweep that SRV3 measured
   as flat across widths; the sweep's own processor cost per subject (1.6 to 1.7 ms) is the target.
4. **Q2 re-readers fall more than 15% beside the question reader:** the question reader shares something with the main
   reader (PostgreSQL's core or the storage drive); the question reader does not isolate questions at 1 billion.
5. **Q3 share 95% or more on the per-subject writer:** the index and the fast save path do not conflict at 1 billion.
6. **P1 at 39.4 saves a second over 2.5:** with no drain the Publish competes with the account's own saves; Publish
   beside saves needs admission of its own before it is on by default.
7. **P2 or P3 settlement out of range:** the frame costs measured at 100,000 on the fresh database do not carry to 1
   billion; the settlement forecast for every larger account is wrong by the same factor.
8. **R1 6 permits outside 350 to 480 ms:** the tail does not grow linearly with permits beyond the cores.
9. **K0 over a minute, or refused:** declaring at staging is not the size-free step the code suggests; a 1 billion
   database cannot be protected without a migration tool, which then comes before any protected account at size.
10. **The read line's authority read costing more than 10 ms at p99 or 15% of reads a second:** the authority read
    needs a per-process cache keyed by the removal sequence before protection is turned on for a real account.
11. **K4's window over 10 s:** the database-wide rule stops every account for longer than any save bar allows; the
    removal line's per-account rule becomes a requirement, not an option.
