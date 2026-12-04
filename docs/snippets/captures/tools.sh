#!/usr/bin/env bash
# Capture the write walkthrough on docs/tools.md.
# Run from the root of a fresh playground checkout you own.
set -euo pipefail

api() { curl -sS -H 'Content-Type: application/json' -d "$2" "http://127.0.0.1:4186/api/$1"; }
S='{"accountId":"deep-1","subjectId":"acct/deep-1/pl:00000001"}'

T=$(api feed '{}' | jq -er '.nextT')
P=$(api current "$S" | jq -er '.position')
save_body() {
  jq -c --argjson p "$1" --arg id "$2" '. + {expectedPosition: $p, commandId: $id, changes: {":subject/note":"Synthetic-gate-edit",":subject/status":"Review"}}' <<<"$S"
}
api save "$(save_body "$P" gate-save)" | jq -c '{position, duplicate, receipt}'
P=$(api current "$S" | jq -er '.position')
api duplicate "$(save_body "$P" gate-retry)" | jq -c '.attempts[]'
F=$(jq -nc --arg t "$T" '{fromT: $t}')
api feed "$F" | jq -c '{nextT, commandIds: [.records[].transaction.commandIds[]?]}'
api feed "$F" | jq -c '{nextT, commandIds: [.records[].transaction.commandIds[]?]}'
OUT=$(api publish "$(jq -c '. + {label: "Circuit gate", reviewStatus: "Review"}' <<<"$S")")
jq -c '{policyRunId, activationPosition, lastAnswerWritePosition, records, progress}' <<<"$OUT"
R=$(jq -er '.policyRunId' <<<"$OUT")
for i in 1 2 3 4 5; do
  POLL=$(api release "$(jq -c --arg r "$R" '. + {policyRunId: $r}' <<<"$S")")
  if jq -e '.progress.state != "writing"' <<<"$POLL" > /dev/null; then break; fi
  sleep 1
done
jq -c '{activationPosition, lastAnswerWritePosition, progress: (.progress | {state, written, total})}' <<<"$POLL"
api erase "$S" | jq -c '{originalPosition, position, value: .records[0].value}'
