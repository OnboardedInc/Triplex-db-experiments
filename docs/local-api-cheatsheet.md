---
description: Every playground action on one page, with a request body you can paste and the refusals to expect.
---

# Local API cheatsheet

This page lists the playground's 13 actions. Every action is a `POST` with a JSON body to `/api/<action>` on the playground address.

## One request, one reply shape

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
| `error`     | On a refusal, `code` and `message`. See [Errors](/errors).                       |

Two more addresses are `GET` requests. `/health` returns `{"ready":true}` once the data is loaded, and `/openapi.json` lists every action's inputs.

In the bodies below, `S` stands for the two subject fields. The field is named `personId` for historical reasons and holds a subject ID.

```json
{ "accountId": "deep-1", "personId": "acct/deep-1/pl:00000001" }
```

## Actions that read

| Action     | Body                                                      | Returns besides `records`                    | Refusals                         | Explained in                            |
| ---------- | --------------------------------------------------------- | -------------------------------------------- | -------------------------------- | --------------------------------------- |
| `accounts` | `{}`                                                      | Data set times, `examples`, `removalExample` | `InvalidInput`                   | [Accounts](/accounts)                   |
| `people`   | `{"accountId":"deep-1","limit":3}`, optional `offset`     | `nextOffset`                                 | `AccountNotFound`                | [Introduction](/getting-started)        |
| `current`  | `S`                                                       | `validAt`                                    | `PersonNotFound`                 | [Subjects and facts](/concepts)         |
| `earlier`  | `S` plus optional `position` and `validAt`                | `validAt`, `currentPosition`, `diff`         | `PersonNotFound`                 | [Two kinds of time](/two-kinds-of-time) |
| `history`  | `S` plus optional `snapshotPosition` and `beforePosition` | `nextBeforePosition`                         | `MissingSnapshotPosition`        | [History](/history)                     |
| `feed`     | `{}` or `{"fromT":"4940"}`, optional `waitMs` up to 2,000 | `fromT`, `nextT`                             | `InvalidCursor`                  | [The change feed](/change-feed)         |
| `release`  | `S` plus `releaseId`                                      | `releaseId`, `schema`, `progress`            | `ReleaseNotFound`                | [Entity types and releases](/publish)   |
| `native`   | `{"query":"[:find ...]"}`, optional `position`            | `route`, `totalRows`, `truncated`            | HTTP 400 with the gateway's code | [Tool catalogue](/tools)                |

`native` runs read-only Datomic Datalog, the database's own query language, and returns at most 200 rows. `accounts.examples` holds two queries to paste.

## Actions that write

| Action      | Body                                                   | Effect                                                                                            | Refusals                                       | Explained in                                        |
| ----------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------- |
| `save`      | `S` plus `expectedPosition`, `commandId` and `changes` | One commit that changes the listed fields.                                                        | `StaleSave`, `FuturePosition`, `CommandReused` | [Saving facts](/saving-facts)                       |
| `duplicate` | The same as `save`                                     | Sends one save twice and returns both receipts in `attempts`. At most one commits.                | The same as `save`                             | [Saving facts](/saving-facts)                       |
| `publish`   | `S` plus `label` and `reviewStatus`                    | Commits a release and starts writing answers.                                                     | `PublishBusy`                                  | [Entity types and releases](/publish)               |
| `erase`     | The two IDs in `accounts.removalExample`               | Removes the invented protected value in the separate database.                                    | `NotRemovalExample`, `ErasureUnavailable`      | [Protected fields and removal on request](/removal) |
| `load`      | `{"savesPerSecond":0,"readsPerSecond":1,"seconds":1}`  | Runs a short read and save exercise. A save rate above zero changes a dedicated invented subject. | `EmptyLoad`, `LoadBusy`                        | [Tool catalogue](/tools)                            |

A `save` body:

```json
{
  "accountId": "deep-1",
  "personId": "acct/deep-1/pl:00000001",
  "expectedPosition": 89,
  "commandId": "docs-note-1",
  "changes": { ":person/note": "Form received", ":person/status": "Review" }
}
```

`changes` takes `:person/note` up to 500 characters, `:person/role` up to 160 characters, and `:person/status` as `Active` or `Review`. `commandId` takes letters, digits, `:`, `_` and `-`, up to 100 characters.

## Limits

| Limit                  | Value            |
| ---------------------- | ---------------- |
| Request body           | 96,000 bytes     |
| `people` page          | 200 subjects     |
| `history` page         | 24 saves         |
| `feed` page            | 40 log entries   |
| `native` rows returned | 200              |
| Address                | `127.0.0.1` only |

Stopping the playground removes its database, so start again from a fresh `current` read after a restart.
