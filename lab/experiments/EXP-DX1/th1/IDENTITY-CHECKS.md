# Stored-function identity checks

The one-branch reference for this inventory is `65a851d1b0fa38efd2809d98b149bc789aca1df2`. The reference and candidate
checks load source baked into their own Java 21 images. Each setting gets a fresh JVM. Counts below refer to captured
namespace vars. A setting can leave a stored function disabled while its namespace still contributes keys.

## Checks on the one branch

The collectors in [s3](../s3/idents.clj), [int5](../int5/idents.clj) and [xq10](../xq10/idents.clj) explicitly load
`triplex.gateway.main` and `clojure.data.json`. They enumerate the gateway namespaces loaded transitively by `main`.
Each collects the values of vars holding a namespaced `triplex*` keyword, a lowercase 64-digit hex string, or a
non-lazy list, which it hashes as printed Clojure code. The comparison scripts compare values per setting. DX-TH1
compares entire maps as well so a new key is visible.

On the reference, the gateway namespaces loaded under `triplex.gateway` are `admission`, `at-least`,
`authority-sql`, `batch`, `canonical`, `codec`, `commit`, `commit-order`, `cross-find`, `cross-index`,
`entity-cache`, `envelope`, `erase`, `feed`, `general-prefetch`, `group`, `group-cut`, `group-prepare`,
`ids`, `index-hints`, `jfr`, `journal`, `lean`, `lean-feed`, `lean-query`, `main`, `native-counters`,
`native-settings`, `omit-protected`, `owner-layout`, `owner-root`, `packed-journal`, `pinned`, `predecessor`,
`prepare-trace`, `privacy`, `query`, `question-reader`, `reach`, `reach-late`, `recent`, `removal-drops`,
`replay-capture`, `save-ledger`, `schema`, `scope`, `slim`, `small-row`, `stats`, `storage`,
`subject-create`, `subject-hints`, `subject-owners`, `subject-save`, `sweep`, `trace`, `uncached`,
`write-policy` and `write-wire`.

| Entry point                                | Settings                                                                                                                                                                                                                                                     | Expected reference keys per setting |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| [s3/idents.sh](../s3/idents.sh)            | `base`, `server`, `server-wide`, `server-wide-hints`, `serial-retire`, `owner-head`, `several`, `several-serial`. Some reviews use the first six.                                                                                                            | 70                                  |
| [s4/idents.sh](../s4/idents.sh)            | S3's eight plus `import-whole`. `DX_S4_CREATE_SETTINGS=1` adds `create` and `create-serial`. Uses S3's collector.                                                                                                                                            | 70                                  |
| [s5/clj-run3.sh idents](../s5/clj-run3.sh) | Caller-selected settings. The six named identity arms are `idents-base`, `idents-server`, `idents-server-wide`, `idents-serial-retire`, `idents-owner-head`, and `idents-load-profile`. The general default for the runner is `server`. Uses S3's collector. | 70 on the one-branch source         |
| [int5/idents.sh](../int5/idents.sh)        | The first six S3 settings plus `questions` and `prefetch`. `INT5_ONLY` selects a subset and `INT5_EXTRA_SETTINGS` supplies extra caller settings.                                                                                                            | 70                                  |
| [xq10/idents.sh](../xq10/idents.sh)        | The first six S3 settings plus `questions`, `index`, `index-hints`, `index-hints-fix`. `XQ10_ONLY` selects a subset.                                                                                                                                         | 70                                  |

The standard wrappers set `TX2_PREDECESSOR_LOOKUP=1` and `TRIPLEX_TRACE_LEVEL=off`. `server` means subject saves,
numeric ownership and ordered IDs. The wide and hint settings add the wide writer and then both hint functions.
Serial retirement adds narrow revisions, predecessor reuse and append retirement. The remaining named arms layer
owner head, several owners, creation, whole-subject import, ID lists and sweeps, read prefetch, or the cross index on
the writer configuration given in the linked wrapper. XQ10's questions arm also enables all sweep shapes and a
100 ms ID-list queue. Its final arm enables `TX2_INDEX_HINTS` and intentionally allows changes to four hint values
when comparing the option-on implementation with the older XQ10 reference. The setting inventory stays at 70 keys.

The [scorecard readiness gate](../v01/READINESS.md) also records a caller-selected
13-setting identity comparison with 70 keys per setting. Its arms are `base`, `server`, `server-wide`,
`server-wide-hints`, `serial-retire`, `owner-head`, `questions`, `prefetch`, `several`, `create`, `index`,
`accounts` and `import`. The last five extend the standard INT5 setting list. The documentation records the
same main-first namespace inventory, with the account guard still loaded lazily.
For the five additional arms, DX-TH1 ran the INT5 collector with the named writer settings from S3, S4, XQ10
and S6. All five 70-key maps matched between the starting reference and the merged hygiene image.

[S6's install gate](../s6/installs_gate.clj), [window gate](../s6/window_gate.clj) and
[stored-ID gate](../s6/stored_ids_gate.clj) explicitly require `account-claims` and check persisted `:db/fn`
bodies and their twin idents in fresh scopes. Their checks cover transitions to account IDs and old writers;
the expected body and twin predicates apply per installed writer and carry no fixed namespace-key count.

## The served identity checks

The load-race fix joined the one branch at `b75d154886d35eb01f9f0dc08d21f15fbdc0155f`. Its
[key gate](../b2-keys/gate.sh) adds these collectors alongside the main-only checks.

| Entry point                                                       | Namespace loading and settings                                                                                                                                                                                                                                                                                             | Expected count after the load-race merge                                                                         |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [lr1/idents-hook.clj](../lr1/idents-hook.clj)                     | Loads `main`, then `reply`, `outcome`, `failures`, `account-claims`, `key-pool` and `import-bound` through the startup hook or its fallback. The `server` writer setting runs with both the default load order and `LR1_ORDER=claims-first`. The standing comparison checks the account-claim vars between the two orders. | 75 gateway keys, 5 of them from `account-claims`                                                                 |
| [lr1/review1/idents-served.clj](../lr1/review1/idents-served.clj) | Loads `main` and calls `serve!`, which uses those same six answer-path namespaces after the merge. Opens fresh lean and legacy scopes and makes the first protection, read and save requests before collecting. Runs the first six S3 settings plus `several`, `create`, `questions`, `index`, `accounts` and `import`.    | 75 namespace keys, plus 3–6 installed `:db/fn` bodies in lean and 1–4 in legacy, depending on the writer setting |

The historical LR1 review reported 73 namespace keys on `65a851d1b`. The main-only count was 70 because requiring
`main` leaves `account-claims` lazy on that reference. The original first-use sequence or explicit hook adds three
account-claim vars. The save-line merge then added `account-claims/hash-attr` and `account-claims/hash2-attr`,
giving the 75-key total from the served check. Requiring `main` alone still does not call the startup hook.

DX-TH1 compared the latest merged image against the `b75d1548` image. All 12 served namespace maps, both stored
body maps per setting, and the first-request outcomes matched. The base writer installed 3 lean and 1 legacy
body. `several` installed 5 and 3. `server-wide-hints`, `owner-head` and `create` installed 6 and 4. The other
seven settings installed 4 and 2. Both hook runs produced 75 keys in each image, with all five `account-claims`
values equal across the default and claims-first orders.

## Full installer inventory

[full-idents.clj](full-idents.clj) keeps the main-first load order and explicitly requires every namespace that
constructs or installs a stored function. The list comes from searching the gateway for `:db/fn` and `d/function`.
It includes `account-claims` and `ha-shared` alongside the normal writer, owner, hint, replay and removal installers.
The replay tooling's `layout-replay` also gets an explicit require. The new collector prints `DX-TH1_NAMESPACES`
and `DX-TH1_IDENTS` as single-line JSON, with the identity map sorted by var name. It loads code without opening a
database. The result covers namespace vars, including code forms, and the separate served check covers the concrete
idents and bodies installed in a Datomic database.

The reference output has **76 keys** in both the general-writer and account-IDs arms. The six added keys are
`account-claims/setting-attr`, `account-claims/setting-guard`, `account-claims/setting-guard-code`,
`ha-shared/control-code`, `layout-replay/base-code` and `layout-replay/c-code`, all under `triplex.gateway`.

All 43 existing maps matched the reference on the pre-merge hygiene image and after merging
`060ad0fdd656b124c60944bf74f35e3a54b316d2`. The full collector's two maps also matched before the merge. After
the merge each has 78 keys. The added keys are `triplex.gateway.account-claims/hash-attr` and
`triplex.gateway.account-claims/hash2-attr`. The value of `triplex.gateway.layout-replay/c-code` also differs.
The replay source file is byte-identical on the two refs, and the cause of the code-form hash difference
was outside this comparison. The legacy collector does not load that namespace.
After the load-race merge, all 48 checked main-only maps still matched the starting reference, and the two full
maps retained the 78-key result and the same differences against that reference.

Run the script with `/opt/datomic/bin/run /path/to/full-idents.clj` in a fresh process on the pinned gateway image
with `DATOMIC_EXT_CLASSPATH=/opt/gateway/src` and the chosen writer environment. Use the same settings, Java version
and load order on both revisions.
