# What remains for 0.2

Version 0.2 takes the open performance bars and the work deferred from 0.1. The release keeps accounts in one Datomic database backed by PostgreSQL. [Measured results](/current-state)

| Work                                   | Evidence needed                                                                                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Derived copies                         | Verify that a copy built from the change feed, for example for reporting, returns the same answers at a named position. Measure its catch-up time, rebuild it from source and compare live traffic with the copy on and off.                |
| Removal at scale                       | Run removal with live saves, pinned reads, history, feed and Publish at one billion records. Check old reads after removal, restart and restore. Measure how many requests wait or retry in the affected account and in other accounts.     |
| Recovery of an existing irregular feed | Reopen an aged database with older irregular journal rows. Compare replay from a saved cursor against the original changes and prove ordering, gaps and duplicate handling across restart.                                                  |
| Migration of existing data             | Verify a trial migration can carry forward subject identities, current values, historical positions and receipts. Include the procedure for retiring clear values when moving to a new protected field.                                     |
| Open performance bars                  | Repeat the nine-row scorecard on one named candidate at both ages. Include cold pinned reads, the high end of the save load, a weighted current-read mix, quiet-account comparisons, Publish with live traffic and both full import shapes. |

## Evaluate the failover alternatives

Option B remains the 0.1 choice. Failover is the switch to a surviving copy when a machine is lost. With B, pinned reads continue from the survivor and new saves wait until two copies are available. The historical drill missed the 60 s save recovery bar. [Measured results](/current-state)

| Alternative deferred to 0.2 | Decision and check                                                                                                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A, resume on one copy       | Decide whether to allow a one-copy window while a second copy rebuilds. The earlier drill resumed saves in 19.5 s after one loss. Measure what a second failure in that window would lose. |
| C, use three machines       | Decide where to run the third copy. Measure whether it keeps writes protected and resumes them within 60 s through a machine loss, with pinned reads continuing.                           |

Background Publish notices and answers still need measured completion times under live load. A notice is a recorded item for follow-up delivery. The 0.1 evidence gives timing for early activation and some background work. Setting a completion bar for notices and comparing it with the shared feed and save workload remain open. [Publish](/publish)
