#!/usr/bin/env bash
# Commands behind every output block on docs/troubleshooting.md, in page order.
# Run from the repository root against a freshly started playground (position 89) that runs
# from ANOTHER checkout: several blocks show what this checkout sees when it has no run of its own
# (console-mcp, claude mcp get, the port check). Every playground request here is a read or a
# request the server refuses before it runs. Nothing here starts, stops or changes a playground.
# `tool save_facts '{}'` is refused with OriginRequired before the Console server reads the body
# (examples/demo-mcp/src/page.ts). Port 4999 must have nothing listening on it.
#
# Two run states are needed. Run the block marked LOADING separately, while your own playground
# is loading (health 503) and port 4187 is not yet bound. Against an already ready run those
# commands give ready:true, HTTP 200, a successful accounts reply and a Console catalogue instead.
# Everything else runs against a ready playground. The readiness loop has no time limit: if the
# launcher exits, stop the loop and read its error.
# The page also shows commands without output (reading owner.json, matching the launcher, the
# docker "${D:?}" listings, docker context, docker info): they need a run in this checkout or a
# reader's own daemon, so they are not captured.

api()  { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
tool() { curl --silent -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4187/api/tools/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

# Two checks before you start: Docker answers (machine-specific output)
docker version --format '{{.Server.Version}}'

# Two checks before you start: default ports (all four in use while a playground runs elsewhere)
for p in 4186 4187 8486 8487; do if lsof -tiTCP:$p -sTCP:LISTEN >/dev/null; then echo "$p in use"; else echo "$p free"; fi; done

# Checking that a stopped run is gone: the folder check, run in a checkout with no run folder
test ! -e .runtime/playground && test ! -L .runtime/playground && echo "no run folder"

# A port in use: each process holding 4186 (PID is machine-specific)
for pid in $(lsof -tiTCP:4186 -sTCP:LISTEN); do ps -o pid=,comm= -p "$pid"; done

# Other options the launcher refuses: a misspelled option (refused by parseArgs before any launcher code runs)
pnpm -s playground start --prot 4186 2>&1 | grep -m1 'Error'

# Other options the launcher refuses: an unknown command
pnpm -s playground restart 2>&1 | grep -m1 -A1 '^Error'

# Datomic download errors: the download address answers (outside request, headers only)
curl --silent --head https://datomic-pro-downloads.s3.amazonaws.com/1.0.7745/datomic-pro-1.0.7745.zip | head -1

# The hosted snapshot is absent: which data set loaded
api accounts '{}' | jq -c '{accounts: (.records | length), subjects: ([.records[].subjects] | add)}'

# LOADING. Starting while the playground loads: run these WHILE your playground is loading (health 503)
curl --silent http://127.0.0.1:4186/health; echo
curl --silent -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4186/health
api accounts '{}' | jq -c '.error'
curl --silent -d '{}' http://127.0.0.1:4186/api/accounts | jq -c '.error'
curl --silent --show-error http://127.0.0.1:4187/api/catalogue

# Starting while the playground loads: once loaded, readiness loop, then health
until curl --silent --fail http://127.0.0.1:4186/health >/dev/null; do sleep 2; done; echo ready
curl --silent http://127.0.0.1:4186/health; echo

# Connection refused: nothing listens on 4999
curl --silent --show-error http://127.0.0.1:4999/health
curl --silent http://127.0.0.1:4999/health; echo "exit $?"

# Requests to localhost or another address
curl --silent http://localhost:4186/health; echo
curl --silent -o /dev/null -w '%{http_code}\n' http://localhost:4186/health
curl --silent --fail http://localhost:4186/health >/dev/null; echo "exit $?"
curl --silent http://localhost:4186/ | jq -c '.error'
curl --silent -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' http://localhost:4186/mcp | jq -c '.error'
curl --silent -H 'Host: 127.0.0.1:9000' http://127.0.0.1:4186/health | jq -c '.error'
curl --silent http://localhost:4187/api/catalogue | jq -c '{tools: (.tools | length)}'
curl --silent -H 'Host: 127.0.0.1:9000' http://127.0.0.1:4187/api/catalogue; echo

# Changing Console tools from curl
tool save_facts '{}' | jq -c '.error'
curl --silent -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:4187/api/tools/save_facts
curl --silent -H 'Origin: http://example.com' http://127.0.0.1:4187/api/catalogue; echo

# A read past the latest position
api earlier '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":500}' | jq -c '.error'
curl --silent -o /dev/null -w '%{http_code} %{time_total}\n' -H 'Content-Type: application/json' -d '{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001","position":500}' http://127.0.0.1:4186/api/earlier
api earlier "$S" | jq -c '{currentPosition}'

# PublishBusy from Apply policy to account: the startup run's progress (read-only)
R=$(api accounts '{}' | jq -r '.firstRelease.policyRunId')
api release "{\"accountId\":\"deep-1\",\"subjectId\":\"acct/deep-1/pl:00000001\",\"policyRunId\":\"$R\"}" | jq -c '.progress | {state, written, total}'

# Console tools missing from Claude Code: run from a checkout where the command was never run
claude mcp get triplex-playground-console 2>&1 | cut -d. -f1

# Console tools missing from Claude Code: console-mcp in a checkout with no run
node examples/playground/cli.ts console-mcp </dev/null 2>&1 | grep '^Error'

# Parse error from the API MCP server: nothing listens on 4999
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"accounts","arguments":{}}}' \
  | node examples/playground/cli.ts mcp --port 4999 \
  | jq -c 'if .id == 1 then {id, tools: (.result.tools | length)} else . end'

# Parse error from the API MCP server: the same call against the running playground on 4186
printf '%s\n' '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"accounts","arguments":{}}}' | node examples/playground/cli.ts mcp | jq -c '{id, isError: .result.isError}'
