---
description: The browser Console, its 27 tools called with curl, and how to connect an agent to the same tools over MCP.
---

# Console and MCP tools

By the end of this page you will know your way around the browser Console, and you will be able to give an agent the same tools you have been calling with curl. The useful idea here is that there is one set of tools and three ways to reach it. Whatever you worked out by hand in a terminal, you can click through in the browser or hand to an agent, and all three read the same data at the same positions.

## One set of tools, three ways in

The **Console** is the browser application the playground serves at the address labeled **Triplex Console**. It reads the same database as the [local API](/local-api). Everything the Console can do is a named **tool**, and we have been calling those tools with our `tool` function since [Valid time and record time](/valid-time-and-record-time). Here are the three ways to reach them, with when each one fits:

| Way     | How                                             | When to use it                            |
| ------- | ----------------------------------------------- | ----------------------------------------- |
| Browser | Open `http://127.0.0.1:4187/`                   | To look around and try edits.             |
| HTTP    | `POST /api/tools/<name>` on the Console address | To script a read, as this guide does.     |
| MCP     | Register the Console tools with an agent        | To let an agent read and change subjects. |

Model Context Protocol (MCP) is a protocol that lets a client, such as an agent, list named tools and call them with JSON inputs.

## The catalogue

You do not have to guess what tools exist. The Console publishes a catalogue. Count the tools and list the groups they are sorted into:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '{tools: (.tools | length), groups}'
{"tools":27,"groups":["The database","Types","Entities","Subjects","Time","Questions","Across subjects","Changes","The feed","Derivations","Removal"]}
```

Twenty-seven tools in eleven groups, and the group names match the topics of this guide. List the tools in one group:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '[.tools[] | select(.group == "Time") | .name]'
["read_subject_at","field_history"]
```

Those are the two tools we used for valid time and field history. Each entry also says whether the tool changes data, which is the thing to check before you let an agent call it:

```console
$ curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '[.tools[] | select(.changes) | .name]'
["define_entity_type","move_live","create_entity","save_facts","correct_past_value","retire_fact","remove_on_request"]
```

Seven of the 27 write. The other twenty only read, and you can call them as often as you like.

## Console tool calls with curl

A tool call is a `POST` with the inputs as JSON, which is all our `tool` function does. Read subject 1's note:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":person/note"}' \
    | jq -c '{subjectId, position, facts: [.facts[] | {attribute, value, validFrom}]}'
{"subjectId":"acct/deep-1/pl:00000001","position":89,"facts":[{"attribute":":person/note","value":"Log-11a2vw8","validFrom":"2020-02-10T00:00:00.000Z"}]}
```

Compare that with the playground API from the first pages. Console tools give dates as ISO text instead of milliseconds, and you can name a subject by `root`, as here, or by account and number:

```console
$ tool read_subject '{"account":"deep-1","subject":1,"attribute":":person/note"}' \
    | jq -c '{subjectId, position}'
{"subjectId":"acct/deep-1/pl:00000001","position":89}
```

Same subject, same position. Every reply also carries a `consoleUrl`:

```console
$ tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":person/note"}' \
    | jq -r '.consoleUrl'
http://127.0.0.1:4187/entities/acct%2Fdeep-1%2Fpl%3A00000001?asSubject=1
```

Open that address and the browser shows the answer you read in the terminal a moment ago. This is handy when a script or an agent finds something and you want to look at it yourself: the link goes straight to the same subject.

Two more read tools are useful when you first open a database. `find_subjects` lists subjects by number with their status, and `database_summary` tells you how big the database is:

```console
$ tool find_subjects '{"account":"deep-1","from":1,"count":3}' \
    | jq -c '.subjects[] | {subject, subjectId, status}'
{"subject":1,"subjectId":"acct/deep-1/pl:00000001","status":"Active"}
{"subject":2,"subjectId":"acct/deep-1/pl:00000002","status":"Review"}
{"subject":3,"subjectId":"acct/deep-1/pl:00000003","status":"Review"}
$ tool database_summary '{}' | jq -c '{accounts, subjects, head, recordsAtBringUp}'
{"accounts":5,"subjects":192,"head":89,"recordsAtBringUp":6974}
```

The mistake you will make sooner or later is a subject number that is out of range. The Console tells you the range:

```console
$ tool read_subject '{"account":"deep-1","subject":999}' | jq -c '.error'
{"code":"UnknownSubject","message":"deep-1 has subjects 1 to 16"}
```

One limit applies to curl. The Console refuses an HTTP call to a tool that changes facts unless the request comes from its own page. Use the browser or MCP for the seven tools that write.

## A subject in the browser

Now do the same things by clicking. Open the Console address.

1. On **Home**, find **Browse the data**, select account `deep-1` and choose **Open**.
2. In **Go to subject**, enter `1` and choose **Open**. The Console opens `acct/deep-1/pl:00000001`.
3. Turn on **Read as subject** to include the records the subject owns, such as tasks.

This is the read from [Subjects and facts](/concepts): the root record and everything under it.

## The current note, its history and its journal

1. In **Facts**, select the root record and find `:person/note`. On a fresh playground its value is `Log-11a2vw8`, the same value the curl call returned.
2. Select the row to open **History**. You see the field's stored rows with their valid intervals and record times, which is `field_history` from [Journal and field history](/history).
3. Open **Journal** to see the record's saves, newest first, each with its position, record time, actor, command and changes.

## A saved note and its receipt

This is the first time in the guide that we change the playground. After this, the positions and the note printed on earlier pages will no longer match yours if you go back and rerun them.

1. In **Facts**, find the root record's `:person/note` and select **Edit**.
2. Enter `Release-line Console note` and keep **now**. The **Transaction** tab previews the tool call and the changes before anything is saved.
3. Select **Commit**. The notification shows the [receipt](/saves-and-receipts) and whether a read at the receipt's position returned the value you saved.
4. Open **Journal** and open the row at the receipt's position.

If another save changed the record first, the commit is refused. Reload the facts and review your edit before you commit again. That is the precondition from [Saves and receipts](/saves-and-receipts) at work.

## A query and its timings

1. Open **Query**. Set **From** to **One subject**, choose `deep-1`, and enter subject `1`.
2. Paste the query below and choose **Run**. **Table** shows the value, **JSON** shows the full reply, and **Plan** shows how the query ran.
3. Use **Pin this position** to run another read at the same [position](/pinned-reads).

```json
{
  "find": ["?note"],
  "where": [["acct/deep-1/pl:00000001", ":person/note", "?note"]]
}
```

The Console shows three timings with every answer. They tell you where the time went:

| Timing     | What it measures                                                               |
| ---------- | ------------------------------------------------------------------------------ |
| Store      | Total time spent in the gateway for the requests that produced the answer.     |
| Console    | Time spent computing the answer in the Console server, when it does that work. |
| Round trip | Elapsed time on the machine running the Console server.                        |

A **gateway** is the process that sends a request to Datomic. [Architecture](/architecture) shows where it sits between the Console and the database.

## Questions across subjects and the removal example

Two more screens match pages you have read:

- **To ask a question across subjects,** open **Ask across subjects**, choose `deep-1` and **Subjects (root records)**, then choose **A count** and **Ask**. You get the 16 we counted in [Questions across subjects](/questions). Choose `wide-2` under **Compare account** to see its 160 subjects at the same position and valid time.
- **To run the removal example,** open `remove_on_request` in **Ask your assistant** and choose **Try it here**. Enter account `deep-1` and subject `1`. The Console shows **Removal complete** after the playground checks the marker described in [Protected fields and removal on request](/removal).

## Agent connections

The last way in is an agent. The launcher prints a command that registers the Console tools with Claude Code. Run it from the checkout root:

```sh
claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp
```

After that the agent can list the 27 tools and call them by name. A read returns the same JSON as the curl calls on this page, so anything you learned about a tool's reply applies unchanged. A save goes through `save_facts`, with input like this:

```json
{
  "entity": "acct/deep-1/pl:00000001",
  "changes": { ":person/note": "Console MCP docs note" }
}
```

The reply has the receipt, a read at the receipt's position, and `readbackMatches`, so the agent can confirm its own save instead of assuming it worked.

The other connection types, and what to do when an agent's save loses its reply, are in [MCP client connections](/agents). The [tool catalogue](/tools) lists all 27 Console tools and the 13 playground actions with their inputs.

That is the end of the guided path. The [Reference index](/reference-index) lists where each idea was explained, the cheatsheets, and the reference pages.
