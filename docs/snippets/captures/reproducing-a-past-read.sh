#!/usr/bin/env bash
# Commands behind every output block on docs/reproducing-a-past-read.md, in page order.
# Run from the repository root against a freshly started playground. Everything before the section
# "Storing only the date" correction is read-only. The lines marked NEEDS-WRITABLE change the playground and
# must run on a dedicated playground, in order, after the read-only commands above them.
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Section "Keeping the position with the decision": the check's read, turned into a decision record
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '{outcome: (if any(.records[]; .attribute == ":subject/status" and .value == "Review") then "hold start" else "clear" end), position, validAt}'

# Section "Keeping the position with the decision": the whole run, held subjects at position 76
tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]],"orderBy":[{"variable":"?s","direction":"asc"}]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]}},"basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '{position, held: [.bindings[]["?s"] | split(":")[1] | tonumber]}'

# Section "Changes after the decision": saves after position 76
api history "$S" | jq -c '.records[] | select(.position > 76) | {position, fields: ([.changes[] | select(.op == "assert") | .attribute] | unique)}'

# Section "Changes after the decision": status at the head
api current "$S" | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'

# Section "Changes after the decision": the check run again today
tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]],"orderBy":[{"variable":"?s","direction":"asc"}]},"from":{"subjects":{"account":"deep-1","subjects":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]}}}' \
    | jq -c '{position, held: [.bindings[]["?s"] | split(":")[1] | tonumber]}'

# Section "Reading back what the check saw": size, status and changed fields of the stored read
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '{facts: (.records | length), entities: ([.records[].entityId] | unique | length), status: [.records[] | select(.attribute == ":subject/status") | .value], changedSince: [.diff[].attribute]}'

# Section "Reading back what the check saw": the stored read's entities grouped by kind
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '[.records[].entityId] | unique | map(split("/")[-1] | split(":")[0]) | group_by(.) | map({(.[0]): length}) | add'

# Section "Running the rule again at the stored position": the rule (no output block)
RULE='{"name":"hold-start","query":{"find":["?s"],"where":[["?s",":subject/status","Review"]]},"identity":["?s"]}'

# Section "Running the rule again at the stored position": the rule at position 76
tool evaluate_derivation '{"derivation":'"$RULE"',"root":"acct/deep-1/pl:00000001","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '{basis, held: [.candidates[].identity["?s"]], because: [.candidates[].sources[] | {factId, attribute, position}]}'

# Section "Running the rule again at the stored position": the rule at the head, compared with 76
tool evaluate_derivation '{"derivation":'"$RULE"',"root":"acct/deep-1/pl:00000001","compareToPosition":76}' \
    | jq -c '{basis, held: [.candidates[].identity["?s"]], reconcile: .reconcile.counts}'

# Section "Running the rule again at the stored position": the rule for February 3 as known today, compared with 76
tool evaluate_derivation '{"derivation":'"$RULE"',"root":"acct/deep-1/pl:00000001","basis":{"validAt":"2020-02-03"},"compareToPosition":76}' \
    | jq -c '{basis, held: [.candidates[].identity["?s"]], reconcile: .reconcile.counts, because: [.candidates[].sources[] | {factId, position}]}'

# Section "Running the rule again at the stored position": comparing with a later position is refused
tool evaluate_derivation '{"derivation":'"$RULE"',"root":"acct/deep-1/pl:00000001","basis":{"position":76},"compareToPosition":89}' \
    | jq -c '.error'

# Section "Running the rule again at the stored position": two versions of the rule and their IDs
for R in "$RULE" '{"name":"hold-start","query":{"find":["?s"],"where":[["?s",":subject/status","?status"],["not",["?s",":subject/status","Active"]]]},"identity":["?s"]}'; do
  tool evaluate_derivation '{"derivation":'"$R"',"root":"acct/deep-1/pl:00000001","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '{rule: .derivation.id[0:23], held: [.candidates[].identity["?s"]]}'
done

# Section "Running the rule again at the stored position": a rule with or is refused
tool evaluate_derivation '{"derivation":{"name":"hold-start","query":{"find":["?s"],"where":[["or",[["?s",":subject/status","Review"],["?s",":subject/status","Blocked"]]]]},"identity":["?s"]},"root":"acct/deep-1/pl:00000001","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '.error'

# Section "Repeated reads at one position": the stored read hashed twice
for i in 1 2; do
  api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '.records' | shasum -a 256
done

# Section "Repeated reads at one position": the same status by two routes
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1580688000000}' \
    | jq -c '[.records[] | select(.attribute == ":subject/status") | .value]'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '{status: [.facts[].value], routes: [.timing.calls[].route]}'

# Section "Repeated reads at one position": a position sent as a string
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":"76","validAt":"2020-02-03"}}' \
    | jq -r '.error.code, .error.message'

# Section "Storing only the date": stored position and date only, before the correction
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"position":76,"validAt":"2020-02-03"}}' \
    | jq -c '.facts[] | {value, validTo, recordedAt, id}'
tool read_subject '{"root":"acct/deep-1/pl:00000001","attribute":":subject/status","basis":{"validAt":"2020-02-03"}}' \
    | jq -c '.facts[] | {value, validTo, recordedAt, id}'

# NEEDS-WRITABLE Section "Storing only the date": the correction itself (no output block on the page).
# The page tells the reader to use the Console's Change a fact sheet; this is the same tool call with the
# Console page's Origin header, which the Console requires for a tool that changes data.
curl --silent -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:4187' \
    -d '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status","value":"Active","validFrom":"2020-01-20T00:00:00Z"}' \
    http://127.0.0.1:4187/api/tools/correct_past_value | jq -c '{correctedFrom, correctedUntil, position}'

# NEEDS-WRITABLE Section "Storing only the date": three views of February 3 after the correction
tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-03T00:00:00Z","attribute":":subject/status","position":76}' \
    | jq -c '.differences[] | {current, trueThenAsKnownNow, believedThen}'

# Section "Keeping the position in application code": in-memory snippet.
# Its five output lines go to the regions setup, decide, record, retry and stale, in that order.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/reproducing-a-past-read.ts
