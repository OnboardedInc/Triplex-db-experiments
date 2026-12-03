# Commands behind every output block on docs/publish.md, in page order.
# Run from the repository root with the playground running. Every playground call here is read-only,
# except the refused publish in "Releases in the playground", which the API rejects before it runs.
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001"}'
run() { pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json "$1"; }

# Entity types, Releases, References, Checked saves, Changing the rules: the main review session.
# Regions define, rules, assertion, names, release, release-facts, refs, live, save, journal, refused,
# unenforced, second-value, replace, values, second, diff, host, host-run, old-records, audit, rollback.
run docs/snippets/guide/entity-types.ts

# Entity types: cardinality "many" (regions many, many-save)
run docs/snippets/guide/publish-many.ts

# Releases, References, Checked saves: the second session (regions same-content, chain, own-ref,
# unknown-ref, untyped, retract-required, retract-all)
run docs/snippets/guide/publish-releases.ts

# Checked saves: the unique rule
run docs/snippets/guide/publish-unique.ts

# References between entity types (regions types, dangling, both, dangling-save, together)
run docs/snippets/guide/publish-references.ts

# Releases in the playground: the type the playground's subjects follow
api accounts '{}' | jq -c '.firstRelease.schema | {label, types: [.entities[].entityType]}'
api accounts '{}' | jq -c '.firstRelease.schema.entities[0].attributes[] | {key, required, cardinality}'

# Releases in the playground: the two release commits and their answers in the feed
for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":2}" | jq -c '.transactions[] | {position, actor, totalChanges}'; done

# Releases in the playground: the policy in each release
for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, policy: first(.changes[] | select(.attribute == ":triplex/config-data" and .value.kind == "playground-policy") | .value.attrs)}'; done

# Releases in the playground: which definitions got a new revision
for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, revisions: [.changes[] | select((.entity | contains("/revision/")) and .attribute == ":triplex/config-key") | .value]}'; done

# Releases in the playground: the reference moving at position 77
tool change_feed '{"after":76,"limit":1}' | jq -c '.transactions[0].changes[] | select(.entity | contains("/ref/")) | {op, attribute, value: (.value | sub("sha256-(?<h>.{8}).*"; "sha256-\(.h)..."))}'

# Releases in the playground: the reply kept from the latest publish
api accounts '{}' | jq -c '.firstRelease | {label: .schema.label, releaseId, receipt: .receipt.position, position, records, progress: .progress.state}'

# Releases in the playground: answers from both releases for subject 1
R2=$(api accounts '{}' | jq -r '.firstRelease.releaseId')
api release "$(jq -c --arg r "$R2" '. + {releaseId: $r}' <<<"$S")" | jq -c '{records, position, progress: (.progress | {state, written, total})}'
R1=$(tool change_feed '{"after":60,"limit":1}' | jq -r '.transactions[0] | "\(.configSnapshot)-\(.position)"')
echo "$R1"
api release "$(jq -c --arg r "$R1" '. + {releaseId: $r}' <<<"$S")" | jq -c '{label: .schema.label, records, position}'

# Releases in the playground: subject 2 under both releases, then its status at 77 and now
for r in "$R1" "$R2"; do api release "$(jq -c --arg r "$r" '. + {releaseId: $r, personId: "acct/deep-1/pl:00000002"}' <<<"$S")" | jq -c '.records[0]'; done
api earlier '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000002","position":77,"validAt":1581379200000}' | jq -c '{position, status: [.records[] | select(.attribute == ":person/status") | .value]}'
api current '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000002"}' | jq -c '{position, status: [.records[] | select(.attribute == ":person/status") | .value]}'

# Releases in the playground: refused requests
api release "{\"accountId\":\"wide-2\",\"personId\":\"acct/wide-2/pl:00000001\",\"releaseId\":\"$R2\"}" | jq -c '.error'
api publish '{"accountId":"deep-1","personId":"acct/deep-1/pl:00000001","label":"Circuit gate","reviewStatus":"Pending"}' | jq -c '.error'
api accounts '{}' | jq -c '{position}'

# Entity types in the Console
tool list_entity_types '{}' | jq -c '{refs, types, note}'
tool list_releases '{}' | jq -c '{refs, releases, total}'
tool describe_entity_type '{"name":"Person"}' | jq -c '.error'
