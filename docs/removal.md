---
description: How to declare a protected field, how to remove a value on request, and what reads return after a removal.
---

# Protected fields and removal on request

This page explains protected fields, shows how to remove a value, and shows what a read returns after the removal. It follows [Corrections and retirements](/corrections-and-retirements), in which a withdrawn value stayed in history. A removed value does not stay in history.

## Protected fields

A **protected field** is an attribute whose values the store can remove on request. Declare the field as protected before the first value is saved to it. The declaration lists the attributes that the removal policy applies to.

Three rules apply to a protected field.

- **A protected field stores text only.** The protected write path accepts `string` values.
- **The declaration comes before the first value.** A field that has ever had a value, including a withdrawn value, cannot be declared protected later.
- **A protected value cannot be used for lookup.** The store never finds a subject by a protected value. Read a protected value by subject ID or by assertion ID.

The store keeps attribute names and subject IDs permanently. Use an attribute name such as `:person/protected-code`, and do not put personal data in an attribute name or a subject ID.

## Protection declarations and the attribute catalogue

A host declares protected attributes on its database with `DatomicClient.declareProtection(db, attributes)`. A second declaration of the same attributes returns the same state, so a host can repeat the call.

The store records the first use of each field in an **attribute catalogue**, which is a record of the fields that have had values. A save that uses a tracked field for the first time records the first use in the same commit, and that save commits alone. The store uses the catalogue to check that a field has never had a clear value.

| Refusal                              | Cause                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------ |
| `ProtectionCatalogueNotReady`        | The database was created without the catalogue, so it cannot take a new declaration. |
| HTTP 409 `ProtectedAttributePending` | A save arrived while a declaration for one of its fields was still pending.          |

## Saves refused while a declaration is pending

HTTP 409 `ProtectedAttributePending` is a definite refusal, and the store wrote nothing. The error contains `retryAfterMs` when the gateway suggests a delay.

The SDK returns this refusal to your application and does not resubmit the save. To detect this refusal, call `isProtectedAttributePending` with the gateway error or with the `cause` of a `Triples.transact` write error.

```ts check
import { isProtectedAttributePending } from "@triplex-build/triplex-datomic";

export function pendingDelay(cause: unknown): number | undefined {
  if (isProtectedAttributePending(cause)) return cause.retryAfterMs;
  return undefined;
}
```

If your application retries, wait for the suggested delay and send the same save with the same [command ID](/saves-and-receipts).

## Removal requests

Call `DatomicClient.erase` with the database, a command ID and a list of selectors. A **selector** specifies which stored values to remove.

| To remove                        | Selector                       |
| -------------------------------- | ------------------------------ |
| One assertion                    | `{ id }`, the assertion ID     |
| One subject's protected values   | `{ entityId }`, the subject ID |
| A protected field on one subject | `{ entityId, attribute }`      |

The removal receipt contains `txId`, `position`, `erasedAt` and `identities`, which is the list of removed assertions. The client resends a removal whose outcome is unknown with the same command ID, and the gateway answers a resend with the original receipt.

## Reads after a removal

A read at a position before the removal returns a marker in place of the value. The marker contains the value's type, the time of the removal and the ID of the removal.

```json
{
  "type": "erased",
  "valueType": "string",
  "erasedAt": 1796264950000,
  "erasureTxId": "_tx/..."
}
```

The values in the block above are placeholders that show the shape. The assertion's ID, attribute and valid interval can still appear in [history](/history), but the value cannot. A route that cannot return protected data refuses the read.

A removal is the only case in which the answer at an existing [position](/pinned-reads) changes.

## Removal example in the playground

The playground stores one invented protected value in a separate database for this example. The reply from the `accounts` action identifies it in `removalExample`.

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

The following block shows the shape of the reply. In the release check, the value had been saved at position 1 and the removal was recorded at position 2 of the separate database.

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

The `records` field is the result of a read at `originalPosition`, which is a position before the removal. That read now returns the marker. The playground checks the marker against the receipt before it replies.

| Reply                         | Cause                                                               |
| ----------------------------- | ------------------------------------------------------------------- |
| HTTP 400 `NotRemovalExample`  | The request named a subject other than the one in `removalExample`. |
| HTTP 503 `ErasureUnavailable` | The playground's key store is not available.                        |

In the Console, the `remove_on_request` tool runs the same example.

## Limits in 0.1

- **The playground's account database declares no protected fields.** In that database, `:person/protected-code` is an ordinary text field with an invented value, and a question can filter on it. Only the separate example database has a protected field.
- **Existing clear values are not migrated.** A **clear value** is a value that was saved without protection. To protect a field that already has clear values, declare a new field, save the values to the new field by subject ID, and stop writing to the old field. The removal of the old field's clear history is planned for 0.2, as listed in the [Roadmap](/roadmap).
- **Removal at scale is not measured.** Removal with live saves, reads, the feed and Publish at one billion records was not measured in 0.1, as recorded in [Measured results and known limits](/current-state).

## Next page

The next page is [Error codes](/error-codes). It lists every refusal that appears in this guide.
