---
description: What a refusal looks like from the local API, the Console tools and the SDK, with every code, its cause and what to do.
---

# Error codes

By the end of this page you will be able to look at any refusal from Triplex and know three things: whether anything was written, whether it is safe to retry, and what to change. That is worth a page of its own, because the difference between "refused, nothing happened" and "unknown, it may have committed" is what decides whether your retry logic is correct.

We provoke each kind of refusal on purpose and look at what comes back. All of the requests here are refused before they touch the database, so they are safe to run.

## Refusals from the local API

A refused action returns the same fields as a successful one. Leave out the subject and look at the whole reply, minus the timings:

```console
$ api current '{"accountId":"deep-1"}' | jq -c 'del(.timings)'
{"records":[],"receipt":null,"position":null,"ok":false,"error":{"code":"InvalidInput","message":"Invalid request"}}
```

`ok` is `false`, `records` is empty, and there is an `error` with two parts. `code` is for your program to branch on. `message` is for whoever reads the log. The HTTP status tells you the family, so print it next to the code. This small function does that for any action:

```console
$ status() { curl --silent -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
$ status current '{"accountId":"deep-1"}'
400
```

400: the request itself is wrong, and sending it again unchanged will fail again. The message usually names the field. Give `people` a limit that is too large:

```console
$ api people '{"accountId":"deep-1","limit":500}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.limit"}
```

Now a few different mistakes, each with its status. First a body that is not JSON, then an action that does not exist, then a subject that is not in the account:

```console
$ curl --silent -H 'Content-Type: application/json' -d '{' http://127.0.0.1:4186/api/current \
    | jq -c '.error'
{"code":"InvalidJson","message":"Send one JSON object"}
$ api nothing '{}' | jq -c '.error'
{"code":"RouteNotFound","message":"See /openapi.json for available actions"}
$ status nothing '{}'
404
$ api current '{"accountId":"deep-1","personId":"acct/deep-1/pl:99999999"}' \
    | jq -c '.error'
{"code":"PersonNotFound","message":"Choose a person in this account"}
$ status current '{"accountId":"deep-1","personId":"acct/deep-1/pl:99999999"}'
404
```

The 404s mean the thing you named is not there. Fix the name. One more, which you can only get by asking for something pointless, a load run with nothing in it:

```console
$ api load '{"savesPerSecond":0,"readsPerSecond":0,"seconds":1}' | jq -c '.error'
{"code":"EmptyLoad","message":"Choose a save or read rate above zero"}
```

Here is every code the local API returns. The status column tells you the family: 400 and 404 mean fix the request, 409 means the request was fine but the timing was not, and 5xx means try again.

| HTTP | Code                      | Why it happens                                                                            | What to do                                                    |
| ---- | ------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 400  | `InvalidInput`            | A field is missing, unknown, the wrong type or out of range. The message names the field. | Fix the request. `/openapi.json` lists each action's inputs.  |
| 400  | `InvalidJson`             | The body is not one JSON object.                                                          | Send valid JSON.                                              |
| 400  | `MissingSnapshotPosition` | `history` received `beforePosition` without `snapshotPosition`.                           | Send both, as in [Journal and field history](/history).       |
| 400  | `InvalidCursor`           | A `feed` cursor is above the signed 64-bit maximum.                                       | Send the `nextT` from the previous reply.                     |
| 400  | `EmptyLoad`               | `load` received a save rate and a read rate of zero.                                      | Set one rate above zero.                                      |
| 400  | `NotRemovalExample`       | `erase` named a subject other than the removal example.                                   | Use the IDs in `accounts.removalExample`.                     |
| 400  | A gateway code            | `native` sent a query or position the Datomic gateway refused.                            | Fix the query.                                                |
| 403  | `OriginDenied`            | The request's `Host` or `Origin` is not the playground's printed address.                 | Call the printed `127.0.0.1` address.                         |
| 404  | `RouteNotFound`           | The path is not an action, or the method is not `POST`.                                   | Check the path against `/openapi.json`.                       |
| 404  | `AccountNotFound`         | The account ID is not in the data set.                                                    | List accounts with `accounts`.                                |
| 404  | `PersonNotFound`          | The subject is not in that account.                                                       | List subjects with `people`.                                  |
| 404  | `ReleaseNotFound`         | The release ID is unknown or belongs to another account.                                  | Use the `releaseId` from `publish`.                           |
| 409  | `StaleSave`               | The subject changed after the read at `expectedPosition`.                                 | Read `current` again and save with a new `commandId`.         |
| 409  | `FuturePosition`          | `expectedPosition` is ahead of the database.                                              | Read `current` again and use its `position`.                  |
| 409  | `CommandReused`           | The `commandId` belongs to a save with different content.                                 | Give the new change its own `commandId`.                      |
| 409  | `PublishBusy`             | A release is committing or the account is still writing answers.                          | Wait, and poll `release`.                                     |
| 409  | `LoadBusy`                | A `load` run is already active.                                                           | Wait for it to finish.                                        |
| 413  | `RequestTooLarge`         | The JSON body is over 96,000 bytes.                                                       | Send a smaller request.                                       |
| 415  | `UnsupportedContentType`  | The request lacks `Content-Type: application/json`.                                       | Set the header.                                               |
| 500  | `BackendError`            | The database could not complete the action.                                               | For a `save`, resend the exact request. Otherwise read again. |
| 500  | `ServerError`             | The server could not complete the request.                                                | Retry, and see [Troubleshooting](/troubleshooting).           |
| 503  | `Starting`                | The playground is still loading its data.                                                 | Wait for `GET /health` to return `{"ready":true}`.            |
| 503  | `ErasureUnavailable`      | The removal example is not available in this run.                                         | Check whether `accounts` returns `removalExample`.            |

## A save with an unknown outcome

Everything above is a definite answer. The hard case is no answer: the connection drops, the request times out, or you get a 500 after a `save`. You cannot tell from that whether the save committed.

This is the case the command ID from [Saves and receipts](/saves-and-receipts) exists for. Send the exact original request again, with the same `commandId`, `expectedPosition` and `changes`, while the same playground run is up. If the first attempt did commit, you get its receipt back with `duplicate: true`. If it did not, this attempt commits. Either way you end up with one save and its receipt.

For any other write with an unknown outcome, read the affected data before you send the write again.

## Refusals from the Console tools

Console tools are simpler. A refusal is HTTP status 400 with an `error` object and nothing else. Ask for a subject number the account does not have, then an account that does not exist:

```console
$ tool read_subject '{"account":"deep-1","subject":999}' | jq -c '.error'
{"code":"UnknownSubject","message":"deep-1 has subjects 1 to 16"}
$ tool read_subject '{"account":"nope","subject":1}' | jq -c '.error'
{"code":"UnknownAccount","message":"Choose one of deep-1, wide-2, small-3, small-4, small-5 (or 1 to 5)"}
```

The messages are written to be acted on: each one tells you the valid range or the valid names. A tool name that does not exist is refused too:

```console
$ tool read_everything '{}' | jq -c '.error'
{"code":"UnknownTool","message":"No tool named read_everything"}
```

When the refusal comes from the store and not from the Console, the error carries more: the store's own code and message, and an `explanation` in a full sentence. We saw one in [Questions across subjects](/questions). These are the codes you will meet:

| Code                   | Why it happens                                                       | What to do                                     |
| ---------------------- | -------------------------------------------------------------------- | ---------------------------------------------- |
| `InvalidInput`         | An input is missing, malformed or not allowed together with another. | Fix the input. The message names it.           |
| `UnknownAccount`       | The account is not in the database.                                  | Use an account from `list_accounts`.           |
| `UnknownSubject`       | The subject number is outside the account's range.                   | Use a number from `find_subjects`.             |
| `UnknownTool`          | There is no tool with that name.                                     | Check `GET /api/catalogue`.                    |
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

## Errors from the SDK

The SDK does not throw when a save or a read fails. A failed operation is an Effect failure, and the failure is a value with a `_tag` that names the error. That is what the examples in this guide have been using `Effect.flip` for: it turns the failure into an ordinary value so we can print it. Do it once more, slowly. Save with a command ID, then run the same save again and flip the result. We shorten the save ID in the message so the output is the same on every run:

<<< @/snippets/guide/errors.ts#flip

```text
CommandAlreadyCommittedError
Command note-0001 already committed as _tx/...
```

Printing an error is fine for a guide. In real code you want to handle one kind of failure and let the rest through, and that is what the `_tag` is for. `Effect.catchTag` handles exactly one. Here a duplicate save is not a problem at all, because we can look up the original and carry on with its position:

<<< @/snippets/guide/errors.ts#catch

```text
1
```

We got position 1, the original save, and the program never saw a failure. TypeScript has the list of tags that `transact` can fail with, so it checks that the tag you name is a real one and that the handler receives the right error type, with `transactionId` on it.

A failure you do not handle stays a failure. `Effect.exit` shows the outcome without throwing:

<<< @/snippets/guide/errors.ts#uncaught

```text
Failure
```

These are the tags you will meet. For each one the table says what raised it and what to do, and the first four all mean the same reassuring thing: nothing was written.

| `_tag`                         | Raised by             | Why it happens                                                                          | What to do                                                 |
| ------------------------------ | --------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `InvalidTripleError`           | A save                | A value is outside what the store accepts, as in [Value types](/value-types).           | Fix the value.                                             |
| `TransactionConflictError`     | A save                | A precondition no longer matched, as in [Saves and receipts](/saves-and-receipts).      | Read again and prepare a new save.                         |
| `CommandAlreadyCommittedError` | A save                | The command ID already committed.                                                       | Treat the save as done. `transactionByCommand` returns it. |
| `ConstraintViolationError`     | A save with `enforce` | The save breaks a rule of its entity type, as in [Entity types and releases](/publish). | Fix the record. `violations` lists each rule.              |
| `WriteError`                   | A save                | The store could not write. Its `cause` holds the gateway's error.                       | Inspect `cause`.                                           |
| `ReadError`                    | A read                | The store could not read.                                                               | Retry the read.                                            |
| `DatalogValidationError`       | A query               | The query is malformed.                                                                 | Fix the query. The message says where.                     |
| `PaginationCursorError`        | A paged query         | The cursor does not belong to this query.                                               | Start the query again.                                     |

One of these needs care. `TransactionOutcomeUnknown` is a `WriteError` for a save whose outcome is not known. It carries the `commandId`. Look the command up with `transactionByCommand` before you save again.

## Gateway errors on the Datomic store

On the Datomic store, a `WriteError` or `ReadError` can carry a `DatomicHttpError` as its `cause`, with the gateway's `status` and `code`. Three of them are worth recognizing:

| Status and code                 | Why it happens                                                    | What to do                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 409 `ProtectedAttributePending` | A protection declaration for one of the save's fields is pending. | Wait `retryAfterMs` if present, then send the same save with the same command ID. The SDK does not resubmit it. |
| 409 `ProtectedValueLookup`      | A question named a protected attribute.                           | Ask by another attribute.                                                                                       |
| 503 `ReadBusy`                  | The read gateway's queue is full.                                 | Nothing. The client waits and retries reads within its timeout.                                                 |

For the first one, `isProtectedAttributePending` from `@triplex-build/triplex-datomic` does the check, and [Protected fields and removal on request](/removal) has a runnable example.

Those are all the refusals. One page of the guide is left, and it covers the tools we have been calling since the first page: [Console and MCP tools](/console).
