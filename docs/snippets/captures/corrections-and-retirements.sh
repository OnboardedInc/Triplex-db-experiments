#!/usr/bin/env bash
# Commands behind every output block on docs/corrections-and-retirements.md, in page order.
# Run from the repository root with the playground started. Nothing here writes to the playground.
set -euo pipefail

api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'
run() { pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json "$@"; }

# Main session: sections "The starting history" through "What you had on record before the correction",
# plus "Retiring a fact" and "Every stored row of the subject". One run prints every block of the main example
# in this order: start (3 lines), naive (2), undo (2), find (1), correct (1), after (3), seam (2), before (4),
# retire (4), history (7).
run docs/snippets/guide/correcting.ts

# Section "A correction that crosses into the next fact": the correction that replaces only the covering fact.
run docs/snippets/guide/corrections-and-retirements-cases.ts crossing-short

# Section "A correction that crosses into the next fact": the overlapping facts (2 lines), then the correction (5 lines).
run docs/snippets/guide/corrections-and-retirements-cases.ts crossing

# Section "Preconditions on a correction": the colleague's save with no precondition.
run docs/snippets/guide/corrections-and-retirements-cases.ts unguarded

# Section "Preconditions on a correction": the same save with a TripleLive precondition.
# The fact ID in the message differs on every run.
run docs/snippets/guide/corrections-and-retirements-cases.ts guarded

# Section "Sending the same correction twice".
run docs/snippets/guide/corrections-and-retirements-cases.ts twice

# Section "TripleLive or EntityState": a note added in between.
run docs/snippets/guide/corrections-and-retirements-cases.ts whole-subject

# Section "TripleLive or EntityState": a TripleLive precondition with no withdrawal (2 lines), then the EntityState fix (1 line).
run docs/snippets/guide/corrections-and-retirements-cases.ts unmatched

# Section "A status that starts again".
run docs/snippets/guide/corrections-and-retirements-cases.ts restart

# Section "Withdrawing a fact instead of retiring it": three blocks from one run,
# withdraw-only (2 lines), withdraw-recover (1 line), withdraw-repair (3 lines).
run docs/snippets/guide/corrections-and-retirements-cases.ts withdraw-only

# Section "Corrections and retirements in the Console": the playground's current position and valid time.
api current "$S" | jq -c '{position, validAt}'

# Section "Corrections and retirements in the Console": a change tool called with curl.
# The Console refuses it before reading the body, so nothing is written.
tool correct_past_value '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status","value":"Active","validFrom":"2020-02-03T00:00:00Z"}' \
  | jq -c '.error'

# Section "Corrections and retirements in the Console": the playground's status rows (a read-only tool).
tool field_history '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status"}' \
  | jq -c '.rows[] | {value, validFrom, validTo, recordedPosition, retiredPosition}'

# Run these changes on a fresh playground you own, after the preceding reads.
page_tool() { curl -sS -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:4187' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
page_tool correct_past_value '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status","value":"Active","validFrom":"2020-02-03T00:00:00Z"}' | jq -c '{correctedFrom, correctedUntil, position, beliefs}'
page_tool retire_fact '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status"}' | jq -c '{retiredFrom, currentAfter, retiredFromCurrent, position}'
