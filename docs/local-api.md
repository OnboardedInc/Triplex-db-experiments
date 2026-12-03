---
description: Reference for the playground's JSON API, with discovery, the reply fields and the retry rules.
---

# Local API reference

This page is the reference for the playground's JSON API. The Getting started guide, which begins with the [Introduction](/getting-started), explains the same actions one page at a time, and the [Local API cheatsheet](/local-api-cheatsheet) lists every action with a request body.

Use the address labeled **Triplex playground**. The application programming interface (API) accepts JSON requests over HTTP on the local machine. An action is one operation, such as `current` to read a subject's current facts.

```text
Local client → playground API → Datomic gateway → Datomic → PostgreSQL
```

The [gateway](/architecture) sends the database request to Datomic.

## Action discovery

1. Set `PLAYGROUND_API` in your shell to the printed playground address without a trailing slash.
2. Fetch the OpenAPI document. It reports `openapi: 3.1.0` and 13 actions under `paths`.

   ```sh
   curl --silent --show-error "$PLAYGROUND_API/openapi.json"
   ```

3. Call any action with a `POST` request. Set `Content-Type: application/json` so the API reads the request body as JSON.

   ```sh
   curl --silent --show-error -H 'Content-Type: application/json' -d '{}' "$PLAYGROUND_API/api/accounts"
   ```

| Address         | Method | Returns                                                                                                 |
| --------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| `/health`       | `GET`  | `{"ready":true}` with HTTP 200, or `{"ready":false}` with 503                                           |
| `/openapi.json` | `GET`  | The actions and their input schemas                                                                     |
| `/api/<action>` | `POST` | The action's reply                                                                                      |
| `/mcp`          | `POST` | The same actions for a Model Context Protocol client, as described in [MCP client connections](/agents) |

## Reply fields

| Field      | Meaning                                                                                                                                                                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ok`       | Whether the action succeeded.                                                                                                                                                                                                                                     |
| `records`  | Results of the action. A fact row has `entityId`, `attribute`, `value`, `validFrom`, `validTo`, `assertionId` and `recordedPosition`.                                                                                                                             |
| `position` | The recorded position of the answer, or `null`.                                                                                                                                                                                                                   |
| `receipt`  | Confirmation that a transaction, a single unit of changes, committed. A save receipt has `txId`, `position`, `recordedAt` in milliseconds since 1970-01-01 UTC, and your `commandId`. Other operations can return `null`.                                         |
| `timings`  | `totalMs` and any collected client, gateway, transactor, storage and peer-wait times. A transactor commits writes. Peer-wait time is time a gateway waits to see a commit. `traceId` identifies a recorded trace when available. Missing measurements are `null`. |
| `error`    | A machine-readable `code` and a text `message` on failure.                                                                                                                                                                                                        |

## Values the small data set returns

On the fresh small data set, `current` for `acct/deep-1/pl:00000001` returns the note `Log-11a2vw8` at position `89`. `earlier` with no position returns `Log-0sbyl5n` at position `46`. `history` returns six saves, the newest at position `85`.

```text
Earlier read at position 46 → Log-0sbyl5n
Current read at position 89 → Log-11a2vw8
```

## Save and receipt recovery

1. Send `POST /api/save` with the subject, the position returned by `current` as `expectedPosition`, and a new `commandId` for each intended save.
2. Set `changes`, for example `{":person/note":"Synthetic-gate-edit",":person/status":"Review"}`. The release check returned both values in `records` and the save's receipt at position `90`.
3. Send the same JSON again to recover the receipt. To see both replies together, use `POST /api/duplicate` with a fresh `commandId` and the latest `expectedPosition`. The release check returned `duplicate: false` and `duplicate: true` with the same receipt at position `91`.

Each field of the request and the receipt is explained in [Saves and receipts](/saves-and-receipts).

## Retry rules by error code

| Reply                                               | What to do                                                                                                                              |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP 503 `Starting`                                 | Wait for `GET /health` to return `{"ready":true}`, then retry.                                                                          |
| HTTP 409 `StaleSave` or `FuturePosition`            | Read `current` again, review the change and submit it with the new position and a fresh `commandId`.                                    |
| HTTP 409 `CommandReused`                            | Recover the earlier save with its original request. Give a different change its own ID.                                                 |
| HTTP 409 `PublishBusy` or `LoadBusy`                | Wait for the active work to finish. The service refused the new operation.                                                              |
| HTTP 400, 403, 404, 413 or 415                      | Fix the reported input, request address, target, body size or content type. The JSON body limit is 96,000 bytes.                        |
| Connection loss, timeout or HTTP 500 after a `save` | Resend the exact original save, including `commandId`, `expectedPosition` and `changes`, while the same playground instance is running. |
| Uncertain outcome for another write                 | Inspect its result before you send the write again. The behavior of each tool is listed in the [Tool catalogue](/tools).                |

Every code is listed in [Error codes](/error-codes). After you restart the playground, begin with a new read, because the stop command removes the database.
