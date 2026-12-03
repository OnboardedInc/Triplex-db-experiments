# Commands behind every output block on docs/entity-types-at-runtime.md, in page order.
# Run from the repository root with the playground running. Every playground and Console call here is read-only
# or is refused before anything is written, except the lines under "# NEEDS-WRITABLE", which change data and need a
# writable stack (the owner's playground must not be used for them).
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
# Stands in for the Console page, which sends its own Origin; only for the NEEDS-WRITABLE lines.
page_tool() { curl --silent -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:4187' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001"}'
run() { pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json "$1"; }

# Entity types from data, Create a version on test, Read a version back without its code,
# Change a type while it is in use (first block).
# Regions build, bad-name, loose-names, create, read-back, next, in that output order.
# The page's first section also prints the two run commands themselves (no output block).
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

# The Console: a changing tool sent from the terminal is refused before the body is read
tool define_entity_type '{"name":"Certification","attributes":[{"key":":certification/name","valueType":"text","required":true}],"moveLive":false}' | jq -c '.error'

# NEEDS-WRITABLE The Console: create the first version on test only
page_tool define_entity_type '{"name":"Certification","attributes":[{"key":":certification/name","valueType":"text","required":true},{"key":":certification/status","valueType":"enumOf","enumValues":["pending","valid","expired"],"required":true},{"key":":certification/expires","valueType":"date"}],"moveLive":false}' | jq -c '{type, release, objects, refs, receipt: .receipt.position, note}'

# NEEDS-WRITABLE The Console: where test and live point, and the types in each version
tool list_releases '{}' | jq -c '{refs, releases: [.releases[] | {id: .id[0:15], label, types, refs}]}'

# NEEDS-WRITABLE The Console: publish the version test points at
V1=$(tool list_releases '{}' | jq -r '.refs.test.id')
page_tool move_live "{\"snapshotId\":\"$V1\"}" | jq -c '{before, after, typesAfter, receipt: .receipt.position, note}'

# NEEDS-WRITABLE The Console: create a certification in deep-1
page_tool create_entity '{"type":"Certification","account":"deep-1","attributes":{":certification/name":"Forklift",":certification/status":"valid",":certification/expires":"2027-06-30"}}' | jq -c '{entity, number, release, receipt: .receipt.position, readbackMatches, uniqueness}'

# The Console: listing certifications before any version is in use (refused, read-only)
tool list_entities '{"type":"Certification","account":"deep-1"}' | jq -c '.error'

# Applying a policy to an account: the reply kept from the last run at startup
api accounts '{}' | jq -c '.firstRelease | {label: .schema.label, releaseId, receipt: .receipt.position, position, records, progress: .progress.state}'
api accounts '{}' | jq -c '.firstRelease | {firstAnswerMs: (.firstAnswerMs | floor), progress: (.progress | {state, written, total})}'

# Applying a policy to an account: the two runs in the feed
for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":2}" | jq -c '.transactions[] | {position, actor, totalChanges}'; done

# Applying a policy to an account: the policy definition in each run, keyed by account
for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, policy: first(.changes[] | select(.attribute == ":triplex/config-data" and .value.kind == "playground-policy") | {key: .value.key, attrs: .value.attrs})}'; done

# Applying a policy to an account: subject 1 under both runs
R2=$(api accounts '{}' | jq -r '.firstRelease.releaseId')
api release "$(jq -c --arg r "$R2" '. + {releaseId: $r}' <<<"$S")" | jq -c '{records, receipt: .receipt.position, position, progress: (.progress | {state, written, total})}'
R1=$(tool change_feed '{"after":60,"limit":1}' | jq -r '.transactions[0] | "\(.configSnapshot)-\(.position)"')
echo "$R1"
api release "$(jq -c --arg r "$R1" '. + {releaseId: $r}' <<<"$S")" | jq -c '{label: .schema.label, records, receipt: .receipt.position, position}'

# Applying a policy to an account: subject 2 under both runs, its status change at 85, its status at 77 and now
for r in "$R1" "$R2"; do api release "$(jq -c --arg r "$r" '. + {releaseId: $r, personId: "acct/deep-1/pl:00000002"}' <<<"$S")" | jq -c '.records[0]'; done
api history '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000002"}' | jq -c '.records[] | select(.position == 85) | {position, status: [.changes[] | select(.attribute == ":person/status") | {op, value: .value.value}]}'
api earlier '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000002","position":77,"validAt":1581379200000}' | jq -c '{position, status: [.records[] | select(.attribute == ":person/status") | .value]}'
api current '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000002"}' | jq -c '{position, status: [.records[] | select(.attribute == ":person/status") | .value]}'

# Applying a policy to an account: refused requests (the second is refused before anything runs), then the head
api release "{\"accountId\":\"wide-2\",\"personId\":\"acct/wide-2/pl:00000001\",\"releaseId\":\"$R2\"}" | jq -c '.error'
api publish '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Pending"}' | jq -c '.error'
api accounts '{}' | jq -c '{position}'

# NEEDS-WRITABLE Applying a policy to an account: a run of your own, then one poll
OUT=$(api publish '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Review"}')
echo "$OUT" | jq -c '{releaseId, receipt: .receipt.position, position, records, progress}'
R3=$(echo "$OUT" | jq -r '.releaseId')
api release "$(jq -c --arg r "$R3" '. + {releaseId: $r}' <<<"$S")" | jq -c '{position, progress: (.progress | {state, written, total})}'
