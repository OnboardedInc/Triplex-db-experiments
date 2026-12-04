---
description: How to connect a local MCP client, list its tools, and confirm a playground save or a Console save.
---

# MCP client connections

Model Context Protocol (MCP) is a protocol with which a client lists named tools and calls them
with JSON inputs. Start the playground before you connect a client, as described in the
[Introduction](/getting-started). The playground provides actions such as `current`, and the
Console provides tools such as `read_subject`.

| Tools                         | What to configure                                                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Playground actions over HTTP  | Use the full address labeled **MCP**, which ends in `/mcp`, with a client that sends MCP requests as HTTP `POST` and accepts JSON replies. The endpoint has no `GET` event stream and answers `GET` with HTTP 405. |
| Playground actions over stdio | Run `node` with arguments `["examples/playground/cli.ts", "mcp"]` from the checkout.                                                                                                                               |
| Console tools over stdio      | Run `node` with arguments `["examples/playground/cli.ts", "console-mcp"]` from the checkout.                                                                                                                       |

Stdio means standard input and output. For example, the client starts the Console child process
and exchanges calls and replies with it through the process's input and output. A [gateway](/architecture#the-processes) sends each
database request to Datomic.

<svg role="img" viewBox="0 0 760 190" style="max-width:100%;height:auto;font-family:inherit" xmlns="http://www.w3.org/2000/svg">
<title>Three routes from an MCP client to the Datomic gateway: playground HTTP, playground stdio through playground HTTP, and Console stdio</title>
<rect x="10" y="10" width="120" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="70.0" y="34.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">MCP client</text>
<rect x="380" y="10" width="150" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="455.0" y="34.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">playground HTTP</text>
<rect x="600" y="10" width="150" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="675.0" y="34.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Datomic gateway</text>
<path d="M130 30 L380 30" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="380,30 371.0,25.5 371.0,34.5" style="fill:var(--vp-c-text-2)"/>
<path d="M530 30 L600 30" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="600,30 591.0,25.5 591.0,34.5" style="fill:var(--vp-c-text-2)"/>
<rect x="10" y="75" width="120" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="70.0" y="99.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">MCP client</text>
<rect x="180" y="75" width="150" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="255.0" y="99.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">playground stdio</text>
<rect x="380" y="75" width="150" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="455.0" y="99.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">playground HTTP</text>
<rect x="600" y="75" width="150" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="675.0" y="99.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Datomic gateway</text>
<path d="M130 95 L180 95" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="180,95 171.0,90.5 171.0,99.5" style="fill:var(--vp-c-text-2)"/>
<path d="M330 95 L380 95" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="380,95 371.0,90.5 371.0,99.5" style="fill:var(--vp-c-text-2)"/>
<path d="M530 95 L600 95" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="600,95 591.0,90.5 591.0,99.5" style="fill:var(--vp-c-text-2)"/>
<rect x="10" y="140" width="120" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="70.0" y="164.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">MCP client</text>
<rect x="180" y="140" width="150" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="255.0" y="164.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Console stdio</text>
<rect x="600" y="140" width="150" height="40" rx="6" style="fill:var(--vp-c-bg-soft);stroke:var(--vp-c-text-2);stroke-width:1"/>
<text x="675.0" y="164.5" text-anchor="middle" style="font-size:13px;fill:var(--vp-c-text-1)">Datomic gateway</text>
<path d="M130 160 L180 160" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="180,160 171.0,155.5 171.0,164.5" style="fill:var(--vp-c-text-2)"/>
<path d="M330 160 L600 160" style="fill:none;stroke:var(--vp-c-text-2);stroke-width:1.5"/>
<polygon points="600,160 591.0,155.5 591.0,164.5" style="fill:var(--vp-c-text-2)"/>
</svg>

Each row is one way for a client to reach the gateway. The first two go through the playground's HTTP API, and the third goes through the Console.

## Console tool registration in Claude Code

1. From the checkout root, run the setup command that the launcher prints.

   ```sh
   claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp
   ```

2. Run `claude mcp get triplex-playground-console`. The lab run reported `Status: ✔ Connected`.
   The local setting registers this child process for the current project.

## Tool discovery and a read of a subject's note

1. List the tools with `tools/list`. The input schema in the reply lists the fields that each
   tool accepts. The playground catalogue lists 13 actions. The current Console catalogue lists 29 tools.
   On both servers, tools that change data carry `readOnlyHint: false`. The playground marks
   `erase` with `destructiveHint: true`. The Console marks `save_facts`,
   `correct_past_value`, `retire_fact` and `remove_on_request` because they can remove
   visible values.
2. Call `current` on either playground connection with these arguments. The `subjectId` field
   holds the subject ID.

   ```json
   { "accountId": "deep-1", "subjectId": "acct/deep-1/pl:00000001" }
   ```

3. Check `structuredContent.ok`, `structuredContent.position` and the `:subject/note` row in
   `structuredContent.records`. When the action runs and refuses, the reply sets `result.isError`
   and puts the code in `structuredContent.error`, for example `SubjectNotFound`. A tool name
   the server does not know gives a JSON-RPC error instead, with no `result`.
4. Call `read_subject` on Console MCP to read the same note by its root record ID.

   ```json
   { "root": "acct/deep-1/pl:00000001", "attribute": ":subject/note" }
   ```

5. Find the note in `facts` in the Console's JSON text reply. Keep the returned `position`.
   Open `consoleUrl` to see the subject in the Console at the cut the tool read. In this example
   the link contains `recorded=89` and `validAtMs=1581379200000`, which is midnight UTC on February 11, 2020.

## A save through playground MCP and receipt recovery

1. Read `current`. Send its `position` as `expectedPosition` to `save` with a new `commandId`
   and your `changes`. The lab run saved `{":subject/note":"MCP docs note"}`.
2. Check `structuredContent.ok` and the saved note in `structuredContent.records`. Keep
   `structuredContent.receipt`. Its `txId` identifies the save, and its `position` is the save's
   number in the commit sequence.
3. If the reply was lost, resend the same inputs with the same `commandId` in the same playground
   run. If the first call committed, the repeat returns its receipt. If the reply is `StaleSave`, read
   again and prepare a new save. The retry rules are listed in the
   [Local API reference](/local-api#retry-rules-by-error-code).

Here are the selected fields from the first save and the repeat over playground MCP. The first save was at position 90. Both calls returned the same receipt.

```text
{"ok":true,"receipt":{"txId":"_tx/01M8Z7AP59NK4F6JDT83QGYBAH","position":90,"recordedAt":1796344207529,"commandId":"mcp-docs-note"},"duplicate":false,"notes":["MCP docs note"]}
{"ok":true,"receipt":{"txId":"_tx/01M8Z7AP59NK4F6JDT83QGYBAH","position":90,"recordedAt":1796344207529,"commandId":"mcp-docs-note"},"duplicate":true}
```

## A save through Console MCP and its readback

1. Call `save_facts` with the example below.
2. Check `receipt`, the note in `readback` and `readbackMatches: true`. The lab run returned
   that flag and the new value at position `91` after the playground MCP save above.
3. After a lost reply, check the record's facts and journal before you decide whether to send another
   change. Console MCP generates a new command ID for each commit. The Journal screen is described
   in [Console and MCP tools](/console).

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "changes": { ":subject/note": "Console MCP docs note" }
}
```

Here are the receipt and readback from the Console MCP call. IDs and record times in these receipts change on a fresh run.

```text
{"receipt":{"commandId":"demo:save:4ea34dcf-621e-4634-9a62-aaa8f3c702c8","txId":"_tx/01M8Z7ARM6D0MDMDSW3RDHZA42","position":91,"recordedAt":"2026-12-04T00:30:10.054Z","actor":"assistant"},"readback":{":subject/note":["Console MCP docs note"]},"readbackMatches":true,"position":91}
```

The live check registered the configuration and called the same Console child directly over stdio.
It also read through playground HTTP and read and saved through playground stdio. Tool selection
inside a Claude Code conversation has not been checked and still needs a client walkthrough. Every
tool is listed in the [Tool catalogue](/tools), and [Using Triplex from an agent](/using-triplex-from-an-agent)
follows the tool calls of one agent session step by step.
