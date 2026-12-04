#!/usr/bin/env bash
# Capture the write walkthrough on docs/local-api.md.
# Run from the root of a fresh playground checkout you own.
set -euo pipefail

api() { curl -sS -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

P=$(api current "$S" | jq -er '.position')
BODY=$(jq -c --argjson p "$P" '. + {expectedPosition:$p, commandId:"gate-save", changes:{":subject/note":"Synthetic-gate-edit",":subject/status":"Review"}}' <<<"$S")
api save "$BODY" | jq -c '{receipt, duplicate, values: [.records[] | select(.attribute == ":subject/note" or .attribute == ":subject/status") | {attribute, value}]}'
api save "$BODY" | jq -c '{receipt, duplicate}'
P=$(api current "$S" | jq -er '.position')
NEXT=$(jq -c --argjson p "$P" '. + {expectedPosition:$p, commandId:"gate-retry"}' <<<"$BODY")
api duplicate "$NEXT" | jq -c '.attempts[]'
