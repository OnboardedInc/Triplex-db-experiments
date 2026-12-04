# Triplex DB

Triplex is a TypeScript fact store that keeps what was known about a subject and when, in one Datomic database with PostgreSQL storage. This is the internal 0.1 release for engineers at Onboarded.

You need Git, Node.js 22.18 or newer, pnpm 10.11.0, and Docker. Start Docker and open a terminal at the root of your clone.

Start the playground with one command.

```sh
pnpm playground start
```

The first start needs internet access. It installs dependencies, builds the playground, and loads invented data. It prints the Triplex Console address, the local API address, and the command to add the Console's MCP server to Claude Code. Keep the terminal open.

If a port is busy, pass `0` to pick a free one. Use `--port` for the API, `--console-port` for the Console, or `--write-port` and `--read-port` for the gateways.

Stop the playground from a second terminal in the same checkout.

```sh
pnpm playground stop
```

Stop removes the playground's database, containers, volumes, network, and built image. It closes the Console and local API.

Start with the [playground guide](docs/getting-started.md). The [docs home](docs/index.md) links to the guided examples and the [reference index](docs/reference-index.md) for the TypeScript SDK, local API, Console and MCP tools. To read the hosted docs, sign in with the one-time code sent to your Onboarded email address. [Triplex DB docs](https://triplexdb.pages.dev/)

## In this repository

| Path                                           | What it contains                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| [`packages/`](packages/)                       | The TypeScript packages and Datomic gateway.                                    |
| [`examples/playground/`](examples/playground/) | The local launcher, API, and invented data.                                     |
| [`examples/console/`](examples/console/)       | The browser Console for reading, editing, and asking questions across subjects. |
| [`examples/demo-mcp/`](examples/demo-mcp/)     | The Console's tool API and MCP server.                                          |
| [`docs/`](docs/)                               | The docs source and examples.                                                   |

## Known limits in 0.1

- Pinned reads at 256 readers missed the throughput target at both database sizes.
- Current subject reads missed the 25 ms p99 target in the measured runs.
- Apply policy to account exceeded the live save latency target in the fresh test.
- Recovery from older feed cursors in the one-billion-record database still needs a test.
- The store reads protected values by subject or assertion ID on supported routes. Lookup by value is unavailable.

[Measured results and known limits](docs/current-state.md)

[`SOURCE`](SOURCE) records the lab commit that produced this checkout. [`NOTICE.md`](NOTICE.md) lists third-party attribution.
