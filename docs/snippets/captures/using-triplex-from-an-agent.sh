#!/usr/bin/env bash
# Commands behind every output block on docs/using-triplex-from-an-agent.md, in page order.
# Run from the root of the checkout that started the playground (API 4186, Console 4187), because
# `node examples/playground/cli.ts console-mcp` finds the running playground through that checkout's .runtime folder.
# Uses the helpers from docs/getting-started.md, plus mcp_tool, which the page defines.
#
# Blocks marked NEEDS-WRITABLE call a write tool. Run them only against a dedicated playground, never the shared one,
# in the order given, straight after the read-only blocks above them (the page names the fact IDs
# 01M8Z58CW45XEYDHRTQXCR6RDW and 01M8Z58HNNPM9RATE7YG87K0Z6, the note Log-11a2vw8 and the dates 2020-02-10 and 2020-02-11).
# The two "Refused writes" calls are expected to be refused before any commit.
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'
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

# Setup: the subject's saves so far
api history "$S" | jq -c '[.records[] | {position, actor}]'
# Setup: commits made by an agent so far
tool change_feed '{"actor":"assistant","after":0,"limit":200}' | jq -c '{actor, transactions: (.transactions | length), next}'
# The write warning in each description: the end of save_facts's description
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -r '.tools[] | select(.name == "save_facts") | .description | .[index("CHANGES"):]'
# The write warning in each description: which of the seven changing tools carry it
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '[.tools[] | select(.changes) | {name, warns: (.description | contains("CHANGES THE DATABASE"))}]'
# Permission rules for the twenty read tools
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '[.tools[] | select(.changes | not) | "mcp__triplex-playground-console__\(.name)"]'
# MCP calls from the shell: the same reply over HTTP and over MCP
diff <(tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -S 'del(.timing)') \
       <(mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -S 'del(.timing)') \
    && echo same
# The database summary
mcp_tool database_summary '{}' | jq -c '{kind, accounts, subjects, head, workingCopy}'
# Finding the subject: find_subjects
mcp_tool find_subjects '{"account":"deep-1","from":1,"count":3}' | jq -c '.subjects[] | {subject, subjectId, status}'
# Finding the subject: the schema's description of a subject number
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -r '.tools[] | select(.name == "read_subject") | .inputSchema.properties.subject.description'
# Finding the subject: subject 0
mcp_tool read_subject '{"account":"deep-1","subject":0}'
# The current status: read_subject
mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
    | jq -c '{subjectId, position, facts: [.facts[] | {value, validFrom, id}]}'
# The current status: the Console link in the reply
mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -c '{position, consolePath: (.consoleUrl | sub("^https?://[^/]+"; ""))}'
# The current status: an input of the wrong type over MCP
mcp_tool read_subject '{"account":"deep-1","subject":"1"}'
# The current status: the same input over HTTP
tool read_subject '{"account":"deep-1","subject":"1"}' | jq -c '.error.code'
# The status history: field_history
mcp_tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
    | jq -c '.rows[] | {value, validFrom: .validFrom[0:10], validTo: (.validTo // "open")[0:10], recordedPosition, retiredPosition, id}'
# The position for February 3: the subject's commits with their record dates
mcp_tool change_feed '{"entity":"acct/deep-1/pl:00000001","limit":10}' \
    | jq -c '.transactions[] | {position, recordedAt: .recordedAt[0:10], actor}'
# The status on February 3, then and now: read_subject_at on February 3 at position 76
mcp_tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-03T00:00:00Z","attribute":":subject/status","position":76}' \
    | jq -c '{at, believedAsRecordedAt, differences}'
# The status on February 3, then and now: read_subject_at on February 10 at position 76
mcp_tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-10T00:00:00Z","attribute":":subject/status","position":76}' \
    | jq -c '{at, believedAsRecordedAt, differences}'
# The status on February 3, then and now: read_subject pinned to position 76
mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{position, basis, facts: [.facts[] | {value, id}]}'
# The status on February 3, then and now: read_subject pinned by record time
mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"recordedAt":"2020-02-03T00:00:00Z","validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{position, basis, facts: [.facts[] | {value, id}]}'
# Subjects in Review across the account: query over the sixteen subjects
mcp_tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]}}}' \
    | jq -c '{pulled, total, ids: [.bindings[]."?s" | ltrimstr("acct/deep-1/")]}'
# Subjects in Review across the account: the same query against the whole store
mcp_tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]]},"from":"store"}'
# Subjects in Review across the account: ask_across_subjects count, now
mcp_tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count"}' \
    | jq -c '{count, complete, position: .holdsFor.position, validAt: .holdsFor.validAt, route: .route.code}'
# Subjects in Review across the account: ask_across_subjects count, on February 3 at position 76
mcp_tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","basis":{"position":76,"validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{count, complete, position: .holdsFor.position, validAt: .holdsFor.validAt, route: .route.code}'
# Subjects in Review across the account: ask_across_subjects subjects, on February 3 at position 76
mcp_tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"basis":{"position":76,"validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{position: .holdsFor.position, ids: [.rows[].id | ltrimstr("acct/deep-1/")], firstPath: (.rows[0].consoleLink | sub("^https?://[^/]+"; ""))}'
# NEEDS-WRITABLE Refused writes: a field the store keeps for itself (refused before any commit)
mcp_tool save_facts '{"entity":"acct/deep-1/pl:00000001","changes":{":f/live":"x"}}'
# NEEDS-WRITABLE Refused writes: the reserved account field (refused before any commit)
mcp_tool save_facts '{"entity":"acct/deep-1/pl:00000001","changes":{":subject/account":"acct/deep-2/directory"}}'
# Refused writes: the head has not moved
mcp_tool database_summary '{}' | jq -c '{head, transactionsSinceSeal}'
# The note and its receipt: the note before the save
mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '{position, facts: [.facts[] | {value, validFrom, id}]}'
# NEEDS-WRITABLE The note and its receipt: save_facts
mcp_tool save_facts '{"entity":"acct/deep-1/pl:00000001","changes":{":subject/note":"Checked the hold of 2020-02-03: status was Review at position 76"}}' \
    | jq -c '{validFrom, receipt, readback, readbackMatches, position}'
# NEEDS-WRITABLE Auditing the agent's changes: the assistant's transactions in the feed
mcp_tool change_feed '{"actor":"assistant","after":89}' \
    | jq -c '.transactions[] | {position, actor, commandId, changes: [.changes[] | {op, attribute, value, validFrom: .validFrom[0:10], validTo: ((.validTo // "open")[0:10])}]}'
# NEEDS-WRITABLE Auditing the agent's changes: the subject's saves through the local API
api history "$S" | jq -c '[.records[] | {position, actor}]'
# NEEDS-WRITABLE Auditing the agent's changes: the read pinned to position 76, after the save
mcp_tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03T00:00:00Z"}}' \
    | jq -c '{position, basis, facts: [.facts[] | {value, id}]}'
