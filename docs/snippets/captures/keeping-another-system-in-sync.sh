#!/usr/bin/env bash
# Commands behind every output block on docs/keeping-another-system-in-sync.md, in page order.
# Read-only against a fresh playground (API 4186, Console 4187). Uses the helpers from docs/getting-started.md.
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Every `text` block on the page, from "The first run" (#entry) to "Keying the copy by subject and field"
# (#keyed-by-field), is printed in page order by one run of this file against the in-memory store:
# The first run / Resuming after a stop / A stop between the rows and the cursor / Notifications and other side effects /
# Corrections and retirements in the feed (#correction, #on-a-date, #notify-correction, #retire) / A retried save /
# Rebuilding a copy from the start / Mistakes: resetting the cursor, a cursor from another database (SDK),
# a cursor stored as text (SDK), keying the copy by subject and field
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/keeping-another-system-in-sync.ts

# Following the playground: the first commit after position 84
tool change_feed '{"after":84,"limit":1}' \
    | jq -c '{after, next, transactions: [.transactions[] | {position, commandId, actor, changes: (.changes | length)}]}'
# Following the playground: subject 1's status changes in that commit
tool change_feed '{"after":84,"limit":1}' \
    | jq -c '.transactions[0].changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, value, validFrom, validTo}'
# Reading a subject at the position a change names: positions 84 and 85
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":84}}' \
    | jq -c '{basis, status: [.facts[] | .value]}'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":85}}' \
    | jq -c '{basis, status: [.facts[] | .value]}'
# Following one account: from 84
tool change_feed '{"after":84,"account":"deep-1"}' | jq -c '{positions: [.transactions[].position], read, next}'
# Following one account: from 85
tool change_feed '{"after":85,"account":"deep-1"}' | jq -c '{transactions: (.transactions | length), read, next}'
# Waiting for the next commit
tool change_feed '{"after":89,"waitMs":1500}' \
    | jq -c '{transactions: (.transactions | length), next, waitedFullTime: (.timing.serverMs >= 1500)}'
# Waiting for the next commit: a wait longer than 30 seconds
tool change_feed '{"after":89,"waitMs":60000}' | jq -c '.error'
# Mistakes: a cursor from another database (Console)
tool change_feed '{"after":9999}' | jq -c '{error, transactions: (.transactions | length), next, position}'
# Mistakes: a cursor from another database, the database ID in a feed reply
tool change_feed '{"after":89}' | jq -c '{next, position, database: .database.id[0:24]}'
# Mistakes: a cursor stored as text (Console)
tool change_feed '{"after":"85"}' | jq -c '.error'
