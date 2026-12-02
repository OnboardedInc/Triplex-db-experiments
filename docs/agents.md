---
description: Connect a local MCP client, discover its tools, and confirm a playground or Console save.
---

# Connect an MCP client

Model Context Protocol (MCP) lets a client discover named tools and call them with JSON inputs.
Start the playground before connecting. The playground exposes actions such as `current`. The
Console exposes tools such as `read_subject`. [Start the playground](/getting-started)

| Tools you want                | What to configure                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| Playground actions over HTTP  | Use the full address labeled **MCP**. It ends in `/mcp`.                                     |
| Playground actions over stdio | Run `node` with arguments `["examples/playground/cli.ts", "mcp"]` from the checkout.         |
| Console tools over stdio      | Run `node` with arguments `["examples/playground/cli.ts", "console-mcp"]` from the checkout. |

Stdio means standard input and output. For example, the client starts the Console child process
and uses its input and output to exchange calls and replies. A [gateway](/console) sends each
database request to Datomic.

```text
MCP client → playground HTTP                   → Datomic gateway
MCP client → playground stdio → playground HTTP → Datomic gateway
MCP client → Console stdio                      → Datomic gateway
```

## Register the Console tools in Claude Code

1. Run the setup line printed by the launcher from the checkout root.

   ```sh
   claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp
   ```

2. Run `claude mcp get triplex-playground-console`. The lab run reported `Status: ✔ Connected`.
   The local setting registers this child process for the current project.

## Discover the tools and read a subject's note

1. List the tools with `tools/list`. The input schema in the reply tells you which fields each
   tool accepts. The live playground returned 13 actions and the Console returned 27 tools.
2. Call `current` on either playground connection with these arguments. The fixture keeps the
   historical field name `personId` for the subject ID.

   ```json
   { "accountId": "deep-1", "personId": "acct/deep-1/pl:00000001" }
   ```

3. Look at `structuredContent.ok`, `structuredContent.position` and the `:person/note` row in
   `structuredContent.records`. A refused call sets `isError` and includes an error code.
4. Call `read_subject` on Console MCP to read the same note by its root record ID.

   ```json
   { "root": "acct/deep-1/pl:00000001", "attribute": ":person/note" }
   ```

5. Find the note in `facts` in the Console's JSON text reply. Keep the returned `position` and
   use `consoleUrl` to open the subject's direct route.

## Save through playground MCP and recover the receipt

1. Read `current`. Send its `position` as `expectedPosition` to `save` with a new `commandId`
   and your `changes`. The lab run saved `{":person/note":"MCP docs note"}`.
2. Check `structuredContent.ok` and the saved note in `structuredContent.records`. Keep
   `structuredContent.receipt`. Its `txId` identifies the save and its `position` locates it
   in the commit sequence.
3. If the reply was lost, resend the same inputs with the same `commandId` in the same playground
   run. If the first call committed, the repeat returns its receipt. If you get `StaleSave`, read
   again and prepare a new save. [Local API retry rules](/local-api#retry-a-save-using-its-error-code)

## Save through Console MCP and check the readback

1. Call `save_facts` with the example below.
2. Check `receipt`, the note in `readback` and `readbackMatches: true`. The lab run returned
   that flag and the new value at position `96`.
3. After a lost reply, check the record's facts and journal before deciding whether to send another
   change. Console MCP generates a new command ID when it commits. [Find the save in the Console](/console)

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "changes": { ":person/note": "Console MCP docs note" }
}
```

The live check registered the configuration and called the same Console child directly over stdio.
It also read through playground HTTP and read and saved through playground stdio. Tool selection
inside a Claude Code conversation still needs a client walkthrough. [Tool catalogue](/tools)
