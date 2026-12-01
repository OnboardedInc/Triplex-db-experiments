# DX-SDK2 pending protection declaration retry

North star P2. A command remains a single atomic save when it overlaps a protection declaration.

## SDK behavior

1. Enable `perAccountRemoval` on `makeDatomicRuntime` or on the `DatomicClient` used by the adapter for the per-account profile. The option defaults to off. The normal save path has no profile discovery request. The existing removal-stamp header is also used by the database-wide replay rule.
2. For a command-bearing, replay-safe, journaled save, HTTP 409 `ProtectedAttributePending` enters the adapter’s existing replay loop. The SDK interprets `Retry-After` as delta seconds and bounds each delay to 1–1,000 ms, defaulting to 1,000 ms.
3. The SDK opens a new source cut and restages the command with the original operation ID and removal frame and a new attempt ID. It releases source handles when the pending refusal occurs before the gateway’s write cleanup.
4. The SDK stops retrying five seconds after the first pending refusal and returns the original `WriteError` with its typed HTTP 409 cause. Staging and queueing count against that deadline. An in-flight write and its outcome resolution retain their existing budgets.
5. A missing reply goes through the bound operation lookup and, when needed, the existing fence. On client-clock scopes with the profile enabled, the SDK uses local ticket order through the HTTP reply because a pending declaration can refuse before the gateway consumes its sequence number. The strict server-clock path stays unordered at the client.

## Callers

- `Triples.transact` supplies the replay-safe flag. An explicit `meta.commandId` generates a staged claim, and the normal journal provides the transaction identity. These writes qualify when the profile is enabled.
- `Triples.assert`, `assertBatch`, `retract`, and `retractByPattern` call `transact` without command metadata. Direct `Triples.transact` without a command ID behaves the same way on this refusal.
- The outer adapter transaction controls whether a callback can be rerun. Nested `Triples.transact` calls cannot opt a raw outer callback into replay. Unjournaled SPI writes and fixed-clock imports lack the required journal or replay-safe frame.
- Raw `DatomicClient.transact`, `transactCommand`, `transactResolved`, and `transactBulkFrames` send caller-built frames without a staging callback. That includes Publish, settlement, and import paths when they submit frames directly. Their operation and command recovery paths keep their existing behavior.

## Gate record

Evidence paths are relative to the private `DX-SDK2` evidence directory. The code and fixture commits are `0843edc0e` and `c923c6c36` on `exp/DX-SDK2-retry-pending`, from `bb8bebd80`. The branch remote returned `c923c6c36e77b6b92abe7ef3acb3a8dd60ec35cf` before this report commit.

| Gate | Mark | Evidence |
| --- | --- | --- |
| SDK TypeScript and independent type check including the new test sources | Exit 0 for both. | `sdk-types-head.log`, `sdk-test-types-final.log`, `typecheck-source.txt` |
| Stack-free SDK, plain and save-wire | Exit 0 in each mode, `Test Files  80 passed \| 18 skipped (98)` and `Tests  516 passed \| 56 skipped (572)`. Integration files and test cases were disabled without a stack. The known `read-busy` deadline failure did not occur. | `stack-free-final/stack-free-plain.log`, `stack-free-final/stack-free-save-wire.log` |
| SDK live files, plain | Exit 0 for the runner and all 13 files on a fresh native dev stack, 53 tests passed and zero skipped. The earlier run passed 12 files and could not import W0. | `dev-plain-complete.log`, `dev-plain-complete/*.log`, `dev-plain-final.log` |
| SDK live files, save-wire | Exit 0 for the runner and all 13 files, 53 tests passed and zero skipped. The same run also passed the separate held-declaration case. | `dev-save-wire.log` and `dev-save-wire/*.log` |
| Held declaration, strict server clock | Exit 0, `protection-pending-live: exit 0` and `Tests  1 passed (1)`. The gateway printed `DX-SDK2 pending present at the first policy step`. | `dev-pending-w0.log`, `dev-pending-w0/gateway.log`, `dev-pending-w0/protection-pending-live.log` |
| Held declaration, client clock with save-wire | Exit 0, `protection-pending-live: exit 0` and `Tests  1 passed (1)`. The gateway printed `DX-SDK2 pending present at the first policy step`. | `dev-save-wire.log`, `dev-save-wire/gateway.log`, `dev-save-wire/protection-pending-live.log` |
| Option off against base, plain and save-wire | Exit 0, `DX-SDK2 plain option-off: 2 request recordings per side, equal` and `DX-SDK2 save-wire option-off: 2 request recordings per side, equal`. The successful and refused command fixtures normalize generated IDs, trace IDs and the stub address. The existing optimistic, CAS replay and declaration fixtures also printed `DX-SDK2 plain existing option-off fixtures: 7 requests per side, equal` and the same line for save-wire. | `wire-final/differential.log`, `wire-final/*.jsonl`, `wire-existing.log`, `wire-existing/*.jsonl` |
| Gateway and contract source differential | Exit 0 against `bb8bebd80`. No gateway source or acceptance pin changed. The stored-function identity suite was outside this gate. | `gateway-contract-diff.log` |

The live runs used a fresh native Datomic dev transactor and separate gateway JVM from this branch, with 512 MiB transactor direct memory and 512/768 MiB transactor/gateway class-memory caps. The runner checked both JVMs after each file. The branch's engine CLI generates canonical names with `tx2-datomic-`, so the requested `tx2-dxsdk2` container launch remained open. `native-dev.sh` and `declaration-fixture.clj` in the evidence directory recreate the native setup. The native data and oracle outputs are archived as `native-stores.tar.gz` and listed in `native-stores-index.txt`. [Evidence checksums](SHA256SUMS)

The first stack-free attempt lacked the SDK, qualification and W0 build outputs and also hit the row-text timeout. The final runs used built prerequisites and four Vitest workers. The first native start failed while looking for its relative logging configuration. These attempts are retained in `stack-free-plain.log`, `dev-plain.log` and `dev-plain/transactor.log`.

The SDK build used Turbo’s default shared worktree cache and populated one entry there. The public commits use the generic Triplex Lab identity.

## Evidence checks

- The stub cases compare concrete route sequences, the retry’s source handle and position, command and operation IDs, attempt distinction, delay, typed refusal, and the count of stored outcomes. Each case creates a new HTTP stub and its own request and receipt arrays. The lost-reply case stores exactly one outcome, binds the operation lookup to it, and requires the SDK to stop sending writes.
- The live declaration fixture asserts the pending policy at the first compare-and-set and emits the fresh database name to the control directory. The test releases the declaration only when the real gateway returns the typed 409 and delay for that save. It requires `[409, 200]`, the same operation ID, exactly one stored fact with the requested value, and a durable command receipt for the returned transaction. The run records the gateway source hash, branch commit and isolated database identity.
- The option-off comparator uses the same fixture against the base’s archived SDK source and the branch source. It requires two fresh recordings on each side per mode and exits nonzero on any difference in the normalized requests. No application receipt, gateway refusal, or test assertion is treated as an image-backed result.
