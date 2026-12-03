---
description: An index of the guide's concepts, the cheatsheets, the reference pages and the limits of the 0.1 release.
---

# Reference index

This page is the last page of the guide. It lists the page that explains each concept, the cheatsheets, the reference pages and the limits of the 0.1 release.

## Concepts by page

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

| Cheatsheet                                        | Contents                                             |
| ------------------------------------------------- | ---------------------------------------------------- |
| [SDK cheatsheet](/sdk-cheatsheet)                 | Every SDK call in the guide on one page              |
| [Local API cheatsheet](/local-api-cheatsheet)     | Every playground action with a request you can paste |
| [Value types cheatsheet](/value-types-cheatsheet) | The eight types and what each refuses                |

## Reference pages

| Task                                                    | Page                                |
| ------------------------------------------------------- | ----------------------------------- |
| Connect the SDK to the Datomic store                    | [SDK reference](/sdk)               |
| See each API reply field and the retry rules            | [Local API reference](/local-api)   |
| Check a tool's inputs and refusals                      | [Tool catalogue](/tools)            |
| Connect an agent over HTTP or standard input and output | [MCP client connections](/agents)   |
| Diagnose a playground start that did not complete       | [Troubleshooting](/troubleshooting) |

## Operations pages

| Task                                         | Page                                                |
| -------------------------------------------- | --------------------------------------------------- |
| See which processes handle a save and a read | [Architecture](/architecture)                       |
| Change ports, data size or memory            | [Playground settings](/settings)                    |
| See the settings that 0.1 runs with          | [Release profile](/profile)                         |
| See what was measured and what was not       | [Measured results and known limits](/current-state) |
| See what is planned after 0.1                | [Roadmap](/roadmap)                                 |

## Limits of the 0.1 release

- **The release runs on one store.** Triplex 0.1 runs on one Datomic database backed by PostgreSQL. The in-memory store in this guide is for examples and tests.
- **A protected value cannot be used for lookup.** Read protected values by subject ID or by assertion ID.
- **The SDK does not resubmit after `ProtectedAttributePending`.** Your application decides whether to retry.
- **Some performance targets are open.** Several targets were missed or not measured. Each target and its result is listed in [Measured results and known limits](/current-state).
