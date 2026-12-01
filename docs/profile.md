# The shipped 0.1 profile

The 0.1 target uses one Datomic database for all accounts, backed by PostgreSQL with synchronous commit on. A profile is the set of choices that run together, such as the save path and the read gateway's settings. The table gives the release choices while their integration is still being confirmed. [Architecture](/architecture)

| Choice                   | 0.1 target                    | What it governs                                                                                                             |
| ------------------------ | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Subject saves            | One commit per subject's save | A form edit and its related fact changes get one receipt.                                                                   |
| Pinned read shortcut     | On                            | A reader can reuse current rows when it can prove the subject has not changed since the requested position.                 |
| Pinned cut lookup        | On                            | The reader can use the current index to locate a named cut when it can verify the commit is visible at the requested basis. |
| Tuned reader             | On                            | A separate read gateway runs the selected reader tuning and read concurrency limits.                                        |
| Per-account removal rule | On                            | Removal guards track the affected subjects and accounts in the shared database.                                             |
| Attribute catalogue      | On                            | The database records which field names have been used so protection declarations can check a field's history.               |
| Derived copies           | Deferred to 0.2               | A derived copy is a separate store built from the fact database for a read workload, such as reporting.                     |

Protection needs an explicit field declaration. The catalogue records field names, and a removal policy identifies the fields whose values it covers. Test overrides such as `TX2_PROTECTION_UNSEALED_FOR_TESTS` are for tests. [Removal on request](/removal)

## To confirm at the release candidate

1. Record the candidate source, gateway image and source hash, database identity and profile used in each scorecard run. Compare the actual launch settings with that record. [Measured results](/current-state)
2. Read the selected stored commit function and its installation state from the write gateway's options for that database. Check the receipt and read-back from a multi-field subject save. Read `pinnedShortcut` and `pinnedCutLookup` on the read gateway, then check the reader's effective cache, CPU and read permits against the candidate profile.
3. Confirm the database has an active per-account removal configuration and a ready attribute catalogue, and check its behavior on a newly created database. Record the enabled declaration, replay, removal worker and Publish settlement settings and any database restrictions.
4. Read back PostgreSQL's effective `synchronous_commit` and check the measured source before comparing a run with this profile. Confirm the declared protected save and an old read after removal through the candidate's supported paths.

The playground on this branch uses its own laptop configuration and synthetic fixture. Its settings and correctness checks do not establish the server's effective profile or timings. [Local settings](/settings)
