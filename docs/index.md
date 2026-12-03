---
description: Triplex 0.1 is an internal fact store release. This page lists the Getting started guide, the cheatsheets and the reference pages.
---

# Triplex 0.1

Triplex 0.1 stores facts about subjects. A subject is the record those facts describe, such as an invented onboarding record with a status. Triplex keeps every earlier value, so it can return the values that applied on a date and the values that the store had recorded at an earlier point.

Version 0.1 is an internal release. It keeps its accounts in one Datomic database. Datomic is the database engine, and PostgreSQL stores its records on disk.

The hosted documentation accepts Onboarded email addresses only. Sign in with the one-time code sent to your email address.

## Getting started guide

The Getting started guide has sixteen short pages that are meant to be read in order. Each page explains one concept with a request that you can run and the output that the request returns. The first page is the [Introduction](/getting-started).

| Step | Page                                                        | Contents                                           |
| ---- | ----------------------------------------------------------- | -------------------------------------------------- |
| 1    | [Introduction](/getting-started)                            | Playground start and a first read                  |
| 2    | [Subjects and facts](/concepts)                             | Definitions of a subject and a fact                |
| 3    | [Value types](/value-types)                                 | The eight types a value can have                   |
| 4    | [Saves and receipts](/saves-and-receipts)                   | A save, its receipt and a refused save             |
| 5    | [Valid time and record time](/valid-time-and-record-time)   | The two times stored for every fact                |
| 6    | [Corrections and retirements](/corrections-and-retirements) | Changes to the values that applied in the past     |
| 7    | [Journal and field history](/history)                       | A subject's saves and a field's stored rows        |
| 8    | [Positions and pinned reads](/pinned-reads)                 | Reads of what the store had recorded at one commit |
| 9    | [Accounts and IDs](/accounts)                               | How accounts share one database                    |
| 10   | [Entity types and releases](/publish)                       | Declared attributes for records, and Publish       |
| 11   | [Questions across subjects](/questions)                     | Questions about every subject of an account        |
| 12   | [Change feed](/change-feed)                                 | Changes in order, read with a cursor               |
| 13   | [Protected fields and removal on request](/removal)         | Removal of a value, and reads after the removal    |
| 14   | [Error codes](/error-codes)                                 | Every refusal and the action to take               |
| 15   | [Console and MCP tools](/console)                           | The browser Console and its tools                  |
| 16   | [Reference index](/reference-index)                         | Cheatsheets and reference pages                    |

## Console quick start

1. Start the playground with `pnpm playground start` and find the address labeled **Triplex Console**.
2. Open `/accounts/deep-1/subjects/1` at that address. The Console opens `acct/deep-1/pl:00000001`, the subject's root record.
3. Find `:person/note`, change its value and inspect the receipt. A receipt confirms a save and contains the save's position in the order of commits. The Console's screens are described in [Console and MCP tools](/console).

## Pages by task

| Task                            | Pages                                                                                                           |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Look up an SDK call             | [SDK cheatsheet](/sdk-cheatsheet) or [SDK reference](/sdk)                                                      |
| Look up a playground action     | [Local API cheatsheet](/local-api-cheatsheet) or [Local API reference](/local-api)                              |
| Look up a value type            | [Value types cheatsheet](/value-types-cheatsheet)                                                               |
| Connect a local client or agent | [MCP client connections](/agents) and the [tool catalogue](/tools)                                              |
| Operate or review the release   | [Architecture](/architecture), [Release profile](/profile), [Measured results and known limits](/current-state) |
