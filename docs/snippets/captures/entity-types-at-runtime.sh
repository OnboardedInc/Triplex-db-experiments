# Commands behind every output block on docs/entity-types-at-runtime.md, in page order.
# Run from the repository root with the playground running. Use a dedicated playground for the
# NEEDS-WRITABLE steps, including requests expected to be refused.
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
# Stands in for the Console page, which sends its own Origin; only for the NEEDS-WRITABLE lines.
page_tool() { curl --silent -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:4187' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'
run() { pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json "$1"; }

# Entity types from data, Create a version on test, Read a version back without its code,
# Change a type while it is in use (first block).
# Regions build, bad-name, loose-names, create, read-back, next, in that output order.
# The page's first section also prints the two run commands themselves (no output block).
run docs/snippets/guide/entity-types-at-runtime-input.ts
run docs/snippets/guide/entity-types-at-runtime-define.ts

# Serve the new type, Check a version on test, Publish the version, Records the version refuses,
# Change a type while it is in use (second and third blocks), Publish the earlier version again (with its
# subsections Saves under the earlier version and Which version each save was checked under),
# Changing an attribute's value type.
# Regions before, on-test, publish, journal, refused, next, old-record, back, replace-old, back-again, pinned,
# retype, retype-back, in that output order. Record IDs are ULIDs and differ on every run.
run docs/snippets/guide/entity-types-at-runtime-http.ts

# The Console: what types are in use on a fresh playground
tool list_entity_types '{}' | jq -c '{refs, types, note}'

# NEEDS-WRITABLE The Console: a changing tool sent from the terminal is refused before the body is read
tool define_entity_type '{"name":"Certification","attributes":[{"key":":certification/name","valueType":"text","required":true}],"moveLive":false}' | jq -c '.error'

# The Console: listing certifications before any version is in use (refused, read-only)
tool list_entities '{"type":"Certification","account":"deep-1"}' | jq -c '.error'

# NEEDS-WRITABLE The Console: create the first version on test only
page_tool define_entity_type '{"name":"Certification","attributes":[{"key":":certification/name","valueType":"text","required":true},{"key":":certification/status","valueType":"enumOf","enumValues":["pending","valid","expired"],"required":true},{"key":":certification/expires","valueType":"date"}],"moveLive":false}' | jq -c '{type, release, objects, refs, receipt: .receipt.position, note}'

# NEEDS-WRITABLE The Console: where test and live point, and the types in each version
tool list_releases '{}' | jq -c '{refs, releases: [.releases[] | {id: .id[0:15], label, types, refs}]}'

# NEEDS-WRITABLE The Console: publish the version test points at
V1=$(tool list_releases '{}' | jq -r '.refs.test.id')
page_tool move_live "{\"versionId\":\"$V1\"}" | jq -c '{before, after, typesAfter, receipt: .receipt.position, note}'

# NEEDS-WRITABLE The Console: create a certification in deep-1
page_tool create_entity '{"type":"Certification","account":"deep-1","validFrom":"2020-02-11","attributes":{":certification/name":"Forklift",":certification/status":"valid",":certification/expires":"2027-06-30"}}' | jq -c '{entity, number, release, receipt: .receipt.position, readbackMatches, uniqueness}'

# The Console: list and read the certification at the playground's default valid time
tool list_entities '{"type":"Certification","account":"deep-1"}' | jq -c '.entities[] | {entity, present}'
tool read_entity '{"entity":"acct/deep-1/certification:00000000"}' \
    | jq -c '.facts[] | select(.attribute | startswith(":certification/")) | {attribute, value, validFrom}'

# Applying a policy to an account: the reply kept from the last run at startup
api accounts '{}' | jq -c '.firstRelease | {label: .schema.label, policyRunId, activationPosition, lastAnswerWritePosition, receipt: .receipt.position, records, progress: .progress.state}'
api accounts '{}' | jq -c '.firstRelease | {firstAnswerMs: (.firstAnswerMs | floor), progress: (.progress | {state, written, total})}'

# Applying a policy to an account: the two runs in the feed
for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":2}" | jq -c '.transactions[] | {position, actor, totalChanges}'; done

# Applying a policy to an account: the policy definition in each run, keyed by account
for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, policy: first(.changes[] | select(.attribute == ":triplex/config-data" and .value.kind == "playground-policy") | {key: .value.key, attrs: .value.attrs})}'; done

# Applying a policy to an account: subject 1 under both runs
R2=$(api accounts '{}' | jq -r '.firstRelease.policyRunId')
api release "$(jq -c --arg r "$R2" '. + {policyRunId: $r}' <<<"$S")" | jq -c '{records, activationPosition, lastAnswerWritePosition, progress: (.progress | {state, written, total})}'
R1=$(tool change_feed '{"after":60,"limit":1}' | jq -r '.transactions[0] | "\(.configSnapshot)-\(.position)"')
echo "$R1"
api release "$(jq -c --arg r "$R1" '. + {policyRunId: $r}' <<<"$S")" | jq -c '{label: .schema.label, records, activationPosition, lastAnswerWritePosition}'

# Applying a policy to an account: subject 2 under both runs, its status change at 85, its status at 77 and now
for r in "$R1" "$R2"; do api release "$(jq -c --arg r "$r" '. + {policyRunId: $r, subjectId: "acct/deep-1/pl:00000002"}' <<<"$S")" | jq -c '.records[0]'; done
api history '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002"}' | jq -c '.records[] | select(.position == 85) | {position, status: [.changes[] | select(.attribute == ":subject/status") | {op, value: .value.value}]}'
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002","position":77,"validAt":1581379200000}' | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'
api current '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002"}' | jq -c '{position, status: [.records[] | select(.attribute == ":subject/status") | .value]}'

# Applying a policy to an account: reading a run from another account is refused
api release "{\"accountId\":\"wide-2\",\"subjectId\":\"acct/wide-2/pl:00000001\",\"policyRunId\":\"$R2\"}" | jq -c '.error'

# NEEDS-WRITABLE Applying a policy to an account: an invalid status is refused
api publish '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Pending"}' | jq -c '.error'

# Applying a policy to an account: read the head after the refused request
api accounts '{}' | jq -c '{position}'

# NEEDS-WRITABLE Applying a policy to an account: a run of your own, then one poll
OUT=$(api publish '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Review"}')
echo "$OUT" | jq -c '{policyRunId, activationPosition, lastAnswerWritePosition, receipt: .receipt.position, records, progress}'
R3=$(echo "$OUT" | jq -r '.policyRunId')
# Repeat the poll until progress.state changes from writing.
api release "$(jq -c --arg r "$R3" '. + {policyRunId: $r}' <<<"$S")" | jq -c '{activationPosition, lastAnswerWritePosition, progress: (.progress | {state, written, total})}'
