---
description: Tour the browser Console, call its tools over HTTP, and connect an agent to the same tools.
---

# The Console and agents

This page tours the browser Console, calls a Console tool with curl and points an agent at the same tools. It builds on every earlier page, because each Console screen shows something the guide has already read with a request.

## Three ways to reach the same tools

The **Console** is the browser application the playground serves at the address labeled **Triplex Console**. It and the [local API](/local-api) use the same playground database. Everything the Console does is a named **tool**, and the same 27 tools are available three ways.

| Way     | How                                             | Use it to                              |
| ------- | ----------------------------------------------- | -------------------------------------- |
| Browser | Open `http://127.0.0.1:4187/`                   | Look around and try edits.             |
| HTTP    | `POST /api/tools/<name>` on the Console address | Script a read, as this guide does.     |
| MCP     | Register the Console tools with an agent        | Let an agent read and change subjects. |

Model Context Protocol (MCP) lets a client such as an agent discover named tools and call them with JSON inputs.

## Call a Console tool with curl

`GET /api/catalogue` lists every tool with its inputs. A tool call is a `POST` with the inputs as JSON.

```sh
curl --silent -H 'Content-Type: application/json' \
  -d '{"root":"acct/deep-1/pl:00000001","attribute":":person/note"}' \
  http://127.0.0.1:4187/api/tools/read_subject
```

Output from the fresh small data set, trimmed:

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

Every reply states its `position` and a `consoleUrl` that opens the same answer in the browser. Console tools take dates as ISO text and name a subject by `account` and `subject` number, or by `root`, the root record's ID.

Tools that change facts are refused over plain HTTP unless the request comes from the Console's own page. Use the browser or MCP for those. An unknown subject is refused like this.

```text
{
  "error": {
    "code": "UnknownSubject",
    "message": "deep-1 has subjects 1 to 16"
  }
}
```

## Open a subject in the browser

1. On **Home**, find **Browse the data**, select account `deep-1` and choose **Open**.
2. In **Go to subject**, enter `1` and choose **Open**. The Console opens `acct/deep-1/pl:00000001`.
3. Turn on **Read as subject** to include the records the subject owns, such as tasks.

## Compare the current note, its history and its journal

1. In **Facts**, select the root record and find `:person/note`. The small data set starts with `Log-11a2vw8`.
2. Select the row to open **History**. It shows the field's stored rows with both times, as in [History](/history).
3. Open **Journal** to see the record's saves, newest first, with position, record time, actor, command and changes.

## Save a note and find its receipt

1. In **Facts**, find the root record's `:person/note` and select **Edit**.
2. Enter `Release-line Console note` and keep **now**. The **Transaction** tab previews the tool call and the changes.
3. Select **Commit**. The notification shows the [receipt](/saving-facts) and whether the value read back at that position matched.
4. Open **Journal** and open the row at the receipt's position.

If another save changed the record first, reload the facts and review your edit before committing again.

## Run a query and read the timings

1. Open **Query**. Set **From** to **One subject**, choose `deep-1`, and enter subject `1`.
2. Paste the query below and choose **Run**. **Table** shows the value, **JSON** the full reply and **Plan** how the query ran.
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

A **gateway** is the process that sends a request to Datomic. [Architecture](/architecture) shows where it sits.

## Ask across subjects and try a removal

- **Ask across subjects.** Open it, choose `deep-1` and **Subjects (root records)**, choose **A count** and **Ask**. The small data set has 16 subjects. Choose `wide-2` under **Compare account** to see its 160 subjects at the same position and valid time. [Questions across subjects](/questions) explains the answer.
- **Removal.** In **Ask your assistant**, open `remove_on_request` and choose **Try it here**. Enter account `deep-1` and subject `1`. The Console shows **Removal complete** after the playground checks the marker. [Protected fields and removal on request](/removal) explains the marker.

## Connect an agent

The launcher prints a line that registers the Console tools with Claude Code. Run it from the checkout root.

```sh
claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp
```

The agent can then list the tools and call them by name. Reads return the same JSON as the HTTP calls on this page. A save through `save_facts` returns the receipt, a read back at the receipt's position and `readbackMatches`.

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "changes": { ":person/note": "Console MCP docs note" }
}
```

[Connect an MCP client](/agents) covers the other connections and how to recover a save. The [tool catalogue](/tools) lists all 27 Console tools and the 13 playground actions.

## Next

[Where to go next](/next-steps) points to the cheatsheets and the reference pages.
