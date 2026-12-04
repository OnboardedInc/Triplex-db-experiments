#!/usr/bin/env bash
# Commands behind every playground output block on docs/change-feed.md, in page order.
# Run from the repository root against a freshly started playground (read-only: nothing here saves).
# The SDK output blocks on the page come from three files, each run with
#   pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json <file>
# docs/snippets/guide/feed.ts, docs/snippets/guide/change-feed-entries.ts and docs/snippets/guide/change-feed-reader.ts.
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }

# Section "The feed in the playground": no cursor, so the end of the log
api feed '{}' | jq -c '{fromT, nextT, entries: (.records | length), position}'

# Section "The feed in the playground": a little earlier in the log
api feed '{"fromT":"4940"}' | jq -c '.records[] | {t, kind, reason}'

# Section "The feed in the playground": fromT is inclusive
api feed '{"fromT":"4942"}' | jq -c '{ts: [.records[].t], nextT}'
api feed '{"fromT":"4943"}' | jq -c '{ts: [.records[].t], nextT}'

# Section "Reading the whole log": the first page from the start
api feed '{"fromT":"0"}' | jq -c '{entries: (.records | length), firstT: .records[0].t, nextT}'

# Section "Reading the whole log": every entry, following nextT until a page is empty
feed_all() {
  local t=0 page
  while page=$(api feed "{\"fromT\":\"$t\"}") && [ "$(jq '.records | length' <<<"$page")" -gt 0 ]; do
    jq -c '.records[]' <<<"$page"
    t=$(jq -r '.nextT' <<<"$page")
  done
}
feed_all | jq -sc '{entries: length, commits: (map(select(.kind == "commit")) | length), skipped: (map(select(.kind == "skipped")) | length)}'

# Section "Log numbers and positions": the commits that changed subject 1
feed_all | jq -c 'select(.kind == "commit" and any(.transaction.changes[]; .entity == "acct/deep-1/pl:00000001")) | {t, positions: .transaction.positions}'

# Section "Log numbers and positions": the end of the log, log numbers beside positions (the diagram uses these values)
api feed '{"fromT":"4930"}' | jq -c '.records[] | {t, kind, positions: .transaction.positions}'

# Section "The fields of a commit entry": the commit's fields without its changes
api feed '{"fromT":"4940"}' | jq -c '.records[0].transaction | del(.changes)'

# Section "The fields of a commit entry": the record time of the same commit, from the Console
tool change_feed '{"after":88,"limit":1}' | jq -c '.transactions[0] | {position, txId, recordedAt}'

# Section "Changes in the playground feed": subject 1's status changes at position 85
api feed '{"fromT":"4930"}' \
    | jq -c '.records[0].transaction.changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, assertionId, validFrom: (.validFrom / 1000 | todate[0:10]), validTo: (if .validTo then (.validTo / 1000 | todate[0:10]) else null end)}'

# Section "Changes in the playground feed": the value, read at that position
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":85}}' \
    | jq -c '.facts[] | {id, value, validFrom: .validFrom[0:10], validTo}'

# Section "Long polling with `waitMs`": a two-second long poll at the end of the log
api feed '{"waitMs":2000}' | jq -c '{entries: (.records | length), totalMs: (.timings.totalMs | floor)}'
api feed '{}' | jq -c '{entries: (.records | length), totalMs: (.timings.totalMs | floor)}'

# Section "Long polling with `waitMs`": a wait above the playground's limit
api feed '{"waitMs":5000}' | jq -c '.error'

# Section "Cursor mistakes in the playground": a position sent as fromT
api feed '{"fromT":"89"}' | jq -c '{firstT: .records[0].t, firstPositions: ([.records[] | select(.kind == "commit") | .transaction.positions[0]][0:3]), nextT}'

# Section "Cursor mistakes in the playground": a cursor past the end of the log
api feed '{"fromT":"99999"}' | jq -c '{ok, fromT, nextT, entries: (.records | length), position}'

# Section "Cursor mistakes in the playground": refused cursors
api feed '{"fromT":4940}' | jq -c '.error'
api feed '{"fromT":"04940"}' | jq -c '.error'
api feed '{"fromT":"yesterday"}' | jq -c '.error'
api feed '{"fromT":"9999999999999999999"}' | jq -c '.error'
curl --silent -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' \
    -d '{"fromT":"9999999999999999999"}' http://127.0.0.1:4186/api/feed

# Section "The feed in the Console": the latest commit, with values
tool change_feed '{"limit":1}' | jq -c '.transactions[] | {position, commandId, actor, changes}'
tool change_feed '{"limit":1}' | jq -c '{after, next, position}'

# Section "The feed in the Console": everything after position 85
tool change_feed '{"after":85}' | jq -c '[.transactions[] | {position, actor}]'

# Section "The feed in the Console": position 85's status changes for subject 1, with values
tool change_feed '{"after":84,"limit":1}' \
    | jq -c '.transactions[0].changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, value, validFrom: .validFrom[0:10], validTo: (.validTo | if . then .[0:10] else null end)}'

# Section "Filtering by account and actor": commits counted by actor
tool change_feed '{"after":0,"limit":200}' | jq -c '{read, actors: ([.transactions[].actor] | group_by(.) | map({actor: .[0], commits: length}))}'

# Section "Filtering by account and actor": one account
tool change_feed '{"after":80,"account":"deep-1"}' \
    | jq -c '{read, next, transactions: [.transactions[] | {position, changes: (.changes | length), totalChanges}]}'

# Section "Filtering by account and actor": one actor
tool change_feed '{"after":60,"limit":2,"actor":"playground-publish"}' \
    | jq -c '{read, positions: [.transactions[].position], next}'

# Section "The summary of changed subjects": the summary for one account
tool change_feed '{"after":84,"summary":true,"account":"deep-1"}' \
    | jq -c '{after, transactionsRead, complete, subjectsChanged, first: .subjects[0]}'
tool change_feed '{"after":85,"summary":true,"account":"deep-1"}' \
    | jq -c '{after, transactionsRead, complete, subjectsChanged}'

# Section "The summary of changed subjects": a summary without after
tool change_feed '{"summary":true}' | jq -c '.error'

# Section "The summary of changed subjects": a log number sent as a position
tool change_feed '{"after":4949}' | jq -c '{after, read, transactions: (.transactions | length), next, position}'
