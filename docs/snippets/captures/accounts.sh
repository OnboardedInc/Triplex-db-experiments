#!/usr/bin/env bash
# Commands behind every output block on docs/accounts.md, in page order.
# Run from the repository root against a freshly started playground (read-only: nothing here saves).
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Section "Accounts": the five accounts
api accounts '{}' | jq -c '.records[] | {id, name, shape, subjects}'

# Section "Accounts": the subject's reference to its account
api current "$S" | jq -c '.records[] | select(.attribute == ":subject/account") | {entityId, attribute, value}'

# Section "Accounts": the account's directory record
tool read_subject '{"root":"acct/deep-1/directory"}' | jq -c '.facts[] | {attribute, value}'

# Section "Accounts": a subject read brings the account record with it
tool read_subject '{"account":"wide-2","subject":1}' | jq -c '.facts[] | {entity, attribute, value}'

# Section "One database for every account": the same position from three accounts
for a in deep-1 wide-2 small-5; do
  api subjects '{"accountId":"'$a'","limit":1}' | jq -c '{account: "'$a'", position}'
done

# Section "One database for every account": one commit, five accounts
tool change_feed '{"after":81,"limit":1}' \
  | jq -c '.transactions[] | {position, totalChanges, accounts: ([.changes[].entity | split("/")[1]] | unique)}'

# Section "One database for every account": the same commit, filtered to one account
tool change_feed '{"after":81,"limit":1,"account":"small-3"}' \
  | jq -c '.transactions[] | {position, totalChanges, changes: (.changes | length), entities: ([.changes[].entity] | unique)}'

# Section "One database for every account": the positions of one account's commits
tool change_feed '{"after":82,"limit":7,"account":"small-3"}' | jq -c '{positions: [.transactions[].position], next}'

# Section "One database for every account": two accounts read at the same three positions
for p in 84 85 86; do
  for a in deep-1 wide-2; do
    tool read_subject '{"account":"'$a'","subject":1,"attribute":":subject/status","basis":{"position":'$p'}}' \
      | jq -r '"\(.position)  \(.subjectId)  \(.facts[0].value)"'
  done
done

# Section "The account in an ID": subject 1 of wide-2
api subjects '{"accountId":"wide-2","limit":2}' | jq -c '.records[]'

# Section "The account in an ID": kinds of record in deep-1
tool list_kinds '{"account":"deep-1"}' | jq -c '.kinds[] | {prefix, shape, label, ids}'

# Section "The account in an ID": kinds of record in wide-2, named by number
tool list_kinds '{"account":2}' | jq -c '{account, pl: [.kinds[] | select(.prefix == "pl:") | {shape, label, ids}]}'

# Section "ID order": the first IDs of small-3, in order
tool list_ids '{"account":"small-3","prefix":"","limit":5}' | jq -r '.ids[]'

# Section "ID order": how the list was read
tool list_ids '{"account":"small-3","prefix":"","limit":5}' | jq -c '.route | {how, entriesExamined}'

# Section "ID order": a narrower range, the kind pl: inside small-3
tool list_ids '{"account":"small-3","prefix":"pl:","limit":4}' | jq -c '{ids: [.ids[] | sub("acct/small-3/"; "")], entriesExamined: .route.entriesExamined}'

# Section "ID order": a prefix one digit short of a subject number
tool list_ids '{"account":"wide-2","prefix":"pl:0000001","limit":20}' | jq -c '[.ids[] | sub("acct/wide-2/"; "")]'

# Section "What the playground checks": a subject of deep-1 asked for under wide-2
api current '{"accountId":"wide-2","subjectId":"acct/deep-1/pl:00000001"}' | jq -c '.error'

# Section "What the playground checks": an account name with a capital letter
api subjects '{"accountId":"Deep-1","limit":2}' | jq -c '.error'

# Section "What the playground checks": the Console with an unknown account and subject 0
tool list_kinds '{"account":"nope"}' | jq -c '.error'
tool read_subject '{"account":"deep-1","subject":0}' | jq -c '.error'

# Section "What the playground checks": where the Console's list of accounts comes from
tool list_accounts '{}' | jq -r '.source'

# Section "What the playground checks": a raw ID in an account that does not exist
tool read_subject '{"root":"acct/nope/pl:00000001"}' | jq -c '{subjectId, factCount}'

# Section "What the playground checks": the commit at position 89 and its account
tool change_feed '{"after":88,"limit":1}' | jq -c '.transactions[] | {position, actor, entities: ([.changes[].entity] | unique)}'
tool list_kinds '{"account":"playground-internal"}' | jq -c '.error'

# Section "What the playground checks": the roster checked against each account's directory record
tool list_accounts '{"checkDirectories":true}' | jq -c '.accounts[] | {account, namespace, directoryFound}'

# Sections "What the SDK checks" and "Checking the account in your host": every SDK output block comes from this one run.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/accounts.ts

# Section "Choosing IDs for your own records": a subject's ID as a prefix
tool list_ids '{"account":"deep-1","prefix":"pl:00000001","limit":1000}' | jq -c '{returned, complete}'

# Section "Choosing IDs for your own records": the records under the subject, counted by kind
tool list_ids '{"account":"deep-1","prefix":"pl:00000001/","limit":1000}' \
  | jq -c '[.ids[] | sub("^acct/deep-1/pl:00000001/"; "") | split("/") | map(sub(":.*"; "")) | join("/")] | group_by(.) | map({(.[0]): length}) | add'

# Section "IDs and who assigns them": the examples in the table
api current "$S" | jq -c '.records[] | select(.attribute == ":subject/account") | {assertionId, recordedPosition}'
tool change_feed '{"after":78,"limit":1}' | jq -c '.transactions[] | {position, txId, commandId}'
