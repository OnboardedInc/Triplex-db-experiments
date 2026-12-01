# Read a subject at an exact commit

Use the save receipt's `position` to read what the store knew just after that save. The playground's `current` action captures a position before reading and returns it with the facts. The `earlier` action accepts that number as `position`, or uses the fixture's `earlyPosition` when you omit it. [Local API](/local-api)

## Keep the commit position and valid time together

A pinned read uses a commit position to fix which saves it can see. Pass `validAt` as well to fix when each fact must apply. The Datomic SDK's `DatomicClient.rows` accepts these as `basis.recordedPosition` and `basis.validAt`; the playground uses both when reading a subject and its related facts.

```text
Earlier position  ---- status edit saved ----  receipt position
     |                                              |
     +-------------- same validAt ------------------+
     old recorded answer                        new recorded answer
```

Change only `validAt` to ask about a different business date at the same commit. Change only the commit position to see what a later save taught the store about that same date. The playground's `earlier` action also returns `currentPosition` and a `diff` against the fixture's current valid time, so set `validAt` to the fixture's `currentAt` when comparing only the recording axis. [Subjects, facts and accounts](/concepts)

## Page a subject's history while saves continue

Keep the first page's snapshot for the entire history scan. A history page lists the subject's transactions newest first; a later save appears when you start a new scan.

1. Call `Triples.transactionsForEntity` with the subject ID and an optional `limit`. Keep the returned `snapshotPosition`.
2. If the page has a `nextBeforePosition`, pass it back as `beforePosition` with the same `snapshotPosition`. The next page starts strictly before that boundary.
3. Stop when the SDK omits `nextBeforePosition`. When using the playground `history` action, save the first response's `position` as `snapshotPosition` and stop when `nextBeforePosition` is `null`.

A history position counts Triplex commits. A feed cursor names where to resume in the Datomic log. Store each with the operation that supplied it. [Change feed](/change-feed)
