# Read a subject at an exact commit

Use the save receipt's [commit position](/concepts) to read what the store knew just after that save. The playground's `current` action captures a position before reading and returns it with the facts. The `earlier` action accepts a `position` and `validAt`. If you omit them, it uses the small fixture's `earlyPosition` and `earlyAt`. [Local tools](/tools)

## Set the commit position and valid time

A pinned read fixes the commit position, which controls which saves it can see. Set [valid time](/concepts) to choose the date when the facts must apply. With the Datomic SDK's `DatomicClient.rows`, pass these values as `basis.recordedPosition` and `basis.validAt`. The playground reads the chosen subject and the subjects it owns, such as its forms, at that same pair of values.

```text
Earlier position    ---- save an invented status change ----    Receipt position
      |                                                                 |
      +----------------------- same validAt ----------------------------+
   Old status                                                       New status
```

- **Compare business dates at one commit.** Keep `position` fixed and change `validAt`.
- **Compare what the store knew about one date.** Send two `earlier` requests with the same `validAt` and different positions. To compare with `current`, use the fixture's `currentAt` as `validAt` because `earlier` always computes its `diff` against `currentPosition` at `currentAt`. The `accounts` action returns the fixture's time values.

## Page a subject's history at one position

Keep the first page's `snapshotPosition`, the fixed commit position for the scan. History pages list the subject's saves newest first. Start another scan to see saves made after the first scan's position.

1. Call `Triples.transactionsForEntity` with the subject ID and an optional `limit`. Keep the returned `snapshotPosition`. The playground's `history` action returns this position as `position`.
2. Send the page's `nextBeforePosition` as `beforePosition` with the same `snapshotPosition`. The next page starts strictly before that boundary.
3. Stop when the SDK omits `nextBeforePosition` or the playground returns `null`.

A feed cursor resumes scanning the Datomic log. Save it separately from your history position. [Change feed](/change-feed)
