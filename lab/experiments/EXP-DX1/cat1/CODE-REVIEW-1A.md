# FIX-FIRST (provisional) · DX-CAT2RA

Reviewed `6b7c423bd` against `a974a12b6`. P2 correctness: the first physical row write and its eligible name must share a commit.

## 1. Write routes

The common path is `main.clj:416–419` → `storage.clj:732–744` → `tx-data`. The latter normalizes input, extracts declaration-eligible fresh names before envelope preparation, and appends missing membership to `:ops` (`storage.clj:285–304,447–470`, `catalogue_write.clj:101–113`). The serial general writer returns both in one transaction (`commit.clj:271–302`).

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

The reviewer fixture will compare the native row transaction with its membership transaction under the normal group scheduler and across the profile transition.
