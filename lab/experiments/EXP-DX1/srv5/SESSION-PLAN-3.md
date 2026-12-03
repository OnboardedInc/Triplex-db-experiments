# SRV4 server session on the integration branch

**North star.** P1 and P4 through exact questions at pinned cuts on the backfilled index, and P5 and P2 through
Publish alongside continuous saves. The approved purpose is question speed and Publish beside saves at **one
billion records**. Run Q1–Q3 first, followed by P1. The background frame measurement has first claim on time after P1.
[Scope](../../../SCOPE.md) · [North star](../../../NORTH-STAR.md) · [Targets](../../../TARGETS.md)

## One machine and the stop rules

- One f4.metal.small at the archival seal's site, 12 cores, 96 GB and two 960 GB NVMe drives, USD 1.09 per hour.
  About 18 machine-hours sets the authorization ceiling of **USD 19.62**. S0 starts the clock at the order.
- Before starting a new step, add elapsed spend, the next step's high estimate, and 30 minutes for final evidence
  and deletion. Above **USD 17**, the driver skips that step and stops admitting new work (exit 98). At **USD 19**
  stop work, copy the available evidence and terminate the rental (exit 99 and the independent timer). Leave the
  full 30 minutes available even if an earlier step was cheap. The timer uses idle ≥30 minutes, USD 19 and the
  fixed order time plus 17 h 30 min. No planned extension.
- Stop a step at 125% of its high estimate. Retry a refusal before the first offer once after diagnosing it,
  with a new tag, a fresh copy, and a fresh spend check. Preserve the first refusal. Skip after a second refusal.
  A wrong answer, any difference in the correctness comparison or a lost save stops the step and the steps that
  depend on it. Keep sync commit, the single database, and the original stopped seal.
- Do not start in the last 24 hours of a usage week or when the usage reading is over 80%. Before ordering, pin the
  one branch with the reviewed read options merged, bring in this lab branch, push the exact session build, and
  check it from a clean checkout. This preparation merged integration revision `756bea034`. It includes the load
  race fix, Publish, removal on request, the row-text check, the protected-transport check and the test repairs.
  The read options remain off by default in product code. `READ_OPTIONS_REF` pins the reviewed opt-in revision;
  if the merge is squashed, use the orchestrator-approved equivalent commit. Refuse the order if the scripts or
  read-options pin are absent. See [integration readiness](../v01/READINESS.md).

## S0 · Order, verify deletion guard, then bootstrap

Use the order epoch from the provider and record `date` at each handoff in the private ledger. The start estimates
are relative to the order. Keep the provider connector and a driver available for immediate deletion through S0.

| Elapsed minute | Action | Guard |
| --- | --- | --- |
| 0–2 | Order one machine. Record the order epoch and read its public address. Call the provider's scheduled deletion **once**, read the machine back and record the response and `scheduled_deletion_at` verbatim in the private ledger. | **Timer absent.** Driver monitors with immediate provider deletion available. Scheduled deletion is a second guard only if an actual returned time is at or before the local deadline. A missing time or a later time leaves the driver as the guard. |
| 2–5 | After the machine exists, create **one** API key through the provider connector. Restrict its allowed addresses to this machine's public address only. Write the key directly into the machine's root-owned mode-600 `/root/srv4-self-delete.env` with the order epoch, deadline and limits from the template. | **Timer absent.** Driver remains available. Use a private input channel to the root-only file. Keep the key value out of command arguments, shell history, the checkout, logs copied back, the ledger and pages. |
| 5–8 | Transfer the timer's public script and units from `COMMIT` to a staging directory and run `sudo bash install.sh` from that directory. Require the literal `HTTP 200`, an active timer and a listed next tick within about 60 s. Transfer the bootstrap script and `lib.sh` from the same commit if the checkout is still to be cloned. | **Timer absent until this completes.** On any non-200, missing unit or incomplete installation by minute 8, delete immediately using the provider connector, confirm gone, and delete the key. Keep the provider's scheduled deletion response in the ledger. |
| 8–15 | With the timer proven active, run `sudo bash bootstrap.sh --require-timer "$COMMIT" /var/tmp/srv2-src`. Install the separate private settings and storage files as root, mode 600. From the bootstrapped checkout run `sudo bash lab/experiments/EXP-DX1/srv2/session.sh check --settings /root/srv2.settings`. | Expect `bootstrap done: node v22.23.2`, the page-script check and exit 0. On a failed bootstrap or preflight, use the immediate delete path. |

The timer uses its own clock and script outside the checkout. At USD 19 it may spend up to 15 minutes attempting
the evidence copy before its first delete request. A powered-off machine, an unreachable provider or persistent API
errors can delay deletion. The driver keeps ownership of verifying deletion through the connector. Once the provider
confirms 404, delete the per-machine key through the connector and record that result in the private ledger. A 200
GET is the preflight for the address restriction and key; the actual deletion outcome is established at teardown.

## Server steps

Run commands from the pinned checkout. `run.sh STEP TAG` below stands for
`sudo bash lab/experiments/EXP-DX1/srv2/run.sh STEP TAG`. Check `session.sh spend --settings /root/srv2.settings` and
record it before every step. Keep detached logs and the per-step records. Low and high figures below are machine
minutes and dollars at USD 1.09 per hour. The high estimates are the admission inputs in [lib.sh](../srv2/lib.sh).

| Step | Command and enabled options | Min low–high | USD low–high | Prediction and refuter | Dependency and stop |
| --- | --- | ---: | ---: | --- | --- |
| S0 | Order and guard sequence above. Timer idle 30 min, USD 19, fixed deadline. | 10–15 | 0.18–0.27 | HTTP 200, active within 8 min, check and bootstrap by minute 15. Refuted by any other status, missing activation, or minute 8 without the active timer. | Approved build and available driver. Delete on guard failure. |
| S1 | `run.sh stage stage`. WAL drive auto, staged card dry-run off. Demo uses `DX_PINNED_SHORTCUT=1 DX_PINNED_CUT_LOOKUP=1`, ID lists and full sweep shapes. Gateway summary tracing. | 16–40 | 0.29–0.73 | Fetch 4–8 min and `DEMO READY head=28309866 records=1000251169` on the pinned seal. Refuted by any digest, tree, tag or seal difference, or beyond 40 min. | S0. Stop on any storage or seal check failure. |
| Q1 | `run.sh q1 q1`. Deep-6 index, tuned reader, `DX_CROSS_INDEX=1 DX_INDEX_QUERY_PERMITS=1 DX_PINNED_SHORTCUT=1 DX_PINNED_CUT_LOOKUP=1 DX_RD1_READ_FILTER=1`. Check 1,000 subjects per account and run rebuild verification. | 60–100 | 1.09–1.82 | 17,934,000 entries, 0 differences, rebuild adds and retracts 0. Backfill 1,850–2,260 s. Refuted by a different count, a nonempty rebuild, any mismatch or backfill over 2,700 s. | S1. Stop Q2/Q3 on a correctness defect. |
| Q2 | `run.sh q2 q2`. Backfilled working copy, question reader on cores 10 and 11, `DX_CROSS_INDEX=1 DX_READ_IO_COUNTERS=1`, both pinned-read options, ID lists and full sweep. Main sweep permits 3, question-reader sweep permits 2, index permits 1, `DX_XQ7_PLAN=index`. | 60–130 | 1.09–2.36 | Zero gate differences. All widths give the same answers. Count 100,000 and warm count/filter 0.05–0.5 s, child count 26,800 on the sweep at 85–130 s at width 3. Save p99 ≤1.25× at 256 pinned readers. Refuted by any wrong answer or route, warm count/filter above 2 s, child count above 260 s at width 3, or save p99 above 1.5×. | Q1. Run agreement before timing. A difference stops Q3. See [SRV4 Q2 bounds](../srv4/SESSION-PLAN-2.md#41-q2s-predictions). |
| Q3 | `run.sh q3 q3`. Scorecard part 2, off/on Deep-6 on distinct copies, tuned reader (12 permits), identical production-S-noburst 300 s cells. `DX_S2_PRODUCT=1 TX2_SUBJECT_WIDE=1 TX2_SUBJECT_HINTS=1 TX2_GENERAL_PREFETCH=1`. | 115–170 | 2.09–3.09 | Index on adds 0.5–2 ms p50 and 0–8 ms p99. Refuted by >15 ms extra p99, or any lost save or read-back difference. Expect <30% per-subject route with index on. ≥95% refutes the route prediction. | Q2. Abort on any wrong result. See [SRV4 Q3 cells](../srv4/SESSION-PLAN-2.md#42-q3s-predictions-srv1-d5-b5-corrected-by-srv3s-1-billion-card). |
| P1 | `run.sh p1 p1`. Held runner on a separate seal copy, server-32. `TX2_PUBLISH_BESIDE=1 TX2_ENROL_BESIDE_SAVES=1 TX2_ACCOUNT_KEYS=1 DX_ACT8_UNPAUSED=1 DX_ACT3_SETTLE=0 DX_ACT3_AT_LEAST=1`. Twelve control/Publish windows over rates 3.5, 23.5 and 39.4/s and barrier-6/rolling-6. | 50–100 | 0.91–1.82 | 24 Publishes total, at least 23 inside 1 s, first-correct p50 30–80 ms and 0 refused. Save p99 ≤1.3× at 3.5 and 23.5/s, 1.3–2.5× at 39.4/s over whole windows, ≤1.3× outside stalls. Refuted by <23 in 1 s, p50 >120 ms, any refusal or early/wrong answer, >1.5× at the lower rates or outside stalls, or >2.5× at 39.4/s overall. The P5 bar remains 1.5× for the whole window. | S1 and sequence after Q3. Stop on a correctness failure. |
| F1 | `run.sh frame frame`. SDK `save-wire`, ordered per-subject live writer, native stage and entry clocks, activation and notice write classes. Crossed shape matrix below. | 25–75 | 0.45–1.36 | Median apply 2–3.5 ms, p99 ≤8 ms, and p99 added save queue delay ≤8 ms in each covered cell. Predicted byte slope 35–105 µs/KiB at fixed rows. A measured p50 over 5 ms, any observed apply above 8 ms, p99 queue excess >8 ms, slope outside that band, or too few native overlaps refutes or leaves the relevant claim unresolved. | S1 and sequence after P1. Stop on wrong read-back, refusal, missing native clocks or source mismatch. |
| C1 | `run.sh declaration declaration`, **only if the staged check has merged**. Fresh stopped copy, SDK `save-wire`, trusted staged route, `TX2_PROTECTION_CHECK_STAGED_ROWS=2200000000`. Plant one clear synthetic field and request it and an absent field in one declaration. | 25–135 | 0.45–2.45 | 409 `ProtectedAttributeHoldsValues`, policy and head stable, planted value still readable. About 1.6 billion row datoms, 21–105 min of scanning. Acceptance, changed policy, typed size refusal, fewer than 1.2 billion walked, or more than 120 min refutes the expected result or its cost. | S1, after F1, spend admission and the staged check pin. Stop at 120 min for the request. Refuse before copying on the current baseline. |
| End | `sudo bash lab/experiments/EXP-DX1/srv2/session.sh finish --settings /root/srv2.settings`. Copy archive, digests and detached logs. Verify locally, delete via provider, verify 404, delete the key, complete ledger. | 15–30 | 0.27–0.55 | One complete archive with one matching SHA-256, provider returns 404 after deletion. Refuted by missing or divergent archive, or an extant rental. | Always. At USD 19 stop new collection and delete promptly even if only partial evidence is available. |

Core plus teardown is **326–585 min, USD 5.92–10.63**. With F1 and C1 the booked range becomes
**376–795 min, USD 6.83–14.44**. These are estimates, separate from the USD 17 admission guard and USD 19 stop.
The 30-minute reserve is counted once. At 125% of the ceilings, the late optional work can be refused. Drop C1
first, then F1 if its own forecast fails, and end the session after the core purpose. Keep the original, backfilled
copy, Q2 working copy and one temporary step copy at most. Before a retry verify quiescence and remove only the
failed step's scratch copy. The expected peak is about 708 GB on the root drive. Keep the scorecard and held-run
WAL on the second drive.

### F1 · Measure the price of one frame

Use one disposable 1B copy and a short SDK diagnostic, with an otherwise quiet writer. Each of the activation and
notice write classes gets the same full factorial of 1 or 4 operations, short or wide values (64 or 768 nominal
characters) and assertion or retraction. Also hold out a four-row retraction of 4,096-character old values and one
large-to-small replacement in each class. Each cell offers 100 matched control/paired 17-field saves, with alternating
control order, a 5-position launch offset sweep and at most one background frame in flight. The synthetic frames test
the two writer classes and size effects. F1 follows the staging stack's server profile with its local WAL. P1
uses the held profile and its separate WAL device for the release and live-traffic comparison.

For each frame keep the SDK's final serialized body length, SDK rows, native datoms, old estimate, claim/operation
identity, native apply clock (`io-stats :api-ms`), gateway wait and native submit/entry stamps. This measures native
transaction-application occupancy. The full peer and client waits are reported separately and include other work such
as durability acknowledgement. For paired saves require later native order, frame submitted first, and save
submission clearly before the frame's measured apply interval ends. Non-overlapping pairs stay in the raw results.
Give a per-cell p50, p99, maximum and sample count for control and paired saves. Fewer than 20 qualifying pairs in a
cell leaves the save-wait claim for that cell unresolved. This per-frame diagnostic does not supply the production
P2 sample count or certify a queue bound under many producers.

Fit the byte slope at fixed rows and the row term at fixed payload by adjusting for observed byte changes. Check the
held-out retraction shapes against that fit. The old 70 µs/KiB assumption is plausible on this workload if the slopes
stay within 35–105 and the actual-byte model remains conservative for the held-out shapes. Otherwise report the
fitted coefficients and held-out residuals as the starting point for a replacement, and keep admission unchanged.
The Mac saw a parts frame with 97,601 bytes sent versus 7,660 estimated. Its quoted 12,693 µs is a modeled cost,
and the snapshot itself was within the modeled bound. Retraction rows and their journal copies carry old values
that are absent from operation JSON. The review also shows that enforcing the new accounting immediately would
change which legacy frames are admitted. Sources by pinned report path: ERA9 `era9/OPTION-FIXES.md` §§4.2–4.3,
ACT11 `act11/NOTICES-AFTER-REMOVAL.md` §3.7, DSN1 `dsn1/DESIGN.md` (frame service, measurement 2) and
`dsn1/REVIEW-1.md` §6.

### Deferred work

- **Per-account removal (priority after C1).** The matched full-size database-wide/per-account comparison needs
  a sealed staging copy for each arm with comparable cold state, the declaration preflight and a build cleared
  for the per-account rule. The declaration review still requires a bounded type scan, retry of
  `ProtectedAttributePending` and a recovery path for a pending declaration. Two worst-case staged scans alone
  add about 210 min or USD 3.82; that takes the all-ceiling plan above USD 17 before offering the matched saves.
  Keep the LK2 design for a later session: same production tape and protected fields, one fixed removal schedule
  under both rules, compare control versus during-removal saves by account and verify the removed values at both
  current and old pins. Predict zero unrelated-account refusals and unrelated p99 within 1 ms of its quiet control
  with the per-account rule, against 0.3–3 s of database-wide disruption. An unrelated refusal or >3 ms p99
  regression refutes that prediction. See LK2 `lk2/REVIEW-1.md`, “At 1 billion records,” and ERA10R
  `era10/REVIEW-1.md` §6. C1 leaves a measurement of scan cost if the fix is ready in time.
- **Additional SRV4 arms.** The grouped writer arm, three-account settlement, 200-form end-to-end settlement,
  5,000-form release, read-permit ladder and Q4 index bench are outside this queue. The multi-account settlement
  or 200-form ceiling alone would put the booked queue above the USD 17 guard. The shorter arms are deferred to
  reserve time for the two approved measurements and their failures or retries.
- **Publish after removal at scale.** DSN1's reach-vs-cost series and removal storms with receiver recovery need
  their own workload and the proposed versioned notice work. F1 covers its frame-service question only. This
  session adds neither a new notice format nor new admission behavior.

The pinned seal was produced by the historical loader. S1 restores its bytes before any writes and checks the handoff;
it does not replay old HTTP request bodies. Q3, Publish and the new probes use the session build's SDK, which generates
row text and row order from the rows it sends. A future loader replay must regenerate texts after any row changes
(including owner and journal position rows) and use the SDK's protected transport for a sealed scope where required.
No raw or historical HTTP payload should be fed back into this session to work around a typed refusal.

**Mac plan dry run.** From a clean source revision use `bash lab/experiments/EXP-DX1/srv5/plan-dry.sh NEW_EVIDENCE_DIR`
and separately run the timer's `self-delete/test.sh NEW_EVIDENCE_DIR` under one ordinary heavy token. The plan dry run
uses toy settings, shell/Node parsing, request-shape and spend fixtures, detached exit propagation, and zero engines.
Linux device handling, live Datomic semantics, actual provider calls, and timings require the real machine.
