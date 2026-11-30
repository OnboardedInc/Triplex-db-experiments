#!/usr/bin/env bash
# [DX-RD6, third review] Inside one container from the image built from the head under review: start the gateway
# (clojure.main -m triplex.gateway.main, in-memory storage) once per value of the two pinned-read settings, and record
# whether it refuses to start (its exit code and first error line) or serves (its /v2/admin/scan-stats pinnedShortcut
# map). Run by r3/flip-run.sh.
set -uo pipefail
cd /opt/datomic
cp=$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)
export DATOMIC_URI_TEMPLATE="datomic:mem://{db}" TRIPLEX_TRACE_LEVEL=off TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure
mkdir -p /tmp/erasure
get() {  # $1 path
  exec 3<>/dev/tcp/127.0.0.1/8090 || return 1
  printf 'GET %s HTTP/1.0\r\nHost: localhost\r\n\r\n' "$1" >&3
  tr -d '\r' <&3 | sed -n '/^$/,$p' | tail -n +2
  exec 3<&-
}
case_run() {  # $1 label, then assignments (a bare NAME= gives the empty string; leave a name out to leave it unset)
  local label=$1; shift
  env -u TX2_PINNED_SHORTCUT -u TX2_PINNED_CUT_LOOKUP "$@" java -Xmx512m -XX:+UseSerialGC \
    -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "$cp" clojure.main -m triplex.gateway.main 8090 > "/out/$label.log" 2>&1 &
  local pid=$! i up=0
  for ((i=0; i<240; i++)); do
    kill -0 "$pid" 2>/dev/null || break
    if (exec 3<>/dev/tcp/127.0.0.1/8090) 2>/dev/null; then up=1; break; fi
    sleep .5
  done
  if [[ $up == 1 ]]; then
    get /v2/admin/scan-stats > "/out/$label.scan-stats.json"
    local stats; stats=$(grep -oE '"pinnedShortcut":\{[^{}]*(\{[^{}]*\}[^{}]*)*\}' "/out/$label.scan-stats.json" || echo '"pinnedShortcut":"unreadable"')
    echo "DX-RD6R3_START {\"case\":\"$label\",\"started\":true,$stats}"
    kill "$pid"; wait "$pid" 2>/dev/null
  else
    wait "$pid"; local code=$?
    local why; why=$(grep -m1 -oE 'IllegalArgumentException[^"]*' "/out/$label.log" | head -c 200 | tr '"' "'")
    echo "DX-RD6R3_START {\"case\":\"$label\",\"started\":false,\"exit\":$code,\"error\":\"$why\"}"
  fi
}
case_run both-unset
case_run shortcut-1 TX2_PINNED_SHORTCUT=1
case_run both-1 TX2_PINNED_SHORTCUT=1 TX2_PINNED_CUT_LOOKUP=1
case_run both-0 TX2_PINNED_SHORTCUT=0 TX2_PINNED_CUT_LOOKUP=0
case_run cut-0-only TX2_PINNED_CUT_LOOKUP=0
case_run shortcut-0-only TX2_PINNED_SHORTCUT=0
case_run shortcut-false TX2_PINNED_SHORTCUT=false
case_run shortcut-empty TX2_PINNED_SHORTCUT=
case_run shortcut-on TX2_PINNED_SHORTCUT=on
case_run shortcut-true TX2_PINNED_SHORTCUT=true
case_run shortcut-01 TX2_PINNED_SHORTCUT=01
case_run shortcut-space1 "TX2_PINNED_SHORTCUT= 1"
case_run cut-false TX2_PINNED_CUT_LOOKUP=false
case_run cut-empty TX2_PINNED_CUT_LOOKUP=
case_run cut-off TX2_PINNED_CUT_LOOKUP=off
