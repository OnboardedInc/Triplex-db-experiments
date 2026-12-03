---
description: Triplex 0.1 is an internal fact store release. Start with the Getting started guide, then keep a cheatsheet open while you work.
---

# Triplex 0.1

Triplex stores facts about subjects, and it never overwrites one. In an ordinary table, saving a new status replaces the old one. Here the old value stays on record with the dates it applied and the moment it was saved, so you can ask what was true on any date and what you had on record when you made a decision.

A subject is whatever you keep records on. In the playground that comes with this release, each subject is one invented worker's record.

Version 0.1 is an internal release. It keeps all accounts in one Datomic database, with PostgreSQL storing the records on disk. The hosted documentation accepts Onboarded email addresses only, and you sign in with a one-time code sent to your email address.

## Getting started guide

If you are new to Triplex, read the guide in order. It is sixteen short pages, and each one teaches one idea by having you run small examples and look at what comes back. The pages build on each other and follow the same subject from start to finish, so start with the [Introduction](/getting-started).

The right-hand column says what you will be able to do after each page:

| Step | Page                                                        | After it you can                                               |
| ---- | ----------------------------------------------------------- | -------------------------------------------------------------- |
| 1    | [Introduction](/getting-started)                            | Start the playground and read from it with curl and the SDK    |
| 2    | [Subjects and facts](/concepts)                             | Read a subject and explain every field of a fact               |
| 3    | [Value types](/value-types)                                 | Pick the right type for a field and predict what is refused    |
| 4    | [Saves and receipts](/saves-and-receipts)                   | Save a change, retry it safely and avoid overwriting others    |
| 5    | [Valid time and record time](/valid-time-and-record-time)   | Ask what was true on a date and what was on record at the time |
| 6    | [Corrections and retirements](/corrections-and-retirements) | Fix the past without losing what you had recorded              |
| 7    | [Journal and field history](/history)                       | Say who changed a field, when, and what it was before          |
| 8    | [Positions and pinned reads](/pinned-reads)                 | Read a subject exactly as it stood at an earlier save          |
| 9    | [Accounts and IDs](/accounts)                               | Tell accounts apart and know what your host must check         |
| 10   | [Entity types and versions](/entity-types-and-versions)                       | Declare what a record may contain and change the rules later   |
| 11   | [Questions across subjects](/questions)                     | Count and list subjects across an account                      |
| 12   | [Change feed](/change-feed)                                 | Keep another system in step by reading only what changed       |
| 13   | [Protected fields and removal on request](/removal)         | Store values that can be removed, and remove one               |
| 14   | [Error codes](/error-codes)                                 | Tell a refusal from an unknown outcome and react correctly     |
| 15   | [Console and MCP tools](/console)                           | Use the browser Console and connect an agent                   |
| 16   | [Reference index](/reference-index)                         | Find where anything was explained                              |

## Console quick start

If you would rather click around first, you can be looking at a subject in a minute:

1. Start the playground with `pnpm playground start` and find the address labeled **Triplex Console**.
2. Open `/accounts/deep-1/subjects/1` at that address. The Console opens `acct/deep-1/pl:00000001`, the subject's root record.
3. Find `:person/note`, change its value and look at the receipt. A receipt confirms a save and gives you its position in the order of commits.

[Console and MCP tools](/console) goes through the rest of the screens.

## Pages by task

If you already know Triplex and need to look something up, start from what you are doing:

| What you are doing              | Where to look                                                                                                   |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Learning how the store works    | [Architecture](/architecture)                                                                                   |
| Looking up an SDK call          | [SDK cheatsheet](/sdk-cheatsheet) or [SDK reference](/sdk)                                                      |
| Looking up a playground action  | [Local API cheatsheet](/local-api-cheatsheet) or [Local API reference](/local-api)                              |
| Looking up a value type         | [Value types cheatsheet](/value-types-cheatsheet)                                                               |
| Connecting a client or an agent | [MCP client connections](/agents) and the [tool catalogue](/tools)                                              |
| Operating or reviewing 0.1      | [Architecture](/architecture), [Release profile](/profile), [Measured results and known limits](/current-state) |
