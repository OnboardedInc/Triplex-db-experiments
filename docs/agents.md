---
description: How to connect a local MCP client, list its tools, and confirm a playground save or a Console save.
---

# MCP client connections

Model Context Protocol (MCP) is a protocol with which a client lists named tools and calls them
with JSON inputs. Start the playground before you connect a client, as described in the
[Introduction](/getting-started). The playground provides actions such as `current`, and the
Console provides tools such as `read_subject`.

| Tools                         | What to configure                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| Playground actions over HTTP  | Use the full address labeled **MCP**. It ends in `/mcp`.                                     |
| Playground actions over stdio | Run `node` with arguments `["examples/playground/cli.ts", "mcp"]` from the checkout.         |
| Console tools over stdio      | Run `node` with arguments `["examples/playground/cli.ts", "console-mcp"]` from the checkout. |

Stdio means standard input and output. For example, the client starts the Console child process
and exchanges calls and replies with it through the process's input and output. A [gateway](/console) sends each
database request to Datomic.

```text
MCP client → playground HTTP                   → Datomic gateway
MCP client → playground stdio → playground HTTP → Datomic gateway
MCP client → Console stdio                      → Datomic gateway
```

## Console tool registration in Claude Code

1. From the checkout root, run the setup command that the launcher prints.

   ```sh
   claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp
   ```

2. Run `claude mcp get triplex-playground-console`. The lab run reported `Status: ✔ Connected`.
   The local setting registers this child process for the current project.

## Tool discovery and a read of a subject's note

1. List the tools with `tools/list`. The input schema in the reply lists the fields that each
   tool accepts. The live playground returned 13 actions and the Console returned 27 tools.
2. Call `current` on either playground connection with these arguments. The fixture keeps the
   historical field name `personId` for the subject ID.

   ```json
   { "accountId": "deep-1", "personId": "acct/deep-1/pl:00000001" }
   ```

3. Check `structuredContent.ok`, `structuredContent.position` and the `:person/note` row in
   `structuredContent.records`. A refused call sets `isError` and includes an error code.
4. Call `read_subject` on Console MCP to read the same note by its root record ID.

   ```json
   { "root": "acct/deep-1/pl:00000001", "attribute": ":person/note" }
   ```

5. Find the note in `facts` in the Console's JSON text reply. Keep the returned `position` and
   use `consoleUrl` to open the subject's direct route.

## A save through playground MCP and receipt recovery

1. Read `current`. Send its `position` as `expectedPosition` to `save` with a new `commandId`
   and your `changes`. The lab run saved `{":person/note":"MCP docs note"}`.
2. Check `structuredContent.ok` and the saved note in `structuredContent.records`. Keep
   `structuredContent.receipt`. Its `txId` identifies the save, and its `position` is the save's
   number in the commit sequence.
3. If the reply was lost, resend the same inputs with the same `commandId` in the same playground
   run. If the first call committed, the repeat returns its receipt. If the reply is `StaleSave`, read
   again and prepare a new save. The retry rules are listed in the
   [Local API reference](/local-api#retry-rules-by-error-code).

## A save through Console MCP and its readback

1. Call `save_facts` with the example below.
2. Check `receipt`, the note in `readback` and `readbackMatches: true`. The lab run returned
   that flag and the new value at position `96`.
3. After a lost reply, check the record's facts and journal before you decide whether to send another
   change. Console MCP generates a new command ID for each commit. The Journal screen is described
   in [Console and MCP tools](/console).

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "changes": { ":person/note": "Console MCP docs note" }
}
```

The live check registered the configuration and called the same Console child directly over stdio.
It also read through playground HTTP and read and saved through playground stdio. Tool selection
inside a Claude Code conversation has not been checked and still needs a client walkthrough. Every
tool is listed in the [Tool catalogue](/tools).
