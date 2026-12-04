---
description: Every playground action on one page, with a request body you can paste and the refusals to expect.
---

# Local API cheatsheet

These are the playground's 13 actions on one page, each with a body you can paste. Every action is a `POST` with a JSON body to `/api/<action>` on the playground address. The guide wraps that in a small `api` function, defined in the [Introduction](/getting-started).

## Request and reply shape

```sh
curl --silent -H 'Content-Type: application/json' -d '<body>' http://127.0.0.1:4186/api/<action>
```

| Reply field | Meaning                                                                          |
| ----------- | -------------------------------------------------------------------------------- |
| `ok`        | Whether the action succeeded.                                                    |
| `records`   | The action's results.                                                            |
| `position`  | The [position](/pinned-reads) the answer holds for, or `null`.                   |
| `receipt`   | For a write, `txId`, `position`, `recordedAt` and `commandId`. Otherwise `null`. |
| `timings`   | `totalMs` and the parts that were measured.                                      |
| `error`     | On a refusal, `code` and `message`. See [Error codes](/error-codes).             |

Two more addresses are `GET` requests. `/health` returns `{"ready":true}` once the data is loaded, and `/openapi.json` lists every action's inputs.

In the request bodies below, `S` stands for the two fields that name a subject. `subjectId` holds a subject ID.

```json
{ "accountId": "deep-1", "subjectId": "acct/deep-1/pl:00000001" }
```

## Read actions

| Action     | Body                                                      | Returns besides `records`                                                            | Refusals                         | Explained in                                                                      |
| ---------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------- | --------------------------------------------------------------------------------- |
| `accounts` | `{}`                                                      | Data set times, `examples`, `removalExample`                                         | `InvalidInput`                   | [Accounts and IDs](/accounts)                                                     |
| `subjects` | `{"accountId":"deep-1","limit":3}`, optional `offset`     | `nextOffset`                                                                         | `AccountNotFound`                | [Introduction](/getting-started)                                                  |
| `current`  | `S`                                                       | `validAt`                                                                            | `SubjectNotFound`                | [Subjects and facts](/concepts)                                                   |
| `earlier`  | `S` plus optional `position` and `validAt`                | `validAt`, `currentPosition`, `diff`                                                 | `SubjectNotFound`                | [Valid time and record time](/valid-time-and-record-time)                         |
| `history`  | `S` plus optional `snapshotPosition` and `beforePosition` | `nextBeforePosition`                                                                 | `MissingSnapshotPosition`        | [Journal and field history](/history)                                             |
| `feed`     | `{}` or `{"fromT":"4940"}`, optional `waitMs` up to 2,000 | `fromT`, `nextT`                                                                     | `InvalidCursor`                  | [Change feed](/change-feed)                                                       |
| `release`  | `S` plus `policyRunId` (or `releaseId` for compatibility) | `policyRunId`, `activationPosition`, `lastAnswerWritePosition`, `schema`, `progress` | `ReleaseNotFound`                | [Manage entity types at runtime](/entity-types-at-runtime#answers-from-both-runs) |
| `native`   | `{"query":"[:find ...]"}`, optional `position`            | `route`, `totalRows`, `truncated`                                                    | HTTP 400 with the gateway's code | [Tool catalogue](/tools)                                                          |

The `native` action runs read-only Datomic Datalog, which is the database's query language, and it returns at most 200 rows. The `accounts.examples` field contains two queries that you can paste.

## Write actions

| Action      | Body                                                   | Effect                                                                                                                                                                                  | Refusals                                       | Explained in                                                                               |
| ----------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `save`      | `S` plus `expectedPosition`, `commandId` and `changes` | One commit that changes the listed fields.                                                                                                                                              | `StaleSave`, `FuturePosition`, `CommandReused` | [Saves and receipts](/saves-and-receipts)                                                  |
| `duplicate` | The same as `save`                                     | Sends one save twice and returns both receipts in `attempts`. At most one commits.                                                                                                      | The same as `save`                             | [Saves and receipts](/saves-and-receipts)                                                  |
| `publish`   | `S` plus `label` and `reviewStatus`                    | Selects the account's policy in one commit at `activationPosition`. The reply includes `policyRunId` and the selected subject's answer. A background job stores one answer per subject. | `PublishBusy`                                  | [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) |
| `erase`     | The two IDs in `accounts.removalExample`               | Removes the invented protected value in the separate database.                                                                                                                          | `NotRemovalExample`, `ErasureUnavailable`      | [Protected fields and removal on request](/removal)                                        |
| `load`      | `{"savesPerSecond":0,"readsPerSecond":1,"seconds":1}`  | Runs a short read and save exercise. A save rate above zero changes a dedicated invented subject.                                                                                       | `EmptyLoad`, `LoadBusy`                        | [Tool catalogue](/tools)                                                                   |

`publish` is the playground’s **Apply policy to account** action. Every answer uses facts from `activationPosition`. Poll `release` with `policyRunId` to follow the stored batches. The `lastAnswerWritePosition` field is null until the first batch is stored. [Manage entity types at runtime](/entity-types-at-runtime) shows how to create and publish a configuration version.

A `save` body looks like this:

```json
{
  "accountId": "deep-1",
  "subjectId": "acct/deep-1/pl:00000001",
  "expectedPosition": 89,
  "commandId": "docs-note-1",
  "changes": { ":subject/note": "Form received", ":subject/status": "Review" }
}
```

The `changes` field accepts `:subject/note` up to 500 characters, `:subject/role` up to 160 characters, and `:subject/status` as `Active` or `Review`. The `commandId` field accepts letters, digits, `:`, `_` and `-`, up to 100 characters.

## Limits

| Limit                  | Value            |
| ---------------------- | ---------------- |
| Request body           | 96,000 bytes     |
| `subjects` page        | 200 subjects     |
| `history` page         | 24 saves         |
| `feed` page            | 40 log entries   |
| `native` rows returned | 200              |
| Address                | `127.0.0.1` only |

Stopping the playground removes its database, so after a restart begin with a new `current` read.
