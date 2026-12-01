---
description: Clone the private source, start the local playground and remove its database when you finish.
---

# Clone, start and stop the playground

Triplex 0.1 ships as a private source checkout. Get the repository URL and release revision from
the release team. Clone the repository and check out that revision. This release is distributed
through the checkout only.

| Requirement | Version or state           |
| ----------- | -------------------------- |
| Git         | Available in your terminal |
| Node.js     | 22.18 or newer             |
| pnpm        | 10.11.0                    |
| Docker      | Running locally            |

## Start the Console and local API

1. Open a terminal at the root of your clone.
2. Start the playground.

   ```sh
   pnpm playground start
   ```

3. Keep that terminal open. Use the connection lines when they appear.

The first start installs and builds the workspace from its pinned lockfile, the file that
specifies the dependency versions. The launcher downloads and checks the Datomic distribution
and prepares the Docker images. It seeds the database by writing the small invented data set
from the checkout, then builds the question index for names and statuses before the Console opens.
The lab run indexed 436 entries at position 89. That step took about 0.11 seconds.

The lab run with assigned ports printed these lines.

| Startup line          | What to use it for                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| `Triplex Console:`    | Open the browser Console.                                                                              |
| `Triplex playground:` | Use this address for the local application programming interface (API) or the compact playground page. |
| `OpenAPI:`            | Read the machine-readable list of operations and their inputs, such as the fields for `current`.       |
| `MCP:`                | Connect a [Model Context Protocol client](/agents) to the playground actions over HTTP.                |
| `claude mcp add`      | Register the separate Console tools [over standard input and output](/agents).                         |

[Read a subject through the local API](/local-api) · [Diagnose startup](/troubleshooting)

## Stop the playground and remove its data

1. Save any receipt or response you want to keep.
2. Open a second terminal in the same checkout.
3. Stop the playground.

   ```sh
   pnpm playground stop
   ```

The lab stop printed `Stopped the playground and removed its database.` Both local addresses
stopped responding. The lists of the run's Docker containers, volumes, network and built image
were empty. A second stop with no active run prints `The playground is stopped.`

Stopping removes the local database and your edits. A Docker volume is where the database keeps
its files for that run.

## To confirm at the release candidate

- Start from a clean clone of the private release on an ordinary laptop with Docker and no lab
  reservation. Confirm that the default addresses and connection lines match the release launcher.
- Stop that run and confirm the message and the deletion of its local database and Docker resources.
