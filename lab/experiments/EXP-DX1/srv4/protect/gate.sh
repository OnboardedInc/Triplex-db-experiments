#!/usr/bin/env bash
# [DX-SRV4] The protection block's toy gate (Mac lab VM, one ordinary heavy token, times diagnostic): for each writer
# (the per-subject writer, then the grouped writer) a toy stack whose gateways run the trusted staging route
# (stack/up.sh DX_ERASE_STAGING=1: erase1/erase1.clj, the PostgreSQL removal authority and key store, the K counters),
# then srv4/protect/run.ts at toy sizes: the tape and the read line unprotected, the declaration (K0) of two form fields,
# the same tape and read line protected, every written field read back, and on the per-subject writer one removal during
# the tape (K4). One exit code: 0 only when both writers pass. The stacks and their volumes are removed at the end.
#   DOCKER_HOST=<the lab VM's socket> node lab/bin/heavy.mjs --label DX-SRV4-k-gate -- \
#     bash lab/experiments/EXP-DX1/srv4/protect/gate.sh "$PWD" NEW_OUT_DIR
set -uo pipefail
repo=${1:?repository} out=${2:?new output folder}
[[ ! -e $out ]] || { echo "gate.sh: give a new folder" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the socket of the lab VM}"
export DOCKER_HOST
mkdir -p "$out"
fields=":form/government-id,:form/date-of-birth"
status=0
for writer in per-person-ordered grouped; do
  tag=$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')
  prefix=tx2-dxsrv4-k-${writer%%-*}-$tag
  scope="[\"triplex-scope-v1\",\"test\",\"test\",\"srv4-k-$tag\",0]"
  token=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
  if [[ $writer == grouped ]]; then
    switches=(TX2_SUBJECT_SAVE=0 DX_GROUP_COMMIT=1 DX_GROUP_REUSE_PREPARED=1 DX_W1_EXTRA=1 DX_W1_FAST_REPLY=1 DX_W1_JOURNAL_QUERY=1)
    removal=off
  else
    switches=(TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 DX_GROUP_COMMIT=0 DX_W1_EXTRA=1
      DX_W1_PREDECESSOR=1 DX_W1_FAST_REPLY=1 DX_W1_JOURNAL_QUERY=1)
    removal=on
  fi
  mkdir -p "$out/$writer/stack"
  cleanup() { bash "$repo/lab/experiments/EXP-DX1/stack/down.sh" "$prefix" --volumes >/dev/null 2>&1; }
  trap cleanup EXIT
  if ! env "${switches[@]}" DX_ERASE_STAGING=1 DX_ERASE2_SCOPE="$scope" DX_ERASE2_FIELD="$fields" DX_ERASE_TOKEN="$token" \
      DX_STACK_EVIDENCE="$out/$writer/stack" DX_STACK_WAIT_FOR_TRANSACTOR=1 DX_TX_MEMORY=2g DX_TX_HEAP=1g \
      DX_GW_WRITE_MEMORY=1g DX_GW_READ_MEMORY=1g TRIPLEX_TRACE_LEVEL=off \
      bash "$repo/lab/experiments/EXP-DX1/stack/up.sh" "$prefix" --port-write 18871 --port-read 18875 > "$out/$writer/stack-up.log" 2>&1; then
    echo "[k-gate] $writer: the stack did not start (see $out/$writer/stack-up.log)"; tail -5 "$out/$writer/stack-up.log"; status=1; cleanup; continue
  fi
  (cd "$repo" && node --no-warnings --experimental-transform-types lab/experiments/EXP-DX1/srv4/protect/run.ts \
    --write http://127.0.0.1:18871 --read http://127.0.0.1:18875 --scope "$scope" --token "$token" --fields "$fields" \
    --writer "$writer" --out "$out/$writer/run" --rates 50,235 --seconds 8 --seats 16 --read-seconds 3 --toy-people 6 \
    --removal "$removal") > "$out/$writer/run.log" 2>&1
  code=$?
  for role in gw-w gw-r tx; do docker logs "$prefix-$role" > "$out/$writer/stack/$role.log" 2>&1; done
  cleanup; trap - EXIT
  if ((code == 0)); then echo "[k-gate] $writer: PASS $(grep '"kind":"PASS"' "$out/$writer/run.log" | head -1)"
  else echo "[k-gate] $writer: FAIL (exit $code)"; grep -v '^\s' "$out/$writer/run.log" | tail -8; status=1; fi
done
echo "[k-gate] $([[ $status == 0 ]] && echo 'both writers passed' || echo FAILED)"
exit "$status"
