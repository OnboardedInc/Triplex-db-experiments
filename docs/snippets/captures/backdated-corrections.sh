#!/usr/bin/env bash
# Commands behind every output block on docs/backdated-corrections.md, in page order.
# Run from the repository root. Everything up to "Backdated corrections in the Console" uses the in-memory store.
# The Console section reads the playground, and its two NEEDS-WRITABLE blocks need a playground that may be changed.
set -euo pipefail

api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Sections "The rate on file from January" through "Pay runs to correct", "What is stored after the correction",
# and "A record time that names a day". One run prints those blocks in page order:
#   hire (2 lines), payroll (5), amendment (2), now (1), april-now (1), april-then (1),
#   march-then (2), before-march (2), back-pay (5), rows (3), midnight (3).
# The "A second amendment on May 5" block comes between back-pay and rows on the page; it comes from the revised run below.
# The put-back blocks come between rows and midnight on the page; they come from the put-back run below.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/backdated-corrections.ts

# Section "A second amendment on May 5": the comparison after the revised amendment (5 lines).
# tail drops the 7 lines the shared start (hire and payroll) prints first.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/backdated-corrections.ts revised | tail -n 5

# Section "Withdrawing the old rate without putting it back": three blocks (2 lines, 1 line, then 2 lines).
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/backdated-corrections.ts put-back | tail -n 5

# Section "The same amendment processed twice": three blocks (2 lines, 1 line, then 3 lines).
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/backdated-corrections.ts twice | tail -n 6

# Section "A Date instead of milliseconds": the runtime error.
pnpm -s exec tsx --tsconfig docs/snippets/tsconfig.json docs/snippets/guide/backdated-corrections.ts date | tail -n 1

# Section "Backdated corrections in the Console": the state before the correction (read-only).
api current "$S" | jq -c '{position}'
tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-05T00:00:00Z","attribute":":subject/status"}' \
  | jq -c '{current: [.current[].value], trueThenAsKnownNow: [.trueThenAsKnownNow[].value], believedThen: [.believedThen[].value]}'

# NEEDS-WRITABLE: section "Backdated corrections in the Console", the correction itself.
# This changes the playground. The page tells the reader to use the Console's Change a fact sheet or an MCP agent;
# this curl replays the same tool call with the Origin header the Console's own page sends. Expect position 90.
toolw() { curl --silent -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:4187' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
toolw correct_past_value '{"entity":"acct/deep-1/pl:00000001","attribute":":subject/status","value":"Active","validFrom":"2020-02-03T00:00:00Z"}' \
  | jq -c '{correctedFrom, correctedUntil, position, beliefs, consoleUrl}'

# NEEDS-WRITABLE: section "Backdated corrections in the Console", February 5 again after the correction,
# with the "on file" view at position 89. Run after the correction above.
tool read_subject_at '{"root":"acct/deep-1/pl:00000001","at":"2020-02-05T00:00:00Z","attribute":":subject/status","position":89}' \
  | jq -c '{current: [.current[].value], trueThenAsKnownNow: [.trueThenAsKnownNow[].value], believedThen: [.believedThen[].value]}'
