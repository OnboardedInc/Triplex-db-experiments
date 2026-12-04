#!/usr/bin/env bash
# Commands behind every output block on docs/saves-and-receipts.md, in page order.
# Run from the repository root with a fresh dedicated playground. The complete save changes the subject.
set -euo pipefail

api() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Every SDK text block on the page ("A save and its receipt", "Positions", "Several facts in one save",
# "Replacing a value", "Command IDs", "Preconditions", "Refused saves") comes from this one run, region by region,
# in the order the regions appear in the file. The fact ID in receipt-fact and the txId in command change every run.
# "Preconditions" opens with the two-editor example: regions editors-read, save-role (no output), ben-saves, stale, fresh.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/saving.ts

# Positions: every save that changed subject 1, newest first
api history "$S" | jq -c '[.records[].position]'
# Positions: the whole store's position
api current "$S" | jq '.position'

# Several facts in one save: the playground's newest save of subject 1
api history "$S" | jq -c '.records[0] | {position, actor, commandId}'
# Several facts in one save: the operations in that save
api history "$S" | jq -c '.records[0].changes[] | [.op, .attribute, .value.value]'
# Several facts in one save: the status operations with their valid dates
api history "$S" | jq -c '.records[0].changes[] | select(.attribute == ":subject/status")
    | [.op, .value.value, (.validFrom / 1000 | todate[:10]), (.validTo | if . then . / 1000 | todate[:10] else . end)]'

# Replacing a value: a field with several values on subject 1
api current "$S" | jq -c '[.records[] | select(.attribute == ":custom/value") | .value]'

# Saves through the playground API: required request fields
curl --silent http://127.0.0.1:4186/openapi.json \
  | jq -c '.paths["/api/save"].post.requestBody.content["application/json"].schema.required'
# Saves through the playground API: fields that changes can set
curl --silent http://127.0.0.1:4186/openapi.json \
  | jq -c '.paths["/api/save"].post.requestBody.content["application/json"].schema.properties.changes.properties'
# Saves through the playground API: the commandId rule
curl --silent http://127.0.0.1:4186/openapi.json \
  | jq -c '.paths["/api/save"].post.requestBody.content["application/json"].schema.properties.commandId'
# Saves through the playground API: the position to send as expectedPosition
api current "$S" | jq '.position'
# NEEDS-WRITABLE The complete save, with the fields that were changed.
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-note-1","changes":{":subject/note":"Form received",":subject/status":"Review"}}' \
  | jq -c '{ok, position, receipt, duplicate, saved: [.records[] | select(.attribute == ":subject/note" or .attribute == ":subject/status") | {attribute, value}]}'
# Saves through the playground API: refused status value, whole reply without timings (InvalidInput)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-status-1","changes":{":subject/status":"Done"}}' \
  | jq -c 'del(.timings)'
# Saves through the playground API: empty changes (InvalidInput)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-empty-1","changes":{}}' \
  | jq -c '.error'
# Saves through the playground API: command ID with a space (InvalidInput)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs note 1","changes":{":subject/note":"Form received"}}' \
  | jq -c '.error'
# Saves through the playground API: subject sent under the wrong account (SubjectNotFound)
api save '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-wrong-account-1","changes":{":subject/note":"Form received"}}' \
  | jq -c '.error'
# Saves through the playground API: position ahead of the database (FuturePosition)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":9000,"commandId":"docs-ahead-1","changes":{":subject/note":"Form received"}}' \
  | jq -c '.error'
# Saves through the playground API: position before the subject existed (StaleSave)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":0,"commandId":"docs-before-1","changes":{":subject/note":"Form received"}}' \
  | jq -c '.error'
# Saves through the playground API: the position did not move
api current "$S" | jq '.position'
# Saves through the playground API: the HTTP status of the FuturePosition request
curl --silent --output /dev/null --write-out '%{http_code}\n' -H 'Content-Type: application/json' \
  -d '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":9000,"commandId":"docs-ahead-1","changes":{":subject/note":"Form received"}}' \
  http://127.0.0.1:4186/api/save

# Saves through the playground API: subject changed since the read (StaleSave)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-stale-1","changes":{":subject/note":"Form received"}}' | jq -c '.error'
