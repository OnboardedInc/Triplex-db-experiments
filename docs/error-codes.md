---
description: The error shape of the local API, the Console tools and the SDK, with every code a caller meets and what to do.
---

# Error codes

This page shows the form of a refusal from the local API, from the Console tools and from the SDK. It lists every code with its cause and the action to take. The list includes the refusals from the earlier pages, beginning with the refusal in the [Introduction](/getting-started).

## Error shape of the local API

A refused action returns the same reply fields as a successful action. In a refusal, `ok` is `false`, `records` is empty, and the reply has an `error` object.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1"}' http://127.0.0.1:4186/api/current
```

The request returns the following output, which is reformatted here.

```text
{
  "records": [],
  "receipt": null,
  "position": null,
  "ok": false,
  "timings": {
    "totalMs": 0.11270800232887268,
    "clientMs": null,
    "gatewayMs": null,
    "transactorMs": null,
    "storageMs": null,
    "peerWaitMs": null,
    "traceId": "7536bc78dc5fd09000000000000000de"
  },
  "error": { "code": "InvalidInput", "message": "Invalid request" }
}
```

The HTTP status is 400. Programs should test `error.code`. The `error.message` field is text for a human reader.

## Local API codes

| HTTP | Code                      | Cause                                                                                     | What to do                                                                   |
| ---- | ------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 400  | `InvalidInput`            | A field is missing, unknown, the wrong type or out of range. The message names the field. | Fix the request. `/openapi.json` lists each action's inputs.                 |
| 400  | `InvalidJson`             | The body is not one JSON object.                                                          | Send valid JSON.                                                             |
| 400  | `MissingSnapshotPosition` | `history` received `beforePosition` without `snapshotPosition`.                           | Send both from the previous page. See [Journal and field history](/history). |
| 400  | `InvalidCursor`           | A `feed` cursor is above the signed 64-bit maximum.                                       | Send the `nextT` from the previous reply. See [Change feed](/change-feed).   |
| 400  | `EmptyLoad`               | `load` received a save rate and a read rate of zero.                                      | Set one rate above zero.                                                     |
| 400  | `NotRemovalExample`       | `erase` named a subject other than the removal example.                                   | Use the IDs in `accounts.removalExample`.                                    |
| 400  | A gateway code            | `native` sent a query or position the Datomic gateway refused.                            | Fix the query.                                                               |
| 403  | `OriginDenied`            | The request's `Host` or `Origin` is not the playground's printed address.                 | Call the printed `127.0.0.1` address.                                        |
| 404  | `RouteNotFound`           | The path is not an action, or the method is not `POST`.                                   | Check the path against `/openapi.json`.                                      |
| 404  | `AccountNotFound`         | The account ID is not in the data set.                                                    | List accounts with `accounts`. See [Accounts and IDs](/accounts).            |
| 404  | `PersonNotFound`          | The subject is not in that account.                                                       | List subjects with `people`.                                                 |
| 404  | `ReleaseNotFound`         | The release ID is unknown or belongs to another account.                                  | Use the `releaseId` from `publish`.                                          |
| 409  | `StaleSave`               | The subject changed after the read at `expectedPosition`.                                 | Read `current` again and send a new save with a new `commandId`.             |
| 409  | `FuturePosition`          | `expectedPosition` is ahead of the database.                                              | Read `current` again and use its `position`.                                 |
| 409  | `CommandReused`           | The `commandId` belongs to a save with different content.                                 | Give the new change its own `commandId`.                                     |
| 409  | `PublishBusy`             | A release is committing or the account is still writing answers.                          | Wait, and poll `release`.                                                    |
| 409  | `LoadBusy`                | A `load` run is already active.                                                           | Wait for it to finish.                                                       |
| 413  | `RequestTooLarge`         | The JSON body is over 96,000 bytes.                                                       | Send a smaller request.                                                      |
| 415  | `UnsupportedContentType`  | The request lacks `Content-Type: application/json`.                                       | Set the header.                                                              |
| 500  | `BackendError`            | The database could not complete the action.                                               | For a `save`, resend the exact request. Otherwise read again.                |
| 500  | `ServerError`             | The server could not complete the request.                                                | Retry. See [Troubleshooting](/troubleshooting).                              |
| 503  | `Starting`                | The playground is still loading its data.                                                 | Wait for `GET /health` to return `{"ready":true}`.                           |
| 503  | `ErasureUnavailable`      | The removal example is not available in this run.                                         | Check whether `accounts` returns `removalExample`.                           |

## Saves with an unknown outcome

A lost connection, a timeout or an HTTP 500 reply after a `save` does not indicate whether the save committed. Send the original request again with the same `commandId`, `expectedPosition` and `changes`, while the same playground run is active. If the first attempt committed, the reply returns its receipt with `duplicate: true`.

For any other write with an unknown outcome, read the affected data before you send the write again.

## Error shape and codes of the Console tools

A refused Console tool returns HTTP status 400 with an `error` object.

```text
{
  "error": {
    "code": "UnknownSubject",
    "message": "deep-1 has subjects 1 to 16"
  }
}
```

A refusal from the store also contains `refused`, `storeCode`, `storeMessage` and an `explanation` in one sentence, as shown in [Questions across subjects](/questions).

| Code                   | Cause                                                                | What to do                                     |
| ---------------------- | -------------------------------------------------------------------- | ---------------------------------------------- |
| `InvalidInput`         | An input is missing, malformed or not allowed together with another. | Fix the input. The message names the input.    |
| `UnknownAccount`       | The account is not in the database.                                  | Use an account from `list_accounts`.           |
| `UnknownSubject`       | The subject number is outside the account's range.                   | Use a number from `find_subjects`.             |
| `UnknownType`          | The entity type is not in the live release.                          | Define it with `define_entity_type`.           |
| `NotAWorkingCopy`      | The tool changes data and the connection does not allow changes.     | Connect to the playground.                     |
| `NothingToCorrect`     | The field had no value on the correction date.                       | Check the date with `field_history`.           |
| `NothingToRetire`      | The field has no current value.                                      | Nothing to do.                                 |
| `ConfigurationMoved`   | Another release was committed while this one was prepared.           | Read the types again and retry.                |
| `QueryRefused`         | The query would read every record.                                   | Ask one subject, or use `ask_across_subjects`. |
| `AttributeNotIndexed`  | A question forced the index on an undeclared attribute.              | Leave `route` at `auto`.                       |
| `ProtectedValueLookup` | A question filtered, grouped or listed a protected attribute.        | Ask by another attribute.                      |
| `CursorMismatch`       | A question's cursor was edited or belongs to another question.       | Start the question again from its first page.  |
| `InvalidCursor`        | A `query` cursor belongs to another query.                           | Start the query again.                         |

## SDK errors

A failed store operation is an Effect failure whose value has a `_tag` naming the error. The examples in this guide use `Effect.flip` to convert the failure into a value, so that the example can print it.

| `_tag`                         | Raised by             | Cause                                                                                 | What to do                                                 |
| ------------------------------ | --------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `InvalidTripleError`           | A save                | A value is outside what the store accepts. See [Value types](/value-types).           | Fix the value. Nothing was written.                        |
| `TransactionConflictError`     | A save                | A precondition no longer matched. See [Saves and receipts](/saves-and-receipts).      | Read again and prepare a new save.                         |
| `CommandAlreadyCommittedError` | A save                | The command ID already committed.                                                     | Treat the save as done. `transactionByCommand` returns it. |
| `ConstraintViolationError`     | A save with `enforce` | The save breaks a rule of its entity type. See [Entity types and releases](/publish). | Fix the record. `violations` lists each rule.              |
| `WriteError`                   | A save                | The store could not write. Its `cause` holds the gateway's error.                     | Inspect `cause`.                                           |
| `ReadError`                    | A read                | The store could not read.                                                             | Retry the read.                                            |
| `DatalogValidationError`       | A query               | The query is malformed.                                                               | Fix the query. The message gives the location.             |
| `PaginationCursorError`        | A paged query         | The cursor does not belong to this query.                                             | Start the query again.                                     |

`TransactionOutcomeUnknown` is a `WriteError` for a save whose outcome is not known. The error contains the `commandId`. Look up the command ID with `transactionByCommand` before you save again.

## Gateway errors on the Datomic store

On the Datomic store, a `WriteError` or `ReadError` can contain a `DatomicHttpError` as its `cause`. The `DatomicHttpError` contains the gateway's `status` and `code`.

| Status and code                 | Cause                                                             | What to do                                                                                                            |
| ------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 409 `ProtectedAttributePending` | A protection declaration for one of the save's fields is pending. | Wait `retryAfterMs` if present, then send the same save with the same command ID. The SDK does not resubmit the save. |
| 409 `ProtectedValueLookup`      | A question named a protected attribute.                           | Ask by another attribute.                                                                                             |
| 503 `ReadBusy`                  | The read gateway's queue is full.                                 | Nothing. The client waits and retries reads within its timeout.                                                       |

To detect `ProtectedAttributePending`, use `isProtectedAttributePending` from `@triplex-build/triplex-datomic`. An example is in [Protected fields and removal on request](/removal).

## Next page

The next page is [Console and MCP tools](/console). It describes the browser Console and shows how to connect an agent to the Console's tools.
