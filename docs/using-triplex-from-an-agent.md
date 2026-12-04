---
description: Connect Claude Code to the Console's MCP server and follow one session in which an agent investigates a subject's past, answers a question across subjects and saves a note you can check afterwards.
---

# Using Triplex from an agent

If you want an AI agent to work with an ordinary database, you usually have two choices. You can give it a SQL connection, and then nothing stops it from running an `UPDATE` that overwrites the wrong rows, and once it does, the old values are gone. Or you can write an API layer for it first: endpoints, input checks, and a log of what it changed. Triplex 0.1 comes with that layer. The Console's 27 tools are also served as an MCP server, so an agent such as Claude Code can read a subject, read the history of a field, read what the store said on an earlier date, ask a question across subjects and save a change, with no code of yours in between.

On this page we connect Claude Code to the playground and follow one complete session, one tool call at a time, with the reply the agent gets for each. Along the way you will see four things that make the store a safe place for an agent to work. Every answer names the position it was read at, so you can repeat it later and get the same answer. The write tools refuse the fields the store keeps for itself before anything is committed. Every save comes back with a receipt and a read of what was saved. And every change the agent makes is recorded with the agent as its author, so you can audit it without asking the agent what it did.

This page builds on [Console and MCP tools](/console), which explains the two MCP servers and how the Console's tools take their inputs, and on the [Tool catalogue](/tools), which lists every tool.

## Setup

We use the `api` and `tool` functions and the `S` variable from the [Introduction](/getting-started#the-local-api). If you are in a new terminal, paste them again from there, and run everything from the root of the checkout where you started the playground.

Before the agent does anything, take two readings that we compare with at the end. First, the saves recorded for our subject, and who made them:

```console
$ api history "$S" | jq -c '[.records[] | {position, actor}]'
[{"position":85,"actor":"playground-seed"},{"position":76,"actor":"playground-seed"},{"position":69,"actor":"playground-seed"},{"position":60,"actor":"playground-seed"},{"position":53,"actor":"playground-seed"},{"position":6,"actor":"playground-seed"}]
```

Six saves, all made by `playground-seed`, the process that wrote the playground's invented data when it started. Second, the commits made by an agent anywhere in the database. You ran this on [Tools that change data](/console#tools-that-change-data); here it is our starting point:

```console
$ tool change_feed '{"actor":"assistant","after":0,"limit":200}' | jq -c '{actor, transactions: (.transactions | length), next}'
{"actor":"assistant","transactions":0,"next":89}
```

No agent has changed anything yet, and the database is at position 89.

## Registering the server with Claude Code

The last line the playground prints at startup is the command that registers the Console's tools with Claude Code. Run it from the checkout root:

```sh
claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp
```

When a Claude Code session starts in this checkout, it runs `node examples/playground/cli.ts console-mcp` and talks to that process over its standard input and output. [The Console's MCP server](/console#the-console-s-mcp-server) explains how the process finds the playground, and what it prints when it cannot. This drawing shows where the agent's calls go:

<svg role="img" viewBox="0 0 880 300" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>Claude Code over MCP, the Console page over HTTP and curl over HTTP all call the same catalogue of 27 Console tools, which reads and writes the playground's Datomic database through its two gateways; changes from Claude Code are recorded as assistant, changes from the page as console, and curl can only read</title>
  <defs>
    <marker id="agent-arrow-1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <rect x="10" y="20" width="360" height="72" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="26" y="48" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Claude Code or another MCP client</text>
  <text x="26" y="72" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">MCP over stdio, saves made as assistant</text>
  <rect x="10" y="114" width="360" height="72" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="26" y="142" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">The Console page in a browser</text>
  <text x="26" y="166" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">HTTP from its own origin, saves as console</text>
  <rect x="10" y="208" width="360" height="72" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="26" y="236" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">curl and the tool function</text>
  <text x="26" y="260" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">HTTP with no origin: reads only</text>
  <rect x="410" y="20" width="230" height="260" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="525" y="92" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">One catalogue</text>
  <text x="525" y="122" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">27 tools</text>
  <text x="525" y="146" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">20 read, 7 change data</text>
  <text x="525" y="176" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">same input schemas</text>
  <text x="525" y="200" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">same successful replies</text>
  <text x="525" y="224" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">own error envelopes</text>
  <rect x="680" y="20" width="190" height="260" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="775" y="110" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Read gateway</text>
  <text x="775" y="134" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Write gateway</text>
  <text x="775" y="176" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Datomic database</text>
  <line x1="370" y1="56" x2="406" y2="56" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#agent-arrow-1)"/>
  <line x1="370" y1="150" x2="406" y2="150" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#agent-arrow-1)"/>
  <line x1="370" y1="244" x2="406" y2="244" style="stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:5 4" marker-end="url(#agent-arrow-1)"/>
  <line x1="640" y1="150" x2="676" y2="150" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#agent-arrow-1)"/>
</svg>

The agent is the top box. Its calls reach the same catalogue that the Console page and your `tool` function use, so a tool behaves the same way for the agent as it did for you on the earlier pages, and a successful call returns the same fields. A refused call is wrapped differently over MCP than over HTTP, as [MCP calls from the shell](#mcp-calls-from-the-shell) shows. The difference is in the left column: a change made over MCP is recorded with the actor `assistant`, and curl, the dashed arrow, cannot change anything at all.

### The write warning in each description

When Claude Code connects, it asks the server for its tools and reads each one's name, description and input schema. You saw on [Console and MCP tools](/console#read-only-marks) that the seven tools that change data are marked as not read-only. Their descriptions say it in words as well. This is the end of the description of `save_facts`, as the agent reads it:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -r '.tools[] | select(.name == "save_facts") | .description | .[index("CHANGES"):]'
CHANGES THE DATABASE: a real, durable, synchronous commit through the write gateway. Refused unless the connection is a demo working copy.
```

Check which of the seven carry that sentence:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '[.tools[] | select(.changes) | {name, warns: (.description | contains("CHANGES THE DATABASE"))}]'
[{"name":"define_entity_type","warns":true},{"name":"move_live","warns":true},{"name":"create_entity","warns":true},{"name":"save_facts","warns":true},{"name":"correct_past_value","warns":true},{"name":"retire_fact","warns":true},{"name":"remove_on_request","warns":false}]
```

Six of the seven say it in words, so the warning reaches the agent even through a client that ignores the read-only marks. The seventh, `remove_on_request`, describes a removal. It carries `readOnlyHint: false` and `destructiveHint: true`. On the playground it can remove only the separate example on [Protected fields and removal on request](/removal).

### Permission rules for the twenty read tools

In an interactive Claude Code session with the default permission behaviour, Claude Code asks you before it calls a tool from an MCP server, unless you have allowed that tool. Other permission modes, other allow, ask and deny rules, and hooks all change that, so check the session's mode and rules before you rely on being asked. With the default behaviour, a good setting for the playground is to allow the twenty tools that only read, so the agent can investigate without asking, and to keep being asked about the seven that write. Claude Code names an MCP tool `mcp__<server>__<tool>`, and the catalogue gives you the names of the read tools:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '[.tools[] | select(.changes | not) | "mcp__triplex-playground-console__\(.name)"]'
["mcp__triplex-playground-console__database_summary","mcp__triplex-playground-console__list_accounts","mcp__triplex-playground-console__list_entity_types","mcp__triplex-playground-console__describe_entity_type","mcp__triplex-playground-console__list_releases","mcp__triplex-playground-console__list_entities","mcp__triplex-playground-console__read_entity","mcp__triplex-playground-console__find_subjects","mcp__triplex-playground-console__read_subject","mcp__triplex-playground-console__read_many_subjects","mcp__triplex-playground-console__read_subject_at","mcp__triplex-playground-console__field_history","mcp__triplex-playground-console__query","mcp__triplex-playground-console__change_feed","mcp__triplex-playground-console__evaluate_derivation","mcp__triplex-playground-console__list_kinds","mcp__triplex-playground-console__describe_kind","mcp__triplex-playground-console__indexed_attributes","mcp__triplex-playground-console__list_ids","mcp__triplex-playground-console__ask_across_subjects"]
```

Put that list under `permissions.allow` in the local Claude Code settings for the checkout. With the first two names, the file looks like this, and the other eighteen go in the same list:

```json
{
  "permissions": {
    "allow": [
      "mcp__triplex-playground-console__database_summary",
      "mcp__triplex-playground-console__list_accounts"
    ]
  }
}
```

You might wonder why we list twenty names instead of allowing the server as a whole. A rule with only the server's name, `mcp__triplex-playground-console`, allows all 27 tools. With the twenty names and the default behaviour, every call in the session below runs without a prompt until the agent wants to save, and then Claude Code asks you.

## MCP calls from the shell

To show you exactly what the agent receives, we call the tools over MCP from the terminal. Paste this function:

```sh
mcp_tool() {
  jq -nc --arg name "$1" --argjson args "$2" '
    {jsonrpc: "2.0", id: 1, method: "initialize",
     params: {protocolVersion: "2025-06-18", capabilities: {}, clientInfo: {name: "shell", version: "1"}}},
    {jsonrpc: "2.0", method: "notifications/initialized"},
    {jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: $name, arguments: $args}}' \
  | node examples/playground/cli.ts console-mcp \
  | jq -c 'select(.id == 2) | .result | (.content[0].text | fromjson? // .) as $reply
           | if .isError then {isError, reply: $reply} else $reply end'
}
```

`mcp_tool read_subject '{...}'` starts the Console's MCP server, sends it the three messages a client sends (`initialize`, the notice that initialization is done, and the `tools/call` itself), and prints the tool's reply. A refused call prints `isError: true` with the reply inside, so you can see it was refused. The shell function starts a new server process for every call. Claude Code instead starts the server when the session starts and manages that connection for the session, reconnecting if the process stops. Because the call goes over MCP, anything it changes is recorded as `assistant`, exactly as the agent's changes are.

The drawing above claims that the agent gets the same reply you get with `tool`. You can check it: make the same read both ways, drop the `timing` field, which differs on every call, and compare:

```console
$ diff <(tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -S 'del(.timing)') \
       <(mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -S 'del(.timing)') \
    && echo same
same
```

`diff` printed nothing and `echo` ran, so the two replies are identical. That means the input of a read you work out with `tool` in your terminal can go into an agent's instructions unchanged, and a read the agent reports you can repeat with `tool`. Writes and refusals are where the two differ: a tool that changes data runs over MCP but not from `tool`, and a refused input comes back in a different envelope over MCP than over HTTP.

## The agent's session

Here is the request we give the agent. It is the situation from [Storing a position with a decision](/pinned-reads#storing-a-position-with-a-decision): on February 3, 2020, an application held back our subject's start date because its status was `Review`, and the status has changed since.

> Subject 1 in account deep-1 had its start date held on February 3, 2020, because its status was Review. Check what the store said about the status then and what it says now, find out which subjects in deep-1 were in Review on each date, and leave a note on the subject saying what you found.

What follows are the tool calls an agent makes to answer it, in order, each with its reply. Your agent may choose another order or other inputs. Every call here is one you can make yourself with `mcp_tool`, so you can compare its replies with what your agent reports.

### The database summary

An agent that knows nothing about the database starts by asking what it is connected to:

```console
$ mcp_tool database_summary '{}' | jq -c '{kind, accounts, subjects, head, workingCopy}'
{"kind":"the playground database (working copy)","accounts":5,"subjects":192,"head":89,"workingCopy":true}
```

Five accounts and 192 subjects, as on the [Introduction](/getting-started). Two fields matter for the agent. `head` is the position of the latest save, 89, so the agent knows which state of the database its next answers will come from. `workingCopy` is `true`, which means this connection accepts the seven write tools. On a connection that is not a working copy, every one of them is refused with `NotAWorkingCopy`, so an agent connected to such a database can read it but never change it.

### Finding the subject

Next the agent looks up the subject. The Console tools name a subject by its account and its number within the account:

```console
$ mcp_tool find_subjects '{"account":"deep-1","from":1,"count":3}' | jq -c '.subjects[] | {subject, subjectId, status}'
{"subject":1,"subjectId":"acct/deep-1/pl:00000001","status":"Active"}
{"subject":2,"subjectId":"acct/deep-1/pl:00000002","status":"Review"}
{"subject":3,"subjectId":"acct/deep-1/pl:00000003","status":"Review"}
```

Subject 1 is `Active` now, which matches what the request says.

This is where an agent that trusts the schema makes its first mistake. Read the description the agent is given for a subject number:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -r '.tools[] | select(.name == "read_subject") | .inputSchema.properties.subject.description'
Subject number in the account (0 to its subject count - 1)
```

That description was written for the larger demo database, where subject numbers start at 0. The playground's start at 1. An agent that wants the first subject and follows the schema asks for subject 0:

```console
$ mcp_tool read_subject '{"account":"deep-1","subject":0}'
{"isError":true,"reply":{"error":{"code":"UnknownSubject","message":"deep-1 has subjects 1 to 16"}}}
```

Look at the message. It does more than say the subject is unknown: it gives the valid range, so the agent can correct itself on the next call without asking you. The Console writes its refusals to be acted on in this way, as you saw in [Error codes](/error-codes#refusals-from-the-console-tools). That matters more for an agent than for someone reading the message, because the agent acts on the message straight away.

### The current status

Now the current status. `root` names the subject by its ID, and `attribute` keeps one field:

```console
$ mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
    | jq -c '{subjectId, position, facts: [.facts[] | {value, validFrom, id}]}'
{"subjectId":"acct/deep-1/pl:00000001","position":89,"facts":[{"value":"Active","validFrom":"2020-02-10T00:00:00.000Z","id":"01M8Z6HHXJB85BQXEKRHR52NKN"}]}
```

`Active`, true since February 10, read at position 89. The `id` is the ID of the stored fact. An agent that quotes this ID in its answer lets you check exactly which fact it read, rather than taking its word for the value.

The reply carries a link to the same subject at the cut the tool read. The command keeps the path so you can open it under your Console's address.

```console
$ mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -c '{position, consolePath: (.consoleUrl | sub("^https?://[^/]+"; ""))}'
{"position":89,"consolePath":"/entities/acct%2Fdeep-1%2Fpl%3A00000001?asSubject=1&recorded=89&valid=2020-02-11T00%3A00%3A00.000Z"}
```

An agent that includes `consoleUrl` in its report gives you a page to open, so you can look at the subject yourself instead of reading the agent's summary of it.

The agent can get a second kind of refusal, and it looks different. Send the subject number as a string:

```console
$ mcp_tool read_subject '{"account":"deep-1","subject":"1"}'
{"isError":true,"reply":"MCP error -32602: Input validation error: Invalid arguments for tool read_subject: Invalid input: expected number, received string at subject"}
```

This one comes from the MCP server's own check of the input against the schema, before the tool runs. So the reply is a line of text, not the `error` object with a `code` that every other refusal on this page has. The same mistake sent with `tool` reaches the Console's own check instead, and comes back as an object with a code:

```console
$ tool read_subject '{"account":"deep-1","subject":"1"}' | jq -c '.error.code'
"InvalidInput"
```

Over MCP both forms arrive as a tool result with `isError` set and the reply as text, so an agent reads either one. If you write your own program that calls the MCP server and branches on `error.code`, handle the text form as well.

### The status history

To explain the change, the agent reads the history of the status field:

```console
$ mcp_tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
    | jq -c '.rows[] | {value, validFrom: .validFrom[0:10], validTo: (.validTo // "open")[0:10], recordedPosition, retiredPosition}'
{"value":"Review","validFrom":"2020-01-06","validTo":"open","recordedPosition":6,"retiredPosition":85}
{"value":"Review","validFrom":"2020-01-06","validTo":"2020-02-10","recordedPosition":85,"retiredPosition":null}
{"value":"Active","validFrom":"2020-02-10","validTo":"open","recordedPosition":85,"retiredPosition":null}
```

You read rows like these on [Journal and field history](/history#field-history). For the agent, they answer "why is it `Active` now": the save at position 85 withdrew the open-ended `Review` and replaced it with two facts, `Review` until February 10 and `Active` from then on. If the status were a column in a table, the agent would find `Active` and nothing else, and the honest answer to your request would be that the old status cannot be seen.

### The position for February 3

The request gives a date, February 3, but a pinned read takes a position. To find the position, the agent asks the change feed for the subject's own commits. With `entity`, `change_feed` lists them newest first, each with the date it was recorded:

```console
$ mcp_tool change_feed '{"entity":"acct/deep-1/pl:00000001","limit":10}' \
    | jq -c '.transactions[] | {position, recordedAt: .recordedAt[0:10], actor}'
{"position":85,"recordedAt":"2020-02-10","actor":"playground-seed"}
{"position":76,"recordedAt":"2020-02-03","actor":"playground-seed"}
{"position":69,"recordedAt":"2020-01-27","actor":"playground-seed"}
{"position":60,"recordedAt":"2020-01-20","actor":"playground-seed"}
{"position":53,"recordedAt":"2020-01-13","actor":"playground-seed"}
{"position":6,"recordedAt":"2020-01-06","actor":"playground-seed"}
```

These are the same six saves that `api history` listed in the setup, now with their dates. Position 76 is the last one recorded on or before February 3, so the subject as it stood on that day is the subject at position 76.

### The status on February 3, then and now

`read_subject_at` reads one date two ways: as the store had it at a position, and as the store has it now. It also adds the current value for comparison:

```console
$ mcp_tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-03T00:00:00Z","attribute":":subject/status","position":76}' \
    | jq -c '{at, believedAsRecordedAt, differences}'
{"at":"2020-02-03T00:00:00.000Z","believedAsRecordedAt":"position 76","differences":[{"fact":"pl:00000001 :subject/status","current":["Active"],"trueThenAsKnownNow":["Review"],"believedThen":["Review"]}]}
```

The first half of the request is answered in one reply. `believedThen` is `Review`: that is what the store said on February 3. `trueThenAsKnownNow` is also `Review`, so nothing recorded since has changed what the status was on that date. `current` is `Active`.

The two middle views agree here, but they do not have to. Change one thing, the date, to February 10, and keep the position:

```console
$ mcp_tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-10T00:00:00Z","attribute":":subject/status","position":76}' \
    | jq -c '{at, believedAsRecordedAt, differences}'
{"at":"2020-02-10T00:00:00.000Z","believedAsRecordedAt":"position 76","differences":[{"fact":"pl:00000001 :subject/status","current":["Active"],"trueThenAsKnownNow":["Active"],"believedThen":["Review"]}]}
```

Now they differ. At position 76 the store held a `Review` with no end date, so a read of February 10 at that position returns `Review`. The save at position 85, recorded on February 10, ended that `Review` and recorded that the subject was `Active` from that day. A decision taken at position 76 about February 10 would have rested on information that was later replaced, and this reply shows the agent that in one call. This drawing shows both reads:

<svg role="img" viewBox="0 0 880 230" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>The status of subject 1 over valid time as held at position 76 and as held at position 89: at 76 one Review with no end date; at 89 Review until February 10 and Active from February 10; dashed lines at February 3, where both say Review, and February 10, where they differ</title>
  <text x="20" y="73" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Held at position 76</text>
  <text x="20" y="143" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Held at position 89, now</text>
  <rect x="240" y="50" width="620" height="36" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="256" y="73" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Review, no end date (recorded at position 6)</text>
  <rect x="240" y="120" width="490" height="36" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="256" y="143" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Review until Feb 10 (recorded at position 85)</text>
  <rect x="730" y="120" width="130" height="36" rx="4" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="795" y="143" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">Active</text>
  <line x1="632" y1="36" x2="632" y2="172" style="stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:5 4"/>
  <line x1="730" y1="36" x2="730" y2="172" style="stroke:var(--vp-c-text-2);stroke-width:1.5;stroke-dasharray:5 4"/>
  <text x="240" y="192" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Jan 6</text>
  <text x="632" y="192" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Feb 3</text>
  <text x="730" y="192" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Feb 10</text>
  <text x="20" y="218" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Valid time in 2020, left to right. A bar with no end date runs to the right edge.</text>
</svg>

Follow each dashed line down. On February 3 both rows say `Review`, which is the first reply. On February 10 the top row still says `Review` and the bottom row says `Active`, which is the second. [Corrections and retirements](/corrections-and-retirements) shows the same kind of difference made by a correction to a past date.

An agent can also read the subject itself pinned to position 76, to see which stored fact the answer rests on:

```console
$ mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{position, basis, facts: [.facts[] | {value, id}]}'
{"position":76,"basis":"recorded at position 76, valid 2020-02-03T00:00:00.000Z","facts":[{"value":"Review","id":"01M8Z6HD8CE5S1DQ1VCZV325NM"}]}
```

Compare the `id` with the field history above: it is the first row, the `Review` stored at position 6 and withdrawn at 85. The read at position 76 returned that same stored fact, not a copy or a value rebuilt from a log. Repeat this read on this database at the same position and valid time and it returns the same fact, for the reason given in [Storing a position with a decision](/pinned-reads#storing-a-position-with-a-decision); the one exception is a value removed on request since, which comes back as a marker. We check that after the agent's save.

You might wonder why the agent looked up position 76 at all, since a `basis` can name a record time instead. It can, and the answer is the same `Review`, but read the `position` in the reply:

```console
$ mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"recordedAt":"2020-02-03T00:00:00Z","validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{position, basis, facts: [.facts[] | {value, id}]}'
{"position":89,"basis":"recorded at 2020-02-03T00:00:00.000Z, valid 2020-02-03T00:00:00.000Z","facts":[{"value":"Review","id":"01M8Z6HD8CE5S1DQ1VCZV325NM"}]}
```

The fact is the same, but `position` is 89, the head, not the position the read was made at. Only the `basis` text says what was read. An agent that quotes `position` from this reply as its evidence quotes the wrong number. When the agent needs a position to put in its report, it should read by `position`, as above.

### Subjects in Review across the account

The second half of the request is a question across subjects. `deep-1` has 16 subjects, and the `query` tool accepts up to 16 subjects read together at one position, so the agent can ask in Datalog which of them are in `Review`:

```console
$ mcp_tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]}}}' \
    | jq -c '{pulled, total, ids: [.bindings[]."?s" | ltrimstr("acct/deep-1/")]}'
{"pulled":{"subjects":16,"account":"deep-1","facts":160,"entities":32,"identicalPosition":89},"total":10,"ids":["pl:00000002","pl:00000003","pl:00000005","pl:00000006","pl:00000008","pl:00000009","pl:00000011","pl:00000012","pl:00000014","pl:00000015"]}
```

Ten subjects. `pulled` says how: all 16 subjects were read in one request at the same position, 89, and the query ran over those 160 facts. Because every subject in the answer was read at one position, a save that lands while the query runs cannot leave half the answer from before it and half from after.

An agent that does not know the 16-subject limit is likely to send the same question to the whole store. Change `from` to `"store"`:

```console
$ mcp_tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]]},"from":"store"}'
{"isError":true,"reply":{"error":{"code":"QueryRefused","message":"Refused. This question would read every record. This engine keeps facts by entity and has no index by attribute or value. The gateway would read rows until its limit of 100,000 rows or 16 MiB and answer QueryInputBudgetExceeded. Ask it of one subject, or of up to 16 subjects, or name the entity in every pattern."}}}
```

The Console refused the question before sending anything to the database. An agent cannot start a read of every record that would keep the gateway busy, and the message names the ways to ask instead.

For an account of any size, the tool to use is `ask_across_subjects`, from [Questions across subjects](/questions). The agent asks for a count, now:

```console
$ mcp_tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count"}' \
    | jq -c '{count, complete, position: .holdsFor.position, validAt: .holdsFor.validAt, route: .route.code}'
{"count":10,"complete":true,"position":89,"validAt":"2020-02-11T00:00:00.000Z","route":"index"}
```

Ten, the same as the query. Then it changes one thing, the `basis`, to ask about February 3 as the store had it at position 76:

```console
$ mcp_tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","basis":{"position":76,"validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{count, complete, position: .holdsFor.position, validAt: .holdsFor.validAt, route: .route.code}'
{"count":6,"complete":true,"position":76,"validAt":"2020-02-03T00:00:00.000Z","route":"sweep"}
```

Six subjects were in `Review` on February 3, and ten are now. Each answer states the position and the valid time it holds for, so the agent can put both numbers in its report, and you can ask the same two questions later and get the same two numbers. The second answer took the slow exact route, `sweep`, because the playground's index answers only from position 89 onwards; [The index route and the sweep route](/questions#the-index-route-and-the-sweep-route) explains why both routes give the same answer.

Six then and ten now reads as if four more subjects went into `Review`. The counts cannot tell you that. Drop `"result":"count"` and the agent gets the subjects themselves, each with a Console link pinned to the same position and date:

```console
$ mcp_tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"basis":{"position":76,"validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{position: .holdsFor.position, ids: [.rows[].id | ltrimstr("acct/deep-1/")], firstPath: (.rows[0].consoleLink | sub("^https?://[^/]+"; ""))}'
{"position":76,"ids":["pl:00000001","pl:00000004","pl:00000007","pl:00000010","pl:00000013","pl:00000016"],"firstPath":"/accounts/deep-1/subjects/1?recorded=76&valid=2020-02-03T00%3A00%3A00.000Z"}
```

Compare this list with the ten from `query`. No subject is on both. The six that were in `Review` on February 3 have all left it, and the ten in `Review` now all entered it after that date. That is a finding worth putting in the note, and the agent could only make it because both lists were read from stated positions. Open the path under your Console's address to see subject 1 at position 76 and February 3.

The agent now has everything it needs for its report. What is left is the note.

### Refused writes

Before the agent saves, look at what the write tools will not do. Each of these calls goes through MCP, as the agent's would, and each is refused before anything is committed.

The first is a field the store uses for its own bookkeeping. `:f/live` is one of them; you can see it in the Datalog example in the [Tool catalogue](/tools):

```console
$ mcp_tool save_facts '{"entity":"acct/deep-1/pl:00000001","changes":{":f/live":"x"}}'
{"isError":true,"reply":{"error":{"code":"InvalidAttribute","message":"Use a plain attribute such as :task/field-0 or :review/outcome"}}}
```

`save_facts`, `correct_past_value` and `retire_fact` refuse any field name that is not a plain `:namespace/name`, and any name in the namespaces that Triplex and Datomic keep for themselves, such as `:f/` and `:db/`. They also refuse, with the code `Reserved`, any entity whose ID starts with `_triplex/` or `_tx/`, which is where Triplex keeps its own records. So whatever field an agent tries after misreading the schema, it cannot change the facts Triplex uses to track its own data.

The Console also reserves `:subject/account`, the reference that ties a subject to its account. The agent tries to change it.

```console
$ mcp_tool save_facts '{"entity":"acct/deep-1/pl:00000001","changes":{":subject/account":"acct/deep-2/directory"}}'
{"isError":true,"reply":{"error":{"code":"InvalidAttribute","message":"Use a plain attribute such as :task/field-0 or :review/outcome"}}}
```

Refused as well, so a careless save through these tools cannot move a subject to another account or break its link to its own. You might wonder whether any of these refused calls changed something anyway. Ask for the head:

```console
$ mcp_tool database_summary '{}' | jq -c '{head, transactionsSinceSeal}'
{"head":89,"transactionsSinceSeal":0}
```

Still 89, and no transactions since the playground finished starting.

### The note and its receipt

Now the agent records what it found. First it reads the note the subject has now, so it knows what its save replaces:

```console
$ mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '{position, facts: [.facts[] | {value, validFrom, id}]}'
{"position":89,"facts":[{"value":"Log-11a2vw8","validFrom":"2020-02-10T00:00:00.000Z","id":"01M8Z6HHXJB85BQXEKRHR52NKK"}]}
```

One note, `Log-11a2vw8`, true since February 10. `save_facts` takes the entity and the fields to change. This is the first call in the session that changes the playground, so Claude Code asks you before it runs:

```console
$ mcp_tool save_facts '{"entity":"acct/deep-1/pl:00000001","changes":{":subject/note":"Checked the hold of 2020-02-03: status was Review at position 76"}}' \
    | jq -c '{validFrom, receipt, readback, readbackMatches, position}'
{"validFrom":"2020-02-11T00:00:00.000Z","receipt":{"commandId":"demo:save:7c8109dc-31c3-4709-a968-7cd14d0869b3","txId":"_tx/01M8Z6HNSQDZ1N9MTKESN3Z6B1","position":90,"recordedAt":"2026-12-04T00:16:27.959Z","actor":"assistant"},"readback":{":subject/note":["Checked the hold of 2020-02-03: status was Review at position 76"]},"readbackMatches":true,"position":90}
```

The reply has three parts for the agent to check. The transaction ID, record time and command ID change on each run.

- **`receipt`** is the store's confirmation of the save: the transaction ID `txId`, the save's `position`, its `recordedAt`, the `actor`, which is `assistant`, and the `commandId` the Console made for this call. The receipt's position is the new head.
- **`readback`** is the note as the Console read it back at the receipt's position, straight after the save.
- **`readbackMatches`** is `true` when the value read back is the value sent. The agent can confirm its own save from this one reply, instead of reporting success because no error came back.

`validFrom` is the playground's present, February 11, 2020, not today's date. The playground's data lives in early 2020, and its tools treat February 11, 2020 as now, so the agent's note is true from that date on, and `Log-11a2vw8` stays true for the time before it.

Here is everything that happened inside that one call, and where each refusal on this page came from:

<svg role="img" viewBox="0 0 880 400" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>The six steps of one save_facts call over MCP, from the input check to the read back, with the refusal each step can give</title>
  <defs>
    <marker id="agent-arrow-2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <rect x="20" y="20" width="440" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="36" y="48" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">1. Input matches the schema, at most 20 fields</text>
  <rect x="20" y="82" width="440" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="36" y="110" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">2. The connection is a working copy</text>
  <rect x="20" y="144" width="440" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="36" y="172" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">3. Plain field names, text of 1 to 500 characters</text>
  <rect x="20" y="206" width="440" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="36" y="234" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">4. Read the entity's live facts at the head</text>
  <rect x="20" y="268" width="440" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="36" y="296" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">5. Commit as assistant, with a new command ID</text>
  <rect x="20" y="330" width="440" height="46" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="36" y="358" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">6. Read the saved values back at the new position</text>
  <line x1="240" y1="66" x2="240" y2="80" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#agent-arrow-2)"/>
  <line x1="240" y1="128" x2="240" y2="142" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#agent-arrow-2)"/>
  <line x1="240" y1="190" x2="240" y2="204" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#agent-arrow-2)"/>
  <line x1="240" y1="252" x2="240" y2="266" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#agent-arrow-2)"/>
  <line x1="240" y1="314" x2="240" y2="328" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#agent-arrow-2)"/>
  <line x1="460" y1="43" x2="482" y2="43" style="stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:4 3"/>
  <text x="490" y="48" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Refused: MCP error -32602, or InvalidInput</text>
  <line x1="460" y1="105" x2="482" y2="105" style="stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:4 3"/>
  <text x="490" y="110" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Refused: NotAWorkingCopy</text>
  <line x1="460" y1="167" x2="482" y2="167" style="stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:4 3"/>
  <text x="490" y="172" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Refused: InvalidAttribute, InvalidValue, Reserved</text>
  <line x1="460" y1="229" x2="482" y2="229" style="stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:4 3"/>
  <text x="490" y="234" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Refused: InvalidAttribute (a reference field)</text>
  <line x1="460" y1="291" x2="482" y2="291" style="stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:4 3"/>
  <text x="490" y="296" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">Refused: TransactionConflictError</text>
  <line x1="460" y1="353" x2="482" y2="353" style="stroke:var(--vp-c-brand-1);stroke-width:1.5"/>
  <text x="490" y="358" style="font-size:13px;font-family:inherit;fill:var(--vp-c-brand-1)">Reply: receipt, readback, readbackMatches</text>
</svg>

Read the right-hand column from the top. Both refused saves stopped at step 3. The schema refusal you got from `read_subject` happens at step 1 for every tool. None of them got as far as step 5, which is the only step that writes. Step 5 is also where the store guards the agent's save against a save made by someone else at the same moment. The commit carries a precondition that the entity's live facts are still the ones read at step 4. If the Console page or another agent changed the subject in between, the commit is refused with `TransactionConflictError` and nothing is written.

That precondition covers the time between steps 4 and 5, inside the call. It does not cover the time since the agent's own earlier read at position 89. `save_facts` has no input for the position the agent last read at, so a change made by someone else between the agent's read and its save is not detected, and the agent's save lands on top of it. The earlier value is not lost, because the save withdraws it and keeps it in history, but the agent would not know it had been there. If that matters for your task, have the agent call `database_summary` right before it saves and compare `head` with the position it read at, or save through the local API's `save`, which takes an `expectedPosition` and refuses with `StaleSave`, as on [Saves and receipts](/saves-and-receipts#preconditions).

### Auditing the agent's changes

The agent will report what it did. You do not have to rely on that report, because the agent's saves are in the store's feed with the actor `assistant`. That actor is shared by every MCP client, so it tells you a save came over MCP, not which agent or session made it; match the command ID from the save's receipt to find this one. Creating or publishing a version is recorded under `triplex/config-store` instead. In the setup, the feed had no commits by `assistant`. Ask it again for the commits made as `assistant` after position 89:

```console
$ mcp_tool change_feed '{"actor":"assistant","after":89}' \
    | jq -c '.transactions[] | {position, actor, commandId, changes: [.changes[] | {op, attribute, value, validFrom: .validFrom[0:10], validTo: ((.validTo // "open")[0:10])}]}'
{"position":90,"actor":"assistant","commandId":"demo:save:7c8109dc-31c3-4709-a968-7cd14d0869b3","changes":[{"op":"retract","attribute":":subject/note","value":"Log-11a2vw8","validFrom":"2020-02-10","validTo":"open"},{"op":"assert","attribute":":subject/note","value":"Log-11a2vw8","validFrom":"2020-02-10","validTo":"2020-02-11"},{"op":"assert","attribute":":subject/note","value":"Checked the hold of 2020-02-03: status was Review at position 76","validFrom":"2020-02-11","validTo":"open"}]}
```

One commit, at the receipt's position, made as `assistant`, with the command ID from the receipt. Its changes are the ones a note change always makes, as on [Saves and receipts](/saves-and-receipts#replacing-a-value): the old note `Log-11a2vw8` is withdrawn, asserted again with its interval ending on February 11, and the new note is asserted from February 11 on. The Console's Journal screen shows the same list, so someone reviewing the agent's work and the agent itself look at the same record.

Now check from outside the Console altogether, with the local API and the first reading from the setup:

```console
$ api history "$S" | jq -c '[.records[] | {position, actor}]'
[{"position":90,"actor":"assistant"},{"position":85,"actor":"playground-seed"},{"position":76,"actor":"playground-seed"},{"position":69,"actor":"playground-seed"},{"position":60,"actor":"playground-seed"},{"position":53,"actor":"playground-seed"},{"position":6,"actor":"playground-seed"}]
```

The agent's save is at the top, made as `assistant`, above the six saves made by `playground-seed`. Two different servers, the local API and the Console, agree on who changed the subject and when.

Last, the claim from earlier: a read pinned to a position returns the same answer after later saves. Repeat the read at position 76:

```console
$ mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{position, basis, facts: [.facts[] | {value, id}]}'
{"position":76,"basis":"recorded at position 76, valid 2020-02-03T00:00:00.000Z","facts":[{"value":"Review","id":"01M8Z6HD8CE5S1DQ1VCZV325NM"}]}
```

The pinned read returns `Review` with the same fact ID, `01M8Z6HD8CE5S1DQ1VCZV325NM`, as before the save. The evidence the agent gave for its finding reads the same after its own save, so anyone who checks the report later gets the answer the agent got.

### A lost reply

If the connection drops after the agent sends `save_facts`, the agent cannot tell whether the save committed. Sending the same call again is not safe: `save_facts` makes a new command ID for every call, so a second call saves a second time, as [Console and MCP tools](/console#tools-that-change-data) explains. Have the agent call `change_feed` with `actor` set to `assistant` and `after` set to the last position it read, as in the audit above, and follow `next` until it is `null`, because a filtered page can come back empty with a `next`. Look for a commit that changes this subject's note to the text it sent; a note alone could match another save, so check the subject and attribute too. If it is there, the save committed and there is nothing to resend. If it is not, that does not settle it while the first call could still reach the store, so wait and look again before deciding the save failed.

## Limits in 0.1

These are the limits you are most likely to run into when an agent works on the playground. The right-hand column says what to do about each one.

| Limit                                                                                                                                            | What to do                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The Console's MCP server runs over stdio only, from the checkout that started the playground.                                                    | Register it from that checkout, as above. Another machine cannot connect to it.                                                                                                                                                                                                                                                                             |
| `save_facts`, `correct_past_value` and `retire_fact` take no expected position and no command ID.                                                | Each tool guards the state it read itself: it commits only if the record's facts have not changed since its own read. For a save that must rest on an earlier read of yours, use the local API's `save` with `expectedPosition`, or an SDK precondition. Check `change_feed` before you resend after a lost reply. `create_entity` does take a `commandId`. |
| On the playground's subjects, `save_facts` takes text values of 1 to 500 characters, at most 20 fields per call.                                 | Save other kinds of value through the SDK, or with `create_entity` on an entity type with a published version. The local API's `save` takes text too, for its three fields.                                                                                                                                                                                 |
| `save_facts` saves values valid from the playground's present, February 11, 2020; `create_entity` uses today's date unless you pass `validFrom`. | Use `correct_past_value` for a value that was true from an earlier date, and pass `validFrom` to `create_entity` on the playground.                                                                                                                                                                                                                         |
| A read pinned by `recordedAt` reports the head as its `position`, not the position it read at.                                                   | Pin by `position` when the agent must quote where it read.                                                                                                                                                                                                                                                                                                  |
| Some schema descriptions use the larger demo database as their example, such as `account-003` and subject numbers from 0.                        | Rely on the refusal messages, which state the playground's accounts and ranges.                                                                                                                                                                                                                                                                             |
| An input that does not match a tool's schema is refused as MCP text, not as an `error` object with a `code`.                                     | In a program, handle both forms.                                                                                                                                                                                                                                                                                                                            |
| `remove_on_request` removes only the playground's separate removal example.                                                                      | See [The removal example in the playground](/removal#the-removal-example-in-the-playground).                                                                                                                                                                                                                                                                |
| The playground MCP server marks `erase` with `readOnlyHint: false` and `destructiveHint: true`.                                                  | Use your client's permission rules to require approval for removal. See [Read-only marks](/console#read-only-marks).                                                                                                                                                                                                                                        |

Every reply on this page came from calling the server directly with `mcp_tool` or `tool`, not from a recorded Claude Code conversation. Which tools an agent chooses, and in what order, depends on the agent and on what you ask it.

## Related pages

The two MCP servers, how a client connects, and the read-only marks are on [Console and MCP tools](/console#agents-over-mcp). Every tool's inputs are in the [Tool catalogue](/tools), and other MCP clients are covered in [MCP client connections](/agents). Receipts and preconditions are explained in [Saves and receipts](/saves-and-receipts), and reading at a stored position in [Positions and pinned reads](/pinned-reads). The codes an agent can be refused with are collected in [Error codes](/error-codes).
