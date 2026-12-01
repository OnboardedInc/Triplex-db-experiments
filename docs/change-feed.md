# Resume the change feed

The change feed lists saved changes in Datomic log order so you can see which subjects to read again. The log is the database's ordered record of storage transactions. A cursor tells the next request where to start. Save the decimal string `nextT` and send it back unchanged as `fromT`. [Local tools](/tools)

## Read the subject, field and interval in a change

The `t` on a `commit` entry is the Datomic log number for that storage transaction. Its `transaction` contains the table fields below. A storage transaction can group several Triplex commits, in which case `positions` contains several [commit positions](/concepts).

| Transaction field | Meaning                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------ |
| `positions`       | Triplex commit positions as decimal strings                                                            |
| `txIds`           | Triplex transaction IDs                                                                                |
| `commandIds`      | Caller command IDs. A playground save with key `docs-status` appears as `playground-save:docs-status`. |
| `operationId`     | The gateway's ID for the write operation                                                               |
| `changes`         | The [assertions](/concepts) added or retracted, identified by subject, field and interval              |

| Change field                         | Meaning                                                                                      |
| ------------------------------------ | -------------------------------------------------------------------------------------------- |
| `op`                                 | The change, such as `assert` for a new status assertion                                      |
| `entity`, `attribute`, `assertionId` | The subject ID, field name and assertion ID                                                  |
| `validFrom`, `validTo`               | The start and exclusive end in milliseconds since January 1, 1970 UTC. A `null` end is open. |
| `position`                           | The Triplex commit position for this change, as a decimal string                             |

**Read the value separately.** Pass the subject ID, Triplex position and the business date to a pinned read. A log entry with `kind: "skipped"` and `reason: "non-triplex"` has no Triplex commit to apply. [Pinned reads](/pinned-reads)

## Save the cursor after processing a page

1. **Start or resume.** Call the playground's `feed` action without `fromT` to start after the head observed by that request. After a restart, send the saved `nextT` as `fromT`, because omitting it can skip changes made while your process was down.
2. **Process entries in order.** The playground reads up to 40 log entries per page as `records`. The SDK's `DatomicClient.log` returns them as `rows`.
3. **Save progress.** Persist your work with the returned `nextT` if possible. An old cursor can return the same changes again. For example, if an entry triggers one refresh per subject per commit, deduplicate that refresh by database, commit position and subject ID.
4. **Poll again.** Send `nextT` as `fromT`. An empty page returns the same cursor. The playground accepts `waitMs` from 0 to 2,000 to set how long a call may wait for log entries.

Keep the cursor with its database and fixture. Use a save receipt's `position` for pinned reads and a feed page's `nextT` for feed polls.
