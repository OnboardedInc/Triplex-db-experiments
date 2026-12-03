---
description: What a protected field is, how a host declares one, how to remove a value on request, and what reads return afterwards.
---

# Protected fields and removal on request

By the end of this page you will know how to store a value that someone may later ask you to remove, how the removal works, and what every earlier read returns afterwards. Up to here the whole point of the store has been that nothing is ever lost. That is exactly wrong for personal data that a subject has the right to have deleted, so there is a second, deliberate mechanism for it. This page has fewer runnable examples than the others, because most of it needs the Datomic store and the playground only ships one prepared example. We say which parts you can run.

## Protected fields

A **protected field** is an attribute whose values the store can remove on request. Think about what [Corrections and retirements](/corrections-and-retirements) showed: withdrawing a value leaves it in history, and a pinned read brings it straight back. For a national ID number, that is not removal. A protected field is stored in a way that lets the value itself be taken out of every one of those places.

You decide this per attribute, up front. A host declares the attribute as protected before the first value is saved to it, and three rules follow:

- **A protected field holds text only.** The protected write path accepts `string` values.
- **The declaration comes first.** A field that has ever had a value, even one that was later withdrawn, cannot be declared protected afterwards. If it could, the earlier copies would already be stored unprotected.
- **You cannot look a subject up by a protected value.** The store never finds, filters, groups or lists subjects by a protected value. You read a protected value by subject ID or by assertion ID.

One more thing follows from all this. Attribute names and subject IDs are kept permanently, removal or not. Use a name like `:person/protected-code`, and never put the personal data itself in a name or an ID.

## How the playground is set up

It is worth being exact about what the playground gives you, because the names are misleading. Its account database has an attribute called `:person/protected-code`, and you would assume it is protected. Ask the Console about that attribute:

```console
$ tool describe_kind '{"account":"deep-1","prefix":"pl:","shape":"pl:{8 digits}","sample":2}' \
    | jq -c '{protectedAttributesDeclared, field: (.attributes[] | select(.attribute == ":person/protected-code") | {attribute, protected, filterable})}'
{"protectedAttributesDeclared":false,"field":{"attribute":":person/protected-code","protected":false,"filterable":true}}
```

Not protected, and filterable. The account database declares no protected fields at all, so in the playground this attribute is ordinary text with an invented value. You can prove it by doing the one thing a protected field forbids, finding a subject by the value:

```console
$ ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1}"; }
$ ask '"where":[{"attribute":":person/protected-code","op":"eq","value":"SYNTHETIC-PRIVATE-0uexr60"}]' \
    | jq -c '{ids: [.rows[].id], route: .route.code}'
{"ids":["acct/deep-1/pl:00000001"],"route":"sweep"}
```

It found subject 1. On a database where the attribute is declared protected, the same question is refused with `ProtectedValueLookup` before any subject is read. Keep that in mind so the playground does not teach you the wrong thing.

The real protected value in the playground is in a separate small database, kept for one removal example. The `accounts` action tells you where:

```console
$ api accounts '{}' | jq -c '.removalExample'
{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","attribute":":playground/removal-example"}
```

## Declaring protection

On your own database, the host declares protected attributes with `DatomicClient.declareProtection(db, attributes)`. Declaring the same attributes again returns the same state, so the call is safe to repeat at startup.

To enforce "the declaration comes first", the store has to be able to tell that a field has never had a value. It keeps an **attribute catalogue** for that, a record of which fields have been used. The first save that uses a tracked field records that first use in the same commit, and that save commits on its own. There are two refusals around declarations, and this table says when you meet each:

| Refusal                              | When you meet it                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------ |
| `ProtectionCatalogueNotReady`        | The database was created without the catalogue, so it cannot take a new declaration. |
| HTTP 409 `ProtectedAttributePending` | A save arrived while a declaration for one of its fields was still pending.          |

## A save refused while a declaration is pending

The second refusal is the one your application code has to handle. It is a definite refusal: nothing was written. The error carries `retryAfterMs` when the gateway suggests how long to wait.

Here is the limit to know: the SDK returns this refusal to you and does not resubmit the save. Whether to retry is your call. `isProtectedAttributePending` tells you whether an error is this one. This small program builds the error the gateway would send, plus two others, and checks each:

```ts check
import { DatomicHttpError, isProtectedAttributePending } from "@triplex-build/triplex-datomic";

const pending = new DatomicHttpError(
  409,
  "ProtectedAttributePending",
  "A protection declaration is pending",
  undefined,
  undefined,
  250,
);
const conflict = new DatomicHttpError(409, "CasConflict", "The subject changed");
const delay = (cause: unknown) =>
  isProtectedAttributePending(cause) ? cause.retryAfterMs : undefined;

console.log(isProtectedAttributePending(pending), delay(pending));
console.log(isProtectedAttributePending(conflict), delay(conflict));
console.log(isProtectedAttributePending(new Error("timeout")));
```

```text
true 250
false undefined
false
```

Only the first is a pending declaration, and it carries a delay of 250 ms. A different 409 and an ordinary error are both `false`, so you will not retry something you should not. In a real save the error arrives as the gateway error itself, or as the `cause` of a `Triples.transact` write error, and you can pass either one to the function. If you do retry, wait for the delay and send the same save with the same [command ID](/saves-and-receipts), so a retry can never save twice.

## A removal request

To remove values, call `DatomicClient.erase` with the database, a command ID and a list of selectors. A **selector** says which stored values to remove, and there are three ways to point at them:

| To remove                        | Selector                       |
| -------------------------------- | ------------------------------ |
| One assertion                    | `{ id }`, the assertion ID     |
| One subject's protected values   | `{ entityId }`, the subject ID |
| A protected field on one subject | `{ entityId, attribute }`      |

The second one is what a "delete my data" request usually needs: one selector, one subject, every protected value it has.

A removal gets a receipt too, with `txId`, `position`, `erasedAt` and `identities`, the list of assertions it removed. The command ID does the same job as for a save. If the outcome is unknown, the client resends with the same command ID and the gateway answers with the original receipt.

## Reads after a removal

This is the part that usually surprises people. A removal does not leave a gap, and it does not make old reads fail. A read at a position before the removal returns a marker in place of the value:

```json
{
  "type": "erased",
  "valueType": "string",
  "erasedAt": 1796264950000,
  "erasureTxId": "_tx/..."
}
```

Those values are placeholders to show the shape. The marker keeps the value's type, and it says when the value was removed and by which removal. So you can still show that a field existed, that it held text, which dates it applied to, and when and by which removal it was taken out. What you cannot get, from any position, is the text. The assertion's ID, attribute and valid interval can still appear in [history](/history). A route that cannot serve protected data refuses the read instead of returning something misleading.

This is also the one exception we flagged in [Positions and pinned reads](/pinned-reads): a removal is the only thing that changes the answer at a position that already exists.

## The removal example in the playground

You can run one removal. Send the two IDs from `removalExample` to the `erase` action:

```sh
api erase '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001"}'
```

We have not run it for you, because it changes the playground. The reply has this shape. In the release check, the value had been saved at position 1 of the separate database and the removal was recorded at position 2:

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

`records` is the proof. It is a read at `originalPosition`, the position from before the removal, and it now returns the marker. The playground checks that marker against the receipt before it replies. Two refusals are possible:

| Reply                         | Why it happens                                                      |
| ----------------------------- | ------------------------------------------------------------------- |
| HTTP 400 `NotRemovalExample`  | The request named a subject other than the one in `removalExample`. |
| HTTP 503 `ErasureUnavailable` | The playground's key store is not available.                        |

In the Console, the `remove_on_request` tool runs the same example.

## Limits in 0.1

Three limits are worth knowing before you plan around this:

- **Existing clear values are not migrated.** A **clear value** is one saved without protection. To protect a field that already has clear values, declare a new field, save the values to it by subject ID, and stop writing the old one. Removing the old field's clear history is 0.2 work, listed in the [Roadmap](/roadmap).
- **Removal at scale is not measured.** Removal alongside live saves, reads, the feed and Publish at one billion records was not measured in 0.1, as recorded in [Measured results and known limits](/current-state).
- **The playground's account database declares no protected fields**, as we saw above. Only the separate example database has one.

We have now met quite a few refusals. The next page collects all of them, with what to do about each: [Error codes](/error-codes).
