---
description: Connect a local MCP client, find a read tool and confirm a saved change.
---

# Connect an MCP client

Model Context Protocol (MCP) lets a client discover named tools and call them with JSON inputs.
Start the playground before connecting. A playground client calls actions such as `current`. A
Console client calls tools such as `read_subject`.

| What you want                 | What to configure                                                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Playground actions over HTTP  | Use the full URL labeled **MCP** in the startup output. The path is `/mcp`.                                          |
| Playground actions over stdio | Run `node` with arguments `["examples/playground/cli.ts", "mcp"]` and the checkout as the working directory.         |
| Console tools over stdio      | Run `node` with arguments `["examples/playground/cli.ts", "console-mcp"]` and the checkout as the working directory. |

Stdio is standard input and output. The MCP client starts the child process and exchanges
messages with it. The playground stdio child forwards calls to the running playground. The
Console stdio child reads the running instance's connection and calls its database gateways.

```text
MCP client → playground stdio child (optional) → playground HTTP → Datomic gateway
MCP client → Console stdio child → Datomic gateway
```

## Register the Console client

Run the setup line printed by the launcher from the checkout root if you use Claude Code.

```sh
claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp
```

The command registers the child process in the client's local configuration. Registration was
checked in an isolated client configuration. Connecting that registered process to a running
release checkout is to confirm at the release candidate.

## Discover a tool and read the note

1. Ask the client to list tools. MCP calls this operation `tools/list`. Use the returned input
   schema, which identifies the fields a particular tool accepts.
2. Call `current` on either playground transport with these arguments.

   ```json
   { "accountId": "deep-1", "personId": "person:deep-1:0000001" }
   ```

3. Read `structuredContent.ok`, `structuredContent.position` and the `:person/note` row in
   `structuredContent.records`. A refused tool call sets `isError` and includes an error code in
   the reply.
4. For the same note through Console MCP, call `read_subject` with these arguments.

   ```json
   { "root": "person:deep-1:0000001", "attribute": ":person/note" }
   ```

5. Read the Console's JSON text result. Keep its `position` and use `consoleUrl` to open the
   direct entity view. The note is in `facts`.

Tool lists and the playground read request were checked without a database. Live Console and
playground read results are to confirm at the release candidate. [Tool catalogue](/tools)

## Confirm a write and recover its receipt

1. Read `current` before a playground write. Send its `position` as `expectedPosition` to
   `save` with a new `commandId` and the intended `changes`.
2. Confirm `ok` and keep the receipt. Check that the saved note in `records` matches the edit.
   Use `receipt.txId` to identify the transaction and `receipt.position` to find it in history.
3. If the reply was lost, resend the exact same inputs with the same `commandId` in the same
   playground run. If the first call committed, the repeat returns the original receipt. If the
   service returns `StaleSave`, read again and prepare a new save.

For Console `save_facts`, check the receipt and `readbackMatches`. After a lost reply, check the
entity's current facts and journal before choosing whether to submit another change. This tool
generates its own command ID at commit time.

Live saves and recovery after a lost reply are to confirm at the release candidate.
[Local API retry rules](/local-api) · [Find a saved change in the Console](/console)
