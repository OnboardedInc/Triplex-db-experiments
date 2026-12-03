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

The Console and API listen on IPv4 loopback. The launcher prints the default ports and the paths below.

| Startup line          | Default address or command              | What to use it for                                                    |
| --------------------- | --------------------------------------- | --------------------------------------------------------------------- |
| `Triplex Console:`    | Port `4187`, path `/`                   | Open the browser Console.                                             |
| `Triplex playground:` | Port `4186`, path `/`                   | Use the local API or the compact playground page.                     |
| `OpenAPI:`            | Port `4186`, path `/openapi.json`       | Read the list of API operations and their inputs.                     |
| `MCP:`                | Port `4186`, path `/mcp`                | Connect a [Model Context Protocol client](/agents) over HTTP.         |
| `claude mcp add`      | `triplex-playground-console` tool group | Register the Console tools [over standard input and output](/agents). |

[Read a subject through the local API](/local-api) · [Diagnose startup](/troubleshooting)

## Stop the playground and remove its data

1. Save any receipt or response you want to keep.
2. Open a second terminal in the same checkout.
3. Stop the playground.

   ```sh
   pnpm playground stop
   ```

The stop command closes both local listeners and removes the run's Docker containers, volumes,
network and built image. This deletes the local database and your edits. The command prints
`Stopped the playground and removed its database.` after cleanup. A stop with no active run
prints `The playground is stopped.`
