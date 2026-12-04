#!/usr/bin/env bash
# Commands behind every output block on docs/getting-started.md, in page order.
# Run from the repository root against a freshly started playground (position 89).
# Every playground request here is a read or a request the server refuses before it runs.
# Nothing on this list saves or changes data. `tool save_facts '{}'` is refused with
# OriginRequired before the Console server reads the body (examples/demo-mcp/src/page.ts).

api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }

# Requirements: version check (machine-specific output)
node --version
pnpm --version

# Starting the playground: the launcher's list of commands (prints usage, starts nothing)
pnpm -s playground

# The local API: health check
curl --silent http://127.0.0.1:4186/health; echo

# The local API: accounts
api accounts '{}' | jq -c '.records[]'

# The local API: a deep subject and a wide subject
api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}' | jq '.records | length'
api current '{"accountId":"wide-2","subjectId":"acct/wide-2/pl:00000001"}' | jq '.records | length'

# The local API: first three subjects
api subjects '{"accountId":"deep-1","limit":3}' | jq -c '.records[]'

# The local API: the next three, and the last page
api subjects '{"accountId":"deep-1","limit":3,"offset":3}' | jq -c '{ids: [.records[].id], nextOffset}'
api subjects '{"accountId":"deep-1","limit":3,"offset":15}' | jq -c '{ids: [.records[].id], nextOffset}'

# The local API: the S variable (no output block; later sections use it)
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# The local API: every action
curl --silent http://127.0.0.1:4186/openapi.json | jq -r '.paths | to_entries[] | "\(.key)  \(.value.post.summary)"'

# Replies: top-level fields
api subjects '{"accountId":"deep-1","limit":3}' | jq -c 'keys'
api subjects '{"accountId":"deep-1","limit":3}' | jq -c '{ok, position, receipt, nextOffset}'

# Replies: timings
api subjects '{"accountId":"deep-1","limit":3}' | jq -c '.timings | keys'

# Refused requests: no content type (full reply, then the status code)
curl --silent -d '{}' http://127.0.0.1:4186/api/accounts; echo
curl --silent -o /dev/null -w '%{http_code}\n' -d '{}' http://127.0.0.1:4186/api/accounts

# Refused requests: localhost instead of 127.0.0.1
curl --silent -H 'Content-Type: application/json' -d '{}' http://localhost:4186/api/accounts | jq -c '.error'

# Refused requests: input checks
api subjects '{"accountId":"deep-1","limit":500}' | jq -c '.error'
api subjects '{"accountId":"deep-1","limt":3}' | jq -c '.error'

# Refused requests: double quotes around the JSON
api subjects "{"accountId":"deep-1"}" | jq -c '.error'

# Refused requests: a misspelled action and a misspelled account
api subject "$S" | jq -c '.error'
api subjects '{"accountId":"deep1"}' | jq -c '.error'

# Reading an earlier state: the earlier action
api earlier "$S" | jq -c '{position, validAt, currentPosition}'
api earlier "$S" | jq -c '.diff[] | {attribute, earlier, current}'

# The subject's journal
api history "$S" \
    | jq -c '.records[] | {position, date: (.instant / 1000 | todate | .[0:10]), changed: ([.changes[] | select(.op == "assert") | .attribute] | unique)}'

# Choosing the position: the date current reads at
api current "$S" | jq '.validAt'

# Choosing the position: either side of save 85
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":84,"validAt":1581379200000}' \
    | jq -c '{position, status: (.records[] | select(.attribute == ":subject/status") | .value)}'
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":85,"validAt":1581379200000}' \
    | jq -c '{position, status: (.records[] | select(.attribute == ":subject/status") | .value)}'

# Choosing the position: before save 6
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":5,"validAt":1581379200000}' \
    | jq -c '{position, facts: (.records | length)}'

# Choosing the position: a position the store has not reached
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":500}' | jq -c '.error'

# Choosing the date: latest position, January 6
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1578268800000}' \
    | jq -c '{position, status: (.records[] | select(.attribute == ":subject/status") | .value)}'

# Choosing the date: a date written as text
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","validAt":"2020-01-06"}' | jq -c '.error'

# Choosing the date: converting with jq
jq -n '"2020-01-06T00:00:00Z" | fromdate * 1000'

# The Console tools: the same fact through both doors
api current "$S" | jq -c '.records[] | select(.attribute == ":subject/status") | {value, assertionId}'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -c '.facts[] | {value, id}'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -r '.consoleUrl'

# The Console tools: the catalogue
curl --silent http://127.0.0.1:4187/api/catalogue | jq -c '{tools: (.tools | length), changing: [.tools[] | select(.changes) | .name]}'

# The Console tools: a changing tool from the terminal (refused before it runs)
tool save_facts '{}' | jq -c '.error'

# The Console tools: a subject the account does not have
api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000017"}' | jq -c '.error'
tool read_subject '{"root":"acct/deep-1/pl:00000017"}' | jq -c '{subjectId, factCount, position}'

# The TypeScript SDK: first program
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/first-facts.ts

# The TypeScript SDK: an empty store of its own
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/getting-started-empty.ts
api subjects '{"accountId":"deep-1","limit":1}' | jq '.position'

# The TypeScript SDK: forgetting the provide step
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/getting-started-no-layer.ts 2>&1 | grep '^Error'
