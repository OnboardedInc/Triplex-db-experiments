---
description: What Triplex is, how to start the playground, and how to run the curl examples and the SDK examples that the guide uses.
---

# Introduction

This page explains what Triplex is, how to start the playground, and how to run a read with curl and with the TypeScript SDK. Every later page uses these two tools.

Triplex is a fact store. It stores facts about subjects and keeps every earlier value. It can return the values that applied on a date and the values that the store had recorded at an earlier point. Version 0.1 is an internal release that keeps all accounts in one Datomic database, with PostgreSQL storing the records on disk.

## Requirements

Triplex 0.1 is delivered as a private source checkout. Get the repository URL and release revision from the release team, clone the repository and check out that revision.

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

3. Keep that terminal open, and wait for the launcher to print the connection lines described below.

The first start installs and builds the workspace, downloads and checks the Datomic distribution, prepares the Docker images and writes the small invented data set. The launcher then prints these lines.

| Startup line          | Default address                      | What to use it for                                                                          |
| --------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `Triplex Console:`    | `http://127.0.0.1:4187/`             | Open the browser Console.                                                                   |
| `Triplex playground:` | `http://127.0.0.1:4186/`             | Call the local API.                                                                         |
| `OpenAPI:`            | `http://127.0.0.1:4186/openapi.json` | Read the list of API actions and their inputs.                                              |
| `MCP:`                | `http://127.0.0.1:4186/mcp`          | Connect a Model Context Protocol client, as described in [MCP client connections](/agents). |
| `claude mcp add`      | `triplex-playground-console`         | Register the Console tools for an agent, as described in [MCP client connections](/agents). |

If a line does not appear, [Troubleshooting](/troubleshooting) lists the startup messages and their causes. The options that change a port are listed in [Playground settings](/settings).

## First read with curl

The local API accepts JSON over HTTP. Each operation is called an action, and every action is a `POST` to `/api/<action>`. The examples in this guide use the default address.

The following request checks that the playground is ready.

```sh
curl --silent http://127.0.0.1:4186/health
```

```text
{"ready":true}
```

The next request lists the first three subjects of the account `deep-1`.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","limit":3}' \
  http://127.0.0.1:4186/api/people
```

The fresh small data set returns the following output, which is reformatted here.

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

Every reply has `ok`, `records`, `receipt`, `position` and `timings`. Later pages explain each field where an example first uses it, and they omit `timings` from the printed output. The timing numbers and trace IDs in your replies will differ.

The action is named `people` and the input field is named `personId` because this data set kept its earlier names. Both names refer to subjects.

The API refuses a request that does not set the JSON content type.

```sh
curl --silent -d '{}' http://127.0.0.1:4186/api/accounts
```

```text
{"ok":false,"records":[],"receipt":null,"position":null,"timings":{...},"error":{"code":"UnsupportedContentType","message":"Use application/json"}}
```

The reply has HTTP status 415. Every code that the API returns is listed in [Error codes](/error-codes).

## First read with the TypeScript SDK

The software development kit (SDK) is the TypeScript library an application uses to save and read facts. The SDK examples in this guide run against a store held in memory, so they do not need Docker and they do not change the playground.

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

Every SDK example in the guide is a file under `docs/snippets/guide/`, and each file runs with the same command. The repository type-checks these files with `pnpm docs:check`.

## Stop the playground

1. Save any receipt or response you want to keep.
2. Open a second terminal in the same checkout.
3. Run the stop command.

   ```sh
   pnpm playground stop
   ```

The stop command removes the run's Docker containers, volumes, network and built image, which deletes the local database and your edits. The command prints `Stopped the playground and removed its database.` after cleanup.

## Next page

The next page is [Subjects and facts](/concepts). It defines the terms that describe what the two reads on this page returned.
