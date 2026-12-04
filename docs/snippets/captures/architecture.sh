#!/bin/sh
# Commands behind every output block on docs/architecture.md, in page order.
# Every command is read-only. Run against a freshly started playground.
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'
ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1}"; }

# Datoms: the fact the examples follow
api current "$S" | jq -c '.records[] | select(.attribute == ":subject/status")'

# The database as a value: the same view read twice
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76}' \
    | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76}' \
    | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'

# Peers: where a read spends its time
api current "$S" | jq -c '.timings | {gatewayMs, transactorMs, peerWaitMs}'

# Peers: the index route reports how many segments it loaded
ask '"where":[{"attribute":":subject/status","op":"eq","value":"Active"}],"result":"count"' \
    | jq -c '{count, route: .route.code, examined: .route.pages[0].examined, segmentsLoaded: .route.storage.segmentsLoaded}'

# The processes: both gateways report the Datomic version they run
curl --silent http://127.0.0.1:8486/health | jq -c '{datomicVersion}'
curl --silent http://127.0.0.1:8487/health | jq -c '{datomicVersion}'

# How a fact is stored: a query on the stored attribute is refused
api native '{"query":"[:find ?text :in $ $rules :where [?p :triplex.entity/id \"acct/deep-1/pl:00000001\"] [?p :triplex.entity/row ?text]]"}' \
    | jq -c '.error'

# How a fact is stored: the same question in the gateway's query grammar
api native '{"query":"[:find ?status ?from :in $ $rules :where [?p :triplex.entity/id \"acct/deep-1/pl:00000001\"] [?f :f/subject ?p] [?f :f/attr ?attr] [?attr :triplex.attr/key \":subject/status\"] [?f :f.v/string ?status] [?f :f/valid-from ?from]]"}' \
    | jq -c '{records, position, route}'

# Positions: log numbers beside positions
api feed '{"fromT":"4920"}' \
    | jq -c '.records[] | {t, kind, positions: (.transaction.positions // [])}'

# Positions: the positions that touched subject 1
api history "$S" | jq -c '[.records[].position]'

# Path of a save: the journal entry of the save at position 85
api history "$S" \
    | jq -c '.records[0] | {txId, position, commandId, changes: [.changes[] | select(.attribute == ":subject/status") | {op, tripleId, value: .value.value, validFrom, validTo}]}'

# Path of a pinned read: two positions and two valid times (A, B, C, D)
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1578268800000}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}]}'
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":76,"validAt":1581379200000}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}]}'
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":85,"validAt":1578268800000}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}]}'
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":85,"validAt":1581379200000}' \
    | jq -c '{position, validAt, status: [.records[] | select(.attribute == ":subject/status") | {value, validFrom, validTo, recordedPosition}]}'

# Path of a pinned read: a position that does not exist yet
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":500}' | jq -c '.error'

# Path of a question across subjects: the sweep route
ask '"where":[{"attribute":":subject/role","op":"prefix","value":"Crew"}],"result":"count"' \
    | jq -c '{count, route: .route.code, why: .route.indexRefusal.code, subjectsExamined: .progress.subjectsExamined}'

# The change feed: one call and its cursors
api feed '{"fromT":"4930"}' | jq -c '{fromT, nextT, entries: (.records | length)}'

# The change feed: the log entry that holds position 85
api feed '{"fromT":"4930"}' \
    | jq -c '.records[0] | {t, positions: .transaction.positions, changes: [.transaction.changes[] | select(.entity == "acct/deep-1/pl:00000001" and .attribute == ":subject/status") | {op, assertionId, position}]}'

# The change feed: a position sent where a log number belongs
api feed '{"fromT":"85"}' | jq -c '{fromT, nextT, entries: (.records | length), firstT: .records[0].t}'

# Entity types and configuration versions: the policy run the playground started while loading
api accounts '{}' | jq -c '.firstRelease | {policyRunId, activationPosition, lastAnswerWritePosition}'

# Accounts in one shared database: the wrong account for a subject
api current '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001"}' | jq -c '.error'
