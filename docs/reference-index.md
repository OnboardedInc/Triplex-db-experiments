---
description: Where each idea in the guide was explained, plus the cheatsheets, the reference pages and the limits of the 0.1 release.
---

# Reference index

You have reached the end of the guide. This page is the one to come back to when you remember that something was explained but not where. It also points to the pages you will use from here on: the cheatsheets while you write code, and the reference pages when you need every field and option.

## Concepts by page

Each row is a term from the guide and the page that introduced it, in reading order:

| Concept                       | Page                                                        |
| ----------------------------- | ----------------------------------------------------------- |
| Subject, fact, attribute      | [Subjects and facts](/concepts)                             |
| The eight value types         | [Value types](/value-types)                                 |
| Save, receipt, command ID     | [Saves and receipts](/saves-and-receipts)                   |
| Valid time and record time    | [Valid time and record time](/valid-time-and-record-time)   |
| Correction, retirement        | [Corrections and retirements](/corrections-and-retirements) |
| Journal, field history        | [Journal and field history](/history)                       |
| Position, pinned read         | [Positions and pinned reads](/pinned-reads)                 |
| Account, IDs                  | [Accounts and IDs](/accounts)                               |
| Entity type, release, Publish | [Entity types and releases](/publish)                       |
| Index route, sweep route      | [Questions across subjects](/questions)                     |
| Feed, cursor                  | [Change feed](/change-feed)                                 |
| Protected field, removal      | [Protected fields and removal on request](/removal)         |
| Error codes                   | [Error codes](/error-codes)                                 |

## Cheatsheets

The cheatsheets repeat what the guide taught with the explanation taken out. Keep one open while you work:

| Cheatsheet                                        | What is on it                                        |
| ------------------------------------------------- | ---------------------------------------------------- |
| [SDK cheatsheet](/sdk-cheatsheet)                 | Every SDK call in the guide on one page              |
| [Local API cheatsheet](/local-api-cheatsheet)     | Every playground action with a request you can paste |
| [Value types cheatsheet](/value-types-cheatsheet) | The eight types and what each refuses                |

## Reference pages

The guide showed the common path. These pages have the full lists:

| When you want to                                        | Read                                |
| ------------------------------------------------------- | ----------------------------------- |
| Connect the SDK to the Datomic store                    | [SDK reference](/sdk)               |
| See each API reply field and the retry rules            | [Local API reference](/local-api)   |
| Check a tool's inputs and refusals                      | [Tool catalogue](/tools)            |
| Connect an agent over HTTP or standard input and output | [MCP client connections](/agents)   |
| Work out why the playground did not start               | [Troubleshooting](/troubleshooting) |

## Operations pages

These are for running and reviewing the release:

| When you want to                             | Read                                                |
| -------------------------------------------- | --------------------------------------------------- |
| See which processes handle a save and a read | [Architecture](/architecture)                       |
| Change ports, data size or memory            | [Playground settings](/settings)                    |
| See the settings that 0.1 runs with          | [Release profile](/profile)                         |
| See what was measured and what was not       | [Measured results and known limits](/current-state) |
| See what is planned after 0.1                | [Roadmap](/roadmap)                                 |

## Limits of the 0.1 release

Four limits came up along the way. They are collected here so you can check them before you build on this release:

- **The release runs on one store.** Triplex 0.1 runs on one Datomic database backed by PostgreSQL. The in-memory store in this guide is for examples and tests.
- **You cannot look a subject up by a protected value.** Read protected values by subject ID or by assertion ID.
- **The SDK does not resubmit after `ProtectedAttributePending`.** Your application decides whether to retry.
- **Some performance targets are open.** Several targets were missed or not measured. [Measured results and known limits](/current-state) has each target with its result.
