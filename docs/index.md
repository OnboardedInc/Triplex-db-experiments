---
description: Try the Triplex 0.1 fact store with invented data in the local playground.
---

# What you can try in 0.1

Triplex 0.1 stores facts about subjects, such as the status of an invented onboarding record. A
subject is the record those facts describe. All accounts share one Datomic database, and Datomic
uses PostgreSQL to store its records on disk.

The playground starts a browser console and a local application programming interface (API) from
one source checkout. It includes a small invented data set. A larger optional release data set may
come later. Get the private source from the release team and follow the local setup steps.
[Getting started](/getting-started)

## Try one subject

1. Open the address labeled **Triplex Console** in the startup output.
2. Select account `deep-1` and subject `1`. The local API uses `person:deep-1:0000001` for the
   same subject.
3. Read the current note, try a change and inspect its receipt. A receipt is the confirmation of a
   saved change and includes the position of that save. [Console tour](/console)

The fixture identity was checked from the shipped data. The full console walkthrough is to confirm
at the release candidate.

## Find the guide for your work

| If you are                                                       | Start here                                                                                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| An engineer trying the TypeScript software development kit (SDK) | [Model a subject, save facts and read the receipt](/sdk)                                                            |
| Exploring the data in your browser                               | [Find a subject and inspect a change](/console)                                                                     |
| Connecting an agent to the playground                            | [Call the local JSON API](/local-api) or [Connect an MCP client](/agents)                                           |
| Operating or reviewing the release                               | [Architecture](/architecture), [Shipped profile](/profile), and [Measured results and known limits](/current-state) |
