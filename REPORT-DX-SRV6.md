# DX-SRV6 report

[Session plan 4](lab/experiments/EXP-DX1/srv6/SESSION-PLAN-4.md) books **741–1,785 machine-minutes and USD 13.46–32.43**, including deletion time on both machines. The cap is USD 40. Provider calls, rentals, server starts and billion-record measurements were outside this task.

| Step | Low–high minutes | Prediction |
| --- | ---: | --- |
| Guard and bootstrap | 10–20 | Each timer prints `HTTP 200` and is active by minute 8. |
| Archive stage | 16–40 | Fetch 4–8 min, logical head 28,309,866, count 1,000,251,169. |
| Catalogue prep, conditional | 35–145 | About 1.6B row datoms, zero uncovered rows or public journal changes. |
| Publish | 50–100 | At least 23 of 24 within 1 s, first correct p50 30–80 ms. |
| Removal | 45–100 | One removal 0.3–3 s, zero unrelated refusals or wrong pins. Merged notices arm predicts one or more new valid notices and settled outcomes, zero duplicate effects. |
| Commit latency | 45–120 | Loaded field-save p50 8–12 ms, p99 40–65 ms. |
| Catalogue pair, conditional | 110–290 | Extra ten-fact p99 0–2 ms, within the off/off margin frozen before the on/off measurements. |
| Q1 | 60–100 | 17,934,000 entries, zero differences, backfill 1,850–2,260 s. |
| Q2 | 60–130 | Warm count/filter 0.05–0.5 s, width-three child count 26,800 in 85–130 s. |
| Q3 | 115–170 | Added p50 0.5–2 ms, p99 0–8 ms, per-subject route under 30%. |
| Option B | 75–240 each on two machines | Zero lost receipts, read gap under 1 s, first protected save 12–35 min. |
| B then A deletion | 15–30 each | Matching evidence digests, then the server list reads 0. |

## Gate and evidence audit

- The dispatch records the parsed step, private settings digest, release commit, controller commit, tagged attempt, billed roles, budget decision and actual child status. It creates a fresh directory before it writes. The toy gate reads each new record back and verifies status, source, attempt and budget decision. A dispatch exit zero means successful execution of that command, independent of product results.
- The catalogue comparator admits six off arms and six paired arms with exact mode order, 10 facts, 256 readers, ≥500 observations per arm and identical tape/seal hashes. It requires distinct copies, current source/settings and fresh evidence paths, and freezes and hashes the baseline before the on arms. It outputs differences and bindings. Reviewed arm generation, coverage and inference are still required before drawing a result.
- The removal window records raw timestamps and results from the current run on its own copy. The inherited removal gate checks actual current/old pinned answers, read-back and resumed operations. The added path verifies the persisted per-account response and records exact pinned rows for unaffected traffic across the phases. It gives no target verdict from missing overlap samples.
- The notices probe runs on the removal's own database and account. It checks an owed release across the fresh removal, verifies next-release order and settlement, folds the expected deliveries and ledgers, reads the receiver's durable digest and checks replay has zero effects. Its record binds the source, handoff, scope, release positions, removal command and checkpoint.
- The machine-loss driver checks the pinned handoff, loader receipts and adopted head and compares both roles' source, seed manifest, images and aged handoff before offers. The existing driver checks receipts and reads and records recovery phases. No new product verdict is emitted by the wrappers.
- No acceptance files were changed. The named edited paths are absent from the acceptance pins.

Initial toy gate under one heavy token exited 0. Evidence is in the private DX-SRV6 evidence folder under `toy-1`. It exercised local parsing, dual-machine budget arithmetic, refusal and record creation without a network or engine. The toy gate made no statement about Datomic behavior or server adoption.

## Open

The RC tag, approved profile and profile-on review must exist before the session. The catalogue implementation and its reviewed backfill/pair launcher are merge-dependent. The notices probe is included. Its live verification depends on the fix's merge and the profile-on release candidate. The two-machine aged run, physical storage setup, provider key allowlist edit, and actual timer and deletion readbacks await the operator's session and independent review.
