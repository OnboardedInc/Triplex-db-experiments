# DX-CAT2 attribute catalogue build

Exact protection declarations are a correctness requirement. The catalogue aims to keep first-use bookkeeping off the steady-state synchronous P2 write path. The lab's [scope](../../../SCOPE.md), [north star](../../../NORTH-STAR.md), and [targets](../../../TARGETS.md) govern the work. The [independent review](REVIEW-1.md) governs differences with the [design](DESIGN.md).

## Step 1

An enabled gateway enrolls a lean database only when Datomic reports fresh creation and the deployment provides a storage incarnation and shared removal authority. The two peers serialize creation through that authority. The bootstrap transaction creates the scope and one catalogue generation together. Reopening an old scope performs its normal initialization and cannot add a catalogue.

The readiness binding covers the scope's database name, Datomic's native database ID, and `TX2_ATTRIBUTE_CATALOGUE_INCARNATION`. The incarnation is an opaque deployment setting shared by all writers and retained across ordinary restarts. Operators must supply a fresh incarnation before opening an offline restore, copy, or store with a period of uncovered writes. Datomic can preserve its native ID across an in-place restore. The gateway's restore route invalidates the marker before replay, and moving back invalidates it atomically with the mode change. Deployment isolates the database from old gateways, direct peer writers and loaders from the first write.

Unchecked additions to an unenrolled database return `409 ProtectionCatalogueNotReady` through the database-wide route, per-account route, staging, restore, and policy adoption. Existing policy repeats retain their earlier behavior. The intermediate build uses the earlier declaration checks and has a distinct binding format so its writes cannot qualify a database for step 2.

## Evidence in progress

| Gate | Observed mark | Evidence under the private `DX-CAT2` evidence directory |
| --- | --- | --- |
| Admission image | Engine build exit 0 | `admission-image.log`, `admission-image.json` |
| Admission, attempt 1 | Transactor exited 1. Its configured object cache and memory index exceeded 75% of the test heap. The owned stack and volume were removed. | `admission/attempt-1/up.log`, `engine.log`, `down.log` |
| Admission, attempt 2 | Comparator exit 1 on a reader error in the fixture. The production gateway started and the owned stack was removed. | `admission/attempt-2/up.log`, `first.exit`, `first.log`, `down.log` |
| Admission, attempts 3–5 | Exit 1 in the fixture. The initial fixture used the wrong HTTP route for saves. After fixing the route, both first saves returned 200 and the check reached a Datomic iterable that needed conversion before counting. | `admission/attempt-{3,4,5}/first.log` and `down.log` |
| Admission, attempt 6 | Printed `DX-CAT2 first-open/save: one birth and two durable saves`, `DX-CAT2 older/copied: refusals preserve stored policy and history`, `DX-CAT2 move back: readiness invalidated` and `DX-CAT2 restart: generation and first writes retained`. Both comparator JVMs lingered after their assertions, so their local Docker clients were interrupted. Those exit files are insufficient for the admission gate. The fixture now exits explicitly after the assertions. | `admission/attempt-6/first.log`, `restart.log`, `down.log` |
| Admission, attempt 7 | First phase exit 0 and restart phase exit 0. The first-open race, copied mark, older scope, route refusals, idempotence and move-back checks all completed. | `admission/attempt-7/first.exit`, `restart.exit`, associated logs, `source.sha256` |
| Lazy-load inventory | Exit 0, `LR2C_INVENTORY OK`. All 121 symbols registered across 212 sites. | `static-3/lazy-inventory.log`, `static-3/lazy-inventory.exit` |
| Option-off inventory, byte comparison and SDK request differential | Pending | |
| SDK live, option on, plain and save-wire | Pending | |
| Atomic writers, first run | Exit 1 after exact comparisons passed for the excluded sealed field, plain frame, both compact wire forms and born-retired row. The fixture then tried a preview on a sealed scope, which the existing gateway refuses. The staged case now uses a separate unprotected catalogue-born scope. | `admission/attempt-7/writers.exit`, `writers.log` |
| 1,000-save cost reading | Pending | |

The admission comparator exits on the first mismatch. The first-open check compares the two actual HTTP replies and requires both save receipts and row values on the native database. The refusal cases compare exact native policy and row-history bytes before and after the request. The restart phase compares the original generation read from the fresh attempt with the generation observed after replacing the second gateway JVM. The runner uses a unique private slot volume, a gateway source manifest checked by the engine, and records the running container/image and mounts. The copy fixture transplants the exact marker into a different populated database lifetime. Whole-store offline restore remains unverified.

## Step 2

The durable save planner appends an ordinary Datomic addition for each distinct eligible name absent at the verified cut. It derives names from normalized newly asserted rows, including rows born and retired in the same frame. Its eligibility predicate is the per-account declaration predicate. The `:_tx/` exclusion also covers removal journal rows generated by `erase/journal-rows`, `erase/apply-native!` and `removal-commit/commit!`.

Nonempty additions select the existing solo general writer. Cached or durable positives retain the ordinary path. Layout folds move covered row text. Group preparation and staged reads use the existing planner without a durable catalogue context. The one-owner retry rebuilds its data using its newly synchronized cut. Group members reach the scheduler only with empty additions, so a split starts with independently checked, empty member additions.

The peer cache retains 4,096 names and 1 MiB of UTF-8 name payload across open connections. It keys positives by connection session and generation and records the minimum confirmed basis. It learns from an exact lookup against `d/db` or a bounded as-of value derived from it, and from matching membership assertions in a physical commit report. Closing a connection evicts its entries. The existing scan-stats route exposes counters in the enabled profile.

Step 3 still owns the declaration lookup and exact pending-batch recovery. Step 4 owns SDK retry. No changes to the acceptance contract were made.
