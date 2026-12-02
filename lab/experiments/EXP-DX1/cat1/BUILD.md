# DX-CAT2 attribute catalogue build

Exact protection declarations are a correctness requirement. The catalogue aims to keep first-use bookkeeping off the steady-state synchronous P2 write path. The lab's [scope](../../../SCOPE.md), [north star](../../../NORTH-STAR.md), and [targets](../../../TARGETS.md) govern the work. The [independent review](REVIEW-1.md) governs differences with the [design](DESIGN.md).

## Implementation at a glance

1. `TX2_ATTRIBUTE_CATALOGUE=1` enables the catalogue for eligible new lean databases.
2. Fresh creation and scope bootstrap establish one immutable native generation.
3. The binding uses the scope name, the native database ID and the deployment's storage incarnation.
4. New declarations on unadmitted databases return `409 ProtectionCatalogueNotReady`.
5. Restore and mode changes guard policy enlargement and invalidate readiness on move-back.
6. The save planner puts eligible, previously unseen names in the row's native transaction.
7. New names select the existing solo general submission.
8. Staging and group previews have no authority to publish cache entries.
9. Per-peer counters report cache behavior, proposed additions, durable facts and routing.
10. Step 3 reads exact membership at the pending commit and recovers the stored batch through startup and the key-maintenance worker.

## Step 1

An enabled gateway enrolls a lean database only when Datomic reports fresh creation and the deployment provides a storage incarnation and shared removal authority. The two peers serialize creation through that authority. The bootstrap transaction creates the scope and one catalogue generation together. Reopening an old scope performs its normal initialization and cannot add a catalogue.

The readiness binding covers the scope's database name, Datomic's native database ID, and `TX2_ATTRIBUTE_CATALOGUE_INCARNATION`. The incarnation is an opaque deployment setting shared by all writers and retained across ordinary restarts. Operators must supply a fresh incarnation before opening an offline restore, copy, or store with a period of uncovered writes. Datomic can preserve its native ID across an in-place restore. The gateway's restore route invalidates the marker before replay, and moving back invalidates it atomically with the mode change. Deployment isolates the database from old gateways, direct peer writers and loaders from the first write.

Unchecked additions to an unenrolled database return `409 ProtectionCatalogueNotReady` through the database-wide route, per-account route, staging, restore, and policy adoption. Existing policy repeats retain their earlier behavior. The intermediate build uses the earlier declaration checks and has a distinct binding format so its writes cannot qualify a database for step 2.

## Gate results

| Gate | Observed mark | Evidence under the private `DX-CAT2` evidence directory |
| --- | --- | --- |
| Admission image | Engine build exit 0 | `admission-image.log`, `admission-image.json` |
| Admission, attempt 1 | Transactor exited 1. Its configured object cache and memory index exceeded 75% of the test heap. The owned stack and volume were removed. | `admission/attempt-1/up.log`, `engine.log`, `down.log` |
| Admission, attempt 2 | Comparator exit 1 on a reader error in the fixture. The production gateway started and the owned stack was removed. | `admission/attempt-2/up.log`, `first.exit`, `first.log`, `down.log` |
| Admission, attempts 3–5 | Exit 1 in the fixture. The initial fixture used the wrong HTTP route for saves. After fixing the route, both first saves returned 200 and the check reached a Datomic iterable that needed conversion before counting. | `admission/attempt-{3,4,5}/first.log` and `down.log` |
| Admission, attempt 6 | Printed `DX-CAT2 first-open/save: one birth and two durable saves`, `DX-CAT2 older/copied: refusals preserve stored policy and history`, `DX-CAT2 move back: readiness invalidated` and `DX-CAT2 restart: generation and first writes retained`. Both comparator JVMs lingered after their assertions, so their local Docker clients were interrupted. Those exit files are insufficient for the admission gate. The fixture now exits explicitly after the assertions. | `admission/attempt-6/first.log`, `restart.log`, `down.log` |
| Admission, attempt 7 | First phase exit 0 and restart phase exit 0. The first-open race, copied mark, older scope, route refusals, idempotence and move-back checks all completed. | `admission/attempt-7/first.exit`, `restart.exit`, associated logs, `source.sha256` |
| Admission, final image | First phase exit 0 and restart phase exit 0 on `55e659f9c`. | `writers/final-1/first.exit`, `restart.exit`, `source`, `final-image.json` |
| Lazy-load inventory | Exit 0, `LR2C_INVENTORY OK`. All 120 symbols registered across 210 sites. | `static-final/lazy-inventory.log`, `static-final/lazy-inventory.exit` |
| Stored-function inventory | Exit 0 across all 14 settings against `a974a12b6`, including import and account routing. With the option off, 80 keys match in every setting, with zero additions, removals or moves. With the option on, the same 80 keys match and the four keys named below become visible to the collector. | `full-identities.exit`, `full-identities.log`, `identities/full-1/refs` |
| Option-off paired comparison | Exit 0, `DX-CAT2 paired option-off: both native log summaries and reply streams byte-equal`. Two base runs and the head run used the same sealed and unsealed tape. The comparator checks exact normalized native-log digests and reply stream bytes. | `paired-off.exit`, `paired-off.log`, `paired-off/host-1/refs` |
| Option-off authority records | Exit 0, `DX-CAT2 authority: controlled records byte-equal, seal chains and retained key inventory match`. Each attempt's raw entries verify against its own seal chain. The separate generated-ID probe exited 1 on the base pair because removal transactions receive fresh UUIDs. The controlled comparison validates UUID format and compares the remaining deterministic records. The sealed arm retained nine distinct 32-byte keys under identical assertion IDs in all three runs. | `authority-controlled.exit`, `authority-controlled.log`, `authority-generated-id-probe.exit`, `authority-generated-id-probe.log` |
| SDK request differential | Exit 0, `DX-CAT2 SDK request differential: 26 equal comparisons and four equal native call totals`. Both gateway sources ran in separate JVMs, with catalogue off and the same SDK source. | `sdk-differential.exit`, `sdk-differential.log`, `sdk-differential/host-1/compare.txt` |
| SDK live, option on, first attempt | Runner exit 2 after the gateway became unreachable during scenario slice 200–299 of plain `layout-differential`. Eight complete files exited 0 before the lost stack, with 31 tests passed and zero skips, including the full plain history-grouping test. The runner released the slot and removed the volume. | `sdk-live-final-1.exit`, `sdk-live/final-1/plain/exits`, `plain/layout-differential.test.ts.log`, `down.log` |
| SDK live, option on, plain | Complete inventory comparator exit 0. Across the eight confirmed first-run files and the ten files on a healthy 5 GiB stack, 18 files and 66 tests passed with zero skips. The first recovery setup exited 1 before opening a stack because its reader and gateway CPU assignments overlapped. The corrected setup used separate assignments. | `sdk-plain-verified.json`, `sdk-plain-verified.exit`, `sdk-plain-recovery-{1,2}.exit`, `sdk-live/plain-recovery-1/up.log`, `sdk-live/plain-recovery-2/plain/{exits,counts.json}` |
| SDK live, option on, save-wire | Complete inventory comparator exit 0. All 18 files and 66 tests passed with zero skips across three fresh stacks. The first batch exited 0 with 16 files and 61 tests. The separate history and layout runs add one and four tests respectively. | `sdk-wire-verified.json`, `sdk-wire-verified.exit`, `sdk-wire-core-1.exit`, `sdk-live/wire-core-1/wire/{exits,counts.json}` |
| SDK live, save-wire history grouping | Isolated file exit 0, one test passed with zero skips. Two earlier reservations exited 3 because the pool was full. The admitted run used a 3.25 GiB dedicated-reader stack and completed both 1,000-world arms. | `sdk-wire-history-{1,2,3}.exit`, `sdk-live/wire-history-{1,2}/up.log`, `sdk-live/wire-history-3/wire/{exits,counts.json,history-grouping.test.ts.log}` |
| SDK live, save-wire layout differential | Isolated file exit 0, four tests passed with zero skips. All 300 layout scenarios ran and the 5 GiB stack was healthy at cleanup. | `sdk-wire-layout-1.exit`, `sdk-live/wire-layout-1/wire/{exits,counts.json,layout-differential.test.ts.log}`, `terminal-state.json`, `down.log` |
| Atomic writers, first run | Exit 1 after exact comparisons passed for the excluded sealed field, plain frame, both compact wire forms and born-retired row. The fixture then tried a preview on a sealed scope, which the existing gateway refuses. The staged case now uses a separate unprotected catalogue-born scope. | `admission/attempt-7/writers.exit`, `writers.log` |
| Atomic writers, final native image | Exit 0, `DX-CAT2 writer cuts matched`. The later group split and both eviction caps also matched the independent row-history decoder. This arm covers the two-peer race and refusal cases, both compact forms, staging, duplicate receipt, ordinary reads, feed and journal. The SDK workflow cuts are a separate arm. | `writers/final-1/writers.exit`, `writers.log`, `source.sha256` |
| Atomic writers, restart and transaction binding | First-open, restart and writer phases each exit 0. The native comparator matched the first row's physical transaction to each membership assertion at every cut. The first save on the restarted peer performed one exact membership lookup, added zero operations or facts and kept its route. | `writers/final-2/{first,restart,writers}.exit`, `writers.log`, `source.sha256` |
| Atomic writers, SDK workflow first attempts | Both SDK probes exited 1. The first fixture expected the wrong return value from a new command claim. The second reached all seven import, SPI, claim and staged cases, then the actual Publish seed reached `ProtectedPreviewUnavailable` on the sealed scope. The workflow uses a separate sealed scope for the derived write. | `sdk-live/final-1/workflows.exit`, `workflows/sdk.log`, `writers/final-2/workflows.exit`, `workflows/sdk.log` |
| Atomic writers, SDK workflows on the host | The SDK driver and independent comparator each exited 0, `DX-CAT2 SDK writer cuts matched`. The comparator covered 14 named cuts and three intermediate cuts from actual settlement writes. The first host attempt exited 1 because its fixture used the Publish position as the starting position for the two fresh archive databases. The later attempt compares both destinations against their own native positions. | `sdk-workflow-host-2.exit`, `sdk-host/attempt-2/{workflows,cuts}.exit`, `gateway.log`, `cuts.json`, `tape.sha256`, `sdk-host/attempt-1/workflows.log` |
| Atomic writers, SDK workflows on disk | Exit 0, `DX-CAT2 SDK writer cuts matched` on the same verified gateway image. A protected scope supplies the derived-write ticket. Publish and the settlement worker use catalogue-born scopes and the worker writes the values and notices through its ordinary archive destinations. | `sdk-live/plain-recovery-2/workflows.exit`, `workflows/{sdk.log,compare.log,cuts.json,tape.sha256,container.txt}` |
| 1,000-save cost reading | Exit 0. With the option enabled, the first save used 10 lookups, 10 ops and 10 durable membership facts, and selected general submission once. The 1,000 repeats used zero lookups, ops, durable facts or first-use general submissions and hit the cache 10,000 times. All counters stayed at zero with the option disabled. This uses a toy in-memory Datomic database and records counts only. | `memory-cost.exit`, `memory-cost.log`, `cost/memory-1/tape.sha256` |

The admission comparator exits on the first mismatch. The first-open check compares the two actual HTTP replies and requires both save receipts and row values on the native database. The refusal cases compare exact native policy and row-history bytes before and after the request. The restart phase compares the original generation read from the fresh attempt with the generation observed after replacing the second gateway JVM. The runner uses a unique private slot volume, a gateway source manifest checked by the engine, and records the running container/image and mounts. The copy fixture transplants the exact marker into a different populated database lifetime. Whole-store offline restore remains unverified.

The option-on inventory adds four keys from the pre-existing `triplex.gateway.removal-commit` namespace, which becomes reachable through the catalogue helper. The keys are `commit-code`, `commit-ident`, `replay-rule-attr` and `stamp-required-attr`. The catalogue writes data and adds no installed transaction function.

The complete SDK inventories use the combined steps 1 and 2 gateway. The standalone step 1 evidence covers admission. The exact published branch and commit are recorded in the private `publication.ref`.

The stock route-equivalence test generated two raw oracle directories. `sdk-native-oracles/seed-29-b8d98cde-c6a8-42af-8d5e-0d0243b71131/` holds the plain run and `sdk-native-oracles/seed-29-d6409c8d-178a-4147-91b0-49524a48ea85/` holds save-wire. The manifest records every file from both directories.

## Step 2

The durable save planner appends an ordinary Datomic addition for each distinct eligible name absent at the verified cut. It derives names from normalized newly asserted rows, including rows born and retired in the same frame. Its eligibility predicate is the per-account declaration predicate. The `:_tx/` exclusion also covers removal journal rows generated by `erase/journal-rows`, `erase/apply-native!` and `removal-commit/commit!`.

Nonempty additions select the existing solo general writer. Cached or durable positives retain the ordinary path. Layout folds move covered row text. Group preparation and staged reads use the existing planner without a durable catalogue context. The one-owner retry rebuilds its data using its newly synchronized cut. Group members reach the scheduler only with empty additions, so a split starts with independently checked, empty member additions.

The peer cache retains 4,096 names and 1 MiB of UTF-8 name payload across open connections. It keys positives by connection session and generation and records the minimum confirmed basis. It learns from an exact lookup against `d/db` or a bounded as-of value derived from it, and from matching membership assertions in a physical commit report. Closing a connection evicts its entries. The existing scan-stats route exposes counters in the enabled profile.

## Step 3

Per-account declarations with `TX2_ATTRIBUTE_CATALOGUE=1` read exact `:triplex.catalog/seen` names from the database value returned by the pending transaction. This cut and the generation bind the check to the same database that blocked further writes of those names. A hit refuses all new fields with `ProtectedAttributeHoldsValues`. The original history and type scans still run with the option off. Existing checks on the types of new protected values stay in force.

The first compare-and-set stores the batch ID, generation, and exact ordered fields with the existing save-refusal list and advances the policy counter. Finishing checks the batch against the stored policy and requires all of its fields to remain pending. One compare-and-set removes the batch and adds either every field or none.

Startup and the existing key-maintenance worker each inspect up to eight scopes per pass. The shared removal guard serializes completion, and a fresh read under the guard confirms that the same generation and whole batch are still pending. Recovery also finds a completed declaration whose authority copy was left behind by a stop after the final compare-and-set. A flat pending list from an earlier build is cleared without granting any fields because it has no original batch boundaries. Recovery reads policy metadata and exact catalogue entries.

The merge with `4e357e546` completed without conflicts at `31853f8d3`. The neutralizing command printed `NEUTRAL_WORDS changed 3`, and `--check` exited 0 with `NEUTRAL_WORDS would change 0`. The merged-head admission, restart, and writer checks each exited 0. The smaller local group and eviction gate also exited 0. Evidence is under `step3/neutral-{rewrite,check}.log`, `step3/merged-admission/{source,first.exit,restart.exit,writers.exit}` and `step3/merged-local.log`.

This step keeps the SDK's existing pending response and delay. Automatic retry is outside the version 0.1 contract.

The orders comparator binds its two peers and independent native reader to one fresh owned volume, verifies the running image and hashes its driver files. Its order assertions compare the actual native row and policy transaction IDs, the two HTTP refusal codes and delay, and the sealed write's native bytes. Its recovery assertions use a fresh boundary marker from the producer in that same stack, read the stored batch at the marker's native cut, stop the identified fixture JVM, and then poll Datomic and the authority with no later client request. Each arm requires the exact terminal policy and authority, unchanged row-history bytes, and exactly two policy changes. Every mismatch terminates its phase with nonzero status.

The pending-first case selects the existing optimistic sealed-write route on the held peer through the fixture's shared-key-store capability. The file-backed route normally holds the scope lock until the save finishes. The first disk run reached the clear-first checks and then timed out because that lock prevented the pending transaction from starting. The fixture still uses the real native writer, Datomic policy fence, file authority, and stored envelopes. This case does not exercise a PostgreSQL authority deployment. See `step3/orders-2/{orders.log,orders.exit}`.

The startup case runs the production startup check on a fresh memory database from the archived gateway source. It first witnesses an exact native pending batch, proves the periodic worker was never started, and then requires the same terminal policy, authority, and row bytes as the worker cases.

The identity comparator against the merged base `31853f8d3` exited 0 in all 14 settings. With the option off, all 80 keys were byte-identical. With it on, every setting exposed the four existing keys `triplex.gateway.removal-commit/commit-code`, `commit-ident`, `replay-rule-attr`, and `stamp-required-attr`, with no moves or removals. See `step3/identities-1/{refs,settings}` and `step3/identities-1.{log,exit}`.

| Step 3 gate | Observed mark | Evidence under `step3/` |
| --- | --- | --- |
| First native orders setup | Exit 1 before any cases ran. Gateway startup reported an unmatched parenthesis in the recovery function. The fixture stack and volume were removed. | `orders-1/{up,engine,down}.log`, `orders-1.exit` |
| Corrected gateway load and image | Both exit 0. | `compile.{log,exit}`, `final-image-2.{json,log}` |
| Native declaration orders | Exit 0 from the runner and all four comparator phases. Printed `DX-CAT2 orders: clear-first, mixed, non-string and retired refusals matched`, `DX-CAT2 orders: pending-first fence, delayed refusal and sealed fresh save matched`, and `DX-CAT2 orders: no pending policy on an unadmitted scope`. | `orders-3.exit`, `orders-3/{orders.log,orders.exit,source,source.sha256,container.txt}` |
| Surviving worker | Three exit-0 cases. Printed `DX-CAT2 orders: worker recovered stop-clean with unchanged row bytes`, `DX-CAT2 orders: worker recovered stop-mixed with unchanged row bytes`, and `DX-CAT2 orders: worker recovered stop-copy with unchanged row bytes`. | `orders-3/stop-{clean,mixed,copy}.{log,exit}` |
| Startup recovery | Exit 0, `DX-CAT2 orders: startup recovered the batch without a worker or later request`. | `startup-1.{log,exit}`, `startup-1/{refs,tape.sha256}` |
| Option-off paired comparison | Exit 0, `DX-CAT2 paired option-off: both native log summaries and reply streams byte-equal` and `DX-CAT2 authority: controlled records byte-equal, seal chains and retained key inventory match`. | `paired-1.{log,exit}`, `paired-1/{refs,tape.sha256}` |
| Option-off SDK request differential | Exit 0, `DX-CAT2 SDK request differential: 26 equal comparisons and four equal native call totals`. The first launch exited 141 during source preparation, before either gateway ran. | `sdk-differential-{1,2}.{log,exit}`, `sdk-differential-2/{refs,compare.txt}` |

The option-off comparators read the same fixed tapes against independently loaded merged-base and candidate sources. They bind the JVM and Datomic jar, compare the recorded reply bytes and native summaries, verify each authority chain, and require the SDK sources and counted native call totals to agree. The corrected image and the SDK's forced three-package build are recorded in `step3/final-image-2.json` and `step3/sdk-build-3.log`.

The acceptance contract and its pins remain unchanged.

## Evidence checks

- Readiness uses the native creation outcome and the exact marker content on a physical database value. A copied marker is compared against the offered database's own ID and external incarnation.
- The cache accepts exact membership from a physical `d/db` lookup or an added report datom on the correct generation entity and physical transaction. The existing connection session and the minimum confirmed basis constrain reuse.
- Admission and writer comparisons assert expected HTTP outcomes, stored row and policy content, and native membership at freshly reached cuts. Each engine run has a unique volume, an image receipt, a read-back container ID and hashes of the input fixture files.
- The identity and paired comparators archive both revisions' gateway sources, record the exact Java runtime and native jar, and fail on a differing required key, reply stream or normalized native-log digest. The SDK differential reuses the standing request and reply comparison with independent fresh gateways.
- The SDK live inventory comparator requires all 18 unique files, matching source and image, fresh Vitest JSON with the recorded file identity, and health evidence after each counted result. It rejects a result if the runner stopped before post-file health confirmation.

The neutral word check was unavailable for steps 1 and 2 and ran after the step 3 integration merge.
