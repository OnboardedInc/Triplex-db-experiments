#!/usr/bin/env bash
# Capture the write walkthrough on docs/agents.md.
# Run from the root of a fresh playground checkout you own.
set -euo pipefail

S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'
mcp_tool() {
  jq -nc --arg name "$1" --argjson args "$2" '
    {jsonrpc: "2.0", id: 1, method: "initialize",
     params: {protocolVersion: "2025-06-18", capabilities: {}, clientInfo: {name: "shell", version: "1"}}},
    {jsonrpc: "2.0", method: "notifications/initialized"},
    {jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: $name, arguments: $args}}' \
  | node examples/playground/cli.ts console-mcp \
  | jq -c 'select(.id == 2) | .result | (.content[0].text | fromjson? // .) as $reply
           | if .isError then {isError, reply: $reply} else $reply end'
}

play_tool() {
  jq -nc --arg name "$1" --argjson args "$2" '{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:$name,arguments:$args}}' \
    | curl -sS -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:4186/mcp \
    | jq -c '.result.structuredContent'
}
P=$(play_tool current "$S" | jq -er '.position')
BODY=$(jq -c --argjson p "$P" '. + {expectedPosition:$p, commandId:"mcp-docs-note", changes:{":subject/note":"MCP docs note"}}' <<<"$S")
play_tool save "$BODY" | jq -c '{ok, receipt, duplicate, notes: [.records[] | select(.attribute == ":subject/note") | .value]}'
play_tool save "$BODY" | jq -c '{ok, receipt, duplicate}'
mcp_tool save_facts '{"entity":"acct/deep-1/pl:00000001","changes":{":subject/note":"Console MCP docs note"}}' \
    | jq -c '{receipt, readback, readbackMatches, position}'
