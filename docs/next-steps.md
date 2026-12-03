---
description: Where to look after the guide. Cheatsheets, reference pages and the release's measured limits.
---

# Where to go next

This page ends the guide and points to the pages you will keep open while you work. You have now saved facts, read them at both kinds of time, pinned a read, asked across subjects, followed the feed and removed a value.

## What the guide covered

| Idea                          | Page                                                |
| ----------------------------- | --------------------------------------------------- |
| Subject, fact, attribute      | [Subjects and facts](/concepts)                     |
| The eight value types         | [Value types](/value-types)                         |
| Save, receipt, command ID     | [Saving facts](/saving-facts)                       |
| Valid time and record time    | [Two kinds of time](/two-kinds-of-time)             |
| Correction, retiring          | [Correcting and retiring](/correcting-and-retiring) |
| Journal, field history        | [History](/history)                                 |
| Position, pinned read         | [Positions and pinned reads](/pinned-reads)         |
| Account, IDs                  | [Accounts](/accounts)                               |
| Entity type, release, Publish | [Entity types and releases](/publish)               |
| Index route, sweep route      | [Questions across subjects](/questions)             |
| Feed, cursor                  | [The change feed](/change-feed)                     |
| Protected field, removal      | [Protected fields and removal on request](/removal) |
| Error codes                   | [Errors](/errors)                                   |

## Keep a cheatsheet open

| Cheatsheet                                        | Holds                                                |
| ------------------------------------------------- | ---------------------------------------------------- |
| [SDK cheatsheet](/sdk-cheatsheet)                 | Every SDK call in the guide on one page              |
| [Local API cheatsheet](/local-api-cheatsheet)     | Every playground action with a request you can paste |
| [Value types cheatsheet](/value-types-cheatsheet) | The eight types and what each refuses                |

## Look something up

| You want to                                             | Read                                |
| ------------------------------------------------------- | ----------------------------------- |
| Connect the SDK to the Datomic store                    | [SDK reference](/sdk)               |
| See each API reply field and the retry rules            | [Local API reference](/local-api)   |
| Check a tool's inputs and refusals                      | [Tool catalogue](/tools)            |
| Connect an agent over HTTP or standard input and output | [Connect an MCP client](/agents)    |
| Fix a start that did not finish                         | [Troubleshooting](/troubleshooting) |

## Understand and operate the release

| You want to                                        | Read                                         |
| -------------------------------------------------- | -------------------------------------------- |
| See how a save and a read travel through the parts | [Architecture](/architecture)                |
| Change ports, data size or memory                  | [Settings](/settings)                        |
| See the settings 0.1 runs with                     | [The 0.1 profile](/profile)                  |
| See what was measured and what was not             | [Scorecard and known limits](/current-state) |
| See what is planned after 0.1                      | [Roadmap](/roadmap)                          |

## Limits to remember

- **One store for 0.1.** The release runs on one Datomic database backed by PostgreSQL. The in-memory store in this guide is for examples and tests.
- **No lookup by protected value.** Read protected values by subject ID or assertion ID.
- **The SDK does not resubmit after `ProtectedAttributePending`.** Your application decides whether to retry.
- **Open performance targets.** Several targets were missed or not measured. [Scorecard and known limits](/current-state) lists each one.
