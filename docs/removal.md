---
description: Declare a protected field, save to it, remove a value on request, and see what reads return afterwards.
---

# Protected fields and removal on request

This page explains protected fields, removes a value and shows what a read returns afterwards. It builds on [Correcting and retiring](/correcting-and-retiring), where a withdrawn value stayed in history. A removed value does not.

## A protected field holds values the store can remove

A **protected field** is an attribute whose values the store can remove on request. Declare the field as protected before the first value is saved to it. The declaration lists the attributes the removal policy covers.

Three rules follow from the declaration.

- **Text only.** The protected write path accepts `string` values.
- **Declare first.** A field that has ever held a value, including a withdrawn one, cannot be declared protected later.
- **No lookup by value.** The store never finds a subject by a protected value. Read a protected value by subject ID or by assertion ID.

Attribute names and subject IDs are kept permanently. Use a name such as `:person/protected-code` and keep personal data out of names and IDs.

## The host declares protection

A host declares protected attributes on its database with `DatomicClient.declareProtection(db, attributes)`. Declaring the same attributes again returns the same state, so the call is safe to repeat.

The store tracks first use of each field in an **attribute catalogue**, a record of which fields have held values. A save that uses a tracked field for the first time records that in the same commit, and that save commits alone. The catalogue is how the store knows a field has never held a clear value.

| Refusal                              | Cause                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------ |
| `ProtectionCatalogueNotReady`        | The database was created without the catalogue, so it cannot take a new declaration. |
| HTTP 409 `ProtectedAttributePending` | A save arrived while a declaration for one of its fields was still pending.          |

## A save can be refused while a declaration is pending

HTTP 409 `ProtectedAttributePending` is a definite refusal. Nothing was written. The error carries `retryAfterMs` when the gateway suggests a delay.

The SDK returns this refusal to your application and does not resubmit the save. Check for it with `isProtectedAttributePending`, on the gateway error or on the `cause` of a `Triples.transact` write error.

```ts check
import { isProtectedAttributePending } from "@triplex-build/triplex-datomic";

export function pendingDelay(cause: unknown): number | undefined {
  if (isProtectedAttributePending(cause)) return cause.retryAfterMs;
  return undefined;
}
```

If your application retries, wait for the suggested delay and send the same save with the same [command ID](/saving-facts).

## Request a removal

Call `DatomicClient.erase` with the database, a command ID and a list of selectors. A **selector** says which stored values to remove.

| To remove                        | Selector                       |
| -------------------------------- | ------------------------------ |
| One assertion                    | `{ id }`, the assertion ID     |
| One subject's protected values   | `{ entityId }`, the subject ID |
| A protected field on one subject | `{ entityId, attribute }`      |

The removal receipt has `txId`, `position`, `erasedAt` and `identities`, the list of assertions removed. The client resends a removal whose outcome is unknown with the same command ID, and the gateway answers a resend with the original receipt.

## What reads return afterwards

A read at a position before the removal shows a marker where the value was. The marker keeps the value's type and says when and by which removal it was removed.

```json
{
  "type": "erased",
  "valueType": "string",
  "erasedAt": 1796264950000,
  "erasureTxId": "_tx/..."
}
```

The numbers above show the shape. The assertion's ID, attribute and valid interval can still appear in [history](/history). The value cannot. A route that cannot serve protected data refuses the read.

This is the one case where an answer at a [position](/pinned-reads) changes after the fact.

## Try a removal in the playground

The playground keeps one invented protected value in a separate database for this example. The `accounts` action names it.

```text
"removalExample": {
  "accountId": "deep-1",
  "personId": "acct/deep-1/pl:00000001",
  "attribute": ":playground/removal-example"
}
```

Send both IDs to the `erase` action.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001"}' \
  http://127.0.0.1:4186/api/erase
```

Shape of the reply. In the release check the value had been saved at position 1 and the removal was recorded at position 2 of the separate database.

```text
{
  "records": [
    { "entityId": "acct/deep-1/pl:00000001", "attribute": ":playground/removal-example",
      "value": { "type": "erased", "valueType": "string", "erasedAt": ..., "erasureTxId": "_tx/..." } }
  ],
  "receipt": { "txId": "_tx/...", "position": 2, "erasedAt": ..., "identities": [ ... ], ... },
  "position": 2,
  "originalPosition": 1,
  "ok": true
}
```

`records` is a read at `originalPosition`, the position from before the removal. It now returns the marker. The playground checks the marker against the receipt before it replies.

| Reply                         | Cause                                                               |
| ----------------------------- | ------------------------------------------------------------------- |
| HTTP 400 `NotRemovalExample`  | The request named a subject other than the one in `removalExample`. |
| HTTP 503 `ErasureUnavailable` | The playground's key store is not available.                        |

In the Console, the `remove_on_request` tool runs the same example.

## Limits in 0.1

- **The playground's account database declares no protected fields.** There, `:person/protected-code` is an ordinary text field with an invented value, and a question can filter on it. Only the separate example database is protected.
- **Existing clear values are not migrated.** A **clear value** is one saved without protection. To protect a field that already holds clear values, declare a new field, save the values to it by subject ID, and stop writing the old one. Retiring the old history is 0.2 work. See the [Roadmap](/roadmap).
- **Removal at scale is not measured.** Removal with live saves, reads, the feed and Publish at one billion records was not measured in 0.1. See [Scorecard and known limits](/current-state).

## Next

[Errors](/errors) lists every refusal in this guide in one place.
