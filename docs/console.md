---
description: The Console's 29 tools, how to call them from curl, the browser and an agent over MCP, what every reply carries, and which calls are refused.
---

# Console and MCP tools

We have called Console tools with the `tool` function since the first page, a few at a time. This page goes through them as a whole. By the end you will be able to find any tool and its inputs without reading source code, call it from your terminal, open its answer in the browser, and give the same tools to an AI agent. You will also know how to see afterwards exactly what the agent changed.

Most database consoles are a separate program from the database's API: the buttons do one thing, the API does something slightly different, and an agent gets a third set of commands written for it. The Triplex Console has one list of tools, and everything reaches the data through that list. The browser page, the `tool` function and an agent run the same code with the same inputs and get the same JSON back. So a call you work out in the terminal can be pasted into an agent's instructions unchanged, and an answer an agent gives you comes with a link that opens it in the browser.

## Tools and the three ways to call them

A **tool** is one named operation, such as `read_subject`, that takes a JSON object as input and returns a JSON object. The Console has 29 of them. There are three ways to reach them:

<svg role="img" viewBox="0 0 760 320" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>The Console page and your terminal call the Console's HTTP server on port 4187, an agent starts its own MCP process, and both processes run the same 29 tools, which read and write through the Datomic gateways</title>
  <defs>
    <marker id="con-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <rect x="265" y="12" width="280" height="298" rx="8" style="fill:none;stroke:var(--vp-c-divider);stroke-width:1.5;stroke-dasharray:6 4"/>
  <text x="405" y="34" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-2)">Same tool code in two processes</text>
  <rect x="20" y="50" width="200" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="120" y="73" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">The Console page</text>
  <text x="120" y="93" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">reads and writes</text>
  <rect x="20" y="140" width="200" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="120" y="163" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Your terminal</text>
  <text x="120" y="183" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">tool and curl: reads only</text>
  <rect x="20" y="240" width="200" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="120" y="263" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">An agent</text>
  <text x="120" y="283" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">reads and writes</text>
  <rect x="280" y="46" width="250" height="78" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="405" y="68" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">HTTP server on port 4187</text>
  <text x="405" y="89" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">POST /api/tools/&lt;name&gt;</text>
  <text x="405" y="110" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">writes only from its own page</text>
  <rect x="280" y="150" width="250" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="405" y="173" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">29 tools, one catalogue</text>
  <text x="405" y="193" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">the same code in both</text>
  <rect x="280" y="232" width="250" height="64" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="405" y="257" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">MCP process over stdio</text>
  <text x="405" y="279" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">started by the agent</text>
  <rect x="590" y="150" width="150" height="56" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="665" y="173" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Datomic gateways</text>
  <text x="665" y="193" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">read and write</text>
  <line x1="220" y1="78" x2="276" y2="80" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow)"/>
  <line x1="220" y1="168" x2="276" y2="108" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow)"/>
  <line x1="220" y1="268" x2="276" y2="266" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow)"/>
  <line x1="405" y1="124" x2="405" y2="146" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow)"/>
  <line x1="405" y1="232" x2="405" y2="210" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow)"/>
  <line x1="530" y1="178" x2="586" y2="178" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow)"/>
</svg>

Follow the arrows into the middle box. The browser page and your terminal both send `POST /api/tools/<name>` to the Console's HTTP server on port 4187. An agent does not use that port. It starts a process of its own and talks to it over the Model Context Protocol (MCP), the protocol AI agents use to list tools and call them. The two processes load the same tool code, so all three paths end at the same 29 tools, and only the tools reach the gateways. The one difference is written in the top box: the HTTP server runs a tool that changes data only when the request comes from the Console's own page. That is why your terminal reads only. We go through that rule in [Tools that change data](#tools-that-change-data).

Which way you pick depends on what you are doing:

| Way           | How you reach it                                                  | When it fits                                                   |
| ------------- | ----------------------------------------------------------------- | -------------------------------------------------------------- |
| Browser       | Open `http://127.0.0.1:4187/`                                     | Looking around, comparing two states, making a change by hand  |
| `tool` (curl) | `POST /api/tools/<name>` with a JSON body                         | Scripts, checks you want to repeat, the examples in this guide |
| Agent (MCP)   | Register the Console's MCP server with your agent, as shown below | Asking questions in plain words, letting an agent make changes |

## The tool catalogue

You never have to guess what tools exist. The Console publishes a catalogue at `GET /api/catalogue`, and it is the same list the browser page and the MCP server are built from. Count the tools and list their groups:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue | jq -c '{tools: (.tools | length), groups}'
{"tools":29,"groups":["The database","Types","Entities","Subjects","Time","Questions","Across subjects","Changes","The feed","Derivations","Removal"]}
```

Twenty-nine tools in eleven groups, and most group names match a page of this guide. Narrow it to one group:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue | jq -c '[.tools[] | select(.group == "Time") | .name]'
["read_subject_at","field_history"]
```

Those are the two tools behind [Valid time and record time](/valid-time-and-record-time) and [Journal and field history](/history). Each entry also has a `changes` flag, which says whether the tool writes to the database. It is the first thing to check before you let an agent call a tool:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue | jq -c '[.tools[] | select(.changes) | .name]'
["create_account","define_entity_type","move_live","create_entity","create_subject","save_facts","correct_past_value","retire_fact","remove_on_request"]
```

Nine tools write. The other twenty only read, so you can call them as often as you like without changing anything. Two of the writing tools keep older names: `define_entity_type` creates a configuration version, and `move_live` publishes one, as [Manage entity types at runtime](/entity-types-at-runtime#in-the-console) shows.

Use `create_account` with an account ID and a name to add a playground account. Then call `create_subject` with the account ID, a name and a status. Both return a receipt and a link. The subject's number is allocated by the store, and the account's subject list updates after the save.

The catalogue also lists the inputs each tool takes, as a JSON Schema in `inputSchema`. When you are not sure what a tool accepts, ask for its field names:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '.tools[] | select(.name == "read_subject") | .inputSchema.properties | keys'
["account","attribute","basis","root","subject"]
```

That is the full list for `read_subject`. Each field has a `description` next to it in the schema, and that description is the text an agent reads when it decides how to call the tool.

Last, every entry carries `sentences`: things you might say to an agent that this tool answers. Here are the ones for the tools that change facts:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '.tools[] | select(.group == "Changes") | {name, say: .sentences[0]}'
{"name":"save_facts","say":"Set :review/outcome on review 12 of account-003 to approved."}
{"name":"correct_past_value","say":"We learned the outcome of review 12 of account-003 was approved from last Monday. Record that."}
{"name":"retire_fact","say":"Retire :review/note on review 12 of account-003."}
```

The sentences, and some of the field descriptions, were written for a larger test database whose accounts are named like `account-003`. The playground does not have those accounts. Send the sentence's account as it is, and the reply tells you which accounts there are:

```console
$ tool read_subject '{"account":"account-003","subject":12}' | jq -c '.error'
{"code":"UnknownAccount","message":"Choose one of deep-1, wide-2, small-3, small-4, small-5 (or 1 to 5)"}
```

The refusal lists all five accounts and their numbers, so an agent that borrows a sentence as it is can correct its next call from this reply alone. When you borrow a sentence yourself, put in `deep-1` and a subject number from the playground.

## Naming a subject

Most tools are about one subject, and they all let you name it in the same two ways. You can give the subject's ID as `root`, which is what we have done so far:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '{subjectId, position, facts: [.facts[] | {attribute, value}]}'
{"subjectId":"acct/deep-1/pl:00000001","position":89,"facts":[{"attribute":":subject/note","value":"Log-11a2vw8"}]}
```

Or you can give the account and the subject's number in it, which is shorter to type and easier to say to an agent:

```console
$ tool read_subject '{"account":"deep-1","subject":1,"attribute":":subject/note"}' | jq -c '{subjectId, position}'
{"subjectId":"acct/deep-1/pl:00000001","position":89}
```

Same subject, same position. The account can be a number too: the playground's five accounts are numbered 1 to 5 in the order `list_accounts` returns them, so `1` is `deep-1`:

```console
$ tool read_subject '{"account":1,"subject":1,"attribute":":subject/note"}' | jq -c '{subjectId, position}'
{"subjectId":"acct/deep-1/pl:00000001","position":89}
```

Give one form or the other, not both. If you send both, the tool refuses the call rather than pick one:

```console
$ tool read_subject '{"account":"deep-1","subject":1,"root":"acct/deep-1/pl:00000002"}' | jq -c '.error'
{"code":"InvalidInput","message":"Give root, or account and subject, not both"}
```

Subject numbers in the playground start at 1. The schema's description of `subject` says "0 to its subject count - 1", which is true of the larger database the descriptions were written for, so an agent that reads it may well try subject 0. Ask for subject 0 directly and the refusal gives you the range:

```console
$ tool read_subject '{"account":"deep-1","subject":0}' | jq -c '.error'
{"code":"UnknownSubject","message":"deep-1 has subjects 1 to 16"}
```

A list is quieter about the same mistake. Ask `find_subjects` for three subjects starting at 0 and you get two, with no error:

```console
$ tool find_subjects '{"account":"deep-1","from":0,"count":3}' | jq -c '[.subjects[].subject]'
[1,2]
```

There is no subject 0, so the list starts at 1 and the count comes up one short. If an agent's answer about the playground looks one subject short, this is the first thing to check. To see every account's range before you start, ask `list_accounts`:

```console
$ tool list_accounts '{}' | jq -c '.accounts[] | {account, subjectNumbers}'
{"account":"deep-1","subjectNumbers":"1 to 16"}
{"account":"wide-2","subjectNumbers":"1 to 160"}
{"account":"small-3","subjectNumbers":"1 to 4"}
{"account":"small-4","subjectNumbers":"1 to 5"}
{"account":"small-5","subjectNumbers":"1 to 7"}
```

The order of these lines is the order the account numbers follow, so `wide-2` is account 2 and `small-5` is account 5.

You might wonder what "read a subject" covers. It is more than one record. `read_subject` reads the subject's root record and every record it reaches through references, all at one position. Leave out `attribute` and count:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001"}' | jq -c '{entities, factCount}'
{"entities":2,"factCount":10}
$ tool read_subject '{"root":"acct/deep-1/pl:00000001"}' | jq -c '[.facts[].entity] | unique'
["directory","pl:00000001"]
```

Two records. One is the subject's own root, `pl:00000001`, and the other is the account's `directory` record, which the root points at through `:subject/account`. The tool shortens each record ID by dropping the account part, `acct/deep-1/`, because every record here is in the same account. Tools that work on one record rather than a whole subject, such as `field_history` and `save_facts`, take the full record ID as `entity`.

When you give `field_history` an account and subject without specifying `kind`, it defaults to `task` and reads the first task's field. Pass `kind: "root"` to read a field on the subject's own record.

## Reply fields

Every tool's reply is that tool's own answer plus the same few fields added by the Console. Look at the top-level fields of the read we made a moment ago:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -c 'keys'
["account","consoleUrl","database","entities","factCount","facts","position","readBasis","subject","subjectId","timing"]
```

`facts`, `subjectId` and the counts are the answer. Successful reads like this one report `position`, `timing` and `database`, with `consoleUrl` when there is a link to open. A refusal carries only `error`, as you saw on [Error codes](/error-codes), and a tool that is not available on a connection answers with `available: false` and a reason instead. `position` you already know from [Positions and pinned reads](/pinned-reads). For a read pinned to a position it is that position, for a read of the latest state it is the head the answer was read at, and for a tool that writes it is the position of its commit. Two tools report it differently. A read pinned by `recordedAt` reports the head in `position` and gives the exact read times in `readBasis`, and the removal example reports the account database's head in `position` and the removal itself in `removalPosition`. So before you store a `position` to repeat a read, check that it is the one the read used. The API's `timings` has durations, any of which can be `null`, and a `traceId`. Console `timing` also lists each request the Console sent.

`timing` shows how many requests the tool sent to the gateways and which ones. Read a whole subject and list them:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001"}' | jq -c '.timing | {requests, routes: [.calls[].route]}'
{"requests":2,"routes":["/v1/db/{db}/basis","/v2/db/{db}/reach"]}
```

Two requests: `basis` asks the read gateway for its latest position, and `reach` reads every record of the subject at that position in one go. So a subject read takes two requests whether the subject has two records or two hundred. The work inside those requests still grows with the subject: the gateway reads and returns every row it reaches, and it stops at its own limits for one read. Now read three subjects together with `read_many_subjects`:

```console
$ tool read_many_subjects '{"account":"deep-1","subjects":[1,2,3]}' \
    | jq -c '{totalFacts, requests: .timing.requests, routes: [.timing.calls[].route]}'
{"totalFacts":30,"requests":2,"routes":["/v1/db/{db}/basis","/v2/db/{db}/reach-many"]}
```

Three subjects and thirty facts, and still two requests: all three subjects come back from one read at one position. `read_many_subjects` takes up to 16 subjects, and because they are read together, no save can fall between one subject and the next. The other fields of `timing` are `serverMs`, the time the gateways spent on those requests, and `roundTripMs`, the time measured on the machine running the Console server. A tool that does part of the work itself, such as `query`, adds `consoleMs`. Your numbers will differ from run to run, so the examples here leave them out.

`database` says which database answered:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -c '.database | {label, workingCopy}'
{"label":"Playground (working copy)","workingCopy":true}
```

The same Console code can be pointed at other databases, so a pasted answer always says where it came from. `workingCopy` is `true` on the playground, and it is the reason any tool may write here at all. On a connection that is not a working copy, the nine tools that change data refuse with `NotAWorkingCopy`.

## Console links

The last field, `consoleUrl`, opens the same subject at the cut the tool read. Name the subject by `root` and the link points at the subject's record page.

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -r '.consoleUrl'
http://127.0.0.1:4187/entities/acct%2Fdeep-1%2Fpl%3A00000001?asSubject=1&recorded=89&validAtMs=1581379200000
```

Name it by account and number and the link follows that form.

```console
$ tool read_subject '{"account":"deep-1","subject":1,"attribute":":subject/note"}' | jq -r '.consoleUrl'
http://127.0.0.1:4187/accounts/deep-1/subjects/1?recorded=89&validAtMs=1581379200000
```

Both links open the same subject at position 89 and midnight UTC on February 11, 2020. The tool included both times even though we asked for the latest state. You can also request that position explicitly by passing `basis.position`, as on [Positions and pinned reads](/pinned-reads).

```console
$ tool read_subject '{"account":"deep-1","subject":1,"attribute":":subject/note","basis":{"position":89}}' \
    | jq -c '{position, consoleUrl}'
{"position":89,"consoleUrl":"http://127.0.0.1:4187/accounts/deep-1/subjects/1?recorded=89&validAtMs=1581379200000"}
```

The link puts the position in `recorded` and the valid instant in `validAtMs`. If you read by `basis.recordedAt`, the link uses `recordedAtMs` for the record time. Both time parameters use epoch milliseconds and preserve fractional milliseconds. Change the position to read an older note.

```console
$ tool read_subject '{"account":"deep-1","subject":1,"attribute":":subject/note","basis":{"position":46}}' \
    | jq -c '{position, value: .facts[0].value, consoleUrl}'
{"position":46,"value":"Log-0sbyl5n","consoleUrl":"http://127.0.0.1:4187/accounts/deep-1/subjects/1?recorded=46&validAtMs=1581379200000"}
```

Open that link and the browser shows `Log-0sbyl5n` at position 46 and the same valid instant. At position 89 the note is `Log-11a2vw8`. When an agent reports what it found, ask it to include `consoleUrl` so you can reopen the state it read.

`consoleUrl` can be absent when `read_subject_at` returns a comparison whose earlier record time is below the connection's supported range. The reply still includes the comparison and both read cuts.

`read_many_subjects` reads the selected subjects together and includes their numbers, recorded cut and valid instant in the link. It opens those subjects on the account page. Each subject's link keeps the same cut.

```console
$ tool read_many_subjects '{"account":"deep-1","subjects":[1,2,3]}' | jq -r '.consoleUrl'
http://127.0.0.1:4187/accounts/deep-1?subjects=1%2C2%2C3&recorded=89&validAtMs=1581379200000
```

## Input checks

[Error codes](/error-codes#input-checks-in-the-console) showed the two rules the Console applies to inputs: a value of the wrong type is refused with a message that names the field, and a field the tool does not know is dropped without a word. The local API does the opposite with unknown fields and refuses them. Here is what the second rule costs you when the dropped field is one you meant to send. Misspell `attribute` and compare with the correct spelling:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","atribute":":subject/note"}' | jq -c '{facts: (.facts | length)}'
{"facts":10}
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -c '{facts: (.facts | length)}'
{"facts":1}
```

The misspelled field was dropped without a word, so the first call read everything about the subject: ten facts instead of one. It is not an error, so nothing tells you. When a Console reply has more in it than you asked for, check the spelling of each optional field against the catalogue's `inputSchema`.

The other quiet mistake is an attribute without its leading colon:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":"subject/note"}' | jq -c '{facts, error}'
{"facts":[],"error":null}
```

The tool accepts `subject/note` as an input string. The stored attribute is `:subject/note`, so the reply has no matching facts.

Where the inputs contradict each other, the tools do refuse. A `basis` can name a position or a record time, but not both, because the two could point at different states:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","basis":{"position":46,"recordedAt":"2020-01-10T00:00:00Z"}}' \
    | jq -c '.error'
{"code":"InvalidInput","message":"Give recordedAt or position, not both"}
```

You might wonder what happens if you pin a position the playground has not reached yet, say one an agent made up. The tool does not quietly read the latest state instead. It refuses, and tells you where the head is:

```console
$ tool read_subject '{"account":"deep-1","subject":1,"basis":{"position":500}}' | jq -c '.error'
{"code":"InvalidInput","message":"Position 500 is after the head 89"}
```

So a pinned read either returns the state at exactly that position or returns nothing. Every refusal from inside a tool has HTTP status 400 and this same `error` shape; the full list of codes is on [Error codes](/error-codes).

## Tools that change data

You saw on [Corrections and retirements](/corrections-and-retirements) and again on [Error codes](/error-codes#refusals-from-the-console-tools) that `tool` cannot call a tool that changes data. Any of the nine, sent with the `tool` helper or any other request that has no `Origin` header, is refused with HTTP status 403 and the code `OriginRequired`, before the Console reads the request body, so nothing is written. Here is why, and what it protects.

The check is on the request's `Origin` header. When a web page sends a `POST` to another site, the browser adds `Origin` and fills in the address of the page that sent it. curl sends no `Origin` at all. The Console's HTTP server uses the header in two ways. A request with no `Origin` may read but not write; that is the case for your terminal. A request whose `Origin` is any page other than the Console's own is refused outright, even for a read. Pretend to be another site and ask for subject 1:

```console
$ curl --silent -H 'Content-Type: application/json' -H 'Origin: https://example.com' \
    -d '{"account":"deep-1","subject":1}' http://127.0.0.1:4187/api/tools/read_subject | jq -c '.error'
{"code":"OriginRefused","message":"Requests come only from the console's own page"}
```

So a web page you have open in another tab can neither read your playground nor change it, even though both live on your machine. Only the Console's own page can do both. The server is also strict about the method. Every call must be a `POST`, and a `GET` is refused with status 405:

```console
$ curl --silent -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4187/api/tools/read_subject
405
```

### Actors

Changes therefore come from two places: the Console page in your browser, and an agent connected over MCP. The store records which one made each change. Every commit carries an **actor**. Ordinary Console writes use `console` on the page and `assistant` over MCP. Configuration writes use `triplex/config-store`, and the removal example has its own database and receipt. On a fresh playground, count the commits by actor:

```console
$ tool change_feed '{"after":0,"limit":200}' \
    | jq -c '[.transactions[].actor] | group_by(.) | map({actor: .[0], commits: length})'
[{"actor":"playground-publish","commits":2},{"actor":"playground-seed","commits":85},{"actor":"triplex/config-store","commits":2}]
```

All 89 commits came from the playground starting up: 85 wrote the invented data, and the other four are the playground's two runs of Apply policy to account, two commits each, which [Manage entity types at runtime](/entity-types-at-runtime#applying-a-policy-to-an-account) reads. Each commit also carries the command ID it was saved under. Look at the last five:

```console
$ tool change_feed '{"after":84,"limit":5}' | jq -c '.transactions[] | {position, actor, commandId, totalChanges}'
{"position":85,"actor":"playground-seed","commandId":"seed:edit-1581292800000:0","totalChanges":96}
{"position":86,"actor":"playground-seed","commandId":"seed:edit-1581292800000:16","totalChanges":96}
{"position":87,"actor":"playground-seed","commandId":"seed:edit-1581292800000:32","totalChanges":96}
{"position":88,"actor":"playground-seed","commandId":"seed:edit-1581292800000:48","totalChanges":24}
{"position":89,"actor":"playground-seed","commandId":"seed:load","totalChanges":1}
```

A commit made through the Console looks the same, with the actor `console` or `assistant` and a command ID that starts with `demo:` and a label for the change, such as `demo:save:`. Now ask only for the agent's commits:

```console
$ tool change_feed '{"after":0,"limit":200,"actor":"assistant"}' | jq -c '{actor, transactions: (.transactions | length), next}'
{"actor":"assistant","transactions":0,"next":89}
```

None yet. Keep this call. After you let an agent work on the playground, run it again, and it lists the commits saved with the actor `assistant`, each with its changes, in order. One page reads at most 200 commits, so follow `next` until it is `null` to see them all. The actor names the kind of caller, not one agent or one session, so use the command IDs and subjects in the list to pick out a particular change. Two kinds of change are not in this list: creating and publishing a version are saved with the actor `triplex/config-store`, and the removal example writes to its own database. Within those limits, you do not have to rely on the agent's own account of what it did.

For a shorter answer, ask the feed for a summary by subject instead of a list of commits. Given the position you started from, it names every subject that changed after it:

```console
$ tool change_feed '{"after":89,"summary":true}' | jq -c '{after, transactionsRead, subjectsChanged, subjects}'
{"after":89,"transactionsRead":0,"subjectsChanged":0,"subjects":[]}
```

Nothing has changed since position 89. Note the head before an agent session, run this with that position afterwards, and you get the list of subjects to look at, each with how many commits and facts changed and its last position.

### Changes made through the Console

Before you use the writing tools, know three things about them. They come from the tools' code; showing their output here would mean changing the playground:

- **Each change is guarded by the record's current state.** `save_facts` reads the record's current facts and commits only if none of them changed in between. If another save got there first, the commit is refused and you read again, as with the precondition on [Saves and receipts](/saves-and-receipts).
- **Keep the position and command ID with a write.** Pass the read's position as `expectedPosition` to refuse a changed record with `StaleSave`. Most Console writes also take your `commandId`. If the reply gets lost, call `change_feed` with that ID and optionally its account. A command-only lookup covers the shared working-copy database. Use a separate feed call for entity, time, actor or pagination filters. An acknowledged receipt still comes back if the separate read-back fails. Its `verification.status` says whether the read matched. The playground's removal example has its own position and fixed command. Use the position from the `database_summary.removalExample` when requesting removal. Repeat the call without that position to recover its receipt.
- **The reply checks itself.** `save_facts` returns the receipt (`txId`, `position`, `recordedAt`, `actor` and the command ID), then reads the values back at the receipt's position and returns them as `readback`, with `readbackMatches` set to `true` when they are what was sent. An agent can confirm its own save from the reply, without a second call.

On the playground's subjects, `save_facts` takes text values of 1 to 500 characters, and refuses an empty or longer value with `InvalidValue`. It takes at most 20 attributes per call. It also refuses the store's own attributes, such as names that start with `:db/` or `:triplex`, with `InvalidAttribute`.

## The Console in the browser

Open `http://127.0.0.1:4187/`. The sidebar has **Home**, then a **Data** group with **Entity types** and **Accounts**, then **Query**, **Ask across subjects**, **Journal**, **Configuration**, **Ask your assistant**, and **About this database** at the bottom. The header has a **Basis** control with two halves: **Recorded: what the store knew** (latest, at a position, or at a record time) and **Valid: what was true** (now, or on a date). That is the same pair of choices a tool's `basis` field takes, and the badge next to it reads `LATEST` until you change either one.

To reach our subject:

1. Under **Accounts**, choose `deep-1`.
2. In **Go to subject**, enter `1` and choose **Open**. You arrive at `/accounts/deep-1/subjects/1`, the same subject page shown in [Console links](#console-links).
3. The subject page has five tabs: **Facts**, **History**, **Both time axes**, **Journal** and **Derivations**. **Read as subject** is on, so **Facts** shows both records we found with `read_subject`, the root and the directory.

Every screen gets its data from tool calls. The page asks the Console server the same `POST /api/tools/<name>` you send with `tool`; besides those, the browser loads only the connection details and the tool catalogue, from `/api/connection` and `/api/catalogue`. This table shows which tool each screen calls, so you know which curl command gives you the same data:

| Screen                       | Tool it calls                       |
| ---------------------------- | ----------------------------------- |
| Home and About this database | `database_summary`                  |
| Home, Latest changes         | `change_feed` with `limit` 5        |
| An account's page            | `find_subjects`                     |
| Facts on a subject's page    | `read_entity` with `asSubject`      |
| History                      | `field_history`                     |
| Both time axes               | `read_subject_at` and `read_entity` |
| Journal                      | `change_feed`                       |
| Query                        | `query`                             |
| Ask across subjects          | `ask_across_subjects`               |
| Configuration                | `list_releases` and `move_live`     |

The Console uses **Create version** when you define an entity type. In **Configuration**, choose **Publish version** to publish a version for new saves, or **Publish this version again** for a previously published version that is now inactive.

Above every answer there is an answer line: **Position**, **Store**, **Round trip**, sometimes **Console**, and the number of requests. They are the reply fields from earlier, shown as labels. Hold the pointer over the request count to see each gateway route, the same list `.timing.calls` gave us:

| Label        | Reply field          | What it measures                                                                                             |
| ------------ | -------------------- | ------------------------------------------------------------------------------------------------------------ |
| Position     | `position`           | The reply's `position`: for most reads the state the answer was read from, for a write the commit's position |
| Store        | `timing.serverMs`    | Time spent in the gateways, summed over the requests                                                         |
| Console      | `timing.consoleMs`   | Time the Console server spent working out the answer itself                                                  |
| Round trip   | `timing.roundTripMs` | Elapsed time on the machine running the Console server                                                       |
| _n_ requests | `timing.requests`    | How many gateway requests the answer took                                                                    |

At the right end of the answer line is **Ask your assistant**. It opens two things: **Say this**, a sentence you could give an agent, and **It calls**, the exact tool name and input behind what is on screen, with **Copy sentence** and **Copy call** buttons. Copy the call and you can run the same read with `tool` in your terminal. This is the quickest way to turn something you found by clicking into a script or an agent instruction.

Changing a fact in the browser goes through one sheet. On a record's page, choose **Change a fact**. The **Form** tab asks for an **Action** (**Change the value** or **Retire the fact**), the **Attribute**, the **New value (text)**, and **Valid from**: **now**, or **a past date (a correction)**. That one form covers three tools: a change from now is `save_facts`, a change from a past date is `correct_past_value`, and a retirement is `retire_fact`. Before you commit, the **Transaction** tab shows the tool call and a preview of its operations, including the retraction of the old fact and its replacement with an end date. The preview is built from the facts on screen and your browser's clock. When you choose **Commit**, the server works the operations out again from the record's facts at that moment and the playground's clock, and checks that the facts it read have not changed before it commits; for a past correction the operations it commits can therefore differ from the preview. A notification shows the receipt.

A change in the browser is a real commit to your playground. The head moves past 89, and the outputs on earlier pages will no longer match yours if you rerun them. `pnpm playground stop` followed by `pnpm playground start` gives you a fresh playground at position 89 again.

## Agents over MCP

The playground runs two MCP servers, and it helps to know which is which before you connect an agent:

<svg role="img" viewBox="0 0 760 250" style="max-width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">
  <title>An agent can connect to the playground API's 13 actions or the Console's 29 tools over HTTP or stdio. Both use the same Datomic database.</title>
  <defs>
    <marker id="con-arrow-2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--vp-c-text-2)"/></marker>
  </defs>
  <rect x="20" y="95" width="150" height="60" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="95" y="120" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">An agent</text>
  <text x="95" y="140" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">an MCP client</text>
  <rect x="290" y="15" width="280" height="84" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="430" y="39" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Playground API, port 4186</text>
  <text x="430" y="61" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">13 actions: current, save, ...</text>
  <text x="430" y="83" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">over HTTP at /mcp, or stdio</text>
  <rect x="290" y="150" width="280" height="84" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-brand-1);stroke-width:2"/>
  <text x="430" y="174" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Console, port 4187</text>
  <text x="430" y="196" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-1)">29 tools: read_subject, query, ...</text>
  <text x="430" y="218" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">over HTTP at /mcp, or stdio</text>
  <rect x="620" y="95" width="120" height="60" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-divider);stroke-width:1.5"/>
  <text x="680" y="120" text-anchor="middle" style="font-size:13px;font-family:inherit;font-weight:600;fill:var(--vp-c-text-1)">Datomic</text>
  <text x="680" y="140" text-anchor="middle" style="font-size:13px;font-family:inherit;fill:var(--vp-c-text-2)">one database</text>
  <line x1="170" y1="112" x2="286" y2="62" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow-2)"/>
  <line x1="170" y1="138" x2="286" y2="188" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow-2)"/>
  <line x1="570" y1="60" x2="616" y2="112" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow-2)"/>
  <line x1="570" y1="190" x2="616" y2="138" style="stroke:var(--vp-c-text-2);stroke-width:1.5" marker-end="url(#con-arrow-2)"/>
</svg>

The top box is the local API you call with `api`, offered as MCP. The bottom box is the Console's catalogue, served by the Console over HTTP or by a process the agent starts for stdio. Both end at the same database, so an agent can be given both and will see the same data through each. For most work the Console's 29 tools are the better set: they read many subjects at one position, ask questions across subjects, filter the change feed by actor, and every answer carries a link you can open. The API's actions are the ones to give an agent when it should save with a command ID it chooses, so that resending a save after a lost reply is safe, as with the local API's `save`. The Feature guide [Using Triplex from an agent](/using-triplex-from-an-agent) follows one agent session from registration to checking its changes; this section covers the two servers it connects to.

### The API's MCP server

The API's server is the easier one to look at, because it also answers MCP over plain HTTP at `http://127.0.0.1:4186/mcp`, the `MCP:` line the playground printed at startup. An MCP message is a JSON-RPC request: a `method`, an `id` to match the reply to, and `params`. Define a small function for it, the way we defined `api`:

```sh
mcp() { curl --silent -H 'Content-Type: application/json' -d "$1" http://127.0.0.1:4186/mcp; }
```

An agent starts every connection with `initialize`. Send one:

```console
$ mcp '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}' \
    | jq -c '.result | {protocolVersion, serverInfo}'
{"protocolVersion":"2025-06-18","serverInfo":{"name":"triplex-playground","version":"0.1.0"}}
```

Next the agent asks what tools there are, with `tools/list`:

```console
$ mcp '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | jq -c '[.result.tools[].name]'
["accounts","subjects","current","earlier","history","feed","save","duplicate","publish","release","erase","native","load"]
```

These are the 13 actions you have been calling with `api`, under the same names. Now call one the way an agent would, with `tools/call`:

```console
$ mcp '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}}}' \
    | jq -c '.result | {isError, ok: .structuredContent.ok, position: .structuredContent.position, content: [.content[].type]}'
{"isError":false,"ok":true,"position":89,"content":["text"]}
```

The `arguments` are exactly the body you would send to `api current`, and `structuredContent` is exactly the reply `api current` gives, with `ok`, `position` and the rest. `content` holds the same reply again as text, for agents that read only text. Change one thing and ask for a subject that does not exist:

```console
$ mcp '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:99999999"}}}' \
    | jq -c '.result | {isError, error: .structuredContent.error}'
{"isError":true,"error":{"code":"SubjectNotFound","message":"Choose a subject in this account"}}
```

A refused action is still a normal MCP result. `isError` is `true`, which tells the agent the call did not work, and the error code is the one from [Error codes](/error-codes). The mistake that does produce an MCP-level error is calling a tool by a name this server does not have, such as a Console tool:

```console
$ mcp '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"read_subject","arguments":{}}}' | jq -c '.error'
{"code":-32602,"message":"Unknown tool"}
```

The two servers have different tool lists, and `read_subject` belongs to the Console. If an agent reports "Unknown tool", check which server it sent the call to.

Most agents start an MCP server as a child process and talk to it over standard input and output, called stdio, rather than over HTTP. The API's server does that too: `cli.ts mcp` reads requests on stdio and passes each call on to the API on port 4186. Each request is one line of JSON on the process's input, and each reply is one line on its output. Run it from the checkout root and feed it two requests:

```console
$ printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' \
    '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}}}' \
    | node examples/playground/cli.ts mcp \
    | jq -c 'if .id == 1 then {id, tools: (.result.tools | length)} else {id, position: .result.structuredContent.position} end'
{"id":1,"tools":13}
{"id":2,"position":89}
```

Two lines in, two lines out, matched by `id`. This is the whole exchange an agent has with an MCP server, and it is the same for the Console's server below.

### The Console's MCP server

The Console serves MCP over Streamable HTTP at `http://127.0.0.1:4187/mcp`. It also offers stdio from a separate process. When the playground starts, it prints a command that registers the stdio server with Claude Code. Run it from the checkout root:

```sh
claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp
```

`$PWD` is expanded when you run the command, so the registration holds the full path to this checkout. From then on, a Claude Code session started in this checkout starts that process and keeps it for the session. The process reads the connection details that the playground in the same checkout wrote when it started, and runs the tools itself against that playground's gateways. It does not send its calls through port 4187; it uses that address only to build the `consoleUrl` links in its replies. If no playground is running in that checkout, the process stops as soon as it starts, and the agent gets no tools. This is what it prints:

```console
$ node examples/playground/cli.ts console-mcp </dev/null 2>&1 | grep '^Error'
Error: Run pnpm playground start first
```

Start the playground in that checkout and the same registration works without any change. Another MCP client takes the same command: `node` as the program and `examples/playground/cli.ts console-mcp` as its arguments, run from the checkout root.

Both MCP transports list the 29 tools from [The tool catalogue](#the-tool-catalogue), with the same names, titles, descriptions, input schemas and annotations as `/api/catalogue`. MCP calls behave like the Console's JSON tool calls, with three differences:

- **A reply is text.** Each result has one text item holding the tool's JSON, the same text that `tool` prints. Unlike the API's server, there is no `structuredContent`, so an agent that wants fields has to parse the text.
- **A wrong type is refused before the tool runs, in plain words.** A refusal from inside a tool, such as `UnknownSubject`, sets `isError` to `true` and its text is the same `{"error": ...}` object you get with curl. A value of the wrong type is different: the MCP library checks the input against the schema before the tool sees it, and the text is a sentence that starts `MCP error -32602: Input validation error`, not JSON. An agent that parses every refusal as JSON has to allow for both.
- **The nine changing tools work.** Local MCP clients can write to the working copy. The HTTP listener checks any browser Origin header it receives. Ordinary record changes use `assistant`, which is what the `change_feed` calls in [Actors](#actors) look for. Configuration changes use `triplex/config-store`, and removal returns a receipt from its own database.

### Read-only marks

Each tool in a `tools/list` reply carries annotations. A tool that only reads has `readOnlyHint: true`, and a tool that can write has `readOnlyHint: false`. The Console marks `save_facts`, `correct_past_value`, `retire_fact` and `remove_on_request` with `destructiveHint: true` because each can remove a visible value.

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '.tools[] | select(.name == "read_subject" or .name == "save_facts" or .name == "remove_on_request") | {name, readOnlyHint: .annotations.readOnlyHint, destructiveHint: .annotations.destructiveHint}'
{"name":"read_subject","readOnlyHint":true,"destructiveHint":false}
{"name":"save_facts","readOnlyHint":false,"destructiveHint":true}
{"name":"remove_on_request","readOnlyHint":false,"destructiveHint":true}
```

The playground API's MCP server marks both `save` and `erase` as writes. Only `erase` has `destructiveHint: true`.

```console
$ mcp '{"jsonrpc":"2.0","id":6,"method":"tools/list"}' \
    | jq -c '.result.tools[] | select(.name == "save" or .name == "erase") | {name, readOnlyHint: .annotations.readOnlyHint, destructiveHint: .annotations.destructiveHint}'
{"name":"save","readOnlyHint":false,"destructiveHint":false}
{"name":"erase","readOnlyHint":false,"destructiveHint":true}
```

Both removal tools remove the protected value of the example on [Protected fields and removal on request](/removal).

That is the end of the guided path. The last page, [Reference index](/reference-index), lists where each idea was explained and points you to the cheatsheets and the reference pages, including [Tool catalogue](/tools), which has every tool's inputs, and [MCP client connections](/agents), which covers other MCP clients.
