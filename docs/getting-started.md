---
description: Clone the private source, start the local playground and remove its database when you finish.
---

# Clone, start and stop the playground

Triplex 0.1 ships as a private source checkout. Get the repository URL and release revision from
the release team, then clone that source and check out the supplied revision. There is no package
registry distribution for this release.

| Requirement | Version or state           |
| ----------- | -------------------------- |
| Git         | Available in your terminal |
| Node.js     | 22.18 or newer             |
| pnpm        | 10.11.0                    |
| Docker      | Running locally            |

## Start the console and local API

1. Open a terminal at the root of your clone.
2. Start the playground.

   ```sh
   pnpm playground start
   ```

3. Keep that terminal open. Look for the connection lines after startup.

The first start installs workspace dependencies from the pinned lockfile and builds the workspace.
It also downloads and checks the Datomic distribution and prepares Docker images. The small invented
data set is in the checkout. After the services start, the launcher seeds the database by writing
those starting facts.

| Startup line          | What to use it for                                                                 |
| --------------------- | ---------------------------------------------------------------------------------- |
| `Triplex Console:`    | Open the browser console.                                                          |
| `Triplex playground:` | Use this base address for the local API and the playground's compact browser view. |
| `OpenAPI:`            | Read the machine-readable list of API operations and their inputs.                 |
| `MCP:`                | Connect a Model Context Protocol client to the playground tools over HTTP.         |
| `claude mcp add`      | Register the separate Console tools over standard input and output.                |

The line labels come from the launcher and were observed on the clean-clone branch under a lab
reservation by its builder. An ordinary Docker laptop start, with the exact addresses and output
from the private source release, is to confirm at the release candidate.
[Local API](/local-api) · [Connect an MCP client](/agents) · [Troubleshooting](/troubleshooting)

## Stop the playground and remove its data

1. Open a second terminal in the same checkout.
2. Stop the playground.

   ```sh
   pnpm playground stop
   ```

Stop closes the browser and API servers and removes the run's Docker containers, volumes, network,
and built Datomic image. It removes the temporary run directory and the local database, including
your playground edits. Keep any receipt or response you want to inspect later before you stop.

The command prints `The playground is stopped.` if there is no run. A successful live stop prints
`Stopped the playground and removed its database.` Live cleanup on the private source release is
to confirm at the release candidate.
