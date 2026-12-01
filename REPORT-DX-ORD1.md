# DX-ORD1 reader ordering

The settled-read regression passed under both removal rules. The requested metrics and other driver marks matched their baselines.

## Diff in five lines

1. `Archive.stored` checks the settlement stamp before loading count pages or byte frames.
2. `Archive.storedStream` checks that same stamp before loading the first page.
3. The stream rechecks immediately before both yield sites and retains its final assertion and recheck.
4. `RecordedNotices.orderedPackets` checks the cursor stamp before each batch of packet rows and still checks each packet's own stamp before yielding it.
5. `packets(at)` uses `orderedPackets` for its reads, and the owed marker handling in `account.ts` remains unchanged.

## Notices gates

The host runner exited `0` for each fresh run. Each quoted settled-read mark includes four `ErasureFrontierChanged` outcomes, `pageReads: 0`, and `packetReads: 0` in the driver log.

| Evidence path relative to `evidence/` | Driver mark |
| --- | --- |
| `DX-ACT11D/after-wide-1/driver.log` line 4 | `ACT11_SETTLED_READ wide same-account PASS` |
| `DX-ACT11D/after-account-1/driver.log` line 4 | `ACT11_SETTLED_READ account same-account PASS` |
| `DX-ACT11D/after-account-1/driver.log` line 5 | `ACT11_SETTLED_READ account unscoped PASS` |

Full `ACT11_WAYON`, `ACT11_R3`, and `ACT11_COST` lines match byte for byte against `DX-ACT11D/before-wide-5/driver.log` and `DX-ACT11D/before-account/driver.log`. The account run also matches `DX-ACT11D/before-account-counted/driver.log` on all three lines. Both rules printed `ACT11_WAYON PASS w0=pass A=pass B=pass` and `ACT11_R3 w0=ok A=ok B=ok`.

| Rule | `ACT11_COST` w0 requests | A requests | B requests |
| --- | ---: | ---: | ---: |
| wide | 230 → 230 | 242 → 242 | 242 → 242 |
| account | 230 → 230 | 242 → 242 | 144 → 144 |

## TypeScript

`node_modules/.bin/tsc --noEmit -p lab/experiments/EXP-DX1/actv-lazy/tsconfig.json --pretty false` recorded `TypeScript exit status: 2` in `DX-ORD1/typecheck.log`. All 22 diagnostics also appeared when the same TypeScript project was checked with the two edited files overlaid from `8dcd3c15d`. The diagnostic comparison exited `0` and produced an empty `DX-ORD1/typecheck-comparison.diff`. The diagnostics include missing QLever and XTDB build declarations and errors in unrelated lab files.

## Evidence audit

- The change adds no PASS emitters, verdicts, or receipts. The existing driver checks the four typed refusals and zero row reads. Both after directories were absent before execution and carry distinct rule-specific logs.
- Both runner records name base `8dcd3c15d331564b142be301915a74424533fa2c`. Both recorded diffs matched the tested source changes byte for byte, and each runner's source manifest verified the driver and both edited files.
- `SHA256SUMS-DX-ORD1` indexes the fresh driver logs, raw dumps, source binding files, and TypeScript comparison. Paths are relative to `evidence/`.
- `DX-ORD1/remote-head.txt` records the post-push read-back of `refs/heads/exp/DX-ACT11-notices-after-removal`.
- No acceptance contract pin changed. Larger gates and independent review remain with the orchestrator.
