#!/usr/bin/env bash
# Commands behind every output block on docs/questions.md, in page order.
# Run from the repository root against a freshly started playground (read-only: nothing here saves).
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1${2:+,\"cursor\":\"$2\"}}"; }

# Section "Kinds": the pl: kinds in deep-1
tool list_kinds '{"account":"deep-1"}' | jq -c '.kinds[] | select(.prefix == "pl:") | {prefix, shape, ids}'

# Section "Kinds": the first IDs that start with pl:
tool list_ids '{"account":"deep-1","prefix":"pl:","limit":4}' | jq -r '.ids[]'

# Section "Kinds": the attributes of the subject records
tool describe_kind '{"account":"deep-1","prefix":"pl:","shape":"pl:{8 digits}"}' \
    | jq -c '.attributes[] | {attribute, valueTypes, examples: .examples[:2]}'

# Section "The ask_across_subjects tool": count every subject
ask '"result":"count"' | jq -c '{count, complete, holdsFor: {position: .holdsFor.position, validAt: .holdsFor.validAt}}'

# Section "The ask_across_subjects tool": the same count without the shape
tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:"},"result":"count"}' | jq -c '{count}'

# Section "The ask_across_subjects tool": statuses without the shape
tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:"},"result":"countByValue","of":":subject/status"}' \
    | jq -c '.groups[]'

# Section "Conditions": eq
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count"' | jq -c '{count}'

# Section "Conditions": eq is exact
ask '"where":[{"attribute":":subject/status","op":"eq","value":"review"}],"result":"count"' | jq -c '{count}'

# Section "Conditions": two conditions
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"},{"attribute":":subject/name","op":"prefix","value":"Vexari 0"}],"result":"count"' \
    | jq -c '{count}'

# Section "Conditions": in and range
ask '"where":[{"attribute":":subject/status","op":"in","values":["Active","Review"]}],"result":"count"' | jq -c '{count}'
ask '"where":[{"attribute":":subject/name","op":"range","from":"Vexari 1"}],"result":"count"' | jq -c '{count}'

# Section "Conditions": range includes its ends unless told not to
ask '"where":[{"attribute":":subject/name","op":"range","from":"Vexari 0X0D6Z7","to":"Vexari 0X0D6Z7"}],"result":"count"' | jq -c '{count}'
ask '"where":[{"attribute":":subject/name","op":"range","from":"Vexari 0X0D6Z7","to":"Vexari 0X0D6Z7","toExclusive":true}],"result":"count"' | jq -c '{count}'

# Section "Conditions": missing, on the kind without the shape
tool ask_across_subjects '{"account":"deep-1","kind":{"prefix":"pl:"},"where":[{"attribute":":subject/status","op":"missing"}],"result":"count"}' \
    | jq -c '{count}'

# Section "Conditions": a misspelled attribute
ask '"where":[{"attribute":":subject/stauts","op":"eq","value":"Review"}],"result":"count"' | jq -c '{count}'

# Section "Conditions": a number for a text attribute
ask '"where":[{"attribute":":subject/status","op":"eq","value":5}],"result":"count"' | jq -c '{count}'

# Section "Conditions": a reference written bare, then as text
ask '"where":[{"attribute":":subject/account","op":"eq","value":"acct/deep-1/directory"}],"result":"count"' | jq -c '{count}'
ask '"where":[{"attribute":":subject/account","op":"eq","value":{"type":"text","value":"acct/deep-1/directory"}}],"result":"count"' | jq -c '{count}'

# Section "Results": a list
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":3' \
    | jq -c '{ids: [.rows[].id], complete, stoppedBy}'

# Section "Results": columns
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"columns":[":subject/name",":subject/role"],"limit":3' \
    | jq -c '.rows[] | {id, columns}'

# Section "Results": the Console link on a row
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":1' | jq -r '.rows[0].consoleLink'

# Section "Results": count by value
ask '"result":"countByValue","of":":subject/status"' | jq -c '.groups[]'

# Section "Pages and cursors": the second page
N=$(ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":3' | jq -r '.next')
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":3' "$N" \
    | jq -c '{ids: [.rows[].id], position: .holdsFor.position}'

# Section "Pages and cursors": what the cursor carries
echo "$N" | jq -cR 'gsub("-";"+") | gsub("_";"/") | @base64d | fromjson | {route, position, validAt}'

# Section "Pages and cursors": every page
C=""
while :; do
  R=$(ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":4' "$C")
  echo "$R" | jq -r 'select(.route.restarted) | "restarted on the sweep: discard the pages above"'
  echo "$R" | jq -c '[.rows[].id | ltrimstr("acct/deep-1/")]'
  C=$(echo "$R" | jq -r '.next // empty')
  [ -z "$C" ] && break
done

# Section "Pages and cursors": a cursor sent with another question
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Active"}],"limit":3' "$N" \
    | jq -c '.error | {code, explanation}'

# Section "Pages and cursors": a cursor sent with a basis
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"limit":3,"basis":{"position":89}' "$N" \
    | jq -c '.error'

# Section "Position and valid time": four positions
for p in 10 84 85 89; do
  ask '"result":"countByValue","of":":subject/status","basis":{"position":'$p'}' \
    | jq -c '{position: .holdsFor.position, groups: [.groups[] | {value, subjects}]}'
done

# Section "Position and valid time": the lists in review at 84 and 85
for p in 84 85; do
  ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"basis":{"position":'$p'}' \
    | jq -c '{position: .holdsFor.position, ids: [.rows[].id | ltrimstr("acct/deep-1/pl:")]}'
done

# Section "Position and valid time": a record time instead of a position
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","basis":{"recordedAt":"2020-02-10T00:00:00Z"}' \
    | jq -c '{count, position: .holdsFor.position}'

# Section "Position and valid time": a position after the head
ask '"result":"count","basis":{"position":120}' | jq -c '.error'

# Section "Position and valid time": two positions and two valid times
for p in 84 89; do for v in 2020-02-09 2020-02-11; do
  ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","basis":{"position":'$p',"validAt":"'$v'"}' \
    | jq -c '{position: .holdsFor.position, validAt: .holdsFor.validAt[0:10], count}'
done; done

# Section "Position and valid time": a valid time before any fact
ask '"result":"count","basis":{"validAt":"2019-06-01"}' | jq -c '{count}'

# Section "Position and valid time", "A past position and a past valid time in one question": Active on 10 Feb at position 84
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Active"}],"basis":{"position":84,"validAt":"2020-02-10"}' \
    | jq -c '{position: .holdsFor.position, validAt: .holdsFor.validAt[0:10], route: .route.code, ids: [.rows[].id | ltrimstr("acct/deep-1/pl:")]}'

# Section "Position and valid time", "A past position and a past valid time in one question": the same date, records now
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Active"}],"basis":{"validAt":"2020-02-10"}' \
    | jq -c '{position: .holdsFor.position, validAt: .holdsFor.validAt[0:10], route: .route.code, ids: [.rows[].id | ltrimstr("acct/deep-1/pl:")]}'

# Section "The index route and the sweep route": the route of a count
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count"' \
    | jq -c '{count, route: .route.code, used: .route.used}'

# Section "The index route and the sweep route": the declared attributes
tool indexed_attributes '{"account":"deep-1"}' \
    | jq -c '{attributes: [.attributes[] | {attribute, since}], scope}'

# Section "The index route and the sweep route": an attribute that is not declared
ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count"' \
    | jq -c '{count, route: .route.code, why: .route.indexRefusal.code, subjectsExamined: .progress.subjectsExamined}'

# Section "The index route and the sweep route": both routes on one question
for r in index sweep; do
  ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"route":"'$r'"' \
    | jq -c '{route: .route.code, ids: [.rows[].id | ltrimstr("acct/deep-1/pl:")], subjectsExamined: .progress.subjectsExamined}'
done

# Section "The index route and the sweep route": why the index did not answer, four cases
ask '"where":[{"attribute":":subject/stauts","op":"eq","value":"Review"}],"result":"count"' \
    | jq -r '.route.indexRefusal | .code + ": " + .storeMessage'
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","basis":{"position":84}' \
    | jq -r '.route.indexRefusal | .code + ": " + .storeMessage'
ask '"where":[{"attribute":":subject/status","op":"eq","value":5}],"result":"count"' \
    | jq -r '.route.indexRefusal | .code + ": " + .storeMessage'
ask '"columns":[":subject/name"],"limit":1' | jq -r '.route.indexRefusal | .code + ": " + .storeMessage'

# Section "Cost of a sweep": IDs listed against subjects read
ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count"' \
    | jq -c '.progress | {subjectsExamined, idsListed}'

# Section "Cost of a sweep": one page of four subjects, then the whole count
ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count","mode":"page","pageSubjects":4' \
    | jq -c '{count, complete, stoppedBy, subjectsExamined: .progress.subjectsExamined}'
ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count"' \
    | jq -c '{count, complete, stoppedBy, subjectsExamined: .progress.subjectsExamined}'

# Section "Cost of a sweep": a count followed page by page
Q='"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count","mode":"page","pageSubjects":4'
C=""
while :; do
  R=$(ask "$Q" "$C")
  echo "$R" | jq -c '{count, complete, subjectsExamined: .progress.subjectsExamined}'
  C=$(echo "$R" | jq -r '.next // empty')
  [ -z "$C" ] && break
done

# Section "Cost of a sweep": what declaring more attributes would add
tool indexed_attributes '{"account":"deep-1","kind":{"prefix":"pl:","shape":"pl:{8 digits}"}}' \
    | jq -c '.declareCall | {shownNotRun, adds, note}'

# Section "Forced routes": the index forced on an undeclared attribute
ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew-0"}],"result":"count","route":"index"' \
    | jq -c '.error | {code, storeMessage}'

# Section "Forced routes": the index forced at a position before it
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Review"}],"result":"count","route":"index","basis":{"position":84}' \
    | jq -c '.error | {code, storeMessage}'

# Section "Limits in 0.1": ne is refused
ask '"where":[{"attribute":":subject/status","op":"ne","value":"Review"}],"result":"count"' \
    | jq -c '.error | {code, storeMessage}'

# Section "Limits in 0.1": an unknown account
tool ask_across_subjects '{"account":"deep-9","kind":{"prefix":"pl:"},"result":"count"}' | jq -c '.error'

# Section "Limits in 0.1": protected attributes on this database
tool describe_kind '{"account":"deep-1","prefix":"pl:","shape":"pl:{8 digits}","sample":1}' | jq -c '{protectedAttributesDeclared}'

# Section "Limits in 0.1": stored facts only
ask '"result":"count"' | jq -r '.factsMeaning'

# Section "Limits in 0.1": Datalog over the whole store
tool query '{"query":{"find":["?s"],"where":[["?s",":subject/status","Review"]]},"from":"store"}' \
    | jq -r '.error | .code, .message'

# Section "Questions in the in-memory store": the in-memory snippet
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/questions.ts
