---
description: What Triplex is, how to start the playground, and how to run the two kinds of example this guide uses.
---

# Introduction

This page says what Triplex is, starts the playground, and runs one read with each of the two tools the guide uses. Every later page builds on it.

Triplex is a fact store. It keeps facts about subjects, remembers every earlier value, and can answer what was true on a date and what the store knew at an earlier point. Version 0.1 is an internal release that keeps all accounts in one Datomic database, with PostgreSQL storing the records on disk.

## What you need

Triplex 0.1 ships as a private source checkout. Get the repository URL and release revision from the release team, clone the repository and check out that revision.

| Requirement | Version or state           |
| ----------- | -------------------------- |
| Git         | Available in your terminal |
| Node.js     | 22.18 or newer             |
| pnpm        | 10.11.0                    |
| Docker      | Running locally            |

The hosted documentation accepts Onboarded email addresses only. Sign in with the one-time code sent to your email address.

## Start the playground

The playground is a local copy of the store loaded with invented data. It runs a browser Console and a local JSON API from one checkout.

1. Open a terminal at the root of your clone.
2. Start the playground.

   ```sh
   pnpm playground start
   ```

3. Keep that terminal open. Use the connection lines when they appear.

The first start installs and builds the workspace, downloads and checks the Datomic distribution, prepares the Docker images and writes the small invented data set. The launcher then prints these lines.

| Startup line          | Default address                      | What to use it for                                       |
| --------------------- | ------------------------------------ | -------------------------------------------------------- |
| `Triplex Console:`    | `http://127.0.0.1:4187/`             | Open the browser Console.                                |
| `Triplex playground:` | `http://127.0.0.1:4186/`             | Call the local API.                                      |
| `OpenAPI:`            | `http://127.0.0.1:4186/openapi.json` | Read the list of API actions and their inputs.           |
| `MCP:`                | `http://127.0.0.1:4186/mcp`          | Connect a [Model Context Protocol client](/agents).      |
| `claude mcp add`      | `triplex-playground-console`         | Register the Console tools for an [MCP client](/agents). |

If a line does not appear, see [Troubleshooting](/troubleshooting). To change a port, see [Settings](/settings).

## Run a first read with curl

The local API accepts JSON over HTTP. Each operation is called an action, and every action is a `POST` to `/api/<action>`. The examples in this guide use the default address.

Check that the playground is ready.

```sh
curl --silent http://127.0.0.1:4186/health
```

```text
{"ready":true}
```

List the first three subjects of the account `deep-1`.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","limit":3}' \
  http://127.0.0.1:4186/api/people
```

Output from the fresh small data set, reformatted:

```text
{
  "records": [
    { "id": "acct/deep-1/pl:00000001", "name": "Vexari 03EWC01" },
    { "id": "acct/deep-1/pl:00000002", "name": "Vexari 0X0D6Z7" },
    { "id": "acct/deep-1/pl:00000003", "name": "Vexari 0SBYL5N" }
  ],
  "receipt": null,
  "position": 89,
  "nextOffset": 3,
  "ok": true,
  "timings": {
    "totalMs": 9.298707999289036,
    "clientMs": 0.08349609375,
    "gatewayMs": 3.200927734375,
    "transactorMs": null,
    "storageMs": null,
    "peerWaitMs": null,
    "traceId": "7536bc78dc5fd09000000000000000d5"
  }
}
```

Every reply has `ok`, `records`, `receipt`, `position` and `timings`. Later pages explain each one when it first matters, and they leave `timings` out of the printed output. Your timing numbers and trace IDs will differ.

The action is named `people` and the input field is named `personId` for historical reasons in this data set. Both refer to subjects.

A request without the JSON content type is refused.

```sh
curl --silent -d '{}' http://127.0.0.1:4186/api/accounts
```

```text
{"ok":false,"records":[],"receipt":null,"position":null,"timings":{...},"error":{"code":"UnsupportedContentType","message":"Use application/json"}}
```

The reply has HTTP status 415. [Errors](/errors) lists every code.

## Run a first read with the TypeScript SDK

The software development kit (SDK) is the TypeScript library an application uses to save and read facts. Its examples in this guide run against a store held in memory, so they need no Docker and leave the playground untouched.

<<< @/snippets/guide/first-facts.ts

`Triples` is the SDK's service for saving and reading facts. `KvTriples.layer` supplies the in-memory store. The SDK is built on [Effect](https://effect.website), so a program is a value that you run with `Effect.runPromise`.

Run the example from the repository root after `pnpm install --frozen-lockfile`.

```sh
node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/first-facts.ts
```

```text
{"attribute":":person/account","value":{"type":"ref","value":"acct/deep-1/directory"}}
{"attribute":":person/name","value":{"type":"string","value":"Vexari 03EWC01"}}
{"attribute":":person/status","value":{"type":"string","value":"Review"}}
```

Every SDK example in the guide is a file under `docs/snippets/guide/` and runs the same way. The repository type-checks these files with `pnpm docs:check`.

## Stop the playground

1. Save any receipt or response you want to keep.
2. Open a second terminal in the same checkout.
3. Stop the playground.

   ```sh
   pnpm playground stop
   ```

Stopping removes the run's Docker containers, volumes, network and built image. This deletes the local database and your edits. The command prints `Stopped the playground and removed its database.` after cleanup.

## Next

[Subjects and facts](/concepts) explains what the two reads above returned.
