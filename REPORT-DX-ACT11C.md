# DX-ACT11C gate report

North star P5. The gates check Publish, settlement and notice delivery correctness on the heads identified in the
handoff. The edit branch is `exp/DX-ACT11-notices-after-removal` at `a60eb54e2f9ca8dc6698d186a06385adfc8eea3a`.
Part (a) ran at `22d5519f1087b8b7c00d4e294339aaa32b34d362` and part (b) at
`94227807385c8bfdd02163891b413883c9b218cb`.

## Gate results

The paths starting `codex/` are relative to the private `agents/DX-ACT8/act11/` directory.

- **Part (a), 200 forms.** Exit 0. Line 3 includes `"forms":200,"subjects":72,"precondition":"progress","stops":4`
  and `"notices":{"release2":14400,"release3":7200,"all":21672},"deliveredTwice":[21672,0]`.
  Evidence `codex/held-fa-r3c.log:3,9`. Attempt `evidence/DX-ACT8/load1/load-fair-cd774801-e224-4bbf-b56c-4b5f509b24be`.
- **Part (b), held gate and ID scan.** Exit 0. `[act8] PASS {"between":{"publishes":49,"positions":485,"reads":3880},"racing":{"before":148,"after":15,"reads":163},"notices":6764}`.
  The `[act10-idscan]` line includes `"transactions":47073,"orderedSaves":45813,"generalIds":4537,"duplicates":[],"intrusions":0,"inRange":0`.
  Evidence `codex/held-fb-g4off.log:18–20`. Attempt `evidence/DX-ACT8/load1/load-fair-b19be433-1f5a-47f3-832e-4ae6b4e25f7c`.
- **Part (b), 200 forms.** Exit 0. Line 3 includes `"forms":200,"subjects":72,"precondition":"progress","stops":4`
  and `"notices":{"release2":14400,"release3":7200,"all":21672},"deliveredTwice":[21672,0]`.
  Evidence `codex/held-fb-r3c.log:3,9`. Attempt `evidence/DX-ACT8/load1/load-fair-33301ddd-9e93-4547-a248-b1b1e6586948`.
- **SDK live files, first attempt.** Both modes exited 1 after printing `Test Files 13 passed (13)`,
  `Tests 53 passed (53)` and `Errors 13 errors`. The per-file reporter printed
  `AssertionError: private stack reported a memory error` on the JVM's configured `-XX:+ExitOnOutOfMemoryError`
  flag. Both modes logged zero health observations and each stack's removal exited 0. Evidence
  `codex/live13p-first/live13p.log`, `codex/live13p-first/live13p-*.out` and the original reporter in that directory.
- **SDK live files, retry.** Plain and save-wire each exited 0 and printed `Test Files 13 passed (13)` and
  `Tests 53 passed (53)`, with zero skips and 13 healthy-stack observations each. Evidence `codex/live13p.log:3–14`,
  `codex/live13p-plain.out:179–180`, `codex/live13p-save-wire.out:181–182` and `codex/live13p-checked.log`.

## Verification

- The `s3` wrapper checked the existing HEAD and a clean worktree. The sandbox forbids Git checkout. The wrapper
  kept `srccheck.mjs`, the pinned image receipt and the handed-off gate commands and switches. It waited outside the
  heavy queue for memory and used one hold per gate, with the approved two-minute interval after each release.
- The held gate's inherited `load-fair` code reserved 2,656 MiB in the running ledger. The preflight used the
  handoff's conservative 2,736 MiB estimate. Both used the 15 GiB cap. Pool waits are in `codex/held-*.log.turn`.
- Part (b)'s 200-form gate had two admission refusals before execution. The engine printed
  `[lab] REFUSED: Diagnostic slot unavailable. Release the ordinary heavy token before retrying.` Both are retained
  in `codex/held-fb-r3c.log.admission-435` and `codex/held-fb-r3c.log.admission-473`.
- The `s3` verdict checks (`codex/*-checked.log`) compare each stdout summary with the matching attempt's result
  JSON, use a fresh attempt timestamp and nonce, and match the commit, `s3`, holder and image ID to the run's
  metadata. The held result includes the ID scan's zero-duplicate and zero-intrusion checks because the scanner
  itself only prints its observations.
- The turn marker `evidence/ORCH-s3-turn/ACT11-gates-done` was created after the third stack cleanup.
  `codex/fb-r3c-down.log` records the absent `s3` lock and zero containers and reservations for the holder.
- The first retry preflight exited 8 before starting a suite or container. The route-equivalence test had generated
  two untracked oracle directories. Both were moved to durable evidence, the clean head was verified again, and the
  sole SDK retry ran. Evidence `codex/live13p-first/retry-preflight.log`.
- The live wrapper checks each mode's Vitest exit, the two exact count lines and the full set of 13 file names.
  Each health observation checks the exact container ID and start time, successful gateway health, and JVM logs for
  both memory-error forms. The private slot used 512 MiB of transactor direct memory, 512 MiB of transactor class
  memory and 768 MiB of gateway class memory. Its owner, 3.5 GiB cap, CPU placement, image digest, source hash,
  separate boot IDs and JVM flag readbacks were verified in `codex/live13p-checked.log`.

## Evidence and cleanup

- The route-equivalence oracle outputs from both attempts are retained in `evidence/DX-ACT11C/first-oracle.tar.gz`
  and `evidence/DX-ACT11C/retry-oracle.tar.gz`. Each archive was checked against every original file before the
  duplicates were removed. The manifest paths are relative to `evidence/DX-ACT11C/`.
- Filtered `docker ps` and `docker ps -a` showed no containers for the holder. The `s3` and `dxact11` locks and
  reservations were released, and the private volume was removed. The kept image was removed after the gates.
  Evidence `codex/fb-r3c-down.log`, `codex/verified-down.log`, `codex/live13p-*-down.out` and `codex/image-remove.log`.
- Section 3.7 includes the existing ledger sizes and corrects the measured 600-form R3 maximum to 12,695 µs.
  A switched case near the parts cap remains unmeasured. Part (b) awaits independent review.
- `git diff --check` and the archive checksum check exited 0. Direct `oxfmt --check` exited 1 with
  `Format issues found in above 1 files.` for both the original and edited experiment page. The page retains
  its existing formatting. The new report passed that check.

## Files for the orchestrator

- `lab/experiments/EXP-DX1/act11/NOTICES-AFTER-REMOVAL.md`
- `lab/experiments/EXP-DX1/act11/DX-ACT11C-SHA256SUMS`
- `REPORT-DX-ACT11C.md`

The part (a) evidence page was updated at `agents/DX-ACT8/act11/page-a.md`.

Proposed commit message

```text
docs(lab): record ACT11 notice gate results

Co-Authored-By: Codex gpt-6.2-sol <noreply@openai.com>
```
