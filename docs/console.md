---
description: The browser Console, calls to its tools over HTTP, and agent connections to the same tools over MCP.
---

# Console and MCP tools

This page describes the browser Console, shows how to call a Console tool with curl, and shows how to connect an agent to the same tools. It follows every earlier page, because each Console screen displays data that the guide has already read with a request.

## Ways to call the Console tools

The **Console** is the browser application that the playground serves at the address labeled **Triplex Console**. The Console and the [local API](/local-api) use the same playground database. Each Console operation is a named **tool**, and the same 27 tools can be called in three ways.

| Way     | How                                             | Use it to                            |
| ------- | ----------------------------------------------- | ------------------------------------ |
| Browser | Open `http://127.0.0.1:4187/`                   | Browse the data and try edits.       |
| HTTP    | `POST /api/tools/<name>` on the Console address | Script a read, as this guide does.   |
| MCP     | Register the Console tools with an agent        | Give an agent read and write access. |

Model Context Protocol (MCP) is a protocol with which a client, such as an agent, lists named tools and calls them with JSON inputs.

## Console tool calls with curl

`GET /api/catalogue` lists every tool with its inputs. A tool call is a `POST` with the inputs as JSON.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"root":"acct/deep-1/pl:00000001","attribute":":person/note"}' \
  http://127.0.0.1:4187/api/tools/read_subject
```

The fresh small data set returns the following output, which is trimmed here.

```text
{
  "account": "deep-1",
  "subject": 1,
  "subjectId": "acct/deep-1/pl:00000001",
  "entities": 2,
  "factCount": 10,
  "facts": [
    {
      "entity": "pl:00000001",
      "attribute": ":person/note",
      "value": "Log-11a2vw8",
      "type": "string",
      "validFrom": "2020-02-10T00:00:00.000Z",
      "validTo": null,
      "recordedAt": "2020-02-10T00:00:00.000Z",
      "id": "01M8WVQVBHK0RG5QHRZR6KRRKP"
    }
  ],
  "position": 89,
  "timing": { "serverMs": 11.28, "roundTripMs": 24, "requests": 2, ... },
  "consoleUrl": "http://127.0.0.1:4187/entities/acct%2Fdeep-1%2Fpl%3A00000001?asSubject=1",
  ...
}
```

Every reply contains its `position` and a `consoleUrl` that opens the same answer in the browser. Console tools accept dates as ISO text. They identify a subject by `account` and `subject` number, or by `root`, which is the root record's ID.

The Console refuses an HTTP call to a tool that changes facts unless the request comes from the Console's own page. Use the browser or MCP for those tools. The Console refuses an unknown subject with the following reply.

```text
{
  "error": {
    "code": "UnknownSubject",
    "message": "deep-1 has subjects 1 to 16"
  }
}
```

## A subject in the browser

1. On **Home**, find **Browse the data**, select account `deep-1` and choose **Open**.
2. In **Go to subject**, enter `1` and choose **Open**. The Console opens `acct/deep-1/pl:00000001`.
3. Turn on **Read as subject** to include the records that the subject owns, such as tasks.

## The current note, its history and its journal

1. In **Facts**, select the root record and find `:person/note`. In the fresh small data set, its value is `Log-11a2vw8`.
2. Select the row to open **History**. The tab shows the field's stored rows with their valid intervals and record times, as described in [Journal and field history](/history).
3. Open **Journal** to see the record's saves, newest first. Each save is shown with its position, record time, actor, command and changes.

## A saved note and its receipt

1. In **Facts**, find the root record's `:person/note` and select **Edit**.
2. Enter `Release-line Console note` and keep **now**. The **Transaction** tab previews the tool call and the changes.
3. Select **Commit**. The notification shows the [receipt](/saves-and-receipts) and whether a read at the receipt's position returned the saved value.
4. Open **Journal** and open the row at the receipt's position.

If another save changed the record first, reload the facts and review your edit before you commit again.

## A query and its timings

1. Open **Query**. Set **From** to **One subject**, choose `deep-1`, and enter subject `1`.
2. Paste the query below and choose **Run**. The **Table** tab shows the value, the **JSON** tab shows the full reply, and the **Plan** tab shows how the query ran.
3. Use **Pin this position** to run another read at the same [position](/pinned-reads).

```json
{
  "find": ["?note"],
  "where": [["acct/deep-1/pl:00000001", ":person/note", "?note"]]
}
```

| Timing     | What the Console measures                                                      |
| ---------- | ------------------------------------------------------------------------------ |
| Store      | Total time spent in the gateway for the requests that produced the answer.     |
| Console    | Time spent computing the answer in the Console server, when it does that work. |
| Round trip | Elapsed time on the machine running the Console server.                        |

A **gateway** is the process that sends a request to Datomic. The gateway's place between the Console and Datomic is shown in [Architecture](/architecture).

## Questions across subjects and the removal example

- **To ask a question across subjects,** open **Ask across subjects**, choose `deep-1` and **Subjects (root records)**, and then choose **A count** and **Ask**. The small data set has 16 subjects in `deep-1`. Choose `wide-2` under **Compare account** to see its 160 subjects at the same position and valid time. The fields of the answer are explained in [Questions across subjects](/questions).
- **To run the removal example,** open `remove_on_request` in **Ask your assistant** and choose **Try it here**. Enter account `deep-1` and subject `1`. The Console shows **Removal complete** after the playground checks the marker. The marker is explained in [Protected fields and removal on request](/removal).

## Agent connections

The launcher prints a command that registers the Console tools with Claude Code. Run the command from the checkout root.

```sh
claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp
```

After registration, the agent can list the tools and call them by name. A read tool returns the same JSON as the HTTP calls on this page. A save through `save_facts` returns the receipt, the result of a read at the receipt's position, and `readbackMatches`.

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "changes": { ":person/note": "Console MCP docs note" }
}
```

The other connection types and the recovery of a save are described in [MCP client connections](/agents). All 27 Console tools and the 13 playground actions are listed in the [tool catalogue](/tools).

## Next page

The next page is the [Reference index](/reference-index). It lists the cheatsheets and the reference pages.
