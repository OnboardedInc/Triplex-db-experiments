# Subjects, facts and accounts

Triplex stores typed facts about subjects. A subject is a thing the application tracks, such as a placement or a form. A fact gives the subject's ID, a field name, a value and the interval when the value applies.

| Part of a fact                       | Example from the playground |
| ------------------------------------ | --------------------------- |
| Subject ID                           | `person:deep-1:0000001`     |
| Field name, also called an attribute | `:person/status`            |
| Typed value                          | The string `Review`         |
| Validity starts                      | January 6, 2020 UTC         |

A reference is a value that points to another subject ID. For example, `:person/account` points from the example subject to `deep-1`. Text and references have distinct value types.

## Select a subject within an account

Use the account and the subject ID together in the playground. The local API calls these fields `accountId` and `personId` for this fixture. It checks that the selected subject belongs to the selected account before reading or saving it.

All accounts share one Datomic database backed by PostgreSQL. The example ID contains `deep-1` because the playground generator puts the account ID in each generated subject ID. In application code, use the IDs your host assigns and keep the account context with them.

## Read what was true and when it was known

Valid time says when a value applies to the subject. The example fixture shows `Review` at its earlier valid time and `Active` at its later valid time. `validAt` selects the business instant in epoch milliseconds, which count milliseconds from January 1, 1970 UTC.

Recorded time says when the store learned a fact. If a save in March corrects a status that applied from February, a February read pinned before the save still sees the old belief. A read at the same `validAt` pinned after the save sees the correction.

```text
Business time     Jan 6: Review ------ Feb 10: Active
Recording order   earlier commit ---- later commit stores the change
```

A commit position is the ordered number for a save in the Triplex database. A receipt gives you that position. Read at a named position to reproduce what was recorded through that commit. [Pinned reads](/pinned-reads)

## Change a fact with one save

A save can retract an earlier assertion and assert a replacement in one commit. An assertion records that a fact applies from `validFrom` through the exclusive `validTo`, if present. A retraction changes subsequent recorded views and keeps the earlier assertion available in history, subject to removal on request. [Removal on request](/removal)
