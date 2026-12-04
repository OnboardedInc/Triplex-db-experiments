---
description: What a protected field is, how a host declares one, how to remove a value on request, and what reads return afterwards.
---

# Protected fields and removal on request

Every page so far has shown the store keeping what it is given. A correction adds a fact, a retirement ends one, a withdrawal hides one from the current view, and a read at an older position brings all of it back. That is what you want for an audit trail, and it is the wrong behaviour for a national ID number that the subject has asked you to delete.

In most databases that request forces a choice. Keep the row, and the number stays readable in the table, in its history and in every backup. Delete the row, and the number is gone, but so is any record that it was ever there, and the audit trail now has a hole in it. Triplex 0.1 gives you a third result for the fields you protect: a removal makes the value unreadable at every position, current and past, while the row that held it stays. A read returns a marker in place of the value, with the same assertion ID, attribute and valid interval as before, and every other fact about the subject reads exactly as it did.

By the end of this page you will be able to mark a field as protected, remove its values when someone asks, and predict what every read returns afterwards, including reads at positions from before the removal. You will also see why the store refuses to search by a protected value, and what that costs you.

Removal needs the Datomic store, and the playground holds a single protected value, kept for its one removal example. So most examples on this page run against the in-memory store from the earlier pages, a few are type-checked but not run, and each one says which. The last section shows a removal on a fresh playground.

## Withdrawals and removals

Start with what you already know. In a SQL table, `DELETE` or `UPDATE ... SET code = NULL` gets rid of a value, apart from whatever backups and logs still hold it. In Triplex, the closest operation is a withdrawal, which we met in [Corrections and retirements](/corrections-and-retirements). Save a code for our subject in the in-memory store, withdraw it, and then look for it three ways:

<<< @/snippets/guide/removal-withdraw.ts#withdraw

```text
current: []
as recorded then: [ 'AB-123-456' ]
history: [ 'AB-123-456' ]
```

The current read is empty, which is what a `DELETE` would give you. A read at the record time of the first save still returns `AB-123-456`, and so does the subject's history. That is correct for an ordinary field, because every earlier read has to stay repeatable. It also means that no sequence of saves, withdrawals and corrections can make a value unreadable. A removal on request is a separate operation, and it only works on fields you have protected.

## Protected fields

So for the few attributes that hold personal data, you tell the store up front that their values may have to be removed later. Such an attribute is a **protected field**. You choose the protected fields for each database, and you choose them before you save any values to them.

Triplex does not delete anything from the history to remove a value. A Triplex save only ever adds to the Datomic history, and a removal keeps the assertion and its history in place as well. Instead, the gateway seals each protected value as it saves it. It encrypts the value with a key made for that one value, stores the encrypted bytes in the database, and keeps the key in a separate key store, outside the database and outside its backups. A read decrypts the value with its key. A removal deletes the key.

<svg role="img" viewBox="0 0 760 250" style="max-width:100%;height:auto" font-family="inherit" font-size="13" xmlns="http://www.w3.org/2000/svg">
<title>Before a removal, a read combines the encrypted bytes in the database with the value's key and returns the text. After the removal the encrypted bytes are unchanged and the key is deleted, so the same read returns a marker.</title>
<defs><marker id="removal-arrow-1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--vp-c-text-2)"/></marker></defs>
<text x="10" y="18" font-weight="600" fill="var(--vp-c-text-1)">Before the removal</text>
<rect x="10" y="30" width="240" height="76" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="22" y="52" font-weight="600" fill="var(--vp-c-text-1)">Datomic database</text>
<text x="22" y="72" fill="var(--vp-c-text-2)">and every backup of it:</text>
<text x="22" y="92" fill="var(--vp-c-text-1)">the encrypted bytes</text>
<text x="262" y="74" font-size="18" fill="var(--vp-c-text-2)">+</text>
<rect x="280" y="30" width="230" height="76" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="292" y="52" font-weight="600" fill="var(--vp-c-text-1)">Key store</text>
<text x="292" y="72" fill="var(--vp-c-text-2)">outside the database:</text>
<text x="292" y="92" fill="var(--vp-c-text-1)">one key for this value</text>
<line x1="512" y1="68" x2="546" y2="68" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#removal-arrow-1)"/>
<rect x="550" y="30" width="200" height="76" rx="4" fill="none" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
<text x="562" y="52" fill="var(--vp-c-text-1)">A read at any position</text>
<text x="562" y="72" fill="var(--vp-c-text-1)">returns the text:</text>
<text x="562" y="92" fill="var(--vp-c-brand-1)">AB-123-456</text>
<text x="10" y="148" font-weight="600" fill="var(--vp-c-text-1)">After the removal</text>
<rect x="10" y="160" width="240" height="76" rx="4" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
<text x="22" y="182" font-weight="600" fill="var(--vp-c-text-1)">Datomic database</text>
<text x="22" y="202" fill="var(--vp-c-text-2)">and every backup of it:</text>
<text x="22" y="222" fill="var(--vp-c-text-1)">the same encrypted bytes</text>
<text x="262" y="204" font-size="18" fill="var(--vp-c-text-2)">+</text>
<rect x="280" y="160" width="230" height="76" rx="4" fill="none" stroke="var(--vp-c-text-2)" stroke-dasharray="5 4"/>
<text x="292" y="182" font-weight="600" fill="var(--vp-c-text-1)">Key store</text>
<text x="292" y="202" fill="var(--vp-c-text-2)">outside the database:</text>
<text x="292" y="222" fill="var(--vp-c-text-1)">the key is deleted</text>
<line x1="512" y1="198" x2="546" y2="198" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#removal-arrow-1)"/>
<rect x="550" y="160" width="200" height="76" rx="4" fill="none" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
<text x="562" y="182" fill="var(--vp-c-text-1)">A read at any position</text>
<text x="562" y="202" fill="var(--vp-c-text-1)">returns a marker in</text>
<text x="562" y="222" fill="var(--vp-c-text-1)">place of the value</text>
</svg>

Compare the two left boxes: the encrypted bytes stay in their row, unchanged, before and after. The removal is still a commit of its own. It adds a journal entry at a new position, records the removed assertions in the gateway's removal log outside the database, and from then on the gateway returns a marker; the key is deleted a few minutes later. Nothing rewrites the stored bytes. That is how a store whose history only grows can still make a value unreadable at every position, including in a backup you restore later, provided the restore follows the steps at the end of [Reads after a removal](#reads-after-a-removal).

Four rules follow from this design, and each one has a reason:

- **A protected field holds text only.** Sealing works on `string` values. A save of any other type to a protected field is refused with `ProtectedTypeUnsupported`.
- **The declaration comes first.** A value saved before its field was protected was stored as plain bytes, and there is no key to delete for it. So the store refuses to protect a field that has ever held a value, even one that was later withdrawn.
- **You cannot look a subject up by a protected value.** The store never filters, groups, counts or lists subjects by a protected value. You read a protected value by subject ID or by assertion ID. We look at why in [Protected values in questions](#protected-values-in-questions).
- **IDs and attribute names are never protected.** A removal keeps the subject ID, the attribute name, the assertion ID and the valid interval. Choose an attribute name such as `:subject/national-id`, and never put the personal data itself in a name or an ID, as [Accounts and IDs](/accounts) warned.

## Declaring protected fields

Your host declares the protected attributes with `DatomicClient.declareProtection`. The first declaration has to happen on a new database, before anything is saved into it. This block is type-checked but not run, because it needs a Datomic gateway. `db` is the database name your host got from `client.create`:

```ts check
import { DatomicClient } from "@triplex-build/triplex-datomic";

declare const client: DatomicClient;
declare const db: string;

await client.declareProtection(db, [":subject/national-id", ":subject/home-address"], true);
```

The third argument, `true`, asks for a sealed database, which is the design in the diagram above. Always pass it. Without it the database is unsealed: the values are stored as plain text, and a removal only hides them from reads, because there is no key to delete. Version 0.1 still accepts an unsealed declaration, so nothing stops you from leaving the argument out.

The mistake you are most likely to make is to declare protection on the database you already use. The first declaration is refused on any database that holds a save, even if no save ever touched the attributes you name, with HTTP 409 `ProtectedScopeNeedsMigration`. The gateway's message is:

> Declare protection before saving into the scope

A scope is the gateway's word for one database. The fix is a new database, created with the lean layout (`client.create(scope, "lean")`) and declared before its first save. The playground does exactly that for its removal example, which is why the example lives in a database of its own.

Declaring again is safe, so you can put the call in your host's startup. The same list returns the same state and writes nothing. What a different list does depends on the database's **removal rule**, which is either database-wide or per account:

| Removal rule  | A longer list                                                    | A shorter list                                         |
| ------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| Database-wide | Refused with `ProtectionPolicyMismatch`. The list never changes. | Refused the same way.                                  |
| Per account   | Adds the new attributes, if none of them has ever held a value.  | Accepted. The attributes it leaves out stay protected. |

The difference that matters is in the middle column. Under the database-wide rule, the list you declare first is the list for the life of the database. The per-account rule is the one that lets you protect a field you add later, such as a tax number your product starts collecting next year, as long as no value has been saved to it yet. Neither rule ever drops an attribute from the list.

Every database starts with the database-wide rule. The playground moves its example database to the per-account rule right after declaring, with the gateway's `POST /v2/db/{db}/removal-per-account` route, which the 0.1 profile allows. The SDK has no method for that route. Under either rule, whether a database is sealed never changes after its first declaration.

On a per-account database, the store can tell that an attribute has never held a value because it keeps an **attribute catalogue**, a record of the first time each attribute was used. Adding an attribute that already has a value is refused with HTTP 409 `ProtectedAttributeHoldsValues`, and the gateway's message tells you what to do instead:

> :subject/national-id already holds stored values, which a declaration cannot seal: protecting it would leave them stored in clear. Protect a new attribute instead and move the values to it (save each value under the new attribute, then retract it from this one). Nothing was declared

The two messages above are quoted from the gateway's source, because declaring needs a Datomic gateway we cannot write to here. Following the second one protects every value you save from then on, but the old attribute's history still holds the plain values. [Limits in 0.1](#limits-in-0-1) comes back to this.

Here are the refusals from a declaration that you are most likely to meet. Each one is HTTP 409 and writes nothing. Three others are rarer: a list with a malformed or repeated attribute is refused with HTTP 400 `InvalidProtectedAttributes`, a database with no stored policy at all answers 409 `ProtectionPolicyUnknown`, and when the gateway cannot check its removal log it answers 503 `ErasureFrontierUnavailable`, which you can send again later.

| Code                            | When you meet it                                                                                              | What to do                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ProtectedScopeNeedsMigration`  | The database already holds a save.                                                                            | Declare on a new database before its first save.                                                                   |
| `ProtectionPolicyMismatch`      | The list differs on a database-wide database, or the seal differs from the first one.                         | Send the original list and seal.                                                                                   |
| `ProtectedAttributeHoldsValues` | An attribute being added has held a value, live or withdrawn.                                                 | Protect a new attribute and move the values to it.                                                                 |
| `ProtectionCatalogueNotReady`   | The database was created without the attribute catalogue, or the catalogue changed while the declaration ran. | Declare on a new database, which the 0.1 profile creates with one. In the second case, send the declaration again. |

## A save refused while a declaration is pending

Adding an attribute to a per-account database takes a moment, because the gateway checks the catalogue before it commits the new list. A save that writes that attribute during the check is refused with HTTP 409 `ProtectedAttributePending` and is not written. If it were accepted, its value could land unsealed after the check had passed.

This is the one refusal around protection that your application code has to handle. The SDK returns it to you and does not resubmit the save, because only your code knows whether the save is still wanted. `isProtectedAttributePending` tells you whether an error is this one. The gateway sends the refusal with a `Retry-After: 1` header, and the SDK turns that into `retryAfterMs: 1000` on the error. This program builds the error in that shape, with the gateway's message, next to two other errors, and checks each:

```ts check
import { DatomicHttpError, isProtectedAttributePending } from "@triplex-build/triplex-datomic";

const pending = new DatomicHttpError(
  409,
  "ProtectedAttributePending",
  "This save writes :subject/tax-number, which a declaration is adding to the protection policy " +
    "(it is checking that no value of it is stored yet): retry the save shortly. Other saves and reads are served.",
  undefined,
  undefined,
  1000,
);
const conflict = new DatomicHttpError(409, "CasConflict", "The subject changed");
const delay = (cause: unknown) =>
  isProtectedAttributePending(cause) ? cause.retryAfterMs : undefined;

console.log(isProtectedAttributePending(pending), delay(pending));
console.log(isProtectedAttributePending(conflict), delay(conflict));
console.log(isProtectedAttributePending(new Error("timeout")));
```

```text
true 1000
false undefined
false
```

Only the first is a pending declaration, and it carries the gateway's suggested delay of one second in `retryAfterMs`. A different 409 and an ordinary error both give `false`, so a retry loop built on this check will not retry a refusal it should not. The function recognises the gateway error itself, a `DatomicHttpError`, and nothing that wraps it. A save through `Triples.transact` fails with a `WriteError` whose `cause` is that gateway error, so pass the `cause`, not the `WriteError`; passing the `WriteError` gives `false`. To retry, wait for the delay and send the same save with the same [command ID](/saves-and-receipts), so the retry can never save twice.

## Protected values in questions

[Questions across subjects](/questions) let you find subjects by the value of a field. A protected field is the exception, and the playground shows why, because its `:subject/protected-code` field is not actually protected. Ask the Console how it sees that attribute:

```console
$ tool describe_kind '{"account":"deep-1","prefix":"pl:","shape":"pl:{8 digits}","sample":2}' \
    | jq -c '{protectedAttributesDeclared, field: (.attributes[] | select(.attribute == ":subject/protected-code") | {attribute, protected, filterable, examples})}'
{"protectedAttributesDeclared":false,"field":{"attribute":":subject/protected-code","protected":false,"filterable":true,"examples":["SYNTHETIC-PRIVATE-0uexr60","SYNTHETIC-PRIVATE-00eg89i"]}}
```

`protectedAttributesDeclared` is `false`: the playground's account database declares no protected fields at all. Despite its name, this attribute is ordinary text with invented values, and the answer even lists two of them as examples. So we can do here the thing a protected field forbids. Using the `ask` helper from [Questions across subjects](/questions) (the first line below defines it again, in case your shell is new), find a subject by its code:

```console
$ ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1${2:+,\"cursor\":\"$2\"}}"; }
$ ask '"where":[{"attribute":":subject/protected-code","op":"eq","value":"SYNTHETIC-PRIVATE-0uexr60"}]' \
    | jq -c '[.rows[].id]'
["acct/deep-1/pl:00000001"]
```

One subject. That already tells whoever asked that subject 1 has this code. Now suppose you do not know any code, and you ask with `prefix` instead, one character longer each time:

```console
$ ask '"where":[{"attribute":":subject/protected-code","op":"prefix","value":"SYNTHETIC-PRIVATE-0"}]' \
    | jq -c '[.rows[].id]'
["acct/deep-1/pl:00000001","acct/deep-1/pl:00000002","acct/deep-1/pl:00000005","acct/deep-1/pl:00000006","acct/deep-1/pl:00000007","acct/deep-1/pl:00000010","acct/deep-1/pl:00000011","acct/deep-1/pl:00000013","acct/deep-1/pl:00000016"]
$ ask '"where":[{"attribute":":subject/protected-code","op":"prefix","value":"SYNTHETIC-PRIVATE-0u"}]' \
    | jq -c '[.rows[].id]'
["acct/deep-1/pl:00000001"]
```

Nine subjects, then one. Each answer gives away a character of a subject's code, and enough questions recover the whole value without ever reading it. A removal could not undo that, because the answers have already left the store. The store would also need searchable copies of the values to answer such questions quickly, and deleting a key does nothing to a searchable copy.

So on a database where an attribute is protected, every one of those questions is refused before any subject is read. The store answers HTTP 409 `ProtectedValueLookup`, with a message such as `:subject/national-id is protected; a protected value is never filtered, grouped or listed`, and the Console adds a sentence telling you to ask by another attribute. The same rule covers the other ways in:

- **Datalog.** The gateway's Datalog route refuses a query that could match a protected value, with `ErasureQueryUnsupported`.
- **The question index.** An attribute you declared for [questions across subjects](/questions) cannot be protected, and a protected attribute cannot be declared for questions. Either order is refused with `ProtectedValueLookup`.

What you give up is search by that value. You can still read a subject's protected value by its subject ID, which is the only way most applications need to use a national ID number.

## Removal requests

A removal is one call: `DatomicClient.erase(db, commandId, selectors)`. A **selector** says which stored values to remove. There are three kinds, and this table shows what each one reaches:

| Selector                  | What it removes                                                                         |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `{ id }`                  | One assertion, by its assertion ID.                                                     |
| `{ entityId }`            | Every protected value ever saved on that exact entity ID, in every protected attribute. |
| `{ entityId, attribute }` | Every value the subject has ever had in that one protected attribute.                   |

The words "ever had" matter, so it helps to look at a subject's whole history before choosing a selector. This program, run in the in-memory store, saves a name, an ID number and an address for our subject. Then it corrects a typo in the ID number and withdraws the address, and prints every row the subject's history holds. The host in this example would protect the ID number and the address, and the last column says so:

<<< @/snippets/guide/removal-reach.ts#history

```text
:subject/home-address 12 Example Road  withdrawn protected
:subject/name         Avery Example    current   not protected
:subject/national-id  AB-123-456       current   protected
:subject/national-id  AB-123-465       withdrawn protected
```

There are four rows, and only one of the three protected ones is current. The withdrawn address and the mistyped ID number, `AB-123-465`, are still in the history, as we saw at the top of the page. This table shows which of the four rows each selector would remove:

| Selector                                                                     | Address | Name | ID number, current | ID number, typo |
| ---------------------------------------------------------------------------- | ------- | ---- | ------------------ | --------------- |
| `{ entityId: "acct/deep-1/pl:00000001" }`                                    | Removed | Kept | Removed            | Removed         |
| `{ entityId: "acct/deep-1/pl:00000001", attribute: ":subject/national-id" }` | Kept    | Kept | Removed            | Removed         |
| `{ id }` with the typo's assertion ID                                        | Kept    | Kept | Kept               | Removed         |

The first row is what a "delete my data" request usually needs. It reaches the withdrawn address and the typo as well as the current value, so you do not have to walk the history and collect assertion IDs first. It matches one entity ID exactly, though, not every record under the subject's ID. If the subject's protected values also sit on other records, such as a profile or a task filed under the subject, add a selector for each of those records. Look at the name column too: no selector reaches it, because `:subject/name` is not protected. A removal never touches an attribute that is not on the protected list. If the name had to go as well, the only thing you could do in 0.1 is withdraw it, and its history would keep it. That is why every attribute that holds personal data belongs on the list from the start.

The third row is the narrow case. The playground's own removal example uses it, as we will see at the end of the page, because it removes exactly one stored value.

Here is the call itself. The block is type-checked but not run, because it needs a Datomic gateway:

```ts check
import { DatomicClient, type ErasureSelector } from "@triplex-build/triplex-datomic";

declare const client: DatomicClient;
declare const db: string;

const selectors: ErasureSelector[] = [{ entityId: "acct/deep-1/pl:00000001" }];
const receipt = await client.erase(db, "removal-request-0042", selectors);
console.log(receipt.position, receipt.erasedAt, receipt.identities.length);

// @ts-expect-error A selector names a subject or an assertion, never a field across all subjects.
const everyone: ErasureSelector = { attribute: ":subject/national-id" };
```

The last line is a mistake TypeScript catches for you. There is no selector for "this field on every subject", so a removal always names whose data it removes. The gateway refuses the same shape with HTTP 400 `InvalidEraseCommand` if it arrives some other way. One request takes from 1 to 100 selectors, and the command ID is up to 160 letters, digits and `_ : / . -`.

A removal gets a receipt, much like a save does:

| Field        | What it holds                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| `position`   | The position of the removal. A removal is a commit, so it takes the next position like a save.                       |
| `txId`       | The removal's ID, `_tx/erase-` followed by a UUID.                                                                   |
| `erasedAt`   | When the removal was recorded, in milliseconds since January 1, 1970 UTC.                                            |
| `identities` | One entry per removed value: `assertionId`, `entity`, `attribute`, `valueType`, `validFrom` and `validTo`. No value. |
| `seq`        | The removal's number in the database's removal log, counting from 1.                                                 |
| `t`          | The Datomic log number of the removal's transaction, as a decimal string.                                            |

`identities` is what you keep as your record that the request was carried out. It says exactly which values were removed, and it contains none of them.

The command ID does the same job as it does for a save. When the outcome is unknown, such as after a dropped connection or an HTTP 5xx, `erase` resends the request by itself until its client deadline runs out, and then returns the last error. The gateway answers a resend with the same command ID and the same selectors with the original receipt, so that is how you recover a lost reply: send the request again, unchanged. A new command ID for the same subject is a new removal. Values already removed are skipped, so it removes nothing twice, but it is still recorded as a removal of its own at a new position, even when it finds nothing left to remove. These are the refusals you can meet:

| HTTP | Code                   | Why it happens                                                                                       |
| ---- | ---------------------- | ---------------------------------------------------------------------------------------------------- |
| 400  | `InvalidEraseCommand`  | A selector has the wrong fields, or there are no selectors or more than 100.                         |
| 400  | `EraseNotProtected`    | The database declares no protected fields, or the selector names an attribute that is not protected. |
| 404  | `UnknownAssertion`     | An `{ id }` selector names an assertion the database does not have.                                  |
| 409  | `EraseCommandConflict` | The command ID was used before with different selectors, or by a save.                               |

## Reads after a removal

This is the part most readers do not expect. A removal does not leave a gap, and old reads do not start to fail. Wherever the value used to appear, a read returns a **marker** in its place, at the current position and at every earlier one. The row around it is unchanged: same assertion ID, same attribute, same valid interval, same position.

This table puts the two reads side by side. It follows the ID number `AB-123-456` from [Removal requests](#removal-requests) through a removal that reaches it, and shows each field of the row a read returns. Look for the one row of the table where the two columns differ:

| Field                             | Read before the removal                             | The same read after the removal                                  |
| --------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------- |
| `id`                              | the assertion ID from the save                      | the same assertion ID                                            |
| `entityId`                        | `acct/deep-1/pl:00000001`                           | `acct/deep-1/pl:00000001`                                        |
| `attribute`                       | `:subject/national-id`                              | `:subject/national-id`                                           |
| `validFrom`, `validTo`            | the valid interval from the save                    | the same valid interval                                          |
| `recordedAt`, `txId`, `createdBy` | when the value was saved, by which save and by whom | the same                                                         |
| `value`                           | `{ type: "string", value: "AB-123-456" }`           | `{ type: "erased", valueType: "string", erasedAt, erasureTxId }` |

Only `value` changes. The gateway swaps the value for the marker as it serves each row and leaves every other field as it was stored. The subject's other rows, such as `:subject/name`, come back exactly as before, and the journal entry of the save that wrote the ID number is still there, with the marker in place of the value. That is the difference from a `DELETE`: an auditor can still see that an ID number was saved for this subject, when, by which save, for which valid interval, and when it was removed, and nobody can read the number itself. The table shows the shape of a stored row before and after removal. The playground example below returns an erased marker from a read at the position before removal.

<svg role="img" viewBox="0 0 720 210" style="max-width:100%;height:auto" font-family="inherit" font-size="13" xmlns="http://www.w3.org/2000/svg">
<title>A value is saved at position 1 and removed at position 2. A read at position 1 sent between the two returns the text. The same read at position 1 sent after the removal returns a marker.</title>
<defs><marker id="removal-arrow-2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--vp-c-text-2)"/></marker></defs>
<line x1="40" y1="50" x2="640" y2="50" stroke="var(--vp-c-text-2)" stroke-width="1.5"/>
<text x="652" y="54" fill="var(--vp-c-text-2)">time</text>
<line x1="140" y1="56" x2="140" y2="196" stroke="var(--vp-c-divider)" stroke-dasharray="4 4"/>
<circle cx="140" cy="50" r="6" fill="var(--vp-c-brand-1)"/>
<text x="140" y="30" text-anchor="middle" fill="var(--vp-c-text-1)">position 1: value saved</text>
<circle cx="400" cy="50" r="6" fill="var(--vp-c-text-1)"/>
<text x="400" y="30" text-anchor="middle" fill="var(--vp-c-text-1)">position 2: removal</text>
<text x="154" y="98" fill="var(--vp-c-text-2)">read at position 1, sent here</text>
<line x1="266" y1="112" x2="148" y2="112" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#removal-arrow-2)"/>
<circle cx="270" cy="112" r="5" fill="var(--vp-c-text-1)"/>
<text x="286" y="116" fill="var(--vp-c-brand-1)">returns AB-123-456</text>
<text x="154" y="158" fill="var(--vp-c-text-2)">the same read at position 1, sent here</text>
<line x1="516" y1="172" x2="148" y2="172" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#removal-arrow-2)"/>
<circle cx="520" cy="172" r="5" fill="var(--vp-c-text-1)"/>
<text x="536" y="176" fill="var(--vp-c-brand-1)">returns a marker</text>
</svg>

Each dot is the moment a read is sent, and each arrow points at the position it asks for. Both arrows point at position 1. This is the one exception we flagged in [Positions and pinned reads](/pinned-reads): normally two reads of the same database at the same position and valid time agree, and a removal is the only thing that changes the answer at a position that already exists. That is deliberate: a removal exists so that no read, at any position, can bring the value back.

A marker has four fields: `type`, which is always `"erased"`, `valueType`, `erasedAt` and `erasureTxId`. The SDK's type for a value you read, `ReadValue`, includes the marker, so TypeScript makes you handle it. Here is a display function an application might write. We build a marker by hand, in the shape a read returns, because the in-memory store has no removal:

<<< @/snippets/guide/removal-markers.ts#show

```text
AB-123-456
removed string value (removed 2026-12-03T09:30:00.000Z by _tx/erase-5ae9d1a2-4da6-48e3-b52e-75eaca0f1d2e)
```

The first line is an ordinary text value. The second is the marker, and look at what it still tells you: that there was a text value, when it was removed, and which removal did it. Its `erasureTxId` is the same as the `txId` on the removal's receipt, so you can go from any marker to the request that caused it. You can show a reviewer that a field was filled in on a date, without showing what it said.

You might wonder whether a marker could ever carry the old text by accident. The SDK's schema says no. A marker with a `value` field added is not a valid `ReadValue`:

<<< @/snippets/guide/removal-markers.ts#strict

```text
true
false
```

And because a marker only ever comes out of a read, you cannot save one. If you try to copy a marker into a save, perhaps while copying a subject's facts to another subject, TypeScript refuses the line, and so does the store if you force it past the compiler:

<<< @/snippets/guide/removal-markers.ts#write

```text
InvalidTripleError
```

A removal is also a commit, so it shows up in the journal. It is an entry at its own position, with the actor `privacy-erasure` and the removal's command ID, and each removed value appears in it as a change whose `op` is `erase`. That is the third value of `op` that [Journal and field history](/history) mentioned. A reader of the [change feed](/change-feed) receives the same commit, with each `erase` change carrying the assertion ID and an `erasureSeq`, the removal's number in the removal log.

This matters if you keep a copy of values somewhere else, such as a search index or a cache that you fill from the journal. The store can only make its own copy unreadable. Dropping your copy is your code's job, and the `erase` change tells it when. Here is a small cache that follows the journal. It runs in the in-memory store, which has no removal, so the last change it applies is one we build by hand, with the fields the SDK's `TransactionChange` type gives an `erase` change:

<<< @/snippets/guide/removal-feed.ts#cache

<<< @/snippets/guide/removal-feed.ts#run

```text
after the save: [ 'AB-123-456' ]
after the removal: []
```

The `erase` change names the same assertion ID as the save, so the cache finds the value by that ID and drops it. On the change feed, an `erase` change carries the assertion ID and no value, so the feed itself never passes on the text it removes. [Keeping another system in sync](/keeping-another-system-in-sync) builds a complete follower that handles `erase` changes next to saves and corrections.

The `default` branch in `apply` is there to catch a mistake that is easy to make. A sync process written before you protected any field probably handles `assert` and `retract` and nothing else. If you write that switch with the same `never` check, TypeScript refuses it, because `op` can still be `"erase"`:

<<< @/snippets/guide/removal-feed.ts#forgot

The `@ts-expect-error` line is the one TypeScript reports, with "Type '"erase"' is not assignable to type 'never'". Without the check, the switch would compile with the branch missing, and the cache would go on serving the removed value after the store had stopped returning it.

One more rule comes from the journal: a removed assertion's ID is never used again. A save that tries is refused with `ErasedAssertionIdentity`, so a later save cannot reuse the ID and make the marker point at a new value.

Reads return the marker as soon as the removal's receipt comes back. The key itself is deleted a short time later, after a grace period of five minutes by default. The gateway also keeps its log of removals next to the keys, outside the database, and that log is what protects you when you restore. If you restore the database from a backup taken before a removal, keep the current removal log, not one restored alongside the data, and run the restore path, `DatomicClient.restoreErasure(db)`, before anyone uses the restored database. It applies the logged removals to the restored data again. If the removal log is rolled back with the data, the gateway has no record of the removal and cannot bring it back. While the gateway cannot check its removal log, it refuses reads it cannot answer safely with `ErasureFrontierUnavailable` rather than return a value.

You might ask whether a removal can be undone, say after one sent to the wrong subject. It cannot. There is no call that reverses a removal, and once the key is deleted no one, including you, can decrypt the bytes again. Check the selector before you send it.

Later, when someone asks you to show that a request was carried out, you have two records. One is the `identities` list from the receipt, if you kept it. The other is `DatomicClient.erasureFrontier(db)`, which reads the database's removal log: its `erased` field maps each removed assertion ID to its marker, and `seq` is the number of the latest removal, the same number as the `seq` on that removal's receipt. This block is type-checked but not run:

```ts check
import { DatomicClient } from "@triplex-build/triplex-datomic";

declare const client: DatomicClient;
declare const db: string;
declare const assertionId: string;

const frontier = await client.erasureFrontier(db);
const marker = frontier.erased[assertionId];
console.log(frontier.seq, marker?.erasureTxId, marker?.erasedAt);
```

## The removal example in the playground

You can run one removal in the playground. Its account database has no protected fields, so the playground keeps a second, small database for this example. It declared one sealed attribute there, `:playground/removal-example`, and saved one invented value to it for subject 1. The `accounts` action tells you which subject:

```console
$ api accounts '{}' | jq -c '.removalExample'
{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","attribute":":playground/removal-example"}
```

The `erase` action takes those two IDs. This command removes the value. Run it on your own playground.

```console
$ api erase '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}' | jq -c 'del(.timings)'
{"records":[{"entityId":"acct/deep-1/pl:00000001","attribute":":playground/removal-example","value":{"type":"erased","valueType":"string","erasedAt":1796343144400,"erasureTxId":"_tx/erase-ab24a203-9394-4e76-af72-897a1aada84a"}}],"receipt":{"seq":1,"erasedAt":1796343144400,"txId":"_tx/erase-ab24a203-9394-4e76-af72-897a1aada84a","t":"1037","position":2,"identities":[{"assertionId":"01M8Z6A5PETY0C9QED3ZQ40600","entity":"acct/deep-1/pl:00000001","attribute":":playground/removal-example","valueType":"string","validFrom":1578268800000,"validTo":null}]},"position":2,"originalPosition":1,"ok":true}
```

The reply has the usual `records`, `receipt`, `position` and `ok` fields, plus `originalPosition`. This table says what each one holds:

| Field              | What it holds                                                                         |
| ------------------ | ------------------------------------------------------------------------------------- |
| `receipt`          | The removal receipt described above, with one entry in `identities`.                  |
| `position`         | The removal's position in the example database.                                       |
| `originalPosition` | The position where the value was saved, before the removal.                           |
| `records`          | A read at `originalPosition`, returning the marker for `:playground/removal-example`. |

Inside, the action sends a single `{ id }` selector, the third kind in the selector table, naming the assertion ID of the one value it saved at startup. `records` is the proof that it worked. It is a read at position 1, before the removal at position 2, and it returns the marker. Before replying, the playground checks that the marker's `erasureTxId` and `erasedAt` match the receipt. The marker and receipt above have the same transaction ID and removal time. Those values change on a fresh run. The command ID is fixed, so running `erase` a second time in the same playground returns the same receipt. The playground's own live check, `examples/playground/live-gate.ts`, runs it twice and compares the two receipts.

The action refuses any other subject before it touches the database. Try this with the second subject on your own playground.

```console
$ api erase '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002"}' | jq -c 'del(.timings)'
{"records":[],"receipt":null,"position":null,"ok":false,"error":{"code":"NotRemovalExample","message":"Use the subject listed in accounts.removalExample"}}
```

That is HTTP 400, and nothing was removed. If the playground could not set up the example database at startup, `erase` answers HTTP 503 `ErasureUnavailable` instead, and `accounts` has no `removalExample`.

In the Console, the `remove_on_request` tool runs the same example. Open it in **Ask your assistant**, choose **Try it here**, and enter account `deep-1` and subject `1`. If you supply `expectedPosition`, the tool checks the example's recorded position before requesting removal of its fixed assertion. Expected-position removal for arbitrary records is unavailable. The shell's `tool` helper gets this refusal:

```console
$ tool remove_on_request '{"account":"deep-1","subject":2}' | jq -c '.error'
{"code":"OriginRequired","message":"A tool that changes data runs only from the console's own page (Origin header)"}
```

The HTTP tool requires the Console's own `Origin` header. The shell helper omits that header.

The Console reply shows the removal in the separate database. Here are the fields that confirm it.

```text
{"done":true,"position":89,"removalPosition":2,"originalPosition":1,"marker":{"entityId":"acct/deep-1/pl:00000001","attribute":":playground/removal-example","value":{"type":"erased","valueType":"string","erasedAt":1796343144400,"erasureTxId":"_tx/erase-ab24a203-9394-4e76-af72-897a1aada84a"}}}
```

`position` is the head of the account database. `removalPosition` is the commit in the example database.

## Limits in 0.1

These are the limits to know before you plan a feature around removal:

- **Existing plain values are not migrated.** Protecting a new attribute and moving the values to it, as the gateway's message suggests, protects every value saved from then on. The old attribute's history still holds the earlier values as plain text, and 0.1 has no way to remove them. That work is on the [Roadmap](/roadmap).
- **Unsealed declarations are accepted.** A declaration that leaves out the third argument, `true`, is still accepted, and its removals only hide values from reads. Always pass `true`.
- **Removal at one billion records was measured once.** One removal on a database of one billion records took 179.6 ms while saves and 256 readers were running, and no save or read was refused. Whether notices continue after a removal has no result at that size, because that check ended early. [Measured results and known limits](/current-state#removal-on-request-at-1-billion) has the numbers.
- **Copies made from protected values are not covered.** Removal from stored copies such as notice and delivery records needs a separate option that is outside the 0.1 profile.
- **The playground's account database declares no protected fields.** Only the separate example database has one, so a question about `:subject/protected-code` in the playground is answered, as we saw.

We have now met quite a few refusals across these pages. The next page collects all of them in one place, with what each one means for a retry: [Error codes](/error-codes).
