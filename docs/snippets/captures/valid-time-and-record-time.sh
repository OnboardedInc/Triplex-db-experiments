#!/usr/bin/env bash
# Commands behind every output block on docs/valid-time-and-record-time.md, in page order.
# Run from the repository root against a freshly started playground (read-only: nothing here saves).
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Section "Times in milliseconds"
jq -n '"2020-01-06T00:00:00Z" | fromdate * 1000'
jq -n '1581292800000 / 1000 | todate'

# Sections "Valid time", "Record time", "Valid intervals", "Valid time and record time together",
# "Record intervals", "Facts that start in the future" and "Mistakes with valid time":
# every output block from docs/snippets/guide/times.ts comes from this one run, in region order.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/times.ts

# Section "Valid intervals": the save with two operations instead of three
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/valid-time-and-record-time-two-ops.ts

# Section "Valid time in the playground": the playground's "now"
api current "$S" | jq -c '{position, validAt}'
jq -n '1581379200000 / 1000 | todate'

# Section "Valid time in the playground": one subject, six dates
for v in 1578268800000 1578873600000 1579478400000 1580083200000 1580688000000 1581292800000; do
  api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":'$v'}' \
    | jq -c '{date: (.validAt / 1000 | todate[0:10]), status: (.records[] | select(.attribute == ":subject/status") | .value), note: (.records[] | select(.attribute == ":subject/note") | .value)}'
done

# Section "Valid time in the playground": the stored intervals behind those answers
api current "$S" | jq -c '.records[] | select(.attribute == ":subject/status" or .attribute == ":subject/note") | {attribute, value, validFrom, validTo}'

# Section "Valid time in the playground": seconds instead of milliseconds, and a date string
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1581379200}' \
  | jq -c '{validAt, records: (.records | length)}'
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":"2020-02-11"}' \
  | jq -c '.error'

# Section "Record time in the playground": when each save was recorded
api history "$S" | jq -c '.records[] | {position, recorded: (.instant / 1000 | todate[0:10])}'

# Section "Record time in the playground": both intervals of the status operations in save 85
api history "$S" \
  | jq -c 'def day: if . then . / 1000 | todate[0:10] else null end;
      .records[] | select(.position == 85) | .changes[] | select(.attribute == ":subject/status")
      | {op, value: .value.value, valid: [(.validFrom | day), (.validTo | day)], recorded: [(.recordedAt | day), (.retractedAt | day)]}'

# Section "Record time in the playground": February 11 at positions 89 and 76, and the diff
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":89,"validAt":1581379200000}' \
  | jq -c '.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}'
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
  | jq -c '.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}'
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
  | jq -c '.diff[]'

# Section "Both times in one Console tool"
tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","attribute":":subject/status","recordedAt":"2020-02-05T00:00:00Z"}' \
  | jq -c '{at, believedAsRecordedAt, differences}'
tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","attribute":":subject/status"}' \
  | jq -c '{at, believedAsRecordedAt, differences}'
tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-11T00:00:00Z","position":76,"recordedAt":"2020-02-05T00:00:00Z"}' \
  | jq -c '.error'
