#!/usr/bin/env bash
# Commands behind every output block on docs/removal.md, in page order.
# Run from the repository root with the playground up (API on 4186, Console on 4187).
# Run commands marked NEEDS-WRITABLE only on your own playground.
set -euo pipefail

api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
ask() { tool ask_across_subjects "{\"account\":\"deep-1\",\"kind\":{\"prefix\":\"pl:\",\"shape\":\"pl:{8 digits}\"},$1${2:+,\"cursor\":\"$2\"}}"; }

# Withdrawing is not removal
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/removal-withdraw.ts

# A save refused while a declaration is pending (the second `ts check` block on the page)
run=$(mktemp -d examples/playground/.capture-removal.XXXXXX)
awk 'BEGIN{n=0} /^```ts check$/{f=1;n++;next} /^```$/{f=0;next} f&&n==2' docs/removal.md > "$run/pending.mts"
pnpm -s exec tsx "$run/pending.mts"
rm -rf "$run"

# Protected values in questions
tool describe_kind '{"account":"deep-1","prefix":"pl:","shape":"pl:{8 digits}","sample":2}' \
    | jq -c '{protectedAttributesDeclared, field: (.attributes[] | select(.attribute == ":subject/protected-code") | {attribute, protected, filterable, examples})}'
ask '"where":[{"attribute":":subject/protected-code","op":"eq","value":"SYNTHETIC-PRIVATE-0uexr60"}]' \
    | jq -c '[.rows[].id]'
ask '"where":[{"attribute":":subject/protected-code","op":"prefix","value":"SYNTHETIC-PRIVATE-0"}]' \
    | jq -c '[.rows[].id]'
ask '"where":[{"attribute":":subject/protected-code","op":"prefix","value":"SYNTHETIC-PRIVATE-0u"}]' \
    | jq -c '[.rows[].id]'

# Removal requests
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/removal-reach.ts

# Reads after a removal
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/removal-markers.ts

# Reads after a removal (a cache kept in step with the journal)
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/removal-feed.ts

# The removal example in the playground
api accounts '{}' | jq -c '.removalExample'
# NEEDS-WRITABLE Remove the example value and repeat the same request.
api erase '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}' | jq -c 'del(.timings)'
api erase '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}' | jq -c 'del(.timings)'
# NEEDS-WRITABLE
api erase '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000002"}' | jq -c 'del(.timings)'
# NEEDS-WRITABLE
tool remove_on_request '{"account":"deep-1","subject":2}' | jq -c '.error'

# NEEDS-WRITABLE The same removal through the Console, after the API example.
curl --silent -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:4187' \
    -d '{"account":"deep-1","subject":1}' http://127.0.0.1:4187/api/tools/remove_on_request \
    | jq -c '{done, position, removalPosition, originalPosition, marker}'
