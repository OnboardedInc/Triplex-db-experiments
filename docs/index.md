---
description: Try the Triplex 0.1 fact store with invented data in the local playground.
---

# What you can try in 0.1

Triplex 0.1 stores facts about subjects. A subject is the record those facts describe, such as
an invented onboarding record with a status. Version 0.1 keeps its accounts in one Datomic database.
Datomic is the database engine, and PostgreSQL stores its records on disk.

The hosted documentation accepts Onboarded email addresses only. Sign in with the one-time code
sent to your email address.

The playground runs the browser Console and a local application programming interface (API) from
one checkout. The API lets a local client read or change a subject. The checkout includes the small
data set. The launcher can also load a prepared data set from an external source. [Getting started](/getting-started)

## Read and edit a subject in the Console

1. Find the address labeled **Triplex Console** in the startup output.
2. Open `/accounts/deep-1/subjects/1` at that address. The Console resolves this number to
   `acct/deep-1/pl:00000001`, the subject's root record.
3. Find `:person/note`, try a change and inspect its receipt. A receipt confirms a save and
   gives its position in the commit sequence. [Console tour](/console)

## Find the guide for your work

| What you want to do                                                  | Start here                                                                                                         |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Use the TypeScript software development kit (SDK) to work with facts | [Model a subject, save facts and read the receipt](/sdk)                                                           |
| Browse the invented data in your browser                             | [Find a subject and inspect a change](/console)                                                                    |
| Connect a local client or agent                                      | [Call the local JSON API](/local-api) or [Connect an MCP client](/agents)                                          |
| Operate or review the release                                        | [Architecture](/architecture), [Shipped profile](/profile), or [Measured results and known limits](/current-state) |
