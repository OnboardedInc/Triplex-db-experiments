---
description: Discover the playground's JSON operations, read a subject and recover a save receipt.
---

# Call the local JSON API

Use the address labeled **Triplex playground**. The application programming interface (API)
accepts JSON requests over HTTP on the local machine. Its OpenAPI document lists its actions and
their inputs. An action is one operation, such as `current` to read a subject's current facts.

```text
Local client → playground API → Datomic gateway → Datomic → PostgreSQL
```

The [gateway](/console) sends the database request to Datomic.

## List the actions and choose a subject

1. Set `PLAYGROUND_API` in your shell to the printed playground address without a trailing slash.
2. Fetch the OpenAPI document. It reports `openapi: 3.1.0` and 13 actions under `paths`.

   ```sh
   curl --silent --show-error "$PLAYGROUND_API/openapi.json"
   ```

3. List accounts with a `POST` request. Set `Content-Type: application/json` so the API reads the
   request body as JSON.

   ```sh
   curl --silent --show-error -H 'Content-Type: application/json' -d '{}' "$PLAYGROUND_API/api/accounts"
   ```

4. Find `deep-1` in `records`. Send its `id` as `accountId` to `POST /api/people` and take a
   subject's `id` from that reply.

## Read the current and earlier note and its history

1. Send the following JSON to `POST /api/current`. The fixture keeps the historical field name
   `personId` for the subject ID.

   ```json
   { "accountId": "deep-1", "personId": "acct/deep-1/pl:00000001" }
   ```

2. Find `:person/note` in `records` and keep the reply's `position`. A recorded position marks
   a point in the commit sequence. On the fresh small fixture the read returned `Log-11a2vw8`
   at position `89`.
3. Send the same IDs to `POST /api/earlier`. The fixture's earlier read returned `Log-0sbyl5n`
   at position `46`. The `diff` lists values that differ from the current read.
4. Send the same IDs to `POST /api/history`. The fixture returned six saves for this subject,
   the newest at position `85`. [Read an exact commit](/pinned-reads) · [Page through history](/tools)

```text
Earlier read at position 46 → Log-0sbyl5n
Current read at position 89 → Log-11a2vw8
```

## Save a note and check the receipt

1. Send `POST /api/save` with the same IDs and the position returned by `current` as
   `expectedPosition`. Use a new `commandId` for each intended save, such as `gate-save`.
2. Set `changes` to `{":person/note":"Synthetic-gate-edit",":person/status":"Review"}`. The
   lab run returned both values in `records` and the save's receipt at position `90`.
3. Send the same JSON again to recover the receipt. To see both replies together, use
   `POST /api/duplicate` with a fresh `commandId` and the latest `expectedPosition`. The lab run
   returned `duplicate: false` and `duplicate: true` with the same receipt at position `91`.

| Field      | What it tells you                                                                                                                                                                                                                                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ok`       | Whether the action succeeded.                                                                                                                                                                                                                                     |
| `records`  | Results of the action. A fact row has `entityId`, `attribute`, `value`, `validFrom`, `validTo`, `assertionId` and `recordedPosition`.                                                                                                                             |
| `position` | The recorded position of the answer, or `null`.                                                                                                                                                                                                                   |
| `receipt`  | Confirmation that a transaction, a single unit of changes, committed. A save receipt has `txId`, `position`, `recordedAt` in milliseconds since 1970-01-01 UTC, and your `commandId`. Other operations can return `null`.                                         |
| `timings`  | `totalMs` and any collected client, gateway, transactor, storage and peer-wait times. A transactor commits writes. Peer-wait time is time a gateway waits to see a commit. `traceId` identifies a recorded trace when available. Missing measurements are `null`. |
| `error`    | A machine-readable `code` and a text `message` on failure.                                                                                                                                                                                                        |

## Retry a save using its error code

| Reply                                               | What to do                                                                                                                              |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP 503 `Starting`                                 | Wait for `GET /health` to return `{"ready":true}`, then retry.                                                                          |
| HTTP 409 `StaleSave` or `FuturePosition`            | Read `current` again, review the change and submit it with the new position and a fresh `commandId`.                                    |
| HTTP 409 `CommandReused`                            | Recover the earlier save with its original request. Give a different change its own ID.                                                 |
| HTTP 409 `PublishBusy` or `LoadBusy`                | Wait for the active work to finish. The service refused the new operation.                                                              |
| HTTP 400, 403, 404, 413 or 415                      | Fix the reported input, request address, target, body size or content type. The JSON body limit is 96,000 bytes.                        |
| Connection loss, timeout or HTTP 500 after a `save` | Resend the exact original save, including `commandId`, `expectedPosition` and `changes`, while the same playground instance is running. |
| Uncertain outcome for another write                 | Inspect its result before trying the write again. [Tool-specific behavior](/tools)                                                      |

Start with a fresh read after restarting the playground because stopping removes its database.
