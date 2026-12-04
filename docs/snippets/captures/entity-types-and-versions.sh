# Commands behind every output block on docs/entity-types-and-versions.md, in page order.
# Run from the repository root with the playground running. Every playground call here is read-only.
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
run() { pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json "$1"; }

# Attributes, Entity types, Facts saved before any definition, Configuration versions, test and live,
# Publishing a version, Creating a version without publishing it, The version recorded on a save,
# Publishing an earlier version again, Stored facts after a rule change: one in-memory session. Each SDK
# output block on the page is the lines printed by one region, in this order: attributes, same-content,
# type, shared, before-any-version, create, create-records, create-again, duplicate-key, refs, publish,
# publish-typo, create-v2, compare, evaluate, publish-v2, save-records, save-label, publish-again,
# journal, unchanged, retype.
run docs/snippets/guide/entity-types-and-versions-session.ts

# Configuration versions: the playground's two versions in the change feed, with their labels and their
# records grouped by prefix
for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, actor, label: [.changes[] | select(.attribute == ":triplex/config-data" and (.entity | contains("/snapshot/"))) | .value.label][0], records: ([.changes[].entity | split("/")[0:3] | join("/")] | group_by(.) | map({(.[0]): length}) | add)}'; done

# test and live: the name each playground version moved
for p in 60 76; do tool change_feed "{\"after\":$p,\"limit\":1}" | jq -c '.transactions[0] | {position, names: [.changes[] | select((.entity | contains("/ref/")) and .attribute == ":triplex/config-key") | .value]}'; done

# test and live: the Console's own list of versions, which follows only test and live
tool list_releases '{}' | jq -c '{refs, total}'
