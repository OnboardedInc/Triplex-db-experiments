# Subjects, facts and accounts

Triplex stores typed facts about subjects. A subject is something the application tracks, such as a placement or a form. A fact gives the subject ID, a field name, a value and the interval when that value applies.

| Part of a fact                       | Example from the invented playground fixture |
| ------------------------------------ | -------------------------------------------- |
| Subject ID                           | `acct/deep-1/pl:00000001`                    |
| Field name, also called an attribute | `:person/status`                             |
| Typed value                          | The string `Review`                          |
| Validity starts                      | January 6, 2020 UTC                          |

A reference value points to another record's ID, such as a placement's reference to a form. Text and references are different value types. The playground stores `:person/account` as a reference from the example subject to `acct/deep-1/directory`.

## Select a subject within an account

Send `accountId` and `personId` together to the playground's subject actions. The fixture's historical field name `personId` holds a subject ID. The playground checks that the selected subject belongs to the selected account before reading or saving it.

All accounts share one Datomic database backed by PostgreSQL. The fixture generator includes the account ID `deep-1` in the example subject ID. In applications, use the IDs your host assigns and keep the account ID with them.

## Compare valid time and recorded time

**Valid time** is when a value applies. In the small fixture, the example subject has status `Review` starting January 6 and `Active` starting February 10. Set `validAt` in epoch milliseconds, the number of milliseconds since January 1, 1970 UTC.

**Recorded time** is when the store recorded the fact. Suppose a March save corrects a status that applied from February. A read fixed at a commit before the correction sees the old status for February. A read fixed at the correction's commit sees the corrected status for the same February date.

```text
                              Before March save    After March save
Same February valid time     Old status           Corrected status
```

A **commit position** is the store's ordered number for a commit. The receipt, the result returned by a save, gives you that number. A read at that position includes what the store recorded through that commit. [Pinned reads](/pinned-reads)

## Replace an assertion in one save

An assertion is a stored instance of a fact, such as a subject's status of `Review` starting at `validFrom`. It applies up to but excluding `validTo`, when an end is supplied. Retract the old assertion and add the replacement in one save. Earlier reads can still show the original assertion, subject to removal on request. [Removal on request](/removal)
