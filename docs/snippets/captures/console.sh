#!/usr/bin/env bash
# Commands behind every output block on docs/console.md, in page order.
# Read-only against a fresh playground (API 4186, Console 4187, position 89). Run from the checkout root.
# Uses the helpers from docs/getting-started.md. No command here saves or changes anything.
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }

# The tool catalogue: size and groups
curl --silent http://127.0.0.1:4187/api/catalogue | jq -c '{tools: (.tools | length), groups}'
# The tool catalogue: the tools in one group
curl --silent http://127.0.0.1:4187/api/catalogue | jq -c '[.tools[] | select(.group == "Time") | .name]'
# The tool catalogue: the tools that change data
curl --silent http://127.0.0.1:4187/api/catalogue | jq -c '[.tools[] | select(.changes) | .name]'
# The tool catalogue: one tool's inputs
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '.tools[] | select(.name == "read_subject") | .inputSchema.properties | keys'
# The tool catalogue: the example sentences
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '.tools[] | select(.group == "Changes") | {name, say: .sentences[0]}'
# The tool catalogue: a sentence's account sent as it is
tool read_subject '{"account":"account-003","subject":12}' | jq -c '.error'

# Naming a subject: by root, and by account and number
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '{subjectId, position, facts: [.facts[] | {attribute, value}]}'
tool read_subject '{"account":"deep-1","subject":1,"attribute":":subject/note"}' | jq -c '{subjectId, position}'
tool read_subject '{"account":1,"subject":1,"attribute":":subject/note"}' | jq -c '{subjectId, position}'
# Naming a subject: both ways at once
tool read_subject '{"account":"deep-1","subject":1,"root":"acct/deep-1/pl:00000002"}' | jq -c '.error'
# Naming a subject: subject numbers start at 1
tool read_subject '{"account":"deep-1","subject":0}' | jq -c '.error'
tool find_subjects '{"account":"deep-1","from":0,"count":3}' | jq -c '[.subjects[].subject]'
tool list_accounts '{}' | jq -c '.accounts[] | {account, subjectNumbers}'
# Naming a subject: what a subject read reaches
tool read_subject '{"root":"acct/deep-1/pl:00000001"}' | jq -c '{entities, factCount}'
tool read_subject '{"root":"acct/deep-1/pl:00000001"}' | jq -c '[.facts[].entity] | unique'

# Reply fields: top-level fields
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -c 'keys'
# Reply fields: timing
tool read_subject '{"root":"acct/deep-1/pl:00000001"}' | jq -c '.timing | {requests, routes: [.calls[].route]}'
tool read_many_subjects '{"account":"deep-1","subjects":[1,2,3]}' \
    | jq -c '{totalFacts, requests: .timing.requests, routes: [.timing.calls[].route]}'
# Reply fields: database
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -c '.database | {label, workingCopy}'

# Console links: the two forms when reading the latest state
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -r '.consoleUrl'
tool read_subject '{"account":"deep-1","subject":1,"attribute":":subject/note"}' | jq -r '.consoleUrl'
# Console links: pinned at the latest position, then at an older one
tool read_subject '{"account":"deep-1","subject":1,"attribute":":subject/note","basis":{"position":89}}' \
    | jq -c '{position, consoleUrl}'
tool read_subject '{"account":"deep-1","subject":1,"attribute":":subject/note","basis":{"position":46}}' \
    | jq -c '{position, value: .facts[0].value, consoleUrl}'
# Console links: read_many_subjects carries the selected subjects and their cut
tool read_many_subjects '{"account":"deep-1","subjects":[1,2,3]}' | jq -r '.consoleUrl'

# Input checks: a misspelled optional field, then the correct spelling
tool read_subject '{"root":"acct/deep-1/pl:00000001","atribute":":subject/note"}' | jq -c '{facts: (.facts | length)}'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -c '{facts: (.facts | length)}'
# Input checks: an attribute without its leading colon
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":"subject/note"}' | jq -c '{facts, error}'
# Input checks: a basis that names two states
tool read_subject '{"root":"acct/deep-1/pl:00000001","basis":{"position":46,"recordedAt":"2020-01-10T00:00:00Z"}}' \
    | jq -c '.error'
# Input checks: a position after the head
tool read_subject '{"account":"deep-1","subject":1,"basis":{"position":500}}' | jq -c '.error'

# Tools that change data: a read sent with another site's Origin
curl --silent -H 'Content-Type: application/json' -H 'Origin: https://example.com' \
    -d '{"account":"deep-1","subject":1}' http://127.0.0.1:4187/api/tools/read_subject | jq -c '.error'
# Tools that change data: a GET is refused
curl --silent -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4187/api/tools/read_subject
# Actors: commits by actor
tool change_feed '{"after":0,"limit":200}' \
    | jq -c '[.transactions[].actor] | group_by(.) | map({actor: .[0], commits: length})'
# Actors: the last five commits with their command IDs
tool change_feed '{"after":84,"limit":5}' | jq -c '.transactions[] | {position, actor, commandId, totalChanges}'
# Actors: only the agent's commits
tool change_feed '{"after":0,"limit":200,"actor":"assistant"}' | jq -c '{actor, transactions: (.transactions | length), next}'
# Actors: subjects changed since position 89
tool change_feed '{"after":89,"summary":true}' | jq -c '{after, transactionsRead, subjectsChanged, subjects}'

# Agents over MCP: the API's MCP server over HTTP
mcp() { curl --silent -H 'Content-Type: application/json' -d "$1" http://127.0.0.1:4186/mcp; }
mcp '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}' \
    | jq -c '.result | {protocolVersion, serverInfo}'
mcp '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | jq -c '[.result.tools[].name]'
mcp '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}}}' \
    | jq -c '.result | {isError, ok: .structuredContent.ok, position: .structuredContent.position, content: [.content[].type]}'
# Agents over MCP: a refusal, and a Console tool name sent to the wrong server
mcp '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:99999999"}}}' \
    | jq -c '.result | {isError, error: .structuredContent.error}'
mcp '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"read_subject","arguments":{}}}' | jq -c '.error'
# Agents over MCP: the same server over standard input and output
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' \
    '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}}}' \
    | node examples/playground/cli.ts mcp \
    | jq -c 'if .id == 1 then {id, tools: (.result.tools | length)} else {id, position: .result.structuredContent.position} end'
# The Console's MCP server, started where no playground runs.
# Run this one in a checkout whose playground is stopped; with a playground running it starts and waits for input.
node examples/playground/cli.ts console-mcp </dev/null 2>&1 | grep '^Error'
# Read-only marks: the Console tools
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '.tools[] | select(.name == "read_subject" or .name == "save_facts" or .name == "remove_on_request") | {name, readOnlyHint: .annotations.readOnlyHint, destructiveHint: .annotations.destructiveHint}'
# Read-only marks: the API's actions that write or remove
mcp '{"jsonrpc":"2.0","id":6,"method":"tools/list"}' \
    | jq -c '.result.tools[] | select(.name == "save" or .name == "erase") | {name, readOnlyHint: .annotations.readOnlyHint, destructiveHint: .annotations.destructiveHint}'
