#!/usr/bin/env bash
# Commands behind every output block on docs/reference-index.md, in page order.
# Run from the repository root against a freshly started playground (position 89).
# Every request here is a read or a request refused before anything runs. Nothing on this list saves or changes data.
# The jq -n command uses process substitution, so run this file with bash.

api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# The same read through the API and a Console tool
api current "$S" \
    | jq -c '{position} + (.records[] | select(.attribute == ":subject/note") | {value, assertionId, validFrom})'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '{position} + (.facts[0] | {value, id, validFrom})'

# The same read through the API and a Console tool: the subject's saves
api history "$S" | jq -c '[.records[].position]'
tool change_feed '{"entity":"acct/deep-1/pl:00000001"}' | jq -c '[.transactions[].position]'

# The same read through the API and a Console tool: changes in the save at position 85
api history "$S" | jq -c '.records[0] | {position, changes: (.changes | length)}'
tool change_feed '{"entity":"acct/deep-1/pl:00000001"}' \
    | jq -c '.transactions[0] | {position, changes: (.changes | length), records: ([.changes[].entity] | unique | length)}'

# Names and inputs that differ between surfaces: names carried across
api read_subject "$S" | jq -c '.error'
tool current "$S" | jq -c '.error'

# Names and inputs that differ between surfaces: a Console-style subject sent to the API
api current '{"account":"deep-1","subject":1}' | jq -c '.error'

# Names and inputs that differ between surfaces: dates
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","validAt":"2020-01-20"}' \
    | jq -c '.error'
tool read_subject_at '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","at":1579478400000}' \
    | jq -c '.error'

# Names and inputs that differ between surfaces: milliseconds written as text
tool read_subject_at '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","at":"1579478400000"}' \
    | jq -c '{position, at}'

# Action inputs in the OpenAPI document: the fields save can change
curl --silent http://127.0.0.1:4186/openapi.json \
    | jq -c '.paths["/api/save"].post.requestBody.content["application/json"].schema.properties.changes.properties'

# Action inputs in the OpenAPI document: the feed's inputs and a waitMs one past the limit
curl --silent http://127.0.0.1:4186/openapi.json \
    | jq -c '.paths["/api/feed"].post.requestBody.content["application/json"].schema.properties'
api feed '{"waitMs":2001}' | jq -c '.error'

# Action inputs in the OpenAPI document: a cursor with a leading zero, then without it
api feed '{"fromT":"04940"}' | jq -c '.error'
api feed '{"fromT":"4940"}' | jq -c '{ok, entries: (.records | length), nextT}'

# Playground actions over MCP: names, titles, descriptions and inputs match the OpenAPI document
jq -n --slurpfile api <(curl --silent http://127.0.0.1:4186/openapi.json) \
    --slurpfile mcp <(curl --silent -H 'Content-Type: application/json' \
      -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' http://127.0.0.1:4186/mcp) \
    '[$api[0].paths | to_entries[] | {name: (.key | ltrimstr("/api/")), title: .value.post.summary, description: .value.post.description, input: .value.post.requestBody.content["application/json"].schema}]
     == [$mcp[0].result.tools[] | {name, title, description, input: .inputSchema}]'

# Playground actions over MCP: the description of feed
curl --silent http://127.0.0.1:4186/openapi.json | jq -r '.paths["/api/feed"].post.description'

# Console tools by group: the catalogue as an index
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -r '.groups[] as $g | "\($g): \([.tools[] | select(.group == $g) | .name] | join(", "))"'

# Console tools by group: one tool's inputs
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -c '.tools[] | select(.name == "field_history") | {changes, required: .inputSchema.required, inputs: (.inputSchema.properties | keys)}'

# Limits of the playground: every bound in the OpenAPI document
curl --silent http://127.0.0.1:4186/openapi.json \
    | jq -r '.paths | to_entries[] | (.key | ltrimstr("/api/")) as $action
        | .value.post.requestBody.content["application/json"].schema.properties | to_entries[]
        | select(.key != "accountId" and .key != "subjectId")
        | select((.value.maximum // .value.maxLength // 1e16) < 1e15)
        | "\($action) \(.key): \(.value.maximum // .value.maxLength)"'

# Limits of the playground: every bound and default in the Console's catalogue
curl --silent http://127.0.0.1:4187/api/catalogue \
    | jq -r '.tools[] | .name as $tool | .inputSchema.properties | to_entries[]
        | select((.value.maxItems // .value.maximum // 1e16) < 1e15)
        | "\($tool) \(.key): \(.value.maxItems // .value.maximum)"
          + (if (.value.default | type) == "number" then " (default \(.value.default))" else "" end)'

# Limits of the playground: the default subjects page
api subjects '{"accountId":"wide-2"}' | jq -c '{returned: (.records | length), nextOffset}'

# Limits of the playground: a field history cut to one row
tool field_history '{"account":"deep-1","subject":1,"kind":"root","attribute":":subject/note","limit":1}' \
    | jq -c '{rowsShown, totalRows}'
