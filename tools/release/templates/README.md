# Triplex

Triplex stores facts about a subject and lets you read what was known at a particular commit. This internal release uses Datomic with PostgreSQL.

Install Git, Node.js 22.18 or newer, and pnpm 10.11.0. Start Docker, then run this from the root of your clone:

```sh
pnpm playground start
```

Use the printed console URL, API endpoint, or MCP settings to try the synthetic dataset. From another terminal in the checkout, run `pnpm playground stop` to remove the local instance.

See [Getting started](docs/getting-started.md), the [current state and known limits](docs/current-state.md), and [third-party attribution](NOTICE.md).
