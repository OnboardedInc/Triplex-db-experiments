---
description: What Triplex is, how to start the playground, and how to run the two kinds of example that the guide uses.
---

# Introduction

By the end of this page you will have a Triplex playground running on your machine and you will have read from it twice, once with curl and once with the TypeScript SDK. Every later page uses those two tools, so getting them working now saves you time on all of them.

Triplex is a fact store. In an ordinary table, saving a new status overwrites the old one and yesterday's answer is gone. Triplex keeps every value it was ever given, with the dates each value applied and the moment it was recorded. That means you can ask two questions a table cannot answer: what was true on a given date, and what did we have on record at the time we made a decision.

Version 0.1 is an internal release. It keeps all accounts in one Datomic database, with PostgreSQL storing the records on disk.

## Requirements

Triplex 0.1 is delivered as a private source checkout. Ask the release team for the repository URL and the release revision, clone the repository and check out that revision. You need these four things installed:

| Requirement | Version or state           |
| ----------- | -------------------------- |
| Git         | Available in your terminal |
| Node.js     | 22.18 or newer             |
| pnpm        | 10.11.0                    |
| Docker      | Running locally            |

The hosted documentation accepts Onboarded email addresses only. You sign in with a one-time code sent to your email address.

## Start the playground

The playground is a local copy of the store, loaded with invented data. It gives you a browser Console and a JSON API to try things against, and you can delete it when you are done.

1. Open a terminal at the root of your clone.
2. Start the playground.

   ```sh
   pnpm playground start
   ```

3. Keep that terminal open and wait for the connection lines.

The first start takes a while, because it installs and builds the workspace, downloads Datomic, prepares the Docker images and writes the invented data. When it is ready, the launcher prints the addresses you will use. Here is what each line is for:

| Startup line          | Default address                      | What you use it for                                                            |
| --------------------- | ------------------------------------ | ------------------------------------------------------------------------------ |
| `Triplex Console:`    | `http://127.0.0.1:4187/`             | The browser Console.                                                           |
| `Triplex playground:` | `http://127.0.0.1:4186/`             | The local API that the curl examples call.                                     |
| `OpenAPI:`            | `http://127.0.0.1:4186/openapi.json` | The list of API actions and their inputs.                                      |
| `MCP:`                | `http://127.0.0.1:4186/mcp`          | A connection for an agent. We set one up in [Console and MCP tools](/console). |
| `claude mcp add`      | `triplex-playground-console`         | The command that registers the Console tools with an agent.                    |

If a line never appears, [Troubleshooting](/troubleshooting) goes through the startup messages one by one. If a port is already taken on your machine, you can pick another one with the options in [Playground settings](/settings).

## First read with curl

The local API takes JSON over HTTP. Each operation is called an action, and you call an action with a `POST` to `/api/<action>`. We will call the API on almost every page, so we define two small shell functions and one variable once. Paste these into your terminal:

```sh
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001"}'
```

`api` calls a playground action and `tool` calls a Console tool. `S` names the subject we follow through the whole guide. The playground's data uses names that start with `:person/`. Read them as fields of a subject. The API's `people` action and `personId` field follow the same naming. The examples also pipe replies through [jq](https://jqlang.org) to pick out the part we are looking at, so install it if you do not have it.

First, check that the playground has finished loading:

```console
$ curl --silent http://127.0.0.1:4186/health
{"ready":true}
```

Now ask for the first three subjects of the account `deep-1`:

```console
$ api people '{"accountId":"deep-1","limit":3}' | jq -c '.records[]'
{"id":"acct/deep-1/pl:00000001","name":"Vexari 03EWC01"}
{"id":"acct/deep-1/pl:00000002","name":"Vexari 0X0D6Z7"}
{"id":"acct/deep-1/pl:00000003","name":"Vexari 0SBYL5N"}
```

Each line is one subject with its ID and an invented name.

We asked for three with `limit`. Change one thing and ask for the next two instead:

```console
$ api people '{"accountId":"deep-1","limit":2,"offset":3}' | jq -c '.records[]'
{"id":"acct/deep-1/pl:00000004","name":"Vexari 11N2GNJ"}
{"id":"acct/deep-1/pl:00000005","name":"Vexari 0UEXR60"}
```

We used jq to show only `records`, but every reply carries more than that. Look at the top-level fields of the same reply:

```console
$ api people '{"accountId":"deep-1","limit":3}' | jq -c 'keys'
["nextOffset","ok","position","receipt","records","timings"]
$ api people '{"accountId":"deep-1","limit":3}' \
    | jq -c '{ok, position, receipt, nextOffset}'
{"ok":true,"position":89,"receipt":null,"nextOffset":3}
```

Every reply has `ok`, `records`, `receipt`, `position` and `timings`. Notice `position`: it is 89 on a freshly started playground, and it tells you exactly which state of the database this answer was read from. Later pages use that number to read the same state again, long after the data has changed. We get there in [Positions and pinned reads](/pinned-reads). `timings` says how long each part took, and your numbers will differ from ours.

It is easy to forget the content type when you write the curl command by hand. Try it without our `api` function:

```console
$ curl --silent -d '{}' http://127.0.0.1:4186/api/accounts | jq -c '.error'
{"code":"UnsupportedContentType","message":"Use application/json"}
```

The API refuses the request with HTTP status 415 and tells you what to send. Refusals always have this shape, a `code` for your program and a `message` for you, and [Error codes](/error-codes) lists all of them.

## First read with the TypeScript SDK

The software development kit (SDK) is the TypeScript library your application uses to save and read facts. In this guide the SDK examples run against a store held in memory. That keeps them fast, they need no Docker, and they cannot change your playground, so you can run them as often as you like.

Here is a complete program. It saves three facts about a subject and reads them back:

<<< @/snippets/guide/first-facts.ts

Three names in it are new. `Triples` is the SDK's service for saving and reading facts. `KvTriples.layer` supplies the in-memory store. The SDK is built on [Effect](https://effect.website), which is why the program is a value that we hand to `Effect.runPromise` at the end.

Run it from the repository root after `pnpm install --frozen-lockfile`:

```console
$ node_modules/.bin/tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/first-facts.ts
{"attribute":":person/account","value":{"type":"ref","value":"acct/deep-1/directory"}}
{"attribute":":person/name","value":{"type":"string","value":"Vexari 03EWC01"}}
{"attribute":":person/status","value":{"type":"string","value":"Review"}}
```

We saved three facts and got three back, each with its attribute and a typed value. Every SDK example in the guide is a file under `docs/snippets/guide/` and runs with this same command. From here on we show only the lines that matter, a few at a time, with what they print. The repository type-checks all of these files with `pnpm docs:check`, so they stay correct as the SDK changes.

## Stop the playground

When you are finished for the day, stop the playground from a second terminal in the same checkout:

```sh
pnpm playground stop
```

Stopping removes the run's Docker containers, volumes, network and built image. That deletes the local database and any edits you made, so copy out any receipt or reply you want to keep first. The command prints `Stopped the playground and removed its database.` when it is done.

Leave it running for now. Next we look at what those two reads actually returned, in [Subjects and facts](/concepts).
