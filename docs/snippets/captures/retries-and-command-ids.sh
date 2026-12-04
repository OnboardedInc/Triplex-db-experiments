#!/usr/bin/env bash
# Commands behind every output block on docs/retries-and-command-ids.md, in page order.
# Run from the repository root. The SDK run uses in-memory stores only. The playground requests marked
# NEEDS-WRITABLE save to the playground: run them only against a dedicated, freshly started playground whose
# subject 1 is at position 89, in the order given. Every other playground request here is read-only or is
# refused before anything is written.
set -euo pipefail

api() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Sections "A retry without a command ID" through "How long a command ID is kept": every text block comes from
# this one run, region by region, in the order the regions appear in the file (no-id, no-id-journal,
# new-id-per-attempt, with-id, save-once-run, never-sent, lookup, different-body, fingerprint-run,
# fingerprint-rebuilt, double-click, stale-retry, stale-new, long-after, other-subject, new-store).
# The txId values change on every run; paste all of them from the same run.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/retries-and-command-ids.ts

# Command IDs in the playground API: the command IDs on subject 1's saves (read-only; run before any NEEDS-WRITABLE step)
api history "$S" | jq -r '.records[] | "\(.position)  \(.actor)  \(.commandId)"'

# Command IDs in the playground API: what the OpenAPI document says about save and duplicate
curl --silent http://127.0.0.1:4186/openapi.json | jq -r '.paths["/api/save", "/api/duplicate"].post.description'

# NEEDS-WRITABLE Command IDs in the playground API: one request, two attempts (commits at position 90)
api duplicate '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-retry-1","changes":{":subject/note":"Form received",":subject/status":"Review"}}' \
  | jq -c '.attempts[]'

# NEEDS-WRITABLE Command IDs in the playground API: the journal entry, its stored command ID and its hash
api history "$S" | jq -c '.records[0] | {position, actor, commandId, correlationId}'

# NEEDS-WRITABLE Command IDs in the playground API: the exact request again, through save (duplicate: true, writes nothing)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-retry-1","changes":{":subject/note":"Form received",":subject/status":"Review"}}' \
  | jq -c '{duplicate, position, receipt}'

# NEEDS-WRITABLE Command IDs in the playground API: the same request with the fields of changes in the other order (duplicate: true, writes nothing)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-retry-1","changes":{":subject/status":"Review",":subject/note":"Form received"}}' \
  | jq -c '{duplicate, position}'

# NEEDS-WRITABLE Command IDs in the playground API: same command ID, different note (CommandReused, writes nothing)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"docs-retry-1","changes":{":subject/note":"Form rejected",":subject/status":"Review"}}' \
  | jq -c '.error'

# NEEDS-WRITABLE Command IDs in the playground API: same command ID and changes, a fresh expectedPosition (CommandReused, writes nothing)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":90,"commandId":"docs-retry-1","changes":{":subject/note":"Form received",":subject/status":"Review"}}' \
  | jq -c '.error'

# NEEDS-WRITABLE Command IDs in the playground API: a command ID with a space (InvalidInput, refused before anything is written)
api save '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","expectedPosition":89,"commandId":"form 7f3a","changes":{":subject/note":"Form received"}}' \
  | jq -c '.error'
