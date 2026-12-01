# Resume the change feed

The change feed lists saved changes in Datomic log order. Use it to learn which subjects to read again. A cursor is the decimal string that tells the next request where to start. Save `nextT` and send it back unchanged as `fromT`. [Local API](/local-api)

## Read the identities in a feed entry

A `commit` entry groups changes under the physical Datomic tick `t`. Its `transaction` includes `positions`, `txIds`, `commandIds`, `operationId`, and `changes`. An entry can carry several Triplex positions if the storage transaction grouped several writes.

| Change field                         | What it tells you                                                                       |
| ------------------------------------ | --------------------------------------------------------------------------------------- |
| `op`                                 | The kind of change, such as `assert` for a new status assertion                         |
| `entity`, `attribute`, `assertionId` | The subject, field and exact assertion that changed                                     |
| `validFrom`, `validTo`               | The business-time interval in epoch milliseconds. `null` means the interval has no end. |
| `position`                           | The Triplex position associated with that change, as decimal text                       |

Feed entries carry identities and intervals. To inspect a value, read the subject at the change's Triplex position and the business instant you care about. An entry with `kind: "skipped"` and `reason: "non-triplex"` marks a storage transaction with no Triplex commit to apply. [Pinned reads](/pinned-reads)

## Save the cursor after handling a page

1. Call the playground's `feed` action without `fromT` to begin just beyond the database's observed head. For a restart, send the last saved `nextT` as `fromT`.
2. Process `records` in order. Record your effects and the returned `nextT` together when you can. If you persist them separately, make repeated processing safe, for example by deduplicating a refresh by database, Triplex position and subject.
3. Send the new `nextT` as `fromT` in the next poll. An empty page returns the same cursor. Use `waitMs` from 0 to 2,000 in the playground to control how long a poll can wait for log entries.

A save made after the first poll becomes available to a later poll from its `nextT`. If you send an old cursor again, you can receive the same saved changes again. Keep the cursor with its database and fixture. Send a receipt's `position` to a pinned read and a feed page's `nextT` to the feed.

The SDK's `DatomicClient.log` returns `rows` where the playground returns `records`. Each playground page reads up to 40 log entries. A playground save key such as `docs-status` appears in the feed's `commandIds` as `playground-save:docs-status`.
