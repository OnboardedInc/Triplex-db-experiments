# FIX-FIRST · DX-CAT2RA

Reviewed `6b7c423bd` against `a974a12b6`. P2 correctness: the first physical row write and its eligible name must share a commit.

## 1. Write routes

The common path is `main.clj:416–419` → `storage.clj:732–744` → `tx-data`. The latter normalizes input, extracts declaration-eligible fresh names before envelope preparation, and appends missing membership to `:ops` (`storage.clj:285–304,447–470`, `catalogue_write.clj:101–113`). The serial general writer returns both in one transaction (`commit.clj:271–302`). The SDK outer persist is `DatomicStorageAdapter.ts:680,853,1061`, with compact encoding in `DatomicClient.ts:1662–1673`.

| Route | Where the name is handled | Can the first eligible row land alone? |
| --- | --- | --- |
| Plain SDK save, nested saves, SPI with or without journal | One outer persist sends `/transact`; every fresh business row enters `tx-data`. `:_tx/` is outside the declaration vocabulary. | No with a ready context. |
| Commands and imports under the import clock | Command begin is a read; frame submission carries claims and rows in `tx-data`. Import clocks and predecessor checks still use the same general payload. | No with a ready context. |
| Derived writes, Publish, settlement | SDK-generated frames reach the same `/transact`; eligible output names are taken from decoded rows. Rows already declared protected are excluded. | No with a ready context. |
| Grouped and prepared saves | First-use ops make the member ineligible at `storage.clj:555–561`; existing names can pass through the group planners and re-evaluation at `515–529`. | No while the durable catalogue stays valid. |
| One-owner, creation, several-owner | `storage.clj:772–803` bypasses all three when the frame has additions; a serial replan rebuilds the catalogue context at `624–632`. | No with a ready context. |
| Compact `rowTexts` and `freshTexts` | `storage.clj:44–76,165–177,287–300` expands/decodes both forms before picking names. Fresh rows retired in the same frame remain fresh by ID. | No with a ready context. |
| HA shared writer and migration copy | `ha_shared.clj:133,151–157` directly uses context-free `tx-data`; its own entry point opens a legacy scope (`206`), which cannot be born ready. | Outside the enrolled layout. |

**F1 · High · `storage.clj:511–513`, `attribute_catalogue.clj:63–70`.** Birth survives an option-off writer. Create a ready lean database, accept one new string row through `/transact` with capture off, then restore the on profile with the same incarnation. Readiness still succeeds and the original physical transaction lacks membership. Source requires operators to rotate the incarnation before allowing such a writer (`attribute_catalogue.clj:15–18`), so this is a profile-transition gap under the unqualified claim. The shortest frame is one new row, no journal or claims. Accept a fail-closed transition or enforce one writer profile for the lifetime of an admitted incarnation.

`review_profile.clj` checks the fresh compact form with grouping and preparation enabled. It asserts the scheduler would otherwise admit the frame, then reads the physical log at the reply's transaction and compares it with the catalogue datom's transaction. The same fixture reproduces F1 through the ordinary HTTP handler with the option branch toggled in-process.

## 2. Seen-name cache

`catalogue_write.clj:78–99,117–126` has two insertion paths. `seen?` remembers an exact `(catalogue eid, seen attr, name)` datom from `d/db conn`, bounded by `min(durable basis, plan basis)` and tied to the database/session (`48–70`). `observe!` accepts only added membership datoms for that database and active catalogue at the returned physical transaction ID. `storage.clj:810–820` is its sole call, after a successful native solo report and the timeout check.

No false hit found from abort, refused group member, or lost reply. The group planner's `d/with` result is private to evaluation (`group.clj:135–160`), and first-use frames are ineligible for grouping (`storage.clj:557`). Abort/timeout before observation warms only names already found durably. If the native commit succeeds after timeout, the next lookup can learn its durable membership. A response lost after observation likewise leaves a durable name. Staged reads and group rebuilds have no catalogue context (`storage.clj:529,970,1095`).

All cache updates share one lock. Opening initializes a connection slot, `context` sets the verified session, `known?` touches LRU order with `.get`, `remember!` inserts or retains the earliest known basis, eviction removes old entries, and close removes that session's entries and slot (`catalogue_write.clj:24–43,57–89`). The shared caps are 4,096 entries and 1,048,576 UTF-8 name bytes. Over-budget inserts evict least-recently-used entries to both caps; a name over the byte cap is never cached. Eviction falls back to exact durable lookup; the byte cap measures encoded name payload rather than whole-JVM allocations.

## 3. Verdict

Fit with one change before acceptance. Enforce the writer-profile prerequisite for an enrolled incarnation. The smallest acceptable change is a release-enforced fence that permanently invalidates the previous admission before any writer outside the catalogue profile gains access. Use a fresh, never-reused incarnation for new enrollment. Alternatively, refuse option-off writes to enrolled scopes at the serial writer. F1 is an admission-continuity gap independent of the cache.

Independent in-process gate `DX-CAT2RA/cases-2.exit` is `0`. The log prints `DX-CAT2RA: compact first-use frame selected solo and row and name share its physical transaction`, `DX-CAT2RA: trial and native refusal could not suppress the first durable membership`, and `DX-CAT2RA: a lost native reply was resolved by a durable name lookup`. F1 prints `DX-CAT2RA: option-off save left an admitted database missing its first field` and `DX-CAT2RA: membership first appeared on the second physical save`.

Evidence audit `DX-CAT2RA/sdk-evidence.exit` is `0`. It verifies the builder's 18 live SDK files and 66 passing tests with zero skips in each mode, the result hashes, source equality and native image inputs. The reviewer did not rerun the live suite because `engine.mjs:1103–1107` limits catalogue-mode stacks to the builder's holder. No deployed transition was tested. The fixture toggles the gateway branch in-process and exercises the real native transactions.

Gate audit: compact dispatch binds the scheduler decision, receipt operation, and exact row and name transaction. Trial/refusal binds the candidate to the immutable trial and confirms its absence at the unchanged durable cut before a real first write. Lost reply binds the unknown outcome to that native operation and measures one durable lookup on its successor. F1 binds the missing membership and later membership to two separate row transactions on the same fresh scope. The runner verifies the reviewed gateway tree and records the case and runtime digests in a fresh attempt directory. Neither product nor contract files changed on this review branch.
