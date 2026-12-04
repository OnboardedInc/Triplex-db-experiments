#!/usr/bin/env bash
# Commands behind every output block on docs/history.md, in page order.
# Read-only against a fresh playground (API 4186, Console 4187). Uses the helpers from docs/getting-started.md.
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# The journal / Changes in a journal entry / Stored rows / Saves that change several subjects / Paging through the journal
# (every text block from #saves to #missing, printed in region order)
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/history.ts

# The journal in the playground: the six saves
api history "$S" | jq -c '.records[] | {position, recordedAt: (.instant / 1000 | todate), commandId, actor}'
# The journal in the playground: changes of the save at position 85
api history "$S" \
    | jq -c '.records[0].changes[] | {op, attribute, value: .value.value, validFrom, validTo}'
# The journal in the playground: follow withdrawn values back to the save that wrote them
api history "$S" \
    | jq -c '.records as $saves | $saves[0].changes[] | select(.op == "retract") | {attribute, value: .value.value, writtenAt: (.assertionTxId as $tx | $saves[] | select(.txId == $tx) | .position)}'
# Other subjects in the same save
tool change_feed '{"entity":"acct/deep-1/pl:00000001","limit":1}' \
    | jq -c '.transactions[0] | {position, totalChanges, subjects: ([.changes[].entity] | unique | length)}'
# Other subjects in the same save: all six saves of subject 1, by subjects and accounts
tool change_feed '{"entity":"acct/deep-1/pl:00000001"}' \
    | jq -c '.transactions[] | {position, changes: .totalChanges, subjects: ([.changes[].entity | split("/")[0:3] | join("/")] | unique | length), accounts: ([.changes[].entity | split("/")[1]] | unique | length)}'
# Other subjects in the same save: the subjects in save 76
tool change_feed '{"entity":"acct/deep-1/pl:00000001"}' | jq -c '[.transactions[1].changes[].entity] | unique'
# Paging in the playground: paging fields
api history "$S" | jq -c '{position, nextBeforePosition}'
# Paging in the playground: before 76 in the scan fixed at 89
api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","snapshotPosition":89,"beforePosition":76}' \
    | jq -c '[.records[].position]'
# Paging in the playground: snapshot 76 alone
api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","snapshotPosition":76}' \
    | jq -c '{position, positions: [.records[].position]}'
# Mistakes with the history action: boundary without snapshot (HTTP 400)
api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","beforePosition":76}' \
    | jq -c '.error'
# Mistakes with the history action: snapshot ahead of the head (HTTP 500)
api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","snapshotPosition":9999}' \
    | jq -c '.error'
# Mistakes with the history action: an ID that does not name a subject (HTTP 404)
api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:1"}' | jq -c '.error'
# Field history: status
tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
    | jq -c '.rows[] | {value, validFrom: .validFrom[0:10], validTo: (.validTo // "open")[0:10], recordedPosition, retiredPosition, live}'
# Field history: role
tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/role"}' \
    | jq -c '.rows[] | {value, validFrom: .validFrom[0:10], validTo: (.validTo // "open")[0:10], recordedPosition, retiredPosition, live}'
# A field that changed every week: live rows
tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '.rows[] | select(.live) | {value, validFrom: .validFrom[0:10], validTo: (.validTo // "open")[0:10]}'
# A field that changed every week: withdrawn rows (also the values in the second diagram)
tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '.rows[] | select(.live | not) | {value, validFrom: .validFrom[0:10], recordedPosition, retiredPosition}'
# Who made each change: field history rows joined to the journal
jq -n -c --argjson saves "$(api history "$S")" \
    --argjson field "$(tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status"}')" \
    '($saves.records | map({key: (.position | tostring), value: "\(.commandId) by \(.actor)"}) | from_entries) as $save
     | $field.rows[] | {value, storedAt: .recordedAt[0:10], storedBy: $save[.recordedPosition | tostring], withdrawnBy: (if .retiredPosition then $save[.retiredPosition | tostring] else null end)}'
# Counting rows, and what a field history costs: counts
tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/note"}' \
    | jq -c '{totalRows, savesOfThisField, entityHistoryRows}'
# Counting rows, and what a field history costs: limit 1
tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status","limit":1}' \
    | jq -c '{rowsShown, shown: [.rows[] | .value], first: .first.value}'
# Mistakes with field history: attribute without the leading colon
tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":"subject/note"}' \
    | jq -c '{totalRows, entityHistoryRows}'
# Mistakes with field history: entity ID that nothing was stored under
tool field_history '{"entity":"acct/deep-1/pl:1","attribute":":subject/note"}' \
    | jq -c '{totalRows, entityHistoryRows}'
# Mistakes with field history: attribute missing (HTTP 400)
tool field_history '{"entity":"acct/deep-1/pl:00000001"}' | jq -c '.error'
# The same views in the Console
tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/note"}' | jq -r '.consoleUrl'
tool change_feed '{"entity":"acct/deep-1/pl:00000001","limit":1}' | jq -r '.consoleUrl'
