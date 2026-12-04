---
description: Start the playground, read one subject from it with curl, the Console tools and the TypeScript SDK, and learn what every reply carries.
---

# Introduction

By the end of this page you will have a playground running on your machine with a real Datomic database inside it. You will read a subject from the playground with curl and the Console's tools, then use the TypeScript SDK to save and read facts for the same subject ID in an in-memory store. Almost every later page in this guide is a series of commands of those three kinds, so once they work here, you can run nearly all the examples that follow. Where a later example needs something more, such as a browser step, a Datomic gateway or an extra argument to an SDK file, its page says so.

Triplex is a fact store, and the main thing this guide shows you is that every field keeps its own history: each value the field has held, the dates that value applied to, and the save that stored it. If you have mostly worked with SQL tables or a document store, you expect a save to replace what was there: set a status to `Active` and the old `Review` is gone, unless someone designed an audit table and every code path remembers to write to it. In Triplex there is no audit table to design. A save adds the new value as a separate fact, with its own dates and the number of the save that recorded it, and leaves the old one stored. That is what lets you ask two questions an ordinary table cannot answer on its own: what was true on a given date, and what did we have on record when we made a decision.

You will check this on your own playground before the end of this page, in [Reading an earlier state](#reading-an-earlier-state). One read there returns our first subject's status as `Review` at an earlier position and `Active` today, both from the same database, and the subject's journal then names save 85 as the save that made the change. The one deliberate exception is a removal on request, which replaces a protected value with a marker; it has its own page, [Protected fields and removal on request](/removal).

Triplex 0.1 is an internal version for engineers at Onboarded. It keeps every account in one Datomic database, and Datomic keeps its data in PostgreSQL. The playground runs those same parts in Docker on your machine, so the replies shown here come from a real Datomic database.

## Requirements

To get Triplex 0.1, clone the repository and check out the revision your team uses. Then check that you have the tools below. The last column says what each one is for, so that an error from one of them later makes sense.

| Requirement | Version or state        | What the guide uses it for                                                                                                    |
| ----------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Git         | Any recent version      | Cloning the repository.                                                                                                       |
| Node.js     | 22.18 or newer          | Running the playground launcher, a TypeScript file that Node runs directly. Node does that without extra flags from 22.18 on. |
| pnpm        | 10.11.0                 | Installing the workspace. The repository names this exact version.                                                            |
| Docker      | Running on this machine | Running the database. The launcher refuses a Docker daemon on another machine.                                                |
| jq          | Any recent version      | Picking out the part of each JSON reply that an example is about.                                                             |

The two version numbers that matter are Node's and pnpm's, so check those first. Ours were:

```console
$ node --version
v22.23.1
$ pnpm --version
10.11.0
```

A higher Node version is fine. The repository's `package.json` only asks for Node 22, but `pnpm playground` runs the launcher's TypeScript file with plain `node`, and Node does that by default only from 22.18 on. An older Node 22 gives no warning about its version when you install the workspace, and fails later, when you start the playground.

If you are reading these pages on the hosted documentation site, you signed in with a one-time code sent to your Onboarded email address. The site accepts Onboarded addresses only.

## Starting the playground

The playground is a complete Triplex stack on your machine, loaded with invented data: five accounts and 192 subjects in all. Because it is yours and the data is invented, you can try anything against it and delete it when you are done. The data comes from a file checked into the repository, and the launcher refuses the file if its checksum does not match. Every fresh playground starts with the same fixture values. Timings and generated fact and transaction IDs vary between runs.

Open a terminal at the root of your clone and start it:

```sh
pnpm playground start
```

Leave that terminal open. The launcher stays in the foreground while the playground runs. If it exits abruptly, without its usual cleanup, it can leave its Docker containers and data behind. Every start takes a while, because it installs and builds the workspace packages, downloads Datomic, builds a Docker image, starts the containers and writes the invented data. Early on it prints `Starting the Datomic stack and loading synthetic data…`. The playground is ready when it prints the lines below. You will use the first one, the local API, on almost every page, and the Console line on a few:

| Startup line          | Default address                      | What it is for                                                                                                    |
| --------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `Triplex playground:` | `http://127.0.0.1:4186`              | The local API. Most examples in this guide call it.                                                               |
| `OpenAPI:`            | `http://127.0.0.1:4186/openapi.json` | The list of every API action and the inputs it takes, in a form other programs can read.                          |
| `MCP:`                | `http://127.0.0.1:4186/mcp`          | The same API actions, offered to an AI agent over the Model Context Protocol.                                     |
| `Triplex Console:`    | `http://127.0.0.1:4187/`             | The Console, a browser app for looking through the same data.                                                     |
| `claude mcp add ...`  | none                                 | A command you can paste to give Claude Code the Console's tools. We do that in [Console and MCP tools](/console). |

Both servers listen on `127.0.0.1` only, so nobody else on your network can reach them. Here is how the pieces connect. The bottom row is the SDK examples you will run later, which do not use the playground at all:

<svg role="img" viewBox="0 0 760 300" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>The playground's parts: your terminal and browser reach the local API and the Console, both of which use the same Datomic database in Docker, while SDK examples use their own in-memory store</title>
  <defs>
    <marker id="gs-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <rect x="515" y="15" width="230" height="200" rx="8" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="530" y="205" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Docker containers</text>
  <rect x="20" y="40" width="190" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="115" y="61" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Your terminal</text>
  <text x="115" y="79" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">api and tool (curl)</text>
  <rect x="20" y="130" width="190" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="115" y="151" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Your browser</text>
  <text x="115" y="169" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">the Console page</text>
  <rect x="20" y="235" width="190" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="115" y="256" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">An SDK example</text>
  <text x="115" y="274" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">run with tsx</text>
  <rect x="270" y="40" width="200" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="370" y="61" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Playground API</text>
  <text x="370" y="79" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">127.0.0.1:4186</text>
  <rect x="270" y="130" width="200" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="370" y="151" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Console</text>
  <text x="370" y="169" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">127.0.0.1:4187</text>
  <rect x="270" y="235" width="200" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="370" y="256" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">In-memory store</text>
  <text x="370" y="274" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">KvTriples.layer</text>
  <rect x="530" y="40" width="200" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="630" y="61" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Datomic gateways</text>
  <text x="630" y="79" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">write :8486, read :8487</text>
  <rect x="530" y="130" width="200" height="50" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="630" y="151" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Datomic transactor</text>
  <text x="630" y="169" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">and PostgreSQL</text>
  <line x1="210" y1="60" x2="266" y2="60" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#gs-arrow)"/>
  <line x1="210" y1="78" x2="266" y2="140" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#gs-arrow)"/>
  <line x1="210" y1="160" x2="266" y2="160" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#gs-arrow)"/>
  <line x1="470" y1="65" x2="526" y2="65" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#gs-arrow)"/>
  <line x1="470" y1="150" x2="526" y2="80" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#gs-arrow)"/>
  <line x1="630" y1="90" x2="630" y2="126" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#gs-arrow)"/>
  <line x1="210" y1="260" x2="266" y2="260" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#gs-arrow)"/>
  <text x="490" y="255" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Starts empty on every run.</text>
  <text x="490" y="273" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Never reaches the playground.</text>
</svg>

Follow the arrows from the top two boxes on the left: the local API and the Console both end at the same Datomic database, so they read the same facts, not copies. You will check that with a fact ID further down. The bottom row has no arrow into Docker. An SDK example brings its own store, held in memory, which is why the SDK examples in this guide can save as much as they like without touching the data you are exploring.

Four things can go wrong at this step:

- **A run is already there.** If you start the playground while one is running, the launcher stops with `The playground already has a run. Use pnpm playground stop first.` You see the same message after a run that was killed without cleaning up. `pnpm playground stop` usually clears that too, and deletes what the old run left; [A run folder left by a stopped launcher](/troubleshooting#a-run-folder-left-by-a-stopped-launcher) shows the check to make first.
- **A port is taken.** For the API or a gateway port, the launcher prints `A playground port is in use. Pass 0 to the relevant option: --port (API), --console-port, --write-port, or --read-port.` With `0`, it picks a free port and prints it in the startup lines. Use that port wherever this guide writes `4186` or `4187`. A taken Console port ends the start with `The Triplex Console exited during startup` instead, as [The Console port](/troubleshooting#the-console-port) explains.
- **Docker points at another machine.** If your Docker context or `DOCKER_HOST` names a daemon somewhere else, the launcher stops with `Choose a Docker daemon on this machine`. Switch to a local context and start again.
- **The data is still loading.** The API starts listening before the data is in. Until loading finishes, it refuses a correctly sent action with the code `Starting`; a request with another mistake, such as a missing content type, gets that mistake's code first, as [Starting while the playground loads](/troubleshooting#starting-while-the-playground-loads) shows. Wait for the startup lines before you send anything.

Those port options are on the launcher's own list of commands, which it prints when you run it with no command at all. Nothing starts when you do this, so it is safe to try at any time. The `-s` keeps pnpm from printing its own header first:

```console
$ pnpm -s playground
pnpm playground start [--port 4186] [--console-port 4187] [--write-port 8486] [--read-port 8487] [--memory-scale 1|2|4] [--larger | --tier NAME [--data SOURCE] [--replay]]
pnpm playground stop
pnpm playground snapshot --tier NAME --deep N --daily N|scaled|real --out DIRECTORY [--collect] [--min-bytes N] [--max-bytes N] [--memory-scale 1|2|4]
node examples/playground/cli.ts console-mcp
node examples/playground/cli.ts mcp [--port 4186]

Apply policy to account with POST /api/publish. It selects the policy and stores one answer per subject.
Every answer in a policy run is calculated from the facts at the policy activation position, including answers stored later.
Each stored batch has its own write position. Publishing a configuration version only selects it for new saves and calculates nothing.
Poll POST /api/release with policyRunId (preferred) or releaseId for answer-writing progress.
```

For this guide you need only `start` and `stop`, with no options. The number after each port option is its default, the same as in the startup lines, and `--larger` loads a bigger set of invented data. [Playground settings](/settings) explains every option.

## The local API

The local API takes JSON over HTTP. Each thing it can do is called an action, and you call an action by sending a `POST` to `/api/<action name>` with a JSON body. We do that on almost every page, so we define two small shell functions once. Open a second terminal at the root of your clone and paste these:

```sh
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
```

`api accounts '{}'` sends the body `{}` to the action `accounts`. `tool` does the same for the Console's tools, which we try later on this page. Shell functions last only as long as the terminal, so paste them again whenever you open a new one.

First, check that the playground is ready:

```console
$ curl --silent http://127.0.0.1:4186/health
{"ready":true}
```

While the data is still loading, the same request answers `{"ready":false}` with HTTP status 503. That makes it the request to repeat if you start the playground from a script and need to know when to go on.

Now ask which accounts the playground has:

```console
$ api accounts '{}' | jq -c '.records[]'
{"id":"deep-1","name":"Quorvex 1","shape":"deep","subjects":16}
{"id":"wide-2","name":"Quorvex 2","shape":"wide","subjects":160}
{"id":"small-3","name":"Quorvex 3","shape":"small","subjects":4}
{"id":"small-4","name":"Quorvex 4","shape":"small","subjects":5}
{"id":"small-5","name":"Quorvex 5","shape":"small","subjects":7}
```

There are five accounts. The last number on each line is how many subjects the account holds, and they add up to the 192 we mentioned. The `shape` says how the account's data is laid out, and you can see the difference by counting the facts that come back for the first subject of `deep-1` and of `wide-2`:

```console
$ api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}' | jq '.records | length'
168
$ api current '{"accountId":"wide-2","subjectId":"acct/wide-2/pl:00000001"}' | jq '.records | length'
4
```

A `wide` account has many subjects with a few facts each. A `deep` account has fewer subjects, and each one carries a lot: the 168 facts include the subject's placements, its tasks and the fields on its forms. That is why the guide follows `deep-1`: its subjects have enough in them to show every feature. The three shapes come back in [Accounts and IDs](/accounts).

Next, list the first three subjects in `deep-1`:

```console
$ api subjects '{"accountId":"deep-1","limit":3}' | jq -c '.records[]'
{"id":"acct/deep-1/pl:00000001","name":"Vexari 03EWC01"}
{"id":"acct/deep-1/pl:00000002","name":"Vexari 0X0D6Z7"}
{"id":"acct/deep-1/pl:00000003","name":"Vexari 0SBYL5N"}
```

Each line is one subject: its ID and an invented name. In the playground every subject ID starts with the account it belongs to, `acct/deep-1/` here, so you can tell from any ID which account it is in.

We asked for three with `limit`. Add `offset` to ask for the next three, and look at the `nextOffset` field that comes back with them:

```console
$ api subjects '{"accountId":"deep-1","limit":3,"offset":3}' | jq -c '{ids: [.records[].id], nextOffset}'
{"ids":["acct/deep-1/pl:00000004","acct/deep-1/pl:00000005","acct/deep-1/pl:00000006"],"nextOffset":6}
```

`nextOffset` is where the next page starts. Jump to the end of the account and it changes:

```console
$ api subjects '{"accountId":"deep-1","limit":3,"offset":15}' | jq -c '{ids: [.records[].id], nextOffset}'
{"ids":["acct/deep-1/pl:00000016"],"nextOffset":null}
```

`deep-1` has 16 subjects, so a page that starts at 15 holds only the last one, and `nextOffset` is `null` because there is nothing after it. A loop that reads every subject keeps going until it sees that `null`.

We follow the first subject, `acct/deep-1/pl:00000001`, through the whole guide. You already sent its request body to `current` above, and every action that reads one subject takes the same two fields, the account and the subject ID. Typing them out each time gets long, so we put that body in a variable once:

```sh
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'
```

From here on, `api current "$S"` reads our subject's current facts, `api history "$S"` lists its saves, and so on. If you want to know what else the API can do, the OpenAPI document lists every action with a short title:

```console
$ curl --silent http://127.0.0.1:4186/openapi.json | jq -r '.paths | to_entries[] | "\(.key)  \(.value.post.summary)"'
/api/accounts  Accounts
/api/subjects  Subjects
/api/current  Read current
/api/earlier  Read earlier
/api/history  Subject journal
/api/feed  Change feed
/api/save  Save fields
/api/duplicate  Replay same save
/api/publish  Apply policy to account
/api/release  Policy run progress
/api/erase  Remove the protected example
/api/native  Run Datomic Datalog
/api/load  Run laptop load
```

Each one appears on the page about its topic. The `publish` action appears as **Apply policy to account**, and `release` reads the policy run's progress. [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) covers both. Before this page is over we use `earlier` and `history`, besides the `current` you have already seen.

## Replies

So far we have used jq to keep only part of each reply. Every action answers with the same set of top-level fields, though, and you will see them on every page. Ask for the field names of the `subjects` reply we used a moment ago:

```console
$ api subjects '{"accountId":"deep-1","limit":3}' | jq -c 'keys'
["nextOffset","ok","position","receipt","records","timings"]
$ api subjects '{"accountId":"deep-1","limit":3}' | jq -c '{ok, position, receipt, nextOffset}'
{"ok":true,"position":89,"receipt":null,"nextOffset":3}
```

Five of those six fields are in every reply from every action. `nextOffset` belongs to `subjects` only. Here is what each one holds:

| Field      | What it holds                                                                        |
| ---------- | ------------------------------------------------------------------------------------ |
| `ok`       | `true` when the action did what you asked, `false` when the API refused the request. |
| `records`  | The answer itself, as a list. An action with nothing to list sends an empty list.    |
| `receipt`  | The confirmation of a save. It is `null` here because a read saves nothing.          |
| `position` | Which state of the database the answer was read from.                                |
| `timings`  | How long the request took, broken down by the parts of the stack it passed through.  |

`position` is the field to keep an eye on. Every save to the store gets the next number. A freshly started playground answers from position 89, where the writing of its invented data finished, and when something new is saved, the number goes up. Positions are also how you read the past: a read can name an older position, together with the date it asks about, and get the answer the store would have given at that point, even after the data has changed. We do exactly that further down this page, and you will see there why the date matters as much as the position.

`timings` has one field per part of the stack, plus a trace ID:

```console
$ api subjects '{"accountId":"deep-1","limit":3}' | jq -c '.timings | keys'
["clientMs","gatewayMs","peerWaitMs","storageMs","totalMs","traceId","transactorMs"]
```

Your numbers will differ from ours on every run, so the examples in this guide leave `timings` out.

## Refused requests

When the API refuses a request, you still get the same fields back, with `ok` set to `false` and one more field, `error`. The quickest way to see one is to write the curl command by hand and leave out the content type, which is the mistake `api` exists to prevent:

```console
$ curl --silent -d '{}' http://127.0.0.1:4186/api/accounts
{"ok":false,"records":[],"receipt":null,"position":null,"timings":{"totalMs":0,"clientMs":null,"gatewayMs":null,"transactorMs":null,"storageMs":null,"peerWaitMs":null,"traceId":null},"error":{"code":"UnsupportedContentType","message":"Use application/json"}}
$ curl --silent -o /dev/null -w '%{http_code}\n' -d '{}' http://127.0.0.1:4186/api/accounts
415
```

Without `-H`, curl's `-d` labels the body as a web form, and the API accepts JSON only, so it answers with HTTP status 415. Look at the shape of the refusal: `records`, `receipt`, `position` and `timings` are all still there, so code that reads replies never has to check whether a field exists. The `error` has two parts. `code` is a fixed name for your program to branch on. `message` is a hint for whoever reads it.

The next mistake is easy to make, because `localhost` and `127.0.0.1` normally reach the same place. Try `localhost`:

```console
$ curl --silent -H 'Content-Type: application/json' -d '{}' http://localhost:4186/api/accounts | jq -c '.error'
{"code":"OriginDenied","message":"Use this process's printed loopback address"}
```

The API compares the address in each request with the one it printed at startup and refuses anything else, with HTTP status 403. That check is what stops a web page open in your browser from sending requests to your playground. Use `127.0.0.1` and the port from the startup lines, as `api` does.

The API also checks each body against the action's inputs before it does anything. A value outside the allowed range is refused, and the message names the field:

```console
$ api subjects '{"accountId":"deep-1","limit":500}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.limit"}
```

`subjects` accepts a `limit` from 1 to 200. Now change one thing and misspell `limit` instead:

```console
$ api subjects '{"accountId":"deep-1","limt":3}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request"}
```

Many JSON APIs ignore a field they do not recognise. Against one of those, this typo would quietly give you the default page size of 100, which for `deep-1` means all 16 subjects, and you would be left wondering why `limit` did nothing. This API refuses fields it does not know. In this case the message does not name the field, so when you see a bare `Invalid request`, check the spelling of every field name against the action's inputs in `openapi.json`.

A shell mistake produces a different code. Wrap the JSON in double quotes instead of single quotes, and the shell removes the quotes inside it before curl ever sees them:

```console
$ api subjects "{"accountId":"deep-1"}" | jq -c '.error'
{"code":"InvalidJson","message":"Send one JSON object"}
```

The body that arrived was `{accountId:deep-1}`, which is not JSON. Keep JSON bodies in single quotes, as every example in this guide does.

Last, misspell the action, and then the account:

```console
$ api subject "$S" | jq -c '.error'
{"code":"RouteNotFound","message":"See /openapi.json for available actions"}
$ api subjects '{"accountId":"deep1"}' | jq -c '.error'
{"code":"AccountNotFound","message":"Choose a fixture account"}
```

Both come back with HTTP status 404. The table below collects the refusals you can run into while following this guide. Read down the last column when you get one: it says what to change.

| Code                     | HTTP status | What to change                                                                                               |
| ------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------ |
| `UnsupportedContentType` | 415         | Send `Content-Type: application/json`, or use `api`.                                                         |
| `OriginDenied`           | 403         | Use `127.0.0.1` and the printed port, not `localhost`.                                                       |
| `InvalidJson`            | 400         | Send one JSON object. Check the shell quoting first.                                                         |
| `InvalidInput`           | 400         | Fix the field the message names. A bare `Invalid request` means a missing or misspelled field.               |
| `RouteNotFound`          | 404         | Check the action name against `openapi.json`. A `GET` also gets this code, because actions take `POST` only. |
| `AccountNotFound`        | 404         | Use an account ID from `api accounts '{}'`.                                                                  |
| `SubjectNotFound`        | 404         | Use a subject ID from `api subjects` for the same account.                                                   |
| `RequestTooLarge`        | 413         | Keep the body to 96,000 bytes or less.                                                                       |
| `Starting`               | 503         | Wait until `/health` answers `{"ready":true}`.                                                               |

[Error codes](/error-codes) goes through these refusals in more detail, together with the ones from the Console tools and the SDK.

## Reading an earlier state

Now for the part that an ordinary table cannot do. The `earlier` action reads our subject as it stood at an earlier position, and lists every field whose value differs from today's. Ask it which state it compared with which:

```console
$ api earlier "$S" | jq -c '{position, validAt, currentPosition}'
{"position":46,"validAt":1578268800000,"currentPosition":89}
```

We did not name a position in the request, so the playground chose 46, a point after the invented data was first written and before the later changes to it. Now look at the differences it found:

```console
$ api earlier "$S" | jq -c '.diff[] | {attribute, earlier, current}'
{"attribute":":subject/note","earlier":"Log-0sbyl5n","current":"Log-11a2vw8"}
{"attribute":":subject/status","earlier":"Review","current":"Active"}
```

At position 46 our subject's status was `Review`, and today it is `Active`. Both answers came from the same database in the same request. Nobody kept a copy of the old row and there is no audit table: when `Active` was saved, the store did not discard `Review`. In a table, that `UPDATE` would have left only `Active` behind.

The `validAt` in the first reply is a date, written in milliseconds since 1970: `1578268800000` is January 6, 2020. The playground read the earlier state as of that date as well as at position 46. We come back to why it needs both further down.

### The subject's journal

You might wonder how many old versions there are, and when each one was saved. The `history` action lists the saves that touched our subject, newest first. For each save, ask for its position, its date and the names of the fields it wrote:

```console
$ api history "$S" \
    | jq -c '.records[] | {position, date: (.instant / 1000 | todate | .[0:10]), changed: ([.changes[] | select(.op == "assert") | .attribute] | unique)}'
{"position":85,"date":"2020-02-10","changed":[":subject/note",":subject/status"]}
{"position":76,"date":"2020-02-03","changed":[":subject/note"]}
{"position":69,"date":"2020-01-27","changed":[":subject/note"]}
{"position":60,"date":"2020-01-20","changed":[":subject/note"]}
{"position":53,"date":"2020-01-13","changed":[":subject/note"]}
{"position":6,"date":"2020-01-06","changed":[":subject/account",":subject/first-name",":subject/last-name",":subject/name",":subject/note",":subject/protected-code",":subject/role",":subject/status"]}
```

Six saves, one a week. Save 6 wrote the subject's first eight facts. Saves 53, 60, 69 and 76 each changed only its note, and save 85 changed the note and the status together. The positions skip numbers because a position counts every save to the whole store, and the saves in between were about other subjects. Here is that history drawn out, with the two reads we made:

<svg role="img" viewBox="0 0 880 340" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>The six saves to subject acct/deep-1/pl:00000001 by position, the status and note values each one left, and what the reads at positions 46 and 89 see</title>
  <text x="20" y="89" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">status</text>
  <text x="20" y="149" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">note</text>
  <rect x="120" y="68" width="600" height="32" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="470" y="89" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Review</text>
  <rect x="720" y="68" width="140" height="32" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="765" y="89" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Active</text>
  <rect x="120" y="128" width="200" height="32" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="270" y="149" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Log-0sbyl5n</text>
  <rect x="320" y="128" width="100" height="32" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="370" y="149" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Log-0puutzr</text>
  <rect x="420" y="128" width="100" height="32" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="470" y="149" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Log-1c887zf</text>
  <rect x="520" y="128" width="100" height="32" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="570" y="149" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Log-0p52gdn</text>
  <rect x="620" y="128" width="100" height="32" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="670" y="149" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Log-1ho9wmp</text>
  <rect x="720" y="128" width="140" height="32" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="765" y="149" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Log-11a2vw8</text>
  <line x1="220" y1="40" x2="220" y2="180" style="stroke:var(--vp-c-brand-1);stroke-width:1.5;stroke-dasharray:5 4"/>
  <line x1="828" y1="40" x2="828" y2="180" style="stroke:var(--vp-c-brand-1);stroke-width:1.5;stroke-dasharray:5 4"/>
  <circle cx="220" cy="84" r="5" style="fill:var(--vp-c-brand-1)"/>
  <circle cx="220" cy="144" r="5" style="fill:var(--vp-c-brand-1)"/>
  <circle cx="828" cy="84" r="5" style="fill:var(--vp-c-brand-1)"/>
  <circle cx="828" cy="144" r="5" style="fill:var(--vp-c-brand-1)"/>
  <text x="220" y="30" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-brand-1)">earlier read, position 46</text>
  <text x="860" y="30" text-anchor="end" style="font-size:13px;font-family:inherit;fill:var(--vp-c-brand-1)">current read, position 89</text>
  <line x1="110" y1="200" x2="860" y2="200" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="120" y1="194" x2="120" y2="206" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="320" y1="194" x2="320" y2="206" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="420" y1="194" x2="420" y2="206" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="520" y1="194" x2="520" y2="206" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="620" y1="194" x2="620" y2="206" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <line x1="720" y1="194" x2="720" y2="206" style="stroke:var(--vp-c-text-2);stroke-width:1.5"/>
  <text x="120" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">6</text>
  <text x="220" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-brand-1)">46</text>
  <text x="320" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">53</text>
  <text x="420" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">60</text>
  <text x="520" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">69</text>
  <text x="620" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">76</text>
  <text x="720" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">85</text>
  <text x="828" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-brand-1)">89</text>
  <text x="485" y="248" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Position. Ticks mark the six saves to this subject; 46 and 89 are the two reads. Not to scale.</text>
  <rect x="20" y="274" width="840" height="52" rx="6" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="36" y="296" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">An ordinary table row after save 85 holds one value per column: status Active, note Log-11a2vw8.</text>
  <text x="36" y="316" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Review and the five earlier notes would be gone.</text>
</svg>

Read the diagram along each dashed line. A read sees, in every row, the value that was current at its position: the read at 46 lands on `Review` and `Log-0sbyl5n`, the read at 89 on `Active` and `Log-11a2vw8`, which is exactly the `diff` the `earlier` action returned. All eight values in the two rows are still stored. The dashed box at the bottom is what an ordinary table would have kept. The journal gets its own page, [Journal and field history](/history).

### Choosing the position

Position 46 was only the default. `earlier` also takes a `position` of your own, and a `validAt` date. To change one thing at a time, we keep the date fixed at the one `current` reads at, which is in its reply:

```console
$ api current "$S" | jq '.validAt'
1581379200000
```

That is February 11, 2020, the playground's "today". Now read at two positions one apart, either side of save 85:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":84,"validAt":1581379200000}' \
    | jq -c '{position, status: (.records[] | select(.attribute == ":subject/status") | .value)}'
{"position":84,"status":"Review"}
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":85,"validAt":1581379200000}' \
    | jq -c '{position, status: (.records[] | select(.attribute == ":subject/status") | .value)}'
{"position":85,"status":"Active"}
```

The status flips at exactly 85, the save that recorded `Active`. Every position from 6 to 84 reads `Review`, and every position from 85 on reads `Active`. This is what an audit table you build yourself does not give you: there you decide in advance which changes to copy, and a read at any other moment is out of reach. Here you never chose anything, and any position from 0 up to the latest one can still be read, with the same date, to get the same answer. The one value that reads differently afterwards is a protected value removed on request, which shows as a marker at every position.

Go back further, to before save 6:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":5,"validAt":1581379200000}' \
    | jq -c '{position, facts: (.records | length)}'
{"position":5,"facts":0}
```

The answer is empty, not an error. At position 5 the store had nothing on record about this subject yet, and it says so.

Now the mistake in the other direction. Ask for a position the store has not reached:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":500}' | jq -c '.error'
{"code":"BackendError","message":"The playground database could not complete the action"}
```

In Triplex 0.1 the playground's `earlier` action refuses a position past the latest one with a general `BackendError` and HTTP status 500, not with a code of its own, so the message does not tell you what was wrong. Keep the position at or below the `currentPosition` that `earlier` returns. The Console tools and the SDK name this mistake more clearly: a tool answers `InvalidInput` with a message that gives the latest position, and the Datomic gateway answers `BasisNotAvailable`. Reading at any position you choose, from the SDK as well as the API, is the subject of [Positions and pinned reads](/pinned-reads).

### Choosing the date

Now keep the position and change the date. Read at position 89, the latest, and move `validAt` back to January 6:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1578268800000}' \
    | jq -c '{position, status: (.records[] | select(.attribute == ":subject/status") | .value)}'
{"position":89,"status":"Review"}
```

Position 89 includes save 85, so this read can see `Active`. It answers `Review` anyway, because save 85 recorded that the status is `Active` from February 10, and on January 6 it was still `Review`. The position decides which saves the read counts. The date decides which day it asks about. Those are the two questions from the top of this page: what did we have on record at a given point, and what was true on a given day. [Valid time and record time](/valid-time-and-record-time) takes them apart.

Dates in the API are always milliseconds. A date written out as text is refused, and this time the message names the field:

```console
$ api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","validAt":"2020-01-06"}' | jq -c '.error'
{"code":"InvalidInput","message":"Invalid request.validAt"}
```

jq can do the conversion for you:

```console
$ jq -n '"2020-01-06T00:00:00Z" | fromdate * 1000'
1578268800000
```

## The Console tools

The playground also runs the Console at `http://127.0.0.1:4187/`, a browser app for looking through the same data. The Console's web page does all its work by calling tools on its own server, and the `tool` function calls those same tools from your terminal. So every read you can make by clicking, you can also make from a script.

Read our subject's status both ways, once through the API and once through a Console tool, and include the ID of the stored fact each time:

```console
$ api current "$S" | jq -c '.records[] | select(.attribute == ":subject/status") | {value, assertionId}'
{"value":"Active","assertionId":"01M8Z58HNNPM9RATE7YG87K0Z8"}
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -c '.facts[] | {value, id}'
{"value":"Active","id":"01M8Z58HNNPM9RATE7YG87K0Z8"}
```

The two IDs are identical. Each stored fact has its own ID, so this is one fact read through two different servers, not two copies that happen to agree. Notice also that the tool takes its input in its own shape: `root` names the subject, where the API used the two fields in `S`. [Console and MCP tools](/console) goes through the tools and their inputs.

The tool's reply also carries a link to the same subject at the position and valid time the tool read.

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -r '.consoleUrl'
http://127.0.0.1:4187/entities/acct%2Fdeep-1%2Fpl%3A00000001?asSubject=1&recorded=89&validAtMs=1581379200000
```

Open it in your browser to see our subject's facts laid out as a page.

The Console server also lists its tools. Ask how many there are, and which of them change data:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue | jq -c '{tools: (.tools | length), changing: [.tools[] | select(.changes) | .name]}'
{"tools":29,"changing":["create_account","define_entity_type","move_live","create_entity","create_subject","save_facts","correct_past_value","retire_fact","remove_on_request"]}
```

Twenty of the 29 tools only read. The other nine change data, and the Console's HTTP endpoint requires an allowed `Origin` header for those tools. From the terminal you get a refusal before the tool looks at its input:

```console
$ tool save_facts '{}' | jq -c '.error'
{"code":"OriginRequired","message":"A tool that changes data runs only from the console's own page (Origin header)"}
```

A browser adds an `Origin` header that names the page a request came from. The curl command above sends no `Origin` header, so the Console server refuses with HTTP status 403. An AI agent connected to the Console over MCP gets all 29 tools, changing ones included, and [Console and MCP tools](/console) sets that up.

One more difference matters once you use both. Ask each one for subject 17, which `deep-1` does not have:

```console
$ api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000017"}' | jq -c '.error'
{"code":"SubjectNotFound","message":"Choose a subject in this account"}
$ tool read_subject '{"root":"acct/deep-1/pl:00000017"}' | jq -c '{subjectId, factCount, position}'
{"subjectId":"acct/deep-1/pl:00000017","factCount":0,"position":89}
```

The API refuses, because it checks the ID against the playground's list of invented subjects. The tool asks the store, and to the store an ID it has no facts about is a subject with zero facts, not an error. So when a tool answers `factCount: 0`, check the ID before you conclude the subject is empty.

## The TypeScript SDK

The SDK is the TypeScript library your application uses to save and read facts. In this guide the SDK examples run against a store held in memory, not against the playground. (A few later pages also show code meant for a Datomic gateway, and they say so.) You can rely on three things about the in-memory examples: they need no Docker, each run starts from an empty store, and nothing they save reaches the playground. So you can run them as often as you like.

Here is a complete program. It saves three facts about our subject in one save, then reads the subject back:

<<< @/snippets/guide/first-facts.ts

Five names in it are new. Read the table top to bottom and you have read the program in order:

| Name              | What it does in this program                                              |
| ----------------- | ------------------------------------------------------------------------- |
| `Triples`         | The SDK's service for saving and reading facts. `yield* Triples` gets it. |
| `transact`        | Saves a list of operations together, as one save with one position.       |
| `op: "assert"`    | Marks an operation as "add this fact".                                    |
| `entity`          | Reads a subject's current facts.                                          |
| `KvTriples.layer` | Supplies the in-memory store that `Triples` uses.                         |

The SDK is built on [Effect](https://effect.website), so `program` is a description of work that does nothing until we hand it to `Effect.runPromise` on the last lines. `Effect.provide` is the step that says which store `Triples` should use. The rest of the program does not name a store at all, which is why the same code can later run against Datomic.

Run it from the root of your clone. If you have not installed the workspace yet, run `pnpm install --frozen-lockfile` first.

```console
$ pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/first-facts.ts
{"attribute":":subject/account","value":{"type":"ref","value":"acct/deep-1/directory"}}
{"attribute":":subject/name","value":{"type":"string","value":"Vexari 03EWC01"}}
{"attribute":":subject/status","value":{"type":"string","value":"Review"}}
```

Three facts went in and three came back. Look at the values: each one carries its type. The name and the status are strings, and the account is a `ref`, a reference to another record. Over the local API the same values arrived as bare text. Every SDK example in the guide is a file under `docs/snippets/guide/`, and the repository type-checks all of them, so they stay correct as the SDK changes. Most run with this same command. A file that holds several examples takes the example's name as one more argument, and its page shows the full command. From here on we show only the lines that matter, a few at a time, with what they print.

Now change one thing: ask the store where it stands before and after the save. `currentPosition` returns the position of the latest save, the same kind of number as `position` in the API replies:

<<< @/snippets/guide/getting-started-empty.ts#empty

```console
$ pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/getting-started-empty.ts
before: 0 []
after: 1 1
```

Before the save, the store is at position 0 and our subject has no facts. That is the empty store every example starts from. After one save it is at position 1. Now check the playground:

```console
$ api subjects '{"accountId":"deep-1","limit":1}' | jq '.position'
89
```

The playground is still at 89. The example saved a fact about a subject with the same ID, and the playground never saw it. That separation is what lets the later pages save, correct and remove facts in their examples while your playground stays as it is. In your own application you provide a store backed by Datomic instead, made with `makeDatomicRuntime`, which the [SDK reference](/sdk) describes.

A common mistake in a first SDK program is to leave out the `Effect.provide` step. Here is that program:

<<< @/snippets/guide/getting-started-no-layer.ts

TypeScript reports this before anything runs. The full message is long, but its last line is `Type 'Triples' is not assignable to type 'never'.` Read that as: the program still needs a `Triples` service, and `Effect.runPromise` accepts only programs that need nothing more. The file silences that error so that we can run it and see what happens at runtime:

```console
$ pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/getting-started-no-layer.ts 2>&1 | grep '^Error'
Error: Service not found: triplex/Triples
```

The fix is the `Effect.provide(KvTriples.layer)` step from the first program.

## Stopping the playground

When you are finished for the day, stop the playground from a second terminal in the same checkout:

```sh
pnpm playground stop
```

Stopping removes the run's Docker containers, volumes, network and image. That deletes the database and anything you changed in it, so copy out any reply you want to keep first. When it is done, the command prints `Stopped the playground and removed its database.` If nothing was running, it prints `The playground is stopped.` instead. Pressing Ctrl+C in the terminal where the playground is running requests the same cleanup, and if the cleanup succeeds, it removes the run's Docker resources and database.

Leave it running for now. On the next page we take apart what `current` returns for our subject, one fact at a time, in [Subjects and facts](/concepts).
