---
description: Triplex 0.1 is an internal fact store release. Start with the Getting started guide, then keep a cheatsheet open while you work.
---

# Triplex 0.1

Triplex stores facts about subjects, and it keeps the earlier facts when you change or withdraw one. In an ordinary table, saving a new status replaces the old one. Here the old value stays on record with the dates it applied and the moment it was saved, so you can ask what was true on any date and what you had on record when you made a decision. The one exception is a protected value removed on request: it is replaced by a marker, and reads of the past show the marker too.

A subject is whatever you keep records on. In the playground that comes with Triplex 0.1, each subject is one invented worker's record.

Version 0.1 is an internal release. It keeps all accounts in one Datomic database, with PostgreSQL storing the records on disk. The hosted documentation accepts Onboarded email addresses only, and you sign in with a one-time code sent to your email address.

## Getting started guide

If you are new to Triplex, read the guide in order. It has sixteen numbered pages, with two more under page 10, and each one teaches its idea by having you run small examples and look at what comes back. The pages build on each other and follow the same subject from start to finish, so start with the [Introduction](/getting-started).

The right-hand column says what you will be able to do after each page:

| Step | Page                                                        | After it you can                                                             |
| ---- | ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1    | [Introduction](/getting-started)                            | Start the playground and read from it with curl, the Console and the SDK     |
| 2    | [Subjects and facts](/concepts)                             | Read a subject and explain every field of a fact                             |
| 3    | [Value types](/value-types)                                 | Pick the right type for a field and predict what is refused                  |
| 4    | [Saves and receipts](/saves-and-receipts)                   | Save a change, retry it safely and avoid overwriting others                  |
| 5    | [Valid time and record time](/valid-time-and-record-time)   | Ask what was true on a date and what was on record at the time               |
| 6    | [Corrections and retirements](/corrections-and-retirements) | Fix the past without losing what you had recorded                            |
| 7    | [Journal and field history](/history)                       | Say who changed a field, when, and what it was before                        |
| 8    | [Positions and pinned reads](/pinned-reads)                 | Read a subject exactly as it stood at an earlier save                        |
| 9    | [Accounts and IDs](/accounts)                               | Tell accounts apart and know what your host must check                       |
| 10   | [Entity types and versions](/entity-types-and-versions)     | Declare what a record may contain and change the rules later                 |
|      | [Manage entity types in code](/entity-types-in-code)        | Define types in TypeScript and check every save against the live version     |
|      | [Manage entity types at runtime](/entity-types-at-runtime)  | Add a type of record while the system runs, and apply a policy to an account |
| 11   | [Questions across subjects](/questions)                     | Count and list subjects across an account at an earlier position and date    |
| 12   | [Change feed](/change-feed)                                 | Page through commits in order and resume from a saved cursor                 |
| 13   | [Protected fields and removal on request](/removal)         | Store values that can be removed, and remove one                             |
| 14   | [Error codes](/error-codes)                                 | Tell a refusal from an unknown outcome and react correctly                   |
| 15   | [Console and MCP tools](/console)                           | Use the browser Console and connect an agent                                 |
| 16   | [Reference index](/reference-index)                         | Find where anything was explained                                            |

## Console quick start

If you would rather click around first, you can be looking at a subject in a minute:

1. Start the playground with `pnpm playground start` and find the address labeled **Triplex Console**.
2. Open `/accounts/deep-1/subjects/1` at that address. The Console opens `acct/deep-1/pl:00000001`, the subject's root record.
3. Choose **Change a fact**, select `:subject/note`, and enter `Form received`. Leave **Valid from** at **now**, then choose **Commit**.

On a fresh playground, the receipt gives position 90. The Console's notification shows the position and whether the read-back matched what you entered. The tool reply behind it also carries the note it read back at that position:

```text
{"position":90,"readback":{":subject/note":["Form received"]},"readbackMatches":true}
```

[Console and MCP tools](/console) goes through the rest of the screens.

## Feature guides

Each Feature guide takes one task from start to finish. The last column names the Getting started page it builds on most, so read that one first:

| Guide                                                             | What you will have at the end                                                               | Builds on                                                   |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Reproducing a past read](/reproducing-a-past-read)               | A decision record that reads back exactly what the store held when the decision was made    | [Positions and pinned reads](/pinned-reads)                 |
| [Backdated corrections](/backdated-corrections)                   | A late pay-rate change on record, and the payroll runs that paid the wrong rate listed      | [Corrections and retirements](/corrections-and-retirements) |
| [Retries and command IDs](/retries-and-command-ids)               | A retry helper that stores a change once and returns the first save's receipt               | [Saves and receipts](/saves-and-receipts)                   |
| [Keeping another system in sync](/keeping-another-system-in-sync) | A follower that keeps a copy in step through the change feed and survives a stop or a crash | [Change feed](/change-feed)                                 |
| [Using Triplex from an agent](/using-triplex-from-an-agent)       | One agent session over MCP, from registering the tools to checking what the agent changed   | [Console and MCP tools](/console)                           |

## Cheatsheets and reference pages

If you already know Triplex and need to look something up, start from what you are doing:

| What you are doing                          | Where to look                                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------------- |
| Looking up an SDK call                      | [SDK cheatsheet](/sdk-cheatsheet) or [SDK reference](/sdk)                         |
| Looking up a playground action              | [Local API cheatsheet](/local-api-cheatsheet) or [Local API reference](/local-api) |
| Looking up a value type                     | [Value types cheatsheet](/value-types-cheatsheet)                                  |
| Looking up a tool's or an action's inputs   | [Tool catalogue](/tools)                                                           |
| Connecting a client or an agent             | [MCP client connections](/agents)                                                  |
| Learning how the store works inside         | [Architecture](/architecture)                                                      |
| Changing ports, data size or memory         | [Playground settings](/settings)                                                   |
| Checking the settings Triplex 0.1 runs with | [0.1 runtime settings](/profile)                                                        |
| Checking what was measured and what was not | [Measured results and known limits](/current-state)                                |
| Seeing what is planned after 0.1            | [Roadmap](/roadmap)                                                                |
| Fixing a playground that did not start      | [Troubleshooting](/troubleshooting)                                                |
