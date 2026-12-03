---
description: Triplex 0.1 is an internal fact store release. Start with the guided path, then keep a cheatsheet open.
---

# Triplex 0.1

Triplex 0.1 stores facts about subjects. A subject is the record those facts describe, such as an invented onboarding record with a status. Triplex keeps every earlier value, so it can answer what applied on a date and what the store held at an earlier point.

Version 0.1 is an internal release. It keeps its accounts in one Datomic database. Datomic is the database engine, and PostgreSQL stores its records on disk.

The hosted documentation accepts Onboarded email addresses only. Sign in with the one-time code sent to your email address.

## Start with the guide

The guide is an ordered path of sixteen short pages. Each page teaches one idea with a request you can run and the output it returns. Start at the [Introduction](/getting-started).

| Step | Page                                                | You learn                                      |
| ---- | --------------------------------------------------- | ---------------------------------------------- |
| 1    | [Introduction](/getting-started)                    | Start the playground and run a first read      |
| 2    | [Subjects and facts](/concepts)                     | What the store holds                           |
| 3    | [Value types](/value-types)                         | The eight types a value can have               |
| 4    | [Saving facts](/saving-facts)                       | A save, its receipt and a refused save         |
| 5    | [Two kinds of time](/two-kinds-of-time)             | Valid time and record time                     |
| 6    | [Correcting and retiring](/correcting-and-retiring) | Change what applied in the past                |
| 7    | [History](/history)                                 | A subject's saves and a field's stored rows    |
| 8    | [Positions and pinned reads](/pinned-reads)         | Read exactly what the store held at one commit |
| 9    | [Accounts](/accounts)                               | How accounts share one database                |
| 10   | [Entity types and releases](/publish)               | Give records a declared shape and publish it   |
| 11   | [Questions across subjects](/questions)             | Ask about every subject of an account          |
| 12   | [The change feed](/change-feed)                     | Follow changes with a cursor                   |
| 13   | [Protected fields and removal on request](/removal) | Remove a value and see what reads return       |
| 14   | [Errors](/errors)                                   | Every refusal and what to do                   |
| 15   | [The Console and agents](/console)                  | The browser Console and its tools              |
| 16   | [Where to go next](/next-steps)                     | Cheatsheets and reference                      |

## Try it in the browser first

1. Start the playground with `pnpm playground start` and find the address labeled **Triplex Console**.
2. Open `/accounts/deep-1/subjects/1` at that address. The Console opens `acct/deep-1/pl:00000001`, the subject's root record.
3. Find `:person/note`, try a change and inspect its receipt. A receipt confirms a save and gives its position in the order of commits. [The Console and agents](/console)

## Find a page for your work

| What you want to do             | Start here                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Look up an SDK call             | [SDK cheatsheet](/sdk-cheatsheet) or [SDK reference](/sdk)                                               |
| Look up a playground action     | [Local API cheatsheet](/local-api-cheatsheet) or [Local API reference](/local-api)                       |
| Look up a value type            | [Value types cheatsheet](/value-types-cheatsheet)                                                        |
| Connect a local client or agent | [Connect an MCP client](/agents) and the [tool catalogue](/tools)                                        |
| Operate or review the release   | [Architecture](/architecture), [The 0.1 profile](/profile), [Scorecard and known limits](/current-state) |
