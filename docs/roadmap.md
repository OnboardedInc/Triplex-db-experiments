# Roadmap

Triplex moves the open performance targets and deferred work to 0.2. All accounts stay in one Datomic database backed by PostgreSQL. The 0.1 results are listed in [Measured results and known limits](/current-state).

## Verification work for 0.2

| Work                             | Evidence to collect                                                                                                                                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Derived copies                   | Build a separate store from the change feed, for example for reporting. Compare its answers at the same commit position. Measure how long it takes to catch up, rebuild it from the fact store and compare live traffic with and without the copy.       |
| Removal at scale                 | Run removal at one billion records with live saves, pinned reads, history, feed and Apply policy to account. Check old reads after removal, restart and restore. Count waits and retries in the affected account and in other accounts.                  |
| Replay from an older feed cursor | Reopen an aged database with irregular journal entries. Replay from a saved cursor across a restart. Compare with the original changes and check for gaps, changes out of order and duplicate effects.                                                   |
| Migration of existing data       | Verify that a trial migration preserves subject IDs, current values, historical positions and receipts. Include a procedure for retiring clear values when moving them to a new protected field.                                                         |
| Open performance targets         | Run the nine-priority scorecard on one named candidate at both sizes. Include cold pinned reads, the highest save load, the weighted current-read mix, quiet-account comparisons, Apply policy to account with live traffic and both full import shapes. |

**Measure the background work of Apply policy to account under live load.** A notice is a recorded item for follow-up delivery. The 0.1 tests timed first answers and some background writes. Set a completion target for notices and measure answer and notice completion together with the shared feed and save workload. The action is described in [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account).

## Failover choices after 0.1

Failover switches service to a surviving copy when a machine is lost. Option B is the 0.1 choice. Pinned reads continue on the survivor, and new saves wait until two copies are available. The historical drill missed the 60 s save recovery target, as recorded in [Measured results and known limits](/current-state).

| Option                | Version              | Decision and check                                                                                                                                                                          |
| --------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A, resume on one copy | Future, version open | Decide whether to allow a one-copy window while the second copy rebuilds. An earlier drill resumed saves in 19.5 s after one loss. Measure what a second failure in that window would lose. |
| C, use three machines | Planned for 1.0      | Decide where to run the third copy. Check whether pinned reads continue and writes stay protected and resume within 60 s after a machine loss.                                              |
