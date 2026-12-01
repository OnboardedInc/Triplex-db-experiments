---
description: Discover the playground's JSON operations, read a subject and recover a save receipt.
---

# Call the local JSON API

Use the address labeled **Triplex playground**. The API accepts JSON over HTTP on the local
machine. Its OpenAPI document lists each action and the fields it accepts. An action is one
operation, such as `current` for reading a subject's current facts.

```text
Local client → playground API → Datomic gateway → Datomic → PostgreSQL
```

## Discover actions and choose a subject

Set `PLAYGROUND_API` in your shell to the printed playground address, without a trailing slash.
Fetch the OpenAPI document.

```sh
curl --silent --show-error "$PLAYGROUND_API/openapi.json"
```

The document reports `openapi: 3.1.0` and lists the action paths under `paths`. Send a
`POST` with `Content-Type: application/json` to the action's path. Start by listing accounts.

```sh
curl --silent --show-error -H 'Content-Type: application/json' -d '{}' "$PLAYGROUND_API/api/accounts"
```

1. Find account `deep-1` in `records`. Use its `id` as `accountId` in `people` and take the subject
   `id` from that reply.
2. In the shipped small fixture, the first subject's ID is `person:deep-1:0000001`. Send these
   fields to `POST /api/current`.

   ```json
   { "accountId": "deep-1", "personId": "person:deep-1:0000001" }
   ```

3. Find the note in the row with `attribute` set to `:person/note`. Keep the returned `position`
   to identify the commits the read saw.

## Read the response and save a change

| Field      | What it tells you                                                                                                                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ok`       | Whether the action succeeded.                                                                                                                                                |
| `records`  | Action results. A current read includes `entityId`, `attribute`, `value`, `validFrom`, `validTo`, `assertionId` and `recordedPosition` in each fact row.                     |
| `position` | The action's recorded position, or `null`. A recorded position identifies a point in the sequence of stored commits.                                                         |
| `receipt`  | The saved transaction, or `null` when the action returns no receipt. A `save` receipt includes `txId`, `position`, `recordedAt` in epoch milliseconds, and your `commandId`. |
| `timings`  | `totalMs` and any collected client, gateway, transactor and peer-wait times, plus `traceId` when available. Unavailable measurements are `null`.                             |
| `error`    | A machine-readable `code` and a readable `message` on failure.                                                                                                               |

Send `accountId`, `personId`, `expectedPosition`, `commandId` and `changes` to `POST /api/save`.
Set `expectedPosition` to the position you read. Use a new `commandId` such as `docs-note-1` and
set `changes` to `{":person/note":"Docs note"}`. Read `receipt.position` to find the save and
`records` to check the new note. [Read a subject at an exact commit](/pinned-reads)

## Retry using the error code

| Reply                                               | What to do                                                                                                                              |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP 503 `Starting`                                 | Wait for `GET /health` to return `{"ready":true}`, then retry.                                                                          |
| HTTP 409 `StaleSave` or `FuturePosition`            | Read `current` again, review the change and submit a newly prepared save with a fresh `commandId`.                                      |
| HTTP 409 `CommandReused`                            | Recover the earlier save with its original request. Give a different change its own ID.                                                 |
| HTTP 409 `PublishBusy` or `LoadBusy`                | Wait for the active work to finish. These replies refuse the new operation.                                                             |
| HTTP 400, 403, 404, 413 or 415                      | Fix the reported input, target, address, request size or content type before resending. The JSON body limit is 96,000 bytes.            |
| Connection loss, timeout or HTTP 500 after a `save` | Resend the exact original save, including `commandId`, `expectedPosition` and `changes`, while the same playground instance is running. |
| Uncertain outcome for another write                 | Inspect its result before attempting it again. The tools define their own retry behavior.                                               |

An exact save retry can recover the original receipt. Compare `receipt.txId` and `receipt.position`
if you have both replies. Start with a fresh read after restarting the playground because stop
removes its database.

Discovery, request validation and the response envelope were exercised with a test handler. Live
results and save recovery are to confirm at the release candidate. [Local actions and Console tools](/tools)
