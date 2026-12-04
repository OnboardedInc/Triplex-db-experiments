#!/usr/bin/env bash
# Commands behind every output block on docs/concepts.md (Subjects and facts), in page order.
# Run from the repository root with the playground running. Every request here is a read.
set -u
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Subjects: subject 1's own facts
api current "$S" \
    | jq -c '.records[] | select(.entityId == "acct/deep-1/pl:00000001") | {attribute, value}'

# Subjects: subject 2, name and status
api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002"}' \
    | jq -c '.records[] | select(.attribute == ":subject/name" or .attribute == ":subject/status") | {attribute, value}'

# Facts: one fact with all its fields
api current "$S" | jq -c '.records[] | select(.attribute == ":subject/status")'

# Facts: validFrom as a date
api current "$S" | jq -r '.records[] | select(.attribute == ":subject/status") | .validFrom / 1000 | todate'

# Facts: the reply's position and validAt
api current "$S" | jq -c '{position, validAt: (.validAt / 1000 | todate)}'

# Facts: the save and start date of each of the subject's own facts
api current "$S" \
    | jq -c '.records[] | select(.entityId == "acct/deep-1/pl:00000001") | {attribute, recordedPosition, validFrom: (.validFrom / 1000 | todate)}'

# Earlier values: the status fact that earlier reads by default (position 46, January 6)
api earlier "$S" \
    | jq -c '.records[] | select(.attribute == ":subject/status") | {value, validTo, assertionId, recordedPosition}'

# Earlier values: the status on January 6 as the store has it at position 89
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1578268800000}' \
    | jq -c '.records[] | select(.attribute == ":subject/status") | {value, validTo, assertionId, recordedPosition}'

# Root records and related records: counts
api current "$S" | jq '.records | length'
api current "$S" | jq '[.records[].entityId] | unique | length'

# Root records and related records: records by kind
api current "$S" \
    | jq -c '[.records[].entityId] | unique | map(sub("^acct/deep-1/pl:00000001"; "") | sub("^$"; "(root)") | gsub(":[0-9]+"; ":N")) | group_by(.) | map({(.[0]): length}) | add'

# Root records and related records: the first task
api current "$S" \
    | jq -c '.records[] | select(.entityId == "acct/deep-1/pl:00000001/placement:1/task:1") | {attribute, value}'

# Root records and related records: the first placement on its own, through the Console
tool read_entity '{"entity":"acct/deep-1/pl:00000001/placement:1"}' | jq -c '.facts[] | {attribute, type, value}'

# Root records and related records: the first subject of three accounts
for a in deep-1 wide-2 small-3; do
    api current '{"accountId":"'$a'","subjectId":"acct/'$a'/pl:00000001"}' \
        | jq -c --arg a "$a" '{account: $a, records: ([.records[].entityId] | unique | length), facts: (.records | length)}'
done

# Facts in the SDK: every SDK output block on the page comes from this one run, one block per region in file order
# (first, shape, second, valid-from, other, entities, typo, unknown). The fact ID on the shape block's first line
# is new on every run.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/facts.ts

# Attribute names: the namespaces in subject 1's reply
api current "$S" | jq -c '[.records[].attribute | split("/")[0]] | unique'

# Unknown subjects and refused requests: subject 17 read straight from the store
tool read_entity '{"entity":"acct/deep-1/pl:00000017"}' | jq -c '{entity, factCount, facts}'

# Unknown subjects and refused requests: subject 17 through the API
api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000017"}' | jq -c '.error'

# Unknown subjects and refused requests: a related record's ID
api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001/placement:1"}' | jq -c '.error'

# Unknown subjects and refused requests: subject 1 of deep-1 asked for in wide-2
api current '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001"}' | jq -c '.error'
