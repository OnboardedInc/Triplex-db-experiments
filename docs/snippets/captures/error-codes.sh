#!/usr/bin/env bash
# Commands behind every output block on docs/error-codes.md, in page order.
# Run from the repository root against a freshly started playground (position 89).
# Run commands marked NEEDS-WRITABLE only on your own playground.
# The three save requests are expected to be refused, so the head should stay at 89.

api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# The order of checks: two mistakes, first check wins (localhost and a wrong action)
curl --silent -H 'Content-Type: application/json' -d '{}' http://localhost:4186/api/nothing | jq -c '.error'
# The order of checks: a wrong action and no content type
curl --silent -d '{}' http://127.0.0.1:4186/api/nothing | jq -c '.error'

# The order of checks: an unknown account and a limit out of range, then the limit fixed
api subjects '{"accountId":"nope","limit":500}' | jq -c '.error'
api subjects '{"accountId":"nope","limit":5}' | jq -c '.error'

# The order of checks: valid JSON that is not an object
api current '[]' | jq -c '.error'

# The order of checks: request size (100,037 bytes, then 90,037 bytes)
api current "$(jq -nc --arg id "$(printf '%0100000d' 0)" '{accountId: "deep-1", subjectId: $id}')" | jq -c '.error'
api current "$(jq -nc --arg id "$(printf '%090000d' 0)" '{accountId: "deep-1", subjectId: $id}')" | jq -c '.error'

# Timings on a refused request (no output block for the variable)
seen='{code: .error.code, traced: (.timings.traceId != null), reachedGateway: (.timings.gatewayMs != null)}'
curl --silent -d '{}' http://127.0.0.1:4186/api/accounts | jq -c "$seen"
api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:99999999"}' | jq -c "$seen"
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":90}' | jq -c "$seen"

# The status helper (no output block)
status() { curl --silent -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:$1"; }

# Refusals from the read actions: a subject ID from another account
api current '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001"}' | jq -c '.error'
api current '{"accountId":"wide-2","subjectId":"acct/wide-2/pl:00000001"}' | jq -c '{ok, position}'

# Refusals from the read actions: half a journal cursor
api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","beforePosition":60}' | jq -c '.error'
status 4186/api/history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","beforePosition":60}'
api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","snapshotPosition":89,"beforePosition":60}' | jq -c '[.records[].position]'

# Refusals from the read actions: feed cursors
api feed '{"fromT":1000}' | jq -c '.error'
api feed '{"fromT":"9999999999999999999"}' | jq -c '.error'
# Refusals from the read actions: a cursor with a leading zero, the largest accepted cursor, a fresh cursor
api feed '{"fromT":"0090"}' | jq -c '.error'
api feed '{"fromT":"9223372036854775807"}' | jq -c '{ok, records: (.records | length), nextT}'
api feed '{}' | jq -c '{fromT, nextT}'

# Refusals from the read actions: a policy run from another account
R=$(api accounts '{}' | jq -r '.firstRelease.policyRunId')
api release "{\"accountId\":\"deep-1\",\"subjectId\":\"acct/deep-1/pl:00000001\",\"policyRunId\":\"$R\"}" | jq -c '{ok, state: .progress.state}'
api release "{\"accountId\":\"wide-2\",\"subjectId\":\"acct/wide-2/pl:00000001\",\"policyRunId\":\"$R\"}" | jq -c '.error'

# Codes from the Datomic gateway: a query that does not parse
api native '{"query":"[:find ?x :where"}' | jq -c '.error'

# Codes from the Datomic gateway: position 5 (no error) and position 90 (past the head)
Q=$(api accounts '{}' | jq -r '.examples[0].query')
api native "$(jq -nc --arg q "$Q" '{query: $q, position: 5}')" | jq -c '{ok, records, position}'
api native "$(jq -nc --arg q "$Q" '{query: $q, position: 90}')" | jq -c '.error'
status 4186/api/native "$(jq -nc --arg q "$Q" '{query: $q, position: 90}')"

# Refusals from the save actions: three refused saves seen through the seen filter, then the head
# NEEDS-WRITABLE
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"errors-note-1","changes":{":subject/status":"Done"}}' | jq -c "$seen"
# NEEDS-WRITABLE
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":9000,"commandId":"errors-ahead-1","changes":{":subject/note":"Form received"}}' | jq -c "$seen"
# NEEDS-WRITABLE
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":0,"commandId":"errors-before-1","changes":{":subject/note":"Form received"}}' | jq -c "$seen"
api current "$S" | jq -c '{position}'

# The same codes over MCP: a refused tool call, its HTTP status, and an unknown tool
curl --silent -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:99999999"}}}' \
  http://127.0.0.1:4186/mcp | jq -c '.result | {isError, error: .structuredContent.error}'
status 4186/mcp '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"current","arguments":{"accountId":"deep-1","subjectId":"acct/deep-1/pl:99999999"}}}'
curl --silent -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"nothing","arguments":{}}}' \
  http://127.0.0.1:4186/mcp | jq -c '.error'

# Refusals from the Console tools: status codes
tool read_subject '{"account":"deep-1","subject":999}' | jq -c '.'
status 4187/api/tools/read_subject '{"account":"deep-1","subject":999}'
tool read_everything '{}' | jq -c '.'
status 4187/api/tools/read_everything '{}'
# NEEDS-WRITABLE
tool save_facts '{}' | jq -c '.'
# NEEDS-WRITABLE
status 4187/api/tools/save_facts '{}'
# Refusals from the Console tools: a path that is not a route, and a GET
curl --silent -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:4187/api/nothing | jq -c '.'
curl --silent http://127.0.0.1:4187/api/tools/read_subject | jq -c '.'

# Refusals from the Console tools: input checks
tool read_subject '{"account":"deep-1","subject":"one"}' | jq -r '.error.code, .error.message'
api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","colour":"red"}' | jq -c '.error'
tool read_subject '{"account":"deep-1","subject":1,"colour":"red","attribute":":subject/status"}' | jq -c '{subjectId, facts: [.facts[].value]}'
tool read_subject '{' | jq -c '.'

# Refusals from the store inside a tool: forced index route, its status, then the automatic route
ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1}"; }
ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew"}],"result":"count","route":"index"' | jq '.error'
status 4187/api/tools/ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"},"where":[{"attribute":":subject/role","op":"prefix","value":"Crew"}],"result":"count","route":"index"}'
ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew"}],"result":"count"' | jq -c '{count, route: .route.code, indexRefusal: .route.indexRefusal.code}'

# Saves through the Console tools: which write tools take a command ID
curl --silent http://127.0.0.1:4187/api/catalogue \
  | jq -c '.tools[] | select(.changes) | {name, commandId: (.inputSchema.properties | has("commandId"))}'
curl --silent http://127.0.0.1:4187/api/catalogue \
  | jq -r '.tools[] | select(.name == "create_entity") | .inputSchema.properties.commandId.description'

# Errors from the SDK (in-memory store, no playground)
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/errors.ts

# Which tags transact can fail with (the type error behind the wrong-tag region)
sed '/@ts-expect-error/d' docs/snippets/guide/errors.ts > docs/snippets/guide/error-codes-tmp.ts
pnpm -s exec tsc --noEmit -p docs/snippets/tsconfig.json | grep -o "Argument of type '\"StaleSave\"'.*" | head -1
rm docs/snippets/guide/error-codes-tmp.ts

# Whether anything was written, the save-once recipe and WriteError reasons (one run, printed in full at the end of the page)
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/error-codes-outcomes.ts
