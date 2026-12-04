#!/usr/bin/env bash
# Commands behind every output block on docs/pinned-reads.md, in page order.
# Run from the repository root against a freshly started playground (read-only: nothing here saves).
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Section "Positions": the position a reply was read at
api current "$S" | jq '.position'

# Section "Positions": the position that stored a fact
api current "$S" | jq -c '.records[] | select(.attribute == ":subject/status") | {value, recordedPosition}'

# Section "Positions": the commits that changed subject 1
api history "$S" | jq -c '[.records[].position]'

# Section "Reading at a position": no basis, so the head
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
    | jq -c '{position, facts: [.facts[] | {value, validFrom: .validFrom[0:10]}]}'

# Section "Reading at a position": pinned to 76
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76}}' \
    | jq -c '{position, basis, facts: [.facts[] | {value, validFrom: .validFrom[0:10]}]}'

# Section "Reading at a position": 84 and 85, either side of the change
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":84}}' \
    | jq -c '{position, facts: [.facts[].value]}'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":85}}' \
    | jq -c '{position, facts: [.facts[].value]}'

# Section "Reading at a position": before the subject was created
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":5}}' \
    | jq -c '{position, facts}'

# Section "Reading at a position": an ID that was never saved also returns no facts
tool read_subject '{"root":"acct/deep-1/pl:00000099","attribute":":subject/status"}' \
    | jq -c '{position, facts}'

# Section "Reading at a position": position and valid time together
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":89,"validAt":"2020-01-20"}}' \
    | jq -c '{position, basis, facts: [.facts[].value]}'

# Section "Reading at a position": the row at position 76 and today's row, both for February 3
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '.facts[] | {value, validTo, id}'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"validAt":"2020-02-03"}}' \
    | jq -c '.facts[] | {value, validTo, id}'

# Section "Reading at a position": commit 85's changes to subject 1's status
tool change_feed '{"after":84,"limit":1}' \
    | jq -c '.transactions[].changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, value, validFrom: .validFrom[0:10], validTo}'

# Section "Reading many subjects at one position": subjects 1 to 4 either side of commit 85
for p in 84 85; do
  tool query '{"query":{"find":["?s","?status"],"where":[["?s",":subject/status","?status"]],"orderBy":[{"variable":"?s","direction":"asc"}]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4]}},"basis":{"position":'$p'}}' \
    | jq -c '{position, statuses: [.bindings[]["?status"]]}'
done

# Section "Reading many subjects at one position": no basis, so the head
tool query '{"query":{"find":["?s","?status"],"where":[["?s",":subject/status","?status"]],"orderBy":[{"variable":"?s","direction":"asc"}]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4]}}}' \
    | jq -c '{position, basis, statuses: [.bindings[]["?status"]]}'

# Section "Reading many subjects at one position": 16 subjects, then 17
tool query '{"query":{"find":["?s","?status"],"where":[["?s",":subject/status","?status"]]},"from":{"subjects":{"account":"wide-2","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]}},"basis":{"position":85}}' \
    | jq -c '.error // {position, rows: (.bindings | length)}'
tool query '{"query":{"find":["?s","?status"],"where":[["?s",":subject/status","?status"]]},"from":{"subjects":{"account":"wide-2","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17]}},"basis":{"position":85}}' \
    | jq -c '.error // {position, rows: (.bindings | length)}'

# Section "Positions and record times": record times shared by more than one commit
tool change_feed '{"after":0,"limit":100}' \
    | jq -c '[.transactions[].recordedAt] | group_by(.) | map(select(length > 1) | {recordedAt: .[0], commits: length})'

# Section "Positions and record times": what commits 85 and 86 changed
tool change_feed '{"after":84,"limit":2}' \
    | jq -c '.transactions[] | {position, recordedAt, accounts: ([.changes[].entity | split("/")[1]] | unique)}'

# Section "Positions and record times": wide-2 subject 1 at position 85, then by record time
tool read_subject '{"root":"acct/wide-2/pl:00000001","attribute":":subject/status","basis":{"position":85}}' \
    | jq -c '{basis, facts: [.facts[].value]}'
tool read_subject '{"root":"acct/wide-2/pl:00000001","attribute":":subject/status","basis":{"recordedAt":"2020-02-10T00:00:00Z"}}' \
    | jq -c '{basis, facts: [.facts[].value]}'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"recordedAt":"2020-02-09T23:59:59.999Z"}}' \
    | jq -c '{basis, facts: [.facts[].value]}'

# Section "Storing a position with a decision": the two values a read reply carries
api current "$S" | jq -c '{position, validAt}'

# Section "Storing a position with a decision": sending them back to earlier
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1581379200000}' \
    | jq -c '{position, validAt, currentPosition, status: [.records[] | select(.attribute == ":subject/status") | .value], diff}'

# Section "Storing a position with a decision": the read the decision was based on
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '{position, validAt, currentPosition, status: [.records[] | select(.attribute == ":subject/status") | .value]}'

# Section "Storing a position with a decision": then and now in one reply
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '.diff[]'

# Section "Storing a position with a decision": forgetting validAt
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
api accounts '{}' | jq -c '{earlyPosition, earlyAt, currentAt}'

# Section "Pinned query pages in the SDK": in-memory snippet
# (its output lines are split across the section's regions in page order)
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/pinned.ts
# The `ts check` block with DatomicClient.rows at the end of this section is type-checked only; it needs a gateway.

# Section "Positions past the head": the Console refuses at once
tool read_subject '{"root":"acct/deep-1/pl:00000001","basis":{"position":9999}}' \
    | jq -c '.error'

# Section "Positions past the head": the database a Console reply came from
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76}}' \
    | jq -c '{position, database: .database.id}'

# Section "Positions past the head": the playground API waits, then refuses
curl --silent -o /dev/null -w '%{http_code} after %{time_total}s\n' \
    -H 'Content-Type: application/json' \
    -d '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":90}' \
    http://127.0.0.1:4186/api/earlier
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":90}' | jq -c '.error'

# Section "Mistakes with positions": a position sent as a string
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":"76"}' | jq -c '.error'

# Section "Mistakes with positions": the Console refuses a string too
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":"76"}}' \
    | jq -r '.error.code, .error.message'

# Section "Mistakes with positions", table row: position and recordedAt together
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"recordedAt":"2020-02-03"}}' \
    | jq -c '.error'
