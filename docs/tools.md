---
description: A catalogue of the playground actions and the Console tools, with the inputs, result and effects of each.
---

# Tool catalogue

The playground and the Console each provide a separate catalogue. A catalogue lists operation names and
their input schemas, such as the fields required by `current`.

| Catalogue                  | Transport         | Discovery            | Call                                            |
| -------------------------- | ----------------- | -------------------- | ----------------------------------------------- |
| Playground, all 13 actions | Local JSON API    | `GET /openapi.json`  | `POST /api/<action>` on the playground address  |
| Playground, all 13 actions | MCP HTTP or stdio | `tools/list`         | `tools/call`, such as `current`                 |
| Console, all 29 tools      | Console HTTP      | `GET /api/catalogue` | `POST /api/tools/<name>` on the Console address |
| Console, all 29 tools      | Console MCP stdio | `tools/list`         | `tools/call`, such as `read_subject`            |

The Console HTTP server requires its own page's origin for tools that change facts. An origin
combines the scheme, host and port in the printed Console address. The MCP and stdio connections are
described in [MCP client connections](/agents).

## Playground actions

Use `accountId: "deep-1"` and `subjectId: "acct/deep-1/pl:00000001"` wherever the table says
**subject**. The `subjectId` field holds the subject ID. An
account is a group of subjects, and an attribute is the name of a field, such as `:subject/note`. The `validAt`
field sets the [time at which the facts apply](/valid-time-and-record-time), such as the earlier date for a note.
The reply fields and the retry rules are listed in the [Local API reference](/local-api).

| Action      | Inputs and example                                                                                                                                                               | Result                                                                                                                                                                             | Effect and refusal                                                                                                                                                                                                                                                                                                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accounts`  | Empty object `{}`.                                                                                                                                                               | `records` with account IDs and counts, fixture times and positions, `examples` for native queries and `removalExample` when available.                                             | Read. Extra fields give `InvalidInput`.                                                                                                                                                                                                                                                                                                                                                      |
| `subjects`  | `accountId: "deep-1"`, optional `offset` and `limit` such as `1`.                                                                                                                | Subject IDs and names in `records`, plus `nextOffset` or `null`.                                                                                                                   | Read. An unknown account gives `AccountNotFound`.                                                                                                                                                                                                                                                                                                                                            |
| `current`   | Subject.                                                                                                                                                                         | Current fact rows, `position` and fixture `validAt`.                                                                                                                               | Read. An unknown subject gives `SubjectNotFound`.                                                                                                                                                                                                                                                                                                                                            |
| `earlier`   | Subject with optional `position` and `validAt`. Omit both for the fixture's earlier point.                                                                                       | Earlier rows, `currentPosition` and a `diff`.                                                                                                                                      | Read. A missing `subjectId` gives `InvalidInput`.                                                                                                                                                                                                                                                                                                                                            |
| `history`   | Subject. For another page, use the first reply's `position` as `snapshotPosition` and `nextBeforePosition` as `beforePosition`.                                                  | Up to 24 transactions that changed the subject's root record, newest first, each with the root record's changes only, plus `nextBeforePosition` or `null`.                         | Read. A boundary without a snapshot gives `MissingSnapshotPosition`.                                                                                                                                                                                                                                                                                                                         |
| `feed`      | `{}` starts after the current end of the log, so it returns only entries committed later. To continue or replay, pass a saved `nextT` as `fromT`. Optional `waitMs` up to 2,000. | Up to 40 ordered log records per call, `fromT` and `nextT`.                                                                                                                        | Read. A decimal tick above the signed 64-bit maximum gives `InvalidCursor`.                                                                                                                                                                                                                                                                                                                  |
| `save`      | Subject, `expectedPosition` from `current`, `commandId: "gate-save"`, and `changes: {":subject/note":"Synthetic-gate-edit",":subject/status":"Review"}`.                         | All of the root record's facts read back at the receipt's position (also on a repeated call), `position`, `receipt` and `duplicate`.                                               | Saves one transaction. A changed subject gives `StaleSave`, and an ID used for a different save gives `CommandReused`.                                                                                                                                                                                                                                                                       |
| `duplicate` | The same fields as `save`, with a fresh read position and a new command ID such as `gate-retry`.                                                                                 | `attempts` with two receipts and duplicate flags.                                                                                                                                  | Submits one intent twice. At most one save commits. The same conflicts as `save` apply.                                                                                                                                                                                                                                                                                                      |
| `publish`   | Subject, `label: "Circuit gate"` and `reviewStatus: "Review"`.                                                                                                                   | `policyRunId`, `activationPosition`, `lastAnswerWritePosition`, the receipt, the named subject's answer and `progress`.                                                            | Apply policy to account selects the policy in one commit. A background job stores one answer per subject, calculated from the facts at the policy activation position. `PublishBusy` means another run is starting, in any account, or this account's previous run is still storing answers. See [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account). |
| `release`   | Same subject and the returned `policyRunId`. It also accepts `releaseId` for compatibility.                                                                                      | Progress, the subject's stored answer when available, and the same policy run and position fields as `publish`. `lastAnswerWritePosition` is null until an answer batch is stored. | Read. A policy run ID from another account, or an unknown one, gives `ReleaseNotFound`.                                                                                                                                                                                                                                                                                                      |
| `erase`     | Use both IDs in `accounts.removalExample`.                                                                                                                                       | Removal receipt and the erased marker read at `originalPosition`.                                                                                                                  | Removes the invented protected value. A different subject gives `NotRemovalExample`. The unavailable example gives `ErasureUnavailable`. See [Protected fields and removal on request](/removal).                                                                                                                                                                                            |
| `native`    | `query` from `accounts.examples`, with optional `position`.                                                                                                                      | Result rows, `route`, `totalRows` and `truncated`.                                                                                                                                 | Read-only Datomic Datalog, the database's query language. A successful call returns at most 200 rows. A gateway refusal with status 400, 409 or 422 becomes HTTP 400 with the gateway's code, such as `LayoutUnsupported` or `BasisNotAvailable`; other gateway failures can return HTTP 500 `BackendError`.                                                                                 |
| `load`      | Try `savesPerSecond: 0`, `readsPerSecond: 1`, `seconds: 1`.                                                                                                                      | Requested and completed counts, errors, and observed `p50Ms` and `p99Ms`, the middle and near-slowest sample times.                                                                | A nonzero save rate changes a dedicated toy subject. Two zero rates give `EmptyLoad`; a second concurrent run gives `LoadBusy`.                                                                                                                                                                                                                                                              |

A feed tick is a decimal string that marks a point in Datomic's log. The first returned
record can be at that tick. A [recorded position](/pinned-reads) is the number of a Triplex commit.
Feed cursors are described in [Change feed](/change-feed).

The `erase` demonstration uses a separate database with one invented protected value. A
protected value is one the store can [remove on request](/removal). The fixture accounts for
the other actions share one database.

## Example sequence with a save, the feed, a policy run and a removal

Run this sequence on your own fresh playground. The examples show selected fields from each reply. Transaction IDs, record times and feed ticks can differ between runs.

1. Call `feed` with `{}` and keep `nextT`. Read `current` and send the `save` example. Send `duplicate` with a new command ID and the new position. The save committed at 90. The two attempts in `duplicate` each returned the receipt at 91.

   ```text
   {"position":90,"duplicate":false,"receipt":{"txId":"_tx/01M8Z78X324Z9X2RN8BJ67M4A1","position":90,"recordedAt":1796344149090,"commandId":"gate-save"}}
   {"receipt":{"txId":"_tx/01M8Z78Z3R1P5RDEGYX1FBQQCJ","position":91,"recordedAt":1796344151161,"commandId":"gate-retry"},"duplicate":false}
   {"receipt":{"txId":"_tx/01M8Z78Z3R1P5RDEGYX1FBQQCJ","position":91,"recordedAt":1796344151161,"commandId":"gate-retry"},"duplicate":true}
   ```

2. Read `feed` twice with the original tick as `fromT`. Both reads returned the same command IDs and the same `nextT`. Use the new `nextT` to continue after these two events.

   ```text
   {"nextT":"4953","commandIds":["playground-save:gate-save","playground-save:gate-retry"]}
   {"nextT":"4953","commandIds":["playground-save:gate-save","playground-save:gate-retry"]}
   ```

3. Send the `publish` example from the table. The subject was in `Review`, so the answer was `Review required` at activation position 92. Poll `release` with `policyRunId` until `progress.state` is `complete` or `failed`; on `failed`, `progress.error` names the error. The last poll showed 16 of 16 answers stored.

   ```text
   {"policyRunId":"sha256-7ea49eb86bf219dcd3ae5be6d0453a568a6ad63eef125dd3a2db805f3619e270-92","activationPosition":92,"lastAnswerWritePosition":null,"records":[{"subjectId":"acct/deep-1/pl:00000001","status":"Review","decision":"Review required"}],"progress":{"state":"writing","written":0,"total":16}}
   {"activationPosition":92,"lastAnswerWritePosition":93,"progress":{"state":"complete","written":16,"total":16}}
   ```

4. Send `erase` with both IDs from `removalExample`. The reply shows the value read as erased at original position 1 and the removal recorded at position 2 in the separate database.

   ```text
   {"originalPosition":1,"position":2,"value":{"type":"erased","valueType":"string","erasedAt":1796344156163,"erasureTxId":"_tx/erase-dd31bc10-b8bb-4574-9671-7e6a38272c56"}}
   ```

## Datalog query across two subjects with the playground API

Send this Datomic Datalog string as the `query` field to `POST /api/native`. Datalog is Datomic's
query language. This example query returns the IDs of two invented subjects.

```text
[:find ?first ?second :in $ $rules :where
 [?a :triplex.entity/id "acct/deep-1/pl:00000001"]
 [?b :triplex.entity/id "acct/deep-1/pl:00000002"]
 [?a :triplex.entity/id ?first]
 [?b :triplex.entity/id ?second]
 [?fa :f/live ?a] [?fb :f/live ?b]
 [?fa :f/attr ?name] [?fb :f/attr ?name]
 [?name :triplex.attr/key ":subject/name"]]
```

The lab run returned `totalRows: 1`. The first row held the two IDs as
`{ "t": "string", "v": "acct/deep-1/pl:00000001" }` and
`{ "t": "string", "v": "acct/deep-1/pl:00000002" }`.

## Console tools that read data

Use `account: "deep-1"` and `subject: 1` where the table says **subject**. Where it says
**entity**, pass `entity: "acct/deep-1/pl:00000001"` for the subject's root record. `root` accepts
that same record ID in tools such as `read_subject`. A **basis** specifies which facts a read includes,
for example `{ "position": 89 }` on a run that has reported position 89.

Create and publish a configuration version that contains the invented `Review` type before trying
tools whose examples use it. A type specifies which attributes a record can have, such as text in
`:review/outcome`. `define_entity_type` publishes the version it creates unless you pass
`moveLive: false`; a version that only `test` points at is not enough for `create_entity` or for
tools that read `live` by default, although tools that accept `ref` can read it with `ref: "test"`. Use the catalogue for complete
inputs, allowed values and defaults. A basis is explained in [Positions and pinned reads](/pinned-reads), and
the ways to call a tool are described in [Console and MCP tools](/console).

| Tool                   | Main inputs and example                                                                                                                                    | Result and common refusal                                                                                                                                                                                                                                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `database_summary`     | Empty object.                                                                                                                                              | Database size, subject and account counts, starting and current positions, and the configuration version on `live` when there is one. A disconnected Console cannot read the database.                                                                                                                                       |
| `list_accounts`        | Optional `checkDirectories: true` checks live directory records.                                                                                           | Account IDs, subject counts and number ranges. A non-boolean flag gives `InvalidInput`.                                                                                                                                                                                                                                      |
| `list_entity_types`    | Optional `ref: "live"` or `"test"`. A ref points to a configuration version.                                                                               | The configuration version the ref points at, and its entity types. An invalid ref gives `InvalidInput`.                                                                                                                                                                                                                      |
| `describe_entity_type` | `name: "Review"` for a type you defined, optional `ref`.                                                                                                   | Field definitions, constraints and type changes across configuration versions. A missing type name gives `InvalidInput`.                                                                                                                                                                                                     |
| `list_releases`        | Optional `limit`, `compare` with two configuration version IDs, older first, or `includePublicationHistory` to mark versions known to have been published. | Up to `limit` configuration versions (20 by default, at most 200), newest first, with the total count, where `test` and `live` point, and an optional difference. A malformed `compare` gives `InvalidInput`; an ID that is not in the list gives `UnknownRelease`.                                                          |
| `list_entities`        | `type: "Review"`, `account: "deep-1"`, optional `from`, `count`, `basis`.                                                                                  | Page of entities and values for a type you defined. An unknown account gives `UnknownAccount`.                                                                                                                                                                                                                               |
| `read_entity`          | Entity, optional `basis` and `asSubject`.                                                                                                                  | Facts and entity type, with related facts if requested. A missing ID gives `InvalidInput`.                                                                                                                                                                                                                                   |
| `find_subjects`        | `account: "deep-1"`, optional `from: 1` and `count: 1`.                                                                                                    | Subjects in that number range and their status. An unknown account gives `UnknownAccount`.                                                                                                                                                                                                                                   |
| `read_subject`         | Subject or `root`, optional `attribute: ":subject/note"` and `basis`.                                                                                      | Subject facts and position. An unknown number gives `UnknownSubject`.                                                                                                                                                                                                                                                        |
| `read_many_subjects`   | `account: "deep-1"` and `subjects: [1,2]`.                                                                                                                 | Up to 16 subjects at one position. Repeated numbers give `InvalidInput`.                                                                                                                                                                                                                                                     |
| `read_subject_at`      | Subject or `root`, `at` as an ISO date-time or epoch milliseconds, optional `attribute`, and either `recordedAt` or `position`.                            | Counts for three views (now, the date `at` as known now, and the date `at` as recorded earlier) and the facts that differ between them. Give `attribute` to also get each view's rows. Without `recordedAt` or `position`, the earlier view is recorded at `at` too. Passing both recorded-time fields gives `InvalidInput`. |
| `field_history`        | Entity or account and subject with optional `kind`, plus `attribute` and optional `limit` (40 by default, at most 2,000).                                  | Valid and recorded intervals and retractions for that field, newest rows kept. Leaving out `attribute` gives `InvalidInput`; a field with no stored rows returns zero rows.                                                                                                                                                  |
| `query`                | `query` with `find` and `where`, and `from` with one subject, several subjects or `"store"`. Optional `basis`, `pageSize`, `cursor` and `explain`.         | Result bindings, a cursor for the next page and an optional plan. The limits and cursor rules are below.                                                                                                                                                                                                                     |
| `change_feed`          | Optional `after`, `account`, `limit`, `actor`, `summary`, `waitMs`, or `entity` and `before` for an entity journal.                                        | Transactions, with `next` for another feed page or `nextBefore` for an entity journal. Summary without `after` gives `InvalidInput`.                                                                                                                                                                                         |
| `evaluate_derivation`  | Subject or `root`, `derivation` with `name`, `query`, `identity`, optional `basis` and `compareToPosition`.                                                | Computed answers and supporting facts. An unsupported query shape gives `QueryRefused`.                                                                                                                                                                                                                                      |

When you give `field_history` an account and subject without specifying `kind`, it defaults to `task` and reads the first task's field. Pass `kind: "root"` to read a field on the subject's own record.

The `query` tool has these limits in 0.1:

- `from: { subject }` reads one subject, and `from: { subjects }` reads up to 16 subjects at one exact position.
- `from: "store"` reads at one exact position and runs only when every pattern names its entity, with no rules, `not` or `or`. Anything else, such as a pattern whose entity is a variable, is refused with `QueryRefused` before anything is read.
- On one or several subjects, a pattern cannot bind the transaction (a fourth element), because those reads work on a copy of the subject's facts that has no journal.
- An answer with more than 10,000 bindings is refused; add a clause or a limit.

Pass a `cursor` back unchanged with the same query and `from` source. The cursor is unsigned. A continuation uses the cursor's own position and valid time. If the first page used `recordedAt`, the continuation uses that record time with the cursor's valid time. A different query, a different source or a cursor in the old format returns HTTP 400 with this body.

```json
{ "error": { "code": "InvalidCursor", "message": "This cursor is not from this query" } }
```

You can omit `basis` on continuation or supply fields that match the cursor's own cut. A different position, record time or valid time returns HTTP 400 with this body.

```json
{ "error": { "code": "InvalidCursor", "message": "The requested basis differs from the cursor" } }
```

Omit `cursor` to start the query again. To keep the same snapshot across pages as new writes arrive, use an explicit position for the first page. If `recordedAt` is later than the database's latest recorded transaction on the first page, a new commit recorded by that cutoff can enter a later page.

The `query` link opens the Query page at the read cut. The `evaluate_derivation` link opens the subject's Derivations tab at the read cut. To repeat either operation, enter its original inputs.

## Console tools for questions across subjects

The playground builds a question index over `:subject/name` and `:subject/status` before it opens
the Console. Each question runs inside one account. Questions about facts, `describe_kind` and
`ask_across_subjects`, read at a named position and valid time. The ID tools, `list_kinds` and
`list_ids`, have only the position: they list every ID with a fact recorded at or before it,
including records whose facts have all been retired, and they ignore any valid time you pass.
In the Console you can compare a complete count with another account at the same position and valid time.

| Tool                  | Main inputs and example                                                                                                                                                                     | Result                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_kinds`          | `account: "deep-1"`, optional `basis` and `ceilingMs`.                                                                                                                                      | ID prefix groups and their counts. A stopped count reports `countExact: false`. An unknown account gives `UnknownAccount`.                                                                                                                                                                                                 |
| `describe_kind`       | `account: "deep-1"`, `prefix` from `list_kinds`, optional `shape`, `basis`, `sample`.                                                                                                       | Fields and example values seen on a sample. An unknown account gives `UnknownAccount`.                                                                                                                                                                                                                                     |
| `indexed_attributes`  | `account: "deep-1"`, optional `kind`, an ID prefix from `list_kinds`.                                                                                                                       | The fields the question index covers, each with `since`, the position from which the index answers for it. A question it supports, at that position or later, can use the index without reading every subject; an earlier position or an unsupported condition needs the sweep. An unknown account gives `UnknownAccount`. |
| `list_ids`            | Account, optional `prefix`, `shape`, `basis`, `result`, `limit`, `order`, `cursor`, `ceilingMs`.                                                                                            | ID page or count at a recorded position. A cursor from a different account gives `CursorMismatch`. A malformed cursor gives `InvalidValue`.                                                                                                                                                                                |
| `ask_across_subjects` | Account and `kind`, an ID prefix with an optional shape, with optional `where`, `result`, `basis` and paging controls. For example, request `result: "count"` for a kind from `list_kinds`. | Rows or aggregates, the basis, the route used and whether the result is complete. A count per value without `of` gives `InvalidInput`.                                                                                                                                                                                     |

In the lab run, the tools at position `94` agreed with native reads. The kind `pl:{8 digits}`
had 16 root records in `deep-1`. The ID list ran from `acct/deep-1/pl:00000001` through
`acct/deep-1/pl:00000016`. The first record, `Vexari 03EWC01`, had eight fields, including the
two indexed fields. At valid time `2020-02-11T00:00:00.000Z`, the index returned `count: 11`
for status `Review`, including the subject saved in the preceding example.

## Console tools that write data

These tools require a working copy, which is a database the Console connection permits you to
change. Read the receipt and the Journal before you retry a write whose reply was lost.
The Journal screen is described in [Console and MCP tools](/console).

| Tool                 | Main inputs and example                                                                                                                                                         | Result, effect and common refusal                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `define_entity_type` | `name: "Review"`, 1 to 40 `attributes` such as a text `:review/outcome`, optional `label` and `moveLive`.                                                                       | Creates a configuration version that contains the type and points `test` at it. It also publishes the version, moving `live`, unless `moveLive` is `false`. Reserved type names, such as `Subject` and names that would number entities like the loader's, are refused with `Reserved`. An attribute can be marked `unique`, which the version records but the Console does not enforce on Datomic. A concurrent change can give `ConfigurationMoved`. |
| `move_live`          | `versionId` from `list_releases`. The compatibility field `snapshotId` is also accepted. If you send both, they must match.                                                     | Publishes that version by pointing `live` at it, and returns the change. A working copy is required; otherwise `NotAWorkingCopy`.                                                                                                                                                                                                                                                                                                                      |
| `create_entity`      | `type: "Review"`, `account: "deep-1"`, `attributes` such as `{":review/outcome":"pending"}`, optional `validFrom`, `commandId`.                                                 | Allocates the entity and returns its values and receipt. A type that is not in the version `live` points at gives `UnknownType`.                                                                                                                                                                                                                                                                                                                       |
| `save_facts`         | Entity and `changes: {":subject/note":"Release-line Console note"}`.                                                                                                            | Commits new values from the current valid time and reads them back with a receipt. More than 20 changes gives `InvalidInput`.                                                                                                                                                                                                                                                                                                                          |
| `correct_past_value` | Entity, `attribute`, a text, number or boolean `value`, and `validFrom` as a string (an ISO date-time or epoch milliseconds in quotes) before the Console's current valid time. | Commits a correction and shows the earlier and corrected answers. A field with no earlier value gives `NothingToCorrect`.                                                                                                                                                                                                                                                                                                                              |
| `retire_fact`        | Entity and `attribute`.                                                                                                                                                         | Ends the field's current valid interval and returns the change receipt. A field with no current value gives `NothingToRetire`.                                                                                                                                                                                                                                                                                                                         |
| `remove_on_request`  | Account `deep-1`, subject `1`.                                                                                                                                                  | Removes the separate protected example. `done: true` confirms the marker was verified at the original position.                                                                                                                                                                                                                                                                                                                                        |

The original v0.1.0 lab run called all 13 playground actions and the 27 Console tools available at that time. The two catalogues
returned the same tool names across their respective HTTP and stdio connections. The example
calls cover the tools and their listed results on this fixture. Some of the alternative
refusals in the tables depend on inputs or database states outside these examples.
