---
description: Reference for the playground's JSON API, with discovery, the reply fields and the retry rules.
---

# Local API reference

This page is the reference for the playground's JSON API. The Getting started guide, which begins with the [Introduction](/getting-started), explains the same actions one page at a time, and the [Local API cheatsheet](/local-api-cheatsheet) lists every action with a request body.

Use the address labeled **Triplex playground**. The application programming interface (API) accepts JSON requests over HTTP on the local machine. An action is one operation, such as `current` to read a subject's current facts.

<svg role="img" viewBox="0 0 780 64" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>A request passes from the local client through the playground API and the Datomic gateway to Datomic and PostgreSQL</title>
<rect x="10" y="12" width="128" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="74.0" y="36.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Local client</text>
<rect x="168" y="12" width="128" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="232.0" y="36.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Playground API</text>
<path d="M138 32 L168 32" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="168,32 159.0,27.5 159.0,36.5" style="fill:var(--vp-c-text-2)"/>
<rect x="326" y="12" width="128" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="390.0" y="36.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Datomic gateway</text>
<path d="M296 32 L326 32" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="326,32 317.0,27.5 317.0,36.5" style="fill:var(--vp-c-text-2)"/>
<rect x="484" y="12" width="128" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="548.0" y="36.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Datomic</text>
<path d="M454 32 L484 32" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="484,32 475.0,27.5 475.0,36.5" style="fill:var(--vp-c-text-2)"/>
<rect x="642" y="12" width="128" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="706.0" y="36.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">PostgreSQL</text>
<path d="M612 32 L642 32" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="642,32 633.0,27.5 633.0,36.5" style="fill:var(--vp-c-text-2)"/>
</svg>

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

| Field      | Meaning                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ok`       | Whether the action succeeded.                                                                                                                                                                                                                                                                                                                                                               |
| `records`  | Results of the action. A fact row has `entityId`, `attribute`, `value`, `validFrom`, `validTo`, `assertionId` and `recordedPosition`.                                                                                                                                                                                                                                                       |
| `position` | The recorded position of the answer, or `null`.                                                                                                                                                                                                                                                                                                                                             |
| `receipt`  | Confirmation that a transaction, a single unit of changes, committed. A save receipt has `txId`, `position`, `recordedAt` in milliseconds since 1970-01-01 UTC, and your `commandId`. A policy run and a removal return receipts of their own shapes, and actions without a receipt return `null`.                                                                                          |
| `timings`  | `totalMs`, plus the client and gateway times that were collected, and `transactorMs` from the transactor's own timing when a commit ran. The gateway time can add up several gateway calls. `peerWaitMs` is the time the client spent in transaction calls, and `storageMs` is always `null` in 0.1. `traceId` identifies a recorded trace when available. Missing measurements are `null`. |
| `error`    | A machine-readable `code` and a text `message` on failure.                                                                                                                                                                                                                                                                                                                                  |

## Values the small data set returns

On the fresh small data set, `current` for `acct/deep-1/pl:00000001` returns the note `Log-11a2vw8` at position `89`. `earlier` with no position returns `Log-0sbyl5n` at position `46`. `history` returns six saves, the newest at position `85`.

| Read      | Position | Note returned |
| --------- | -------- | ------------- |
| `earlier` | `46`     | `Log-0sbyl5n` |
| `current` | `89`     | `Log-11a2vw8` |

## Save and receipt recovery

1. Send `POST /api/save` with the subject, the position returned by `current` as `expectedPosition`, and a new `commandId` for each intended save.
2. Set `changes` to new values for one or more of `:subject/note`, `:subject/status` and `:subject/role`, for example `{":subject/note":"Synthetic-gate-edit",":subject/status":"Review"}`. `:subject/status` takes `Active` or `Review`. Any other field or value is refused by the request schema before anything is written. The reply's `records` hold all of the root record's facts read back at the saved position; on a fresh playground this save returned a receipt at position 90, and the output below selects the two changed fields.
3. Send the same JSON again to recover the receipt. To see both replies together, use `POST /api/duplicate` with a fresh `commandId` and the latest `expectedPosition`. The two attempts return the same receipt at position 91.

These fields are from the first save, the repeated save, and the two attempts returned by `duplicate`, in that order. Transaction IDs and record times change on a fresh run.

```text
{"receipt":{"txId":"_tx/01M8Z7EC6EPSF2QDZF6CS6TFMK","position":90,"recordedAt":1796344328398,"commandId":"gate-save"},"duplicate":false,"values":[{"attribute":":subject/note","value":"Synthetic-gate-edit"},{"attribute":":subject/status","value":"Review"}]}
{"receipt":{"txId":"_tx/01M8Z7EC6EPSF2QDZF6CS6TFMK","position":90,"recordedAt":1796344328398,"commandId":"gate-save"},"duplicate":true}
{"receipt":{"txId":"_tx/01M8Z7EF5HSWE5ZTBJF6KMNJTR","position":91,"recordedAt":1796344331441,"commandId":"gate-retry"},"duplicate":false}
{"receipt":{"txId":"_tx/01M8Z7EF5HSWE5ZTBJF6KMNJTR","position":91,"recordedAt":1796344331441,"commandId":"gate-retry"},"duplicate":true}
```

Each field of the request and the receipt is explained in [Saves and receipts](/saves-and-receipts).

## Retry rules by error code

| Reply                                               | What to do                                                                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| HTTP 503 `Starting`                                 | Wait for `GET /health` to return `{"ready":true}`, then retry.                                                                             |
| HTTP 409 `StaleSave` or `FuturePosition`            | Read `current` again, review the change and submit it with the new position. The refused request stored nothing, its `commandId` included. |
| HTTP 409 `CommandReused`                            | Recover the earlier save with its original request. Give a different change its own ID.                                                    |
| HTTP 409 `PublishBusy` or `LoadBusy`                | Wait for the active work to finish. The service refused the new operation.                                                                 |
| HTTP 400, 403, 404, 413 or 415                      | Fix the reported input, request address, target, body size or content type. The JSON body limit is 96,000 bytes.                           |
| Connection loss, timeout or HTTP 500 after a `save` | Resend the exact original save, including `commandId`, `expectedPosition` and `changes`, while the same playground instance is running.    |
| Uncertain outcome for another write                 | Inspect its result before you send the write again. The behavior of each tool is listed in the [Tool catalogue](/tools).                   |

[Error codes](/error-codes) explains the action refusals and how to recover from each. The HTTP layer itself can also answer `OriginDenied`, `StopDenied`, `RequestTooLarge`, `InvalidJson`, `RouteNotFound` and `UnsupportedContentType`, which the 400 to 415 row above covers. After you restart the playground, begin with a new read, because the stop command removes the database.
