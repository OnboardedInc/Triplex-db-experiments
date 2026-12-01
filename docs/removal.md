# Remove protected values on request

Declare a field as protected before saving values that may need removal. The protected write path accepts strings, for example an invented code in `:person/protected-code`. The host supplies the declaration and the protected connection.

A protected value is never looked up by value. Find it by subject ID or by assertion ID, which identifies one [stored assertion](/concepts).

**Field names are kept permanently.** Use a name such as `:person/protected-code` and keep personal data out of field names and subject IDs. [Release profile](/profile)

## Move existing clear values to a new protected field

Use a new field if the old field already holds clear values, meaning values saved without protection. Declaring the old field protected leaves its clear history in place.

1. **Declare a new field.** For example, declare `:person/protected-code-v2` in the protected database before saving to it.
2. **Move the values.** Select subjects by ID and save their values to the new field through the host's protected connection.
3. **Retire the old values.** Stop writing the old field. Use an approved migration plan for history that still holds clear values. The migration of existing data is 0.2 work. [Roadmap](/roadmap)

## Request removal by assertion or subject ID

Call the host's `DatomicClient.erase` with the database, a `commandId` and a list of selectors. A selector describes which stored values to remove.

| To remove                        | Selector fields                            |
| -------------------------------- | ------------------------------------------ |
| One assertion                    | `id`, the assertion ID                     |
| One subject's protected values   | `entityId`, the subject ID                 |
| A protected field on one subject | `entityId` and `attribute`, the field name |

Keep the receipt's `txId` and `position`. The SDK retries an unknown result, such as a lost reply, with the same command ID. The 0.1 target guards dependent writes by subject and account while the shared database orders removals in one log. [Release profile](/profile)

## Check a read at a position before removal

A supported read at a position before removal can show an `erased` marker where the value was. The marker preserves the previous type as `valueType` and records `erasedAt` and `erasureTxId`. The assertion can still appear in history. Routes that cannot serve protected data can refuse the read. [Pinned reads](/pinned-reads)

## Try removal on the playground's invented example

The playground branch uses a separate demo database for its removal walkthrough with one invented protected value. The account fixtures share their own database. The clean-clone run returned HTTP 200 with a receipt and checked the marker from the original position against that receipt. This run covers the invented value and its readback. [Measured results](/current-state)

1. **Find the example.** Call `accounts` and read `removalExample`.
2. **Request removal.** Call `erase` with that example's `accountId` and `personId`. The fixture's historical field name `personId` holds a subject ID.
3. **Check the result.** Compare the marker in `records` with the receipt. The reply includes `originalPosition`, the position used for the readback.

Removal with live saves, reads, the feed and Publish at one billion records remains unverified on the release candidate. [Roadmap](/roadmap)
