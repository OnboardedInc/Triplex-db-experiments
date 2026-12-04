---
description: Every page and term from the guide and where it was explained, the action, tool and SDK call for each task, the lists the playground serves about itself, and the limits of Triplex 0.1.
---

# Reference index

You have reached the end of the guide, and this is the page to come back to later. Use it when you remember a term but not what it does, or when you know what you want to do and need the playground action, Console tool or SDK call that does it. Before you build on Triplex 0.1, use it to check its limits in one place. It also shows how to get the playground to list its own actions, inputs, tools and limits, so that most lookups take one command in the terminal you already have open, and the answer comes from the code that will check your request rather than from a page that might be out of date.

The commands on this page use the `api` and `tool` functions and the `S` variable from the [Introduction](/getting-started), and every one of them only reads. The [home page](/) lists the same pages in a shorter form.

## Map of the guide

The fifteen pages before this one cover three things: what you send to the store, what the store keeps, and the ways you read it back. This diagram puts each idea in one of those columns, with the number of the page that explains it, as the sidebar numbers them:

<svg role="img" viewBox="0 0 820 500" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>Map of the guide: what you send, what the store keeps, and what you read back, with the page that explains each idea</title>
  <defs>
    <marker id="ri-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <text x="135" y="34" text-anchor="middle" style="font-size:14px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">What you send</text>
  <text x="410" y="34" text-anchor="middle" style="font-size:14px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">What the store keeps</text>
  <text x="685" y="34" text-anchor="middle" style="font-size:14px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">What you read back</text>
  <rect x="20" y="48" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="135" y="68" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Facts about a subject</text>
  <text x="135" y="85" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 2</text>
  <rect x="20" y="104" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="135" y="124" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Values of eight types</text>
  <text x="135" y="141" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 3</text>
  <rect x="20" y="160" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="135" y="180" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A valid interval for each</text>
  <text x="135" y="197" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 5</text>
  <rect x="20" y="216" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="135" y="236" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A save, with a command ID</text>
  <text x="135" y="253" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 4</text>
  <rect x="20" y="272" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="135" y="292" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A correction or retirement</text>
  <text x="135" y="309" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 6</text>
  <rect x="20" y="328" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="135" y="348" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A version, or a removal</text>
  <text x="135" y="365" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">pages 10 and 13</text>
  <rect x="295" y="48" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="410" y="68" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Every fact, old ones too</text>
  <text x="410" y="85" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">pages 2 and 6</text>
  <rect x="295" y="104" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="410" y="124" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">When each fact was recorded</text>
  <text x="410" y="141" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 5</text>
  <rect x="295" y="160" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="410" y="180" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A receipt for each save</text>
  <text x="410" y="197" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 4</text>
  <rect x="295" y="216" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="410" y="236" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A journal entry per save</text>
  <text x="410" y="253" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 7</text>
  <rect x="295" y="272" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="410" y="292" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A position for each commit</text>
  <text x="410" y="309" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 8</text>
  <rect x="295" y="328" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="410" y="348" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">A marker for each removal</text>
  <text x="410" y="365" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 13</text>
  <rect x="570" y="48" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="685" y="68" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Current facts</text>
  <text x="685" y="85" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 2</text>
  <rect x="570" y="104" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="685" y="124" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Facts on an earlier date</text>
  <text x="685" y="141" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 5</text>
  <rect x="570" y="160" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="685" y="180" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Journal and field history</text>
  <text x="685" y="197" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 7</text>
  <rect x="570" y="216" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="685" y="236" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Facts at a stored position</text>
  <text x="685" y="253" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 8</text>
  <rect x="570" y="272" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="685" y="292" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Questions across subjects</text>
  <text x="685" y="309" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 11</text>
  <rect x="570" y="328" width="230" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="685" y="348" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">The change feed</text>
  <text x="685" y="365" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">page 12</text>
  <line x1="256" y1="211" x2="289" y2="211" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ri-arrow)"/>
  <line x1="531" y1="211" x2="564" y2="211" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#ri-arrow)"/>
  <rect x="20" y="396" width="780" height="40" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="410" y="421" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Every ID starts with its account, and your host checks the caller may use it: page 9</text>
  <rect x="20" y="446" width="385" height="40" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="212" y="471" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Every refusal has a code: page 14</text>
  <rect x="415" y="446" width="385" height="40" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="607" y="471" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Reach it by curl, Console or agent: page 15</text>
</svg>

Look at the middle column first, because that is where Triplex differs from an ordinary table. A table that overwrites would keep one current row per field, and the right-hand column would then have a single entry: read the current value. Triplex keeps every fact with the dates it applies to and the commit that recorded it, and each of the six reads on the right is a different question asked of that same kept data. The dashed boxes along the bottom apply to everything above them.

Here are the same pages in sidebar order, with what each one teaches. The two pages under page 10 come straight after it:

| Page                                                           | What it teaches                                                                           |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1. [Introduction](/getting-started)                            | Starting the playground and reading one subject with curl, the Console tools and the SDK  |
| 2. [Subjects and facts](/concepts)                             | What a subject and a fact are, and every field of a fact                                  |
| 3. [Value types](/value-types)                                 | The eight value types, how to read each back, and the values the store refuses            |
| 4. [Saves and receipts](/saves-and-receipts)                   | Saves, receipts, positions, command IDs and preconditions                                 |
| 5. [Valid time and record time](/valid-time-and-record-time)   | The two times every fact carries, and reads along either or both                          |
| 6. [Corrections and retirements](/corrections-and-retirements) | Fixing a stretch of the past and ending a fact, with what stays on record                 |
| 7. [Journal and field history](/history)                       | Which saves changed a subject, who made them, and every value one field has held          |
| 8. [Positions and pinned reads](/pinned-reads)                 | Reading any subject exactly as it stood at an earlier commit, and keeping that position   |
| 9. [Accounts and IDs](/accounts)                               | The account at the start of every ID, and the check your host has to make                 |
| 10. [Entity types and versions](/entity-types-and-versions)    | Entity types, configuration versions, `test` and `live`, publishing and going back        |
| [Manage entity types in code](/entity-types-in-code)           | Types in TypeScript, typed helpers, checked saves, and publishing from a deploy           |
| [Manage entity types at runtime](/entity-types-at-runtime)     | A new type while the system runs, the Console's tools for it, and Apply policy to account |
| 11. [Questions across subjects](/questions)                    | Counting and listing the subjects of an account at any position and valid time            |
| 12. [Change feed](/change-feed)                                | Reading every commit in order with a cursor, in the SDK, the playground and the Console   |
| 13. [Protected fields and removal on request](/removal)        | Protecting a field, removing its values on request, and what reads return afterwards      |
| 14. [Error codes](/error-codes)                                | Every refusal, whether anything was written, and whether to send it again                 |
| 15. [Console and MCP tools](/console)                          | The Console's 27 tools from the browser, curl and an agent, and what each reply carries   |
| 16. Reference index                                            | This page: terms, tasks, the lists the playground serves, and the limits of Triplex 0.1   |

## Terms

Here is every term the guide introduced, in alphabetical order, with what it means in practice and the page that explains it. Look in the middle column for the consequence: most terms exist because of something they let you do or stop you from doing by accident.

| Term                        | What it means in practice                                                                                                                                                                                                                                                                                                                                        | Page                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Account                     | One customer's set of records. Every ID starts with `acct/<account>/`, and checking that a caller may use that account is your host's job.                                                                                                                                                                                                                       | [Accounts and IDs](/accounts)                                                              |
| Actor                       | A name you give a save to say who made it. It shows in the journal next to the save.                                                                                                                                                                                                                                                                             | [Saves and receipts](/saves-and-receipts)                                                  |
| Apply policy to account     | The playground's account action, `publish` in the API. One commit selects a policy for one account; the reply carries the named subject's answer, and a background job stores an answer for every subject, all calculated from the facts at the policy activation position.                                                                                      | [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) |
| Assertion ID                | The ID of one stored fact. A correction, retirement or withdrawal names the fact it replaces by this ID.                                                                                                                                                                                                                                                         | [Subjects and facts](/concepts)                                                            |
| Attribute                   | The name of a field, such as `:subject/status`. A field history, a correction and a retirement each name the attribute they apply to.                                                                                                                                                                                                                            | [Subjects and facts](/concepts)                                                            |
| Basis                       | The valid time and record time a read is made at. Two reads of the same records in the same database, at the same position and valid time, return the same facts, except that a later removal shows a marker in place of a removed value.                                                                                                                        | [Valid time and record time](/valid-time-and-record-time)                                  |
| Change feed                 | The commits that Triplex saves recorded in the journal, in position order. A program that copies changes elsewhere reads it and keeps its place with a cursor. The playground's native feed also shows log entries that are not Triplex commits.                                                                                                                 | [Change feed](/change-feed)                                                                |
| Command ID                  | Your name for one intended change. The store commits each command ID once, so resending a save after a lost reply cannot save twice.                                                                                                                                                                                                                             | [Saves and receipts](/saves-and-receipts)                                                  |
| Configuration version       | A saved set of entity type definitions, created with Create version. It never changes after it is saved, so its ID always names the same set of definitions. Its ID is the configuration version ID. A save records whatever ID the caller passes, so to audit which rules a save was checked against, pass the ID of the version whose rules the save enforced. | [Entity types and versions](/entity-types-and-versions#configuration-versions)             |
| Correction                  | A new value for a stretch of past dates. A read as recorded before the correction still returns the old value.                                                                                                                                                                                                                                                   | [Corrections and retirements](/corrections-and-retirements)                                |
| Cursor                      | Where you stopped reading the feed. The playground calls it `nextT`, and the SDK calls it `next`.                                                                                                                                                                                                                                                                | [Change feed](/change-feed)                                                                |
| Definition revision         | One state of one named definition, such as the `Review` type as it stands in one version. A new version stores only the revisions that changed.                                                                                                                                                                                                                  | [Entity types and versions](/entity-types-and-versions#configuration-versions)             |
| Entity type                 | A named set of attributes, each with a value type, some of them required. A save can be checked against it.                                                                                                                                                                                                                                                      | [Entity types and versions](/entity-types-and-versions#entity-types)                       |
| Error code                  | The `code` in a refusal. Your program branches on it. Most codes tell you that nothing was written; a few leave the outcome open, and then you look for the original receipt before you send the write again.                                                                                                                                                    | [Error codes](/error-codes)                                                                |
| Fact                        | One value of one attribute of one record, with the dates it is true and the commit that recorded it.                                                                                                                                                                                                                                                             | [Subjects and facts](/concepts)                                                            |
| Field history               | Every value one field has held, with its valid interval and when it was recorded.                                                                                                                                                                                                                                                                                | [Journal and field history](/history)                                                      |
| Gateway                     | The process that sends requests to Datomic. Saves go through the write gateway and reads through the read gateway.                                                                                                                                                                                                                                               | [Architecture](/architecture#the-processes)                                                |
| Head                        | The latest position. A read that names no position, such as `current`, reads at the head.                                                                                                                                                                                                                                                                        | [Positions and pinned reads](/pinned-reads)                                                |
| Index route and sweep route | The two ways a question across subjects runs. The index route finds values without reading every subject. The sweep reads each record of the kind at one position.                                                                                                                                                                                               | [Questions across subjects](/questions)                                                    |
| Journal                     | The saves that changed a record, newest first, each with its position, actor, command ID and changes.                                                                                                                                                                                                                                                            | [Journal and field history](/history)                                                      |
| Kind                        | The records whose IDs share a prefix, such as `pl:`. It is an ID prefix, not an entity type. A question across subjects asks about one kind in one account.                                                                                                                                                                                                      | [Questions across subjects](/questions#kinds)                                              |
| Last answer write position  | The position of the latest batch of answers a run of Apply policy to account has stored. You poll the `release` action for it.                                                                                                                                                                                                                                   | [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) |
| Marker                      | What a read returns in place of a removed value, at the current position and at every earlier one. It keeps the type, the dates and when the value was removed, but never the text.                                                                                                                                                                              | [Protected fields and removal on request](/removal#reads-after-a-removal)                  |
| Pinned read                 | A read at a position you choose. It returns the same answer no matter how many saves come after; a removal on request is the one exception.                                                                                                                                                                                                                      | [Positions and pinned reads](/pinned-reads)                                                |
| Policy activation position  | The position of the commit that selects a policy for an account. Every answer of that run is calculated from the facts at this position.                                                                                                                                                                                                                         | [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) |
| Policy run ID               | The `policyRunId` identifies one run of Apply policy to account. It contains the configuration version ID, a hyphen and the policy activation position.                                                                                                                                                                                                          | [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) |
| Position                    | The number of a commit. Store the position a read actually used, with its valid time, next to a decision, and you can read the same state later. Check which position a reply reports: a few replies give the head instead of the position read.                                                                                                                 | [Positions and pinned reads](/pinned-reads)                                                |
| Precondition                | A check a save makes before it commits. It refuses a save built on a read that another save has since made stale.                                                                                                                                                                                                                                                | [Saves and receipts](/saves-and-receipts)                                                  |
| Protected field             | An attribute whose values the store can remove on request. It holds text only. The first declaration must come before the database's first save; on a database with the per-account removal rule, an attribute that has never held a value can be added later.                                                                                                   | [Protected fields and removal on request](/removal)                                        |
| Publish version             | Pointing `live` at a configuration version, so code that follows `live` uses its rules from the next save on. It calculates nothing. Publishing an earlier version again is the same call with that version's ID.                                                                                                                                                | [Entity types and versions](/entity-types-and-versions#publishing-a-version)               |
| Receipt                     | What a save returns: its transaction ID, position, record time and command ID. It is your proof that the save committed.                                                                                                                                                                                                                                         | [Saves and receipts](/saves-and-receipts)                                                  |
| Record time                 | When the store committed a fact. The store sets it, and you cannot change it.                                                                                                                                                                                                                                                                                    | [Valid time and record time](/valid-time-and-record-time)                                  |
| Retirement                  | Ending a fact on a date. Dates before it keep the value, and dates after it have none.                                                                                                                                                                                                                                                                           | [Corrections and retirements](/corrections-and-retirements)                                |
| Root record                 | The record a subject's ID names. The records the subject owns, such as its tasks, have IDs that start with the root's ID.                                                                                                                                                                                                                                        | [Subjects and facts](/concepts)                                                            |
| Subject                     | Whatever you keep records on. In the playground each subject is one worker's onboarding record.                                                                                                                                                                                                                                                                  | [Subjects and facts](/concepts)                                                            |
| test and live               | The two names that point at a configuration version: `test` for one you are trying out, `live` for the one new saves use. Moving a name changes which rules apply without editing any version.                                                                                                                                                                   | [Entity types and versions](/entity-types-and-versions#test-and-live)                      |
| Tool                        | One named thing the Console can do, such as `read_subject`. The same 27 tools are available in the browser, over HTTP and to an agent.                                                                                                                                                                                                                           | [Console and MCP tools](/console)                                                          |
| Valid time                  | The dates when a fact is true in the world. You set it on each fact.                                                                                                                                                                                                                                                                                             | [Valid time and record time](/valid-time-and-record-time)                                  |
| Value type                  | One of eight: `string`, `number`, `integer`, `boolean`, `datetime`, `ref`, `json` and `blob`. A value of the wrong shape fails the whole save.                                                                                                                                                                                                                   | [Value types](/value-types)                                                                |
| Withdrawal                  | Taking a fact out of every date's view. It still shows in the record's history and in reads as recorded before.                                                                                                                                                                                                                                                  | [Corrections and retirements](/corrections-and-retirements)                                |

## Actions, tools and SDK calls by task

The guide used three ways to talk to the store: the playground's actions with `api`, the Console's tools with `tool`, and the SDK in TypeScript. They cover the same work under different names. Find the row for what you want to do and read across. A dash means that way has no call for the task, and the cheatsheets give the exact SDK spelling.

| To                                 | Playground action            | Console tool                         | SDK                                                 |
| ---------------------------------- | ---------------------------- | ------------------------------------ | --------------------------------------------------- |
| List the accounts                  | `accounts`                   | `list_accounts`                      | -                                                   |
| List the subjects in an account    | `subjects`                   | `find_subjects`                      | -                                                   |
| Read a subject's current facts     | `current`                    | `read_subject`                       | `store.entity(id)`, `store.reach(id)`               |
| Read the facts for an earlier date | `earlier` with `validAt`     | `read_subject_at`                    | `store.entity(id, { validAt })`                     |
| Read at an earlier position        | `earlier` with `position`    | `read_subject` with `basis.position` | `client.rows(db, { entityIds, basis })` on Datomic  |
| List a record's saves              | `history`                    | `change_feed` with `entity`          | `store.transactionsForEntity(id)`                   |
| List every value of one field      | -                            | `field_history`                      | `store.history(id)`, then filter by attribute       |
| Read the change feed               | `feed`                       | `change_feed`                        | `store.transactions({ after })`                     |
| Save new values                    | `save`                       | `save_facts`                         | `store.transact(operations, meta)`                  |
| Correct a past value               | -                            | `correct_past_value`                 | `store.transact`, withdrawing and asserting         |
| Retire a fact                      | -                            | `retire_fact`                        | `store.transact`, withdrawing and asserting         |
| Ask a question across subjects     | -                            | `ask_across_subjects`                | `askPage`, `askAll` on Datomic                      |
| Run a Datalog query                | `native`, in Datomic Datalog | `query`, in Triplex Datalog          | `store.query`, `store.queryAll`                     |
| Create a version and publish it    | -                            | `define_entity_type`, `move_live`    | `config.commit`, `config.setRef`                    |
| Apply policy to account            | `publish`, then `release`    | -                                    | -                                                   |
| Remove protected values            | `erase`                      | `remove_on_request`                  | `client.erase(db, commandId, selectors)` on Datomic |

The two Datalog entries are not the same language. The Console's `query` tool takes Triplex's JSON form with `find` and `where`, the one [Positions and pinned reads](/pinned-reads) and [Questions across subjects](/questions) used, and you write attributes such as `:subject/status` directly. `native` passes Datomic's own query language to the read gateway, written with the gateway's names for the parts of a stored fact (`:f/subject`, `:f/attr`, `:f.v/string`). Use `query` when you want an answer. Use `native` when you want to see how Triplex stored something; [How a fact is stored](/architecture#how-a-fact-is-stored) on the Architecture page runs one and explains the names.

Which of the three to use is mostly a question of where your code runs. Application code uses the SDK. A shell script, or an agent that should save with its own command IDs, uses the playground's actions. For looking around, reading a field's history or asking across subjects, the Console's tools do the most in one call.

### The same read through the API and a Console tool

You might wonder whether two of these surfaces can ever disagree about a fact. They read the same database, so when they read it at the same position and the same valid time, and both reads include the fact, they return the same fact. The valid time matters: at position 89, `earlier` without a valid time reads as of its default date, 6 January 2020, and returns subject 1's status as `Review`, while `read_subject` reads as of the playground's present, 11 February 2020, and returns `Active`. Read subject 1's note through the API and through the Console, and keep the position, the value and the fact's ID from each:

```console
$ api current "$S" \
    | jq -c '{position} + (.records[] | select(.attribute == ":subject/note") | {value, assertionId, validFrom})'
{"position":89,"value":"Log-11a2vw8","assertionId":"01M8Z58HNNPM9RATE7YG87K0Z6","validFrom":1581292800000}
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '{position} + (.facts[0] | {value, id, validFrom})'
{"position":89,"value":"Log-11a2vw8","id":"01M8Z58HNNPM9RATE7YG87K0Z6","validFrom":"2020-02-10T00:00:00.000Z"}
```

Same position, same value, and the same assertion ID, so this is one stored fact seen twice. If you committed a change from the Console's browser page on the previous page, your position and note will be different from these, but your two lines will still match each other. Only the spelling differs: the API calls the ID `assertionId` and gives dates in milliseconds, and the Console calls it `id` and gives dates as ISO text. Because the answers agree, you can start an investigation with `api` in a script, find something odd, and open the same fact in the Console without wondering whether you are looking at different data.

Now change one thing and read a different row of the table: the subject's saves. The API's action is `history`, and the Console's is `change_feed` with `entity`. Compare the positions each one lists:

```console
$ api history "$S" | jq -c '[.records[].position]'
[85,76,69,60,53,6]
$ tool change_feed '{"entity":"acct/deep-1/pl:00000001"}' | jq -c '[.transactions[].position]'
[85,76,69,60,53,6]
```

The same six saves, newest first. Now count the changes in the newest one, at position 85:

```console
$ api history "$S" | jq -c '.records[0] | {position, changes: (.changes | length)}'
{"position":85,"changes":6}
$ tool change_feed '{"entity":"acct/deep-1/pl:00000001"}' \
    | jq -c '.transactions[0] | {position, changes: (.changes | length), records: ([.changes[].entity] | unique | length)}'
{"position":85,"changes":96,"records":16}
```

So this row of the table is not a straight swap. The save at position 85 changed all 16 subjects of `deep-1` in one commit. `history` returns only the changes to the subject you asked about, 6 of them. `change_feed` uses `entity` to choose which saves to return, and then returns each save whole, with all 96 changes. If you move a script from `history` to `change_feed`, keep the changes whose `entity` is your record, with `select(.entity == "acct/deep-1/pl:00000001")` in `jq`, or you will count other subjects' changes as your own.

### Names and inputs that differ between surfaces

The mistake most of us make once is to carry a name from one surface to the other. Send a Console tool name to the API, and an action name to the Console:

```console
$ api read_subject "$S" | jq -c '.error'
{"code":"RouteNotFound","message":"See /openapi.json for available actions"}
$ tool current "$S" | jq -c '.error'
{"code":"UnknownTool","message":"No tool named current"}
```

Both refuse before reading anything, and the API's message points at the list of names it does have, which we read in the next section. The inputs differ as well. The API names a subject by `accountId` and `subjectId`, while Console tools take `root`, or `account` and a subject number. Give the API the Console's form:

```console
$ api current '{"account":"deep-1","subject":1}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request"}
```

When a field's value is wrong, the API's message names that field. Here the fields themselves are unknown to `current`, so the message names only `request`, the body as a whole. Dates differ in the same way. The API's `earlier` takes a date as a number of milliseconds and refuses ISO text, and the Console's `read_subject_at` takes a date as text and refuses a number:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","validAt":"2020-01-20"}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.validAt"}
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","at":1579478400000}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"✖ Invalid input: expected string, received number\n  → at at"}
```

`1579478400000` is January 20, 2020, in milliseconds. The Console's message comes from a different checker, so it reads differently, but its last line names the field the same way: `at`. You might wonder whether the Console wants ISO text or only text. It wants text, and milliseconds written as text are fine. Put quotes around the same number and send it again:

```console
$ tool read_subject_at '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","at":"1579478400000"}' \
    | jq -c '{position, at}'
{"position":89,"at":"2020-01-20T00:00:00.000Z"}
```

The tool read the number as a date and answers for January 20, 2020, giving the date back as ISO text. So when a script already holds a date in milliseconds, it can pass it to either surface: as a number to the API and as text to the Console. This table collects the differences, so you can check here when a request that worked on one surface is refused on the other:

| What you pass         | Playground API                                   | Console tools                                                                                                   |
| --------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| A subject             | `accountId` and `subjectId`, the full subject ID | `root`, the full subject ID, or `account` and `subject`, a number                                               |
| A date                | Milliseconds since 1970, as a number             | Text: ISO such as `2020-01-20`, or milliseconds in quotes. The `basis` of `read_subject` also accepts a number. |
| A position            | `position` on `earlier`                          | `basis.position` on `read_subject`, or `position` on `read_subject_at`                                          |
| The refusal           | `ok: false` and `error`, with HTTP 400 to 503    | `error` only, with HTTP 400 for a bad input                                                                     |
| A save sent with curl | Accepted                                         | Refused unless it comes from the Console's own page                                                             |

## Lists the playground serves

You do not need this page open to find an action or what it accepts. The playground serves its own lists, built from the same definitions it uses to check your requests. In many services the documentation is written separately from the server and can fall out of date. Here the playground generates its OpenAPI document from the schemas it validates requests against, so the document cannot list a limit the server does not enforce.

### Action inputs in the OpenAPI document

The [Introduction](/getting-started) printed the 13 action names from `/openapi.json`. Each entry also holds the action's full input schema. Here is the part of `save`'s schema you are most likely to need, the fields it can change:

```console
$ curl --silent http://127.0.0.1:4186/openapi.json \
    | jq -c '.paths["/api/save"].post.requestBody.content["application/json"].schema.properties.changes.properties'
{":subject/role":{"type":"string","minLength":1,"maxLength":160},":subject/status":{"type":"string","enum":["Active","Review"]},":subject/note":{"type":"string","minLength":1,"maxLength":500}}
```

Three fields: a role of up to 160 characters, a status of `Active` or `Review`, and a note of up to 500 characters. That is the complete list for `save`. To save any other field, use the Console's `save_facts` or the SDK. Now look up a limit and test it. The feed's schema says how long a poll may wait:

```console
$ curl --silent http://127.0.0.1:4186/openapi.json \
    | jq -c '.paths["/api/feed"].post.requestBody.content["application/json"].schema.properties'
{"fromT":{"type":"string","minLength":1,"maxLength":19,"pattern":"^(0|[1-9][0-9]*)$"},"waitMs":{"type":"integer","minimum":0,"maximum":2000}}
$ api feed '{"waitMs":2001}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.waitMs"}
```

The schema says 2,000 milliseconds at most, and one millisecond more is refused with the same field named. The `fromT` pattern explains a refusal you might hit when you build a cursor by hand, for example by padding it with zeros so that cursors sort as text. It must be decimal text with no leading zeros:

```console
$ api feed '{"fromT":"04940"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.fromT"}
$ api feed '{"fromT":"4940"}' | jq -c '{ok, entries: (.records | length), nextT}'
{"ok":true,"entries":4,"nextT":"4949"}
```

Without the zero, the same cursor is accepted and the feed returns the 4 entries from there to the end. Store `nextT` exactly as the reply gives it and you will not meet this refusal.

### Playground actions over MCP

The playground also answers MCP at `http://127.0.0.1:4186/mcp`. [Console and MCP tools](/console) listed its 13 tools there and called one; they are the 13 actions under the same names. What an agent reads about each tool comes from the same definitions as the OpenAPI document, and you can check that instead of taking it on trust. This compares every action's name, title, description and input schema in the OpenAPI document with every tool's over MCP:

```console
$ jq -n --slurpfile api <(curl --silent http://127.0.0.1:4186/openapi.json) \
    --slurpfile mcp <(curl --silent -H 'Content-Type: application/json' \
      -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' http://127.0.0.1:4186/mcp) \
    '[$api[0].paths | to_entries[] | {name: (.key | ltrimstr("/api/")), title: .value.post.summary, description: .value.post.description, input: .value.post.requestBody.content["application/json"].schema}]
     == [$mcp[0].result.tools[] | {name, title, description, input: .inputSchema}]'
true
```

So an agent connected to the playground reads the same instructions you do and sends exactly the bodies you send with `api`. Here is one of those instructions, the description of `feed`, which tells the agent how to resume where it stopped:

```console
$ curl --silent http://127.0.0.1:4186/openapi.json | jq -r '.paths["/api/feed"].post.description'
Poll the ordered Datomic log. Pass nextT as fromT to resume. T is an inclusive native tick, encoded as decimal text.
```

Anything you work out in a terminal, you can describe to an agent in the same terms, and a description you read here is the one the agent was given.

### Console tools by group

The Console's catalogue at `/api/catalogue` is the same kind of list for its 27 tools. [Console and MCP tools](/console) counted them. This prints the whole catalogue as an index, one group per line:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -r '.groups[] as $g | "\($g): \([.tools[] | select(.group == $g) | .name] | join(", "))"'
The database: database_summary, list_accounts
Types: list_entity_types, describe_entity_type, define_entity_type, list_releases, move_live
Entities: create_entity, list_entities, read_entity
Subjects: find_subjects, read_subject, read_many_subjects
Time: read_subject_at, field_history
Questions: query
Across subjects: list_kinds, describe_kind, indexed_attributes, list_ids, ask_across_subjects
Changes: save_facts, correct_past_value, retire_fact
The feed: change_feed
Derivations: evaluate_derivation
Removal: remove_on_request
```

Each entry also carries the tool's input schema, so you can look up one tool's inputs and which of them it requires:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '.tools[] | select(.name == "field_history") | {changes, required: .inputSchema.required, inputs: (.inputSchema.properties | keys)}'
{"changes":false,"required":["attribute"],"inputs":["account","attribute","entity","kind","limit","subject"]}
```

`field_history` changes nothing and requires only `attribute`. The other inputs are the ways to name the record. Two tools in the list came up only briefly. `list_entities` lists the records of one entity type in an account, 20 at a time, for types you define as on [Manage entity types at runtime](/entity-types-at-runtime#create-records). `evaluate_derivation` evaluates a named Datalog query for one subject and returns each answer with the facts it came from, as [Reproducing a past read](/reproducing-a-past-read) uses it. The [Tool catalogue](/tools) describes both with the rest.

### The documentation as text

The documentation site has an index of its own for programs. `/llms.txt` lists every page in sidebar order with the summary from the `description` line at the top of its source, `/llms-full.txt` is the whole site as one Markdown document, and adding `.md` to any page's address returns that page as Markdown. To give an agent the whole guide and every reference page at once, give it `/llms-full.txt`.

## Feature guides

The Feature guides each take one task from start to finish, using the pages above. The last column names the Getting started page each one builds on most:

| Feature guide                                                     | What you build                                                                              | Builds on                                                   |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Reproducing a past read](/reproducing-a-past-read)               | A decision record that reads back exactly what the store held when the decision was made    | [Positions and pinned reads](/pinned-reads)                 |
| [Backdated corrections](/backdated-corrections)                   | A late pay-rate change on record, and the list of payroll runs that paid the wrong rate     | [Corrections and retirements](/corrections-and-retirements) |
| [Retries and command IDs](/retries-and-command-ids)               | A retry helper that stores a change once and returns the first save's receipt               | [Saves and receipts](/saves-and-receipts)                   |
| [Keeping another system in sync](/keeping-another-system-in-sync) | A follower that keeps a copy in step through the change feed and survives a stop or a crash | [Change feed](/change-feed)                                 |
| [Using Triplex from an agent](/using-triplex-from-an-agent)       | One agent session over MCP, from registering the tools to checking what the agent changed   | [Console and MCP tools](/console)                           |

## Cheatsheets

The cheatsheets repeat what the guide taught with the explanations taken out, for when you know what you want and need the exact spelling. Each row says what is on the page:

| Cheatsheet                                        | What is on it                                                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------------- |
| [SDK cheatsheet](/sdk-cheatsheet)                 | Every SDK call in the guide, what it returns and the error tags it can fail with |
| [Local API cheatsheet](/local-api-cheatsheet)     | All 13 playground actions with a body you can paste, the refusals and the limits |
| [Value types cheatsheet](/value-types-cheatsheet) | The eight types, their constructors, their stored shapes and what each refuses   |

## Reference and operations pages

If you read one page after the guide, make it [Architecture](/architecture). The guide taught Triplex from the outside, through what you send and what comes back. Architecture explains it from the inside, in two parts. The first is how Datomic itself works: datoms, the single transactor, the log, the indexes, storage in PostgreSQL and the peers that run queries. The second is how Triplex is built on it: how a fact is stored, what a position is, the path of a save and of each kind of read, the change feed, configuration versions, removal, every account in one database, and what happens when a process stops. After it, you can predict what a request costs and why a read pinned to a position and a valid time returns the same facts each time, apart from removal markers. The other reference pages hold the complete lists that the guide only sampled. Find the row for what you want to do:

| When you want to                                                 | Read                                                |
| ---------------------------------------------------------------- | --------------------------------------------------- |
| Understand how Triplex works on Datomic, from a save to a read   | [Architecture](/architecture)                       |
| Connect the SDK to the Datomic store                             | [SDK reference](/sdk)                               |
| See every API reply field and the retry rule for each error code | [Local API reference](/local-api)                   |
| Check every action's and tool's inputs, results and refusals     | [Tool catalogue](/tools)                            |
| Connect an agent over HTTP or standard input and output          | [MCP client connections](/agents)                   |
| Change ports, data size or memory                                | [Playground settings](/settings)                    |
| See the settings Triplex 0.1 runs with                           | [0.1 runtime settings](/profile)                         |
| See what was measured, the results, and what was not measured    | [Measured results and known limits](/current-state) |
| See what is planned after 0.1                                    | [Roadmap](/roadmap)                                 |
| Work out why the playground did not start                        | [Troubleshooting](/troubleshooting)                 |

## Limits of Triplex 0.1

Some limits came up along the way and others only show once you go past the guide's examples. They are collected here so that you can check them before you build on Triplex 0.1.

### Limits of the store

These apply to Triplex 0.1 wherever it runs:

- **All accounts share one store.** Triplex 0.1 runs on one Datomic database backed by PostgreSQL. The in-memory store the SDK examples use is for examples and tests, and it is never your production store. See [Accounts in one shared database](/architecture#accounts-in-one-shared-database).
- **A question covers one account.** No question spans accounts. See [Questions across subjects](/questions).
- **You cannot look a subject up by a protected value.** A question that filters, groups, orders, sums or lists a protected attribute is refused. Read protected values by subject ID or assertion ID. See [Protected fields and removal on request](/removal).
- **A protected field holds text only, and the first declaration must be made on a new database.** The first protection declaration is refused with `ProtectedScopeNeedsMigration` on any database that already holds a save, even when no save touched the fields you name, and existing clear values are not migrated. On a database with the per-account removal rule, attributes that have never held a value can be added later. A save of any type other than `string` to a protected field is refused with `ProtectedTypeUnsupported`. See [Protected fields and removal on request](/removal).
- **The SDK does not resubmit a save after `ProtectedAttributePending`.** Your application decides whether and when to retry. See the [SDK reference](/sdk).
- **There is no decimal type.** Keep an amount as an `integer` of the smallest unit, or as text. See [Value types](/value-types).
- **Some performance targets are open.** Several were missed or not measured. One removal at one billion records was measured, taking 179.6 ms with saves and 256 readers running, but notices after a removal have no result at that size. [Measured results and known limits](/current-state) has each target with its result.
- **Replaying the feed from an old cursor needs a recovery check.** On a database with an older, irregular journal, a cursor saved before the end of a long load has not been checked for replay. See [Measured results and known limits](/current-state).

### Limits of the playground

These belong to the playground and its Console. You usually meet them as a refusal, or as a page that stops before the end of the list. You do not have to wait for that, because most of them are bounds on inputs, and the two lists from [Lists the playground serves](#lists-the-playground-serves) carry them. This prints the bounds in the API's OpenAPI document apart from the lengths of `accountId` and `subjectId` and the position fields, whose only maximum is JavaScript's largest safe integer.

```console
$ curl --silent http://127.0.0.1:4186/openapi.json \
    | jq -r '.paths | to_entries[] | (.key | ltrimstr("/api/")) as $action
        | .value.post.requestBody.content["application/json"].schema.properties | to_entries[]
        | select(.key != "accountId" and .key != "subjectId")
        | select((.value.maximum // .value.maxLength // 1e16) < 1e15)
        | "\($action) \(.key): \(.value.maximum // .value.maxLength)"'
subjects limit: 200
feed fromT: 19
feed waitMs: 2000
save commandId: 100
duplicate commandId: 100
publish label: 80
release policyRunId: 140
release releaseId: 140
native query: 8000
load savesPerSecond: 8
load readsPerSecond: 20
load seconds: 8
```

For a text input such as `commandId` the number is a length in characters, and for a number such as `waitMs` it is the largest value accepted. The same walk over the Console's catalogue also prints the default, which is what you get when you leave the input out:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -r '.tools[] | .name as $tool | .inputSchema.properties | to_entries[]
        | select((.value.maxItems // .value.maximum // 1e16) < 1e15)
        | "\($tool) \(.key): \(.value.maxItems // .value.maximum)"
          + (if (.value.default | type) == "number" then " (default \(.value.default))" else "" end)'
define_entity_type attributes: 40
list_releases limit: 200 (default 20)
list_releases compare: 2
list_entities count: 50 (default 20)
find_subjects count: 50 (default 10)
read_many_subjects subjects: 16
field_history limit: 2000 (default 40)
query pageSize: 1000 (default 100)
change_feed limit: 1000 (default 20)
change_feed waitMs: 30000
list_kinds ceilingMs: 20000
describe_kind sample: 200 (default 24)
list_ids limit: 1000 (default 100)
list_ids ceilingMs: 60000 (default 10000)
ask_across_subjects where: 8
ask_across_subjects anyOf: 4
ask_across_subjects columns: 8
ask_across_subjects limit: 1000 (default 50)
ask_across_subjects ceilingMs: 300000
ask_across_subjects pageSubjects: 10000
```

Read the defaults before the maximums. `change_feed` returns 20 transactions unless you ask for more, and `field_history` 40 rows, so a short answer does not mean the list ended.

Not every limit is in these lists, though. How many rows a page holds when you leave out `limit`, and a few checks made inside a tool, are only in the code. One of them is tighter than its list says: `change_feed` accepts a `limit` up to 1,000, but without `summary` it returns at most 200 transactions a page. The `subjects` action is an example. Its schema says only that `limit` may be 200 at most. `wide-2` has 160 subjects, so leave `limit` out and see where the page stops:

```console
$ api subjects '{"accountId":"wide-2"}' | jq -c '{returned: (.records | length), nextOffset}'
{"returned":100,"nextOffset":100}
```

A page holds 100 subjects by default, and `nextOffset` says there is more. When a Console tool cuts a list short, it tells you in the reply. Ask `field_history` for one row of subject 1's note:

```console
$ tool field_history '{"account":"deep-1","subject":1,"kind":"root","attribute":":subject/note","limit":1}' \
    | jq -c '{rowsShown, totalRows}'
{"rowsShown":"the newest 1 of 11","totalRows":11}
```

You got 1 row and learned that there are 11, without a second call. The `kind` input here says which of the subject's records to read: `root` is the subject's root record, and the tool also takes `profile` and `task`, its default. It is not the ID prefix that questions across subjects call a kind. `native` does the same with `totalRows` and `truncated`. This table collects every limit, including the ones only the code holds. The last column says whether the lists above show it, so you know which ones you can look up and which you have to remember:

| Limit                                     | Value                                                                         | In a list above   |
| ----------------------------------------- | ----------------------------------------------------------------------------- | ----------------- |
| Request body to an action                 | 96,000 bytes, refused with `RequestTooLarge`                                  | No                |
| Request body to a Console tool            | 1,048,576 characters as JavaScript counts them (UTF-16 code units, not bytes) | No                |
| Subjects per `subjects` page              | 100 by default, 200 at most with `limit`                                      | The 200 only      |
| Saves per `history` page                  | 24                                                                            | No                |
| Log entries per `feed` page               | 40, with `waitMs` up to 2,000                                                 | The `waitMs` only |
| Transactions per `change_feed` page       | 20 by default, 200 at most, 1,000 with `summary`                              | Says 1,000        |
| Rows returned by `native`                 | 200, with `truncated` set when there were more                                | No                |
| Length of a `native` query                | 8,000 characters                                                              | Yes               |
| Fields the `save` action can change       | `:subject/note`, `:subject/role` and `:subject/status`                        | Yes               |
| Changes in one `save_facts` call          | 20                                                                            | No                |
| Subjects in one `read_many_subjects` call | 16                                                                            | Yes               |
| Rows from `field_history`                 | The newest 40 by default, 2,000 at most, returned oldest first                | Yes               |
| Console tools that change data, over HTTP | Accepted only from the Console's own page                                     | No                |
| Addresses                                 | `127.0.0.1` only                                                              | No                |
| Data after `pnpm playground stop`         | Deleted, together with anything you saved                                     | No                |

The refusal for a Console tool that changes data, `OriginRequired`, is shown in [Tools that change data](/console#tools-that-change-data), and the size refusal in [Error codes](/error-codes).

That is the whole guide. When something behaves differently from what you expected, start with the `code` in the reply and [Error codes](/error-codes), then the reference page for the surface you were using.
