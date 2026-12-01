# Preparation for the next server session (SRV4): repaired scripts, a self-delete timer, a short plan

Builder DX-SRV4, 2026-11-30 (started 15:06 EST, page finished 18:00; the provider correction 18:10 and the protection
block, sections 1.2 and 3, added by 19:25). Branch `exp/DX-SRV4-session-prep` from
`origin/exp/DX-INT1` `65a851d1b`, with the one branch's `060ad0fdd` (the save line, setting off) merged in at 16:49; lab
files plus two settings in `demo/server-up.sh` (unchanged when unset). The dry runs that start a stack (q2, p1) ran
again on the merged head, as did the harness, the stage dry run and the timer's tests. Nothing was rented, no key was
created, no provider tool was called. Every Mac time is diagnostic.

## Verdict

**Ready to rent, on three conditions.** (1) The provider key for the self-delete timer exists and `install.sh` prints
`HTTP 200` from the machine before bootstrap; without a working key the timer cannot delete and the session must not
start. (2) COMMIT is the one branch's head at the start merged with this branch without a conflict. (3) The usage
rule of 2026-11-30 holds (not in the last 24 hours of a usage week, usage under 80%).

- **Every fault SRV3's drivers worked around by hand is repaired in the scripts and programs** (section 1, 19 rows),
  and the work found six more that no session had reached yet, three of which would have stopped a planned step
  (the bring-up of the backfilled copy, every held Publish run, the card's dry run).
- **The self-delete timer** (`srv4/self-delete/`) deletes the machine through the provider's API at its deadline,
  after 30 idle minutes, or at USD 19, with no agent; 29 of 29 tests pass on the Mac and on Ubuntu 24.04 against a
  local stand-in API (section 2).
- **The plan** (`srv4/SESSION-PLAN-2.md`): one machine; questions on the index first, then protection at 1 billion
  (`k1`, `k2`), then Publish beside saves, then the read-permit line (out while the protection block runs); every step
  with a numbered prediction and its "wrong if" (section 3). With the protection block: central 12.7 hours, USD 13.82;
  at every ceiling the stop rule runs P2, refuses P3 and P4 and ends near USD 16.6.
- **The protection block is built and toy-gated** (section 1.2, added 2026-11-30 evening): `srv4/protect/` plays the
  card's production tape and a read line on a copy, unprotected, then declares protection at the copy's head through
  the trusted staging route (PostgreSQL authority and key store), then plays them sealed, reads every written field
  back, and (k1) removes one subject's protected fields during the tape. `srv4/protect/gate.sh` is its one-command
  toy gate. No product code changed. **Finding on the way:** a staged declaration over an attribute that already
  holds clear values makes every read of those rows answer 503 until a migration (section 1.2).
- **What the Mac could not prove** is in section 4: nothing ran at 1 billion; the programs that only run on bare metal
  (xq1, the demo bring-up of a real copy) were reached as far as their first call.

## 1. Faults, fixes, and how the dry runs cover each

What the session branches held that the one branch lacked: `exp/DX-SRV3-session` (`fea80dd73`) and its lab-only fix
`exp/DX-SRV3-session-fix1` (`dcddacd15`: the card's wide block-token reader, `v01/block-token.ts`, and the srv2 scripts)
are merged into this branch (31 lab files, nothing outside `lab/`). `exp/DX-SRV3-session-rd7` (`8032cae20`) is not
brought: it is the pinned-read hardening, gateway code, expected on the one branch by its own merge.

The "dry run" column names the check that shows the fix: **H** = `srv4/first-action/run.sh` (every SRV4 step of
`session.sh` in server mode, from the settings template, in a Linux container, to its first program, which is a
stand-in that records its arguments and environment; 25 of 25 checks pass on the final head, k1 and k2 included); **C** = the stage dry run's copy check in a
Linux container (15 of 15); **W** = `srv4/wal-disk-test.sh` (5 of 5); **L** = `srv4/long-post-test.ts`; **T** = the
toy dry runs of section 1.1.

| # | Fault (where met) | Fix | Dry run |
| --- | --- | --- | --- |
| 1 | `stage` ran `df` on `DEMO_ROOT` before anything made it (machine A, 22:51) | `stage` makes `DEMO_ROOT` (mode 700) first | H: "DEMO_ROOT made before df" |
| 2 | `WAL_ROOT/card-wal` and `study-wal` not made (machine A, 23:10) | made by `stage` and again by every step's server environment | H: "WAL folders made" |
| 3 | The second NVMe empty on a new machine (both machines) | `srv2/wal-disk.sh MOUNT`, called by `stage` when `WAL_DEVICE=auto`: formats the one NVMe that does not hold `/` and mounts it; does nothing when mounted; refuses a drive with a mounted partition or more than one candidate | W: formats the right drive with stand-in tools, the four refusals |
| 4 | The template's `SCALE1_IMAGE` folder name was not the tag `readScaleSeal` asserts (machine A, 23:17) | the template names `/var/tmp/srv2-scale1/arm-d7-wfix-pool-seed`; `stage` checks the folder name against `transfer.json`'s tag right after the digests, with a message | H runs the template's value; the tag check itself needs the bucket's file (section 4) |
| 5 | `DOCKER_HOST`, `DX_V01_BUILD_RECEIPT` and `PATH` to the build's tools not set (machine B, b4 tries 1 and 2) | the server environment of every step exports all three; every run record now carries them | H: the backfill's stand-in sees the socket, the receipt and the tools; the records name them |
| 6 | Login user `ubuntu` with sudo, not root (machine A, 22:48) | every usage line, the plan and the installers say `sudo`; `session.sh` names sudo when it refuses; `srv2/run.sh` runs a step detached under sudo | H runs as root; sudo itself only on the machine |
| 7 | b1 read `.db` and `.accounts[...]` from the ready file (machine B) | `.database` and `.roster.find(...)`, then an assertion on both before the probe | H: b1 against a ready file of the real writer's shape |
| 8 | The part prefix `pl:0000${d}` in `xq6/server.ts` and `xq7/server.ts` covered 10,000 of 100,000 subjects (machine B, 00:16 and 00:52) | the prefix comes from the subject count (`pl:000d` at 100,000, `pl:00000d` on the 1,000-subject toy), and a count that examined other than every subject stops the run | T: xq7's toy run splits 1,000 subjects into ten parts of 100 |
| 9 | The stack name prefix in `xq1/server.ts` refused by `stack/up.sh` (machine B, b4 try 2) | `tx2-dxscale1-v01-xq4-`, the prefix `stack/up.sh` line 369 admits (the driver's private copy ran with it) | by reading; xq1 runs on bare metal only |
| 10 | `fetch` ended the one backfill request at 300 s ("HeadersTimeoutError", machine B, b4 try 3) | `xq1/long-post.ts` `postJson` through `node:http` with one deadline of its own | L: a 310 s answer: `fetch` fails at 301.5 s with HeadersTimeoutError, `postJson` answers 200 at 310.0 s; its own 2 s deadline still ends a request |
| 11 | b5 and b7 used copies of the backfilled database that nothing made, and copies carried its "used" marker (machine B, by reading) | every copy is made first by `make_copy`, which now checks the copy's file bytes and entry count against its source and removes the copied marker; b5 (q3) and b7 (q4) make theirs before the program | C: a used source's marker removed from the copy only; a copy that differs refused. H: q3 and q4 make, check and remove their copies |
| 12 | The backfill printed nothing for 34 minutes, and its "sample check" took 2,027 s | a progress line every 60 s from the writer's native t (one transaction per batch: about 4,483 at 1 billion); **found by reading:** SRV3's `sampleSeconds` was taken after the rebuild dry run, so the 2,027 s held both; each is now timed and printed apart; the sample size is the setting `VERIFY_SAMPLES` (default 1,000 per account, 10,000 in all) and the dry run `REBUILD_DRY_RUN` (default on) | L: the ticker printed five progress lines over 310 s. H: q1 passes both settings |
| 13 | Tracing off for the demo stack (machine B, the warm field-history page) | `demo/server-up.sh` takes `DEMO_TRACE_LEVEL` (default off as before); the session's `DEMO_TRACE` (default summary) sets it, with `DEMO_TRACE_COMPONENTS` (default `gateway`: the gateway's spans only, because `summary` alone also logs every PostgreSQL statement's duration and runs JFR on three JVMs); each demo step archives the stack's traces into its evidence | H: q2's bring-up gets `DEMO_TRACE_LEVEL=summary` and `gateway` |
| 14 | The read guard's fallback counter not recorded (machine A, 02:05) | the pinned read steps (`rd1/pinned-ladder.ts`, used by the card, the study and the read steps) record the guard's accepted, never-written and fallback counts per step; xq7's windows record them; every demo step writes the readers' `scan-stats` at start and end | H: q2's two scan-stats files; the counter exists only on a build with the hardening (section 4) |
| 15 | Machine A's `session-a4b.sh`: the card at 3 permits and parts 1, 2 by a private copy | settings `CARD_PERMITS` and `CARD_PARTS` | H: q3's card parts take both |
| 16 | Machine A's `extras.sh`: A1 at both pins and 16 seats | settings `A1_VARIANTS`, `A1_PINS`, `A1_SEATS` | session.sh's checks of the values |
| 17 | Machine A's `carddry.sh`: the card's dry run alone, again | the step `carddry` (a new folder each time); `stage` runs it only with `STAGE_CARD_DRY=1` | H: carddry reaches card part 1 on its own copy |
| 18 | The drivers' `run.sh`, `run2.sh`, `runw.sh`: steps detached and logged by hand | `srv2/run.sh STEP TAG`: detached, logged to `/var/tmp/srv2-logs/TAG.log` with start and exit lines | syntax only on the Mac |
| 19 | The wrappers recorded their own diff and environment beside the run record | every run record names the code that ran (`codeRan`, `dirtyFiles`, also on the server) and the environment | H: the records carry COMMIT and the socket |
| 20 | **New, by reading:** a bring-up of the backfilled copy would stop at its identity check (its native t and datom count exceed the seal's), so b6 and every question step on the index could never start | `DEMO_INDEXED_COPY=1` (set by `demo_up` whenever it brings up another original): head equal to the seal's, t and records above it, the AGE1 seal check skipped, the ready file says `indexed-copy` | H: q2 passes it; the check itself needs the real copy (section 4) |
| 21 | **New, by the harness:** `held()`'s wait for the runner's setup file ended every held run (a5, a6, P1 to P4) under the step's `set -e` while the runner's folder did not exist yet | `|| true` on that poll | H: p1 to p4 exit 0 to their runner |
| 22 | **New, by the harness:** `carddry` wrote its log into a folder nothing made | the folder is made first | H |
| 23 | **New, by the harness:** `stage` called `v01/build.ts` by a relative path (it worked only from the checkout) | by the script's own path | H |
| 24 | **New, in the evidence:** the uncached-read steps wrote to `$OUT_ROOT/pf3` instead of `$OUT_ROOT/a2/pf3` (`step` is not set in the child shell) | the functions read `SRV2_STEP` | H: r1 writes `r1/pf3`, `r1/pf6`, `r1/pf12` |
| 25 | **New, in the evidence:** b4 read the same `datomic_kvs` size before and after the backfill (bytes per entry 0) | the database's size is recorded beside it; the cause is not found | — |
| 26 | **New, on the toy (protection block):** a declaration over `:task/field-0` and `:task/field-1`, which already held clear values, made every read of their rows answer 503 `ErasureFrontierUnavailable` (`envelope/decode!` refuses a stored value that is not a sealed token); the staging route accepted the declaration | not fixed (product code; a migration is out of scope): the block protects two attributes the database has never held, `:form/government-id` and `:form/date-of-birth`, so every protected value is sealed from its first write | K gate |
| 27 | **New, on the toy:** the K block's setup reads right after a declaration met 503 while the gateways caught up | the runner retries `ErasureFrontierUnavailable` for up to 60 s on its own setup reads only (never on a measured request) and records how long each gateway took | K gate |

### 1.1 Toy dry runs (Mac, one ordinary heavy token each, times diagnostic)

- **q2 (`session.sh q2 --dry-run`: `xq7/gate.sh` toy stack with the question reader, `DX_CROSS_INDEX=1`, the sweep's
  shapes; `xq7/dryrun.ts` declares deep-6 and backfills, then `xq7/server.ts` with `DX_XQ7_PLAN=index`; run 16:05 to
  16:10 EST).** The index plan ran to its last line (`done`): the count of 1,000 subjects split as `pl:000000` to
  `pl:000009`, ten parts of 100 (the prefix fix), answered 1,000 on the index route at widths 1, 3 and 6, cold and warm;
  the filter answered on the index; the child count and the top 100 were refused by the index (`UnsupportedOperation`,
  fallback sweep) and answered by the sweep on the question reader, as predicted for the server; every split gave one
  answer; then the seven windows beside 256 pinned re-readers and the save loop, each question looped through its
  window with one answer throughout (count 42 runs, filter 110, child 19, top 82). The read guard's counters are null
  (the hardening is not on this base). The toy holds no profiles or tasks, so the filter, child and top answers are 0
  and empty. The step's exit was 1 only because the dry-run harness then deleted its toy database through a client
  whose idle socket the gateway had closed; fixed in `xq7/dryrun.ts` (a new client for the cleanup). A first attempt
  (16:00) stopped at the child count because the toy stack had no sweep shapes; the dry run now turns them on as the
  server bring-up does. **Rerun on the merged head (17:55 to 17:59 EST): exit 0**, 24 question runs (count 1,000 on
  the index, filter on the index, child count and top 100 on the sweep, one answer each), 7 windows, the cleanup clean.
- **p1 (the held runner's miniature with P1's settings):** `session.sh p1 --dry-run` on the merged head (`act7/miniature.sh`:
  a fresh toy stack in the lab VM, the SCALE1 toy fixture aged by AGE1's own code, then the held runner with P1's six
  settings from the same list the server run uses; 17:31 to 17:39 EST). `ACT7 RUN PASS`; every one of the twelve windows
  recorded `"unpaused": true` and `"publishRule": "account"` (the Publish committed under the account guard while saves
  kept running); the held account's compiler stamp stored at enrolment equals the build's (`ef5124d35ead…`). Two earlier
  attempts stopped before the toy started, both on the lab VM's image rules, not on the session's code: the stack
  refuses the shared runtime tag (the run now names a private image through its receipt), and the first image chosen
  was removed from the lab VM by its owner during the wait. P2 to P4 were not run on the Mac (the orchestrator held
  heavy slots for other merges from 16:05 to 17:30, one slot after); the first-action harness shows the session passes
  their settings unchanged, and their settings come from runs their builders proved at toy size.

### 1.2 The protection block's toy gate (`srv4/protect/gate.sh`, run 2026-11-30 19:14 to 19:25 EST, one heavy slot)

One command, one exit code: **exit 0, both writers passed** (`k-gate-5`). Each writer gets its own toy stack whose
gateways run the trusted staging route (`stack/up.sh` `DX_ERASE_STAGING=1`: the `removal_authority` database in the
stack's PostgreSQL as authority and key store, a fresh wrapping key, a random token), then `srv4/protect/run.ts` at
toy sizes: two cells of the production tape S (rates 50 and 235, 8 s each), a 16-seat read line for 3 s, unprotected;
K0; the same sealed; the read-back; on the per-subject writer one removal during a cell and the read line. Counts are
exact; times are diagnostic (Mac lab VM).

| Reading | Per-subject writer (k1) | Grouped writer (k2) |
| --- | --- | --- |
| K0: declaration answered | `{sealed: true, erasure: {seq: 0}}` in 110 ms | the same in 145 ms |
| K0: read back, gateways serving again | `protected: true, seq: 0`; reader 6.0 ms, writer 11.3 ms later | reader 2.7 ms, writer 11.5 ms |
| K0: stored state changed | 3 transactions (t 1,431 to 1,439), logical head 126 unchanged: 3 `:db/txInstant`, 2 `:db/ident`, 2 `:db/fn`, 1 `erasure-ledger`, 1 `erasure-seq` | the same |
| Tape per half | 126 saves, 2,649 facts, 0 refused, both halves | the same |
| Protected facts in the sealed half | 241 of 2,649 (9.1%: 48 of 432 at rate 50, 193 of 2,217 at rate 235) | the same |
| Sealed values written (counted in the database) | 241 | 241 |
| Lock acquisitions by the tape | off 0, sealed **0** | off 0, sealed **126 (one per save)**, held 2,982 ms in all (23.7 ms a save on the toy), waited 1,098 ms in all, longest wait 91 ms |
| Authority reads | writing gateway: off 10, sealed 167 (the runner's basis reads included); reading gateway: **one per read request in both halves** (off 600 of 600, sealed 831 for 825 plus the runner's 6) | off 10 and 609 of 609; sealed 166 and 711 for 705 |
| Read-back at the head | 47 subjects, 1,972 fields, 94 protected (opened), **0 differences** | the same |
| K4: one subject's two protected fields removed during the cell at 235 and the read line | removal acknowledged in 62 ms (seq 1); 11 reads and 0 saves answered 503, from 21 to 110 ms after the request; after the acknowledgement 94 saves and 1,978 reads, 0 refused; at the pin before the removal both rows answer `erased` on both gateways; at the head the tape had saved the subject again (2 new rows), no removed value answered | not run (k2 has no removal) |

Findings from the gate's earlier runs (`k-gate-1` to `k-gate-4`, same evidence folder):

- **Declaring over attributes with clear history makes their rows unreadable** (fault 26): the first design declared
  `:task/field-0` and `:task/field-1`; every read of a row holding one answered 503 for the 60 s retry. The block now
  protects `:form/government-id` (nine digits) and `:form/date-of-birth` (`19YY-MM-DD`), the tape's slots 0 and 1
  under new names; the unprotected half writes the same slots as `...-off` attributes. In the SCALE1 data slots 0 and
  1 are 11.4 of a subject's 160.4 facts (7.1%), but those stored values keep their old names in clear: **the 1 billion
  copy holds no value of the protected attributes before the tape**, so the share of the seal that is sealed is 0 and
  only what the tape writes after K0 is.
- **A 503 after the removal's acknowledgement** (`k-gate-4`): one read that started after the writing gateway
  acknowledged the removal was refused while the reading gateway caught up (the 503s ended 125 ms after the request,
  the acknowledgement came at 42 ms). The session's K4 records 503s after the acknowledgement apart
  (`refused503AfterAck`); `k-gate-5` had none. That run's "gone at the head" failure was the check's fault: the tape
  had saved the subject again after the removal; the check now accepts new rows at the head and refuses only a removed
  row not `erased` or a removed value answered.
- **The off half is not a baseline without the authority:** with an authority configured, every read does one
  authority read whether the database is protected or not.

## 2. The self-delete timer (`srv4/self-delete/`)

**What it is.** `self-delete.sh` (installed as `/usr/local/sbin/srv4-self-delete`), a root `systemd` service and timer
that runs it every minute from one minute after boot, `install.sh`, and the private file's template. It needs bash,
curl, awk, date and pgrep; nothing of the session's scripts, no node, no checkout. Its state is in `/run` (memory).

**Triggers (any one deletes):**

| Trigger | Rule |
| --- | --- |
| Deadline | the clock passes `DEADLINE_EPOCH` (plan: order time plus 17 h 30 min); only `postpone MINUTES --by NAME` moves it, 1 to 600 minutes at a time, logged with the name; no command removes it |
| Idle | for `IDLE_MINUTES` (30) no process runs `srv2/session.sh` and `docker ps` lists no `tx2-` container; Docker not answering counts as no container |
| Spend | `SPEND_BEFORE` + hours since `ORDERED_EPOCH` × `PRICE_PER_HOUR` reaches `SPEND_LIMIT` (19), or `session.sh`'s watcher wrote `STOP-DELETE-NOW` |

On a trigger: a log line; one try (ever) to copy the evidence to the bucket when the storage file is present (the
`finish` archive, or the evidence folder streamed by `tar | rclone rcat`, which needs no free disk; 15-minute limit;
a failure never stops the delete); then `DELETE /servers/<id>`. 204 (or 200, 202): done, quiet afterwards. 404: already
gone, quiet afterwards. Anything else (401 for a wrong key, 5xx, no answer): logged with the attempt number, and tried
again at the next minute while the trigger holds. `check` makes one `GET /servers/<id>` and prints only the HTTP
status; `dry-run` does everything but the DELETE and says what it would have done; `status` prints the triggers, idle
minutes and spend. The key goes to curl on its standard input, never on a command line; the key, the server ID and the
deadline are never printed or logged.

**Tests** (`self-delete/test.sh` against `self-delete/stand-in.mjs`, a local stand-in API on 127.0.0.1): 29 of 29 on
the Mac (bash 3.2) and 29 of 29 in an Ubuntu 24.04 container (bash 5.2, the server's GNU tools, curl and pgrep):
no trigger, no call; deadline; idle 31 minutes; not idle at 10; a running step and a container each reset the idle
clock; Docker down still lets the idle rule delete; spend 19.62; the stop file; a wrong key (three ticks, three
DELETEs, "HTTP 401 (attempt 3); trying again in 1 minute", the evidence copy tried once, the wrong key not in any
output); 404 (one DELETE, no call and no log line after); 500 retried; dry-run; check with the right key (`HTTP 200`,
exit 0) and a wrong one (`HTTP 401`, exit 1); postpone (+2,700 s, the name logged, mode 600 kept; 0, -5, 601 and a
missing name refused; an unknown command refused); a private file with mode 644 refused; an unwritable log (as on a
full disk) still deletes; the evidence copy of an archive, of a stream, and a failing copy; no key or server ID in
any output or log.

**What it cannot survive:** a machine that is powered off, hung or without a working network. **No backstop is known
for that case** (corrected 18:10 from the orchestrator): the provider's scheduled deletion takes only a server ID and
removes the server "at the end of the billing cycle", with no time, and the provider's documentation does not say what
that means for an hourly server. The plan's S0 calls it once and records the `scheduled_deletion_at` it reads back; if
that time is later than the session's deadline it is not a guard, and the timer is the only one. A key the provider has revoked or that lacks the delete right
(it retries every minute and logs it, but cannot delete; `install.sh` refuses to enable it unless `check` answers
200); a provider API down past the deadline; someone with root stopping the timer or editing the private file; a clock
far wrong (deadline and spend both read the wall clock); a reboot (the idle clock restarts from the boot; the deadline
and spend rules are unaffected). Not tested on the Mac: the systemd units themselves and the one-minute cadence
(each test tick is one `run`), and the real provider's answers (the plan's first command checks them).

## 3. The plan

`srv4/SESSION-PLAN-2.md`. Steps, central minutes and the headline prediction (ceilings and "wrong if" in the plan):

| # | Step | Central min | Ceiling USD | Headline prediction |
| --- | --- | ---: | ---: | --- |
| S0 | rent, timer, bootstrap, check | 10 | 0.27 | `check` HTTP 200; 22 page scripts |
| S1 | stage | 22 | 0.73 | 16–25 min; DEMO READY head 28,309,866, 1,000,251,169 records |
| Q1 | backfill the index | 74 | 1.82 | 17,934,000 entries exactly in 1,850–2,260 s; 0 mismatches; dry run 0/0; sample check 60–600 s ★ |
| Q2 | questions on the index, question reader, alone and beside load | 80 | 2.36 | agreement 0 differences; index count 100,000 warm 0.05–0.5 s ★; child count 26,800 by the sweep in 85–130 s at width 3 ★; top 100 25–50 s ★; re-readers within 10% of control |
| Q3 | index on against off on the save cells | 145 | 3.09 | p50 +0.5–2 ms, p99 +0–8 ms; per-subject share under 30% with the index on ★ |
| k1 | K0, K1, K3, K4: per-subject writer, the tape and the 256-seat read line off, declaration, sealed, read-back, one removal | 60 | 1.45 | K0 in 0.2 to 5 s ★, head unchanged; save p50 +0.3 to +1.0 ms, p99 at most +5 ms, 0 lock acquisitions; one authority read per read, reads a second within 10% of the card ★; one removal: every account refused for 0.3 to 3 s ★, no removed value answered after |
| k2 | K0, K2: grouped writer, off against sealed | 55 | 1.27 | one lock acquisition per save; a cap near 70 to 120 saves a second; wrong if p99 at most 50 ms at 100 commits a second or more |
| P1 | Publish at 100,000 subjects beside saves | 65 | 1.82 | 24 of 24 inside one second; live ratios 0.8–1.3 at 3.5 and 23.5 saves a second, 1.3–2.5 at 39.4 ★ |
| P2 | three accounts settling at once | 135 | 3.45 | 0 refused frames; 65–100 min; saves within 1.3 times ★ |
| P3 | a subject owing 200 forms | 70 | 2.73 | settles in 25–50 min, every frame within 8,000 µs ★ |
| P4 | 1.25 MiB of definitions by reference | 30 | 1.09 | records 3.5–3.6 KB; 20 of 20 inside one second |
| R1 | read permits 3, 6, 12 (out when k1 and k2 run) | 75 | 2.18 | not-in-memory p99 250–320, 350–480 ★, 550–640 ms |
| F | finish, delete, ledger | 15 | 0.36 | the provider answers 404 |

With k1 and k2 (R1 out): central 761 minutes, USD 13.82; at every ceiling the rule runs P2, refuses P3 and P4, and
the session ends near USD 16.6. The K block displaces R1 always (USD 1.36 central) and, at every ceiling, P3. Without
it: central 721 minutes, USD 13.10; at every ceiling the rule refuses P4 and R1 and the session ends near USD 16.6.
COMMIT is the one branch's head at order time merged with this branch; section 2.1 of the plan lists
the options each step turns on.

## 4. What the Mac could not prove

- **Nothing at 1 billion.** Every number in the plan is a prediction; no time measured on the Mac is a result.
- **The programs that run only on bare metal:** `xq1/server.ts` (q1, q3's verify, q4) asserts a physical Linux host;
  its prefix fix is shown by reading `stack/up.sh` and by SRV3's driver copy that ran with it. Its long request and
  progress code is shown by L only.
- **The demo bring-up of a real copy:** `DEMO_INDEXED_COPY` and `DEMO_TRACE_LEVEL` are reached with their values (H)
  but the identity check against a backfilled 1 billion copy, and the traces' size at `summary`, need the machine. The
  toy demo is the owner's and was not touched.
- **The seal metadata's tag check** in `stage` comes after the bucket's digests; the bucket needs credentials the Mac
  does not hold.
- **The read guard's counters:** the hardening is not on this branch's base; on it the counters are recorded as null.
  They appear once COMMIT carries the hardening.
- **`sudo`, the real NVMe drive, the systemd timer's cadence, the provider's API and the outbound HTTPS path** from the
  rented machine (the first command of the session checks the last two).
- **The protection block at size:** K0 on a 1 billion copy (the gateways' sync, the declaration's time), the lock's
  hold at the card's rates, the authority read's cost beside 256 seats, and the 503 window of one removal beside
  12,000 reads a second are predictions; the toy shows only that every step runs and every count is exact. The 1
  billion copy holds no protected value before the tape (section 1.2).
- **Steps not dry-run on a toy here:** q1, q3, q4 (bare metal only), P2 to P4 (their settings come from runs already
  proven at toy size by their builders: a6's miniature in SRV2, ACT6's RELEASE-LIMITS section 6; H shows the session
  passes them unchanged), R1 (the study's "all" windows at 6 permits never ran anywhere).

## 5. Cleanup

No container, volume or image of this work is left in the lab VM: the toy stacks removed themselves with their
volumes (checked by prefix); the Ubuntu image this work pulled for the timer's Linux test was removed by its ID (the
older image of the same tag, pinned by the build, is untouched); the build links to `srv3-fix1`'s built packages were
removed from this worktree (that worktree untouched). No heavy slot is held. Private evidence (29 MB: dry-run records,
logs, the harness and timer outputs, the first-action and SRV3 wrapper reads) is in
`~/Claude/Projects/triplex-db-2/evidence/DX-SRV4/`; nothing private is in the repository (scanned for home paths,
addresses, the socket path, keys and server IDs before each push). The worktree stays for the next builder.
