#!/usr/bin/env bash
# Commands behind every output block on docs/value-types.md, in page order.
# Run from the repository root against a freshly started playground. Read-only: nothing here saves to the playground.
set -euo pipefail
api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Values in the playground: the task's facts with their types (Console read_entity)
tool read_entity '{"entity":"acct/deep-1/pl:00000001/placement:1/task:1"}' \
    | jq -c '.facts[] | {attribute, type, value}'

# Values in the playground: the same task through the playground API, without types
api current "$S" \
    | jq -c '.records[] | select(.entityId == "acct/deep-1/pl:00000001/placement:1/task:1") | {attribute, value}'

# A value is a type and a value, Text, Floating-point numbers, Exact integers, Booleans, Instants, References (SDK part),
# JSON documents, File descriptions, Reading values in TypeScript, Refused values:
# every SDK output block comes from this one run. Each "# <region>" line on stderr names the snippet region whose
# output follows it; the region names match the <<< @/snippets/guide/value-types.ts#<region> includes on the page.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/value-types.ts 2>&1

# References: one read_subject call from task:1 follows two refs (Console read_subject)
tool read_subject '{"root":"acct/deep-1/pl:00000001/placement:1/task:1"}' \
    | jq -c '.facts[] | {entity, attribute, type, value}'
