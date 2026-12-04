#!/usr/bin/env bash
# Capture the write walkthrough on docs/index.md.
# Run from the root of a fresh playground checkout you own.
set -euo pipefail

page_tool() { curl -sS -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:4187' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }

page_tool save_facts '{"entity":"acct/deep-1/pl:00000001","changes":{":subject/note":"Form received"}}' \
    | jq -c '{position, readback, readbackMatches}'
