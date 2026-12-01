#!/usr/bin/env bash
# [DX-RD6 review of DX-RD8] Inside one container from the image built from the head under review: the start-up table
# (the third review's r3/flip-start.sh cases plus TX2_PINNED_CUT_LOOKUP=1 alone), then, for every case that starts, a
# second JVM that loads triplex.gateway.main and prints what it holds (r1/state.clj, mode main), and a peer JVM that loads
# only the read code (mode peer) for unset, 0, 1, and two values the gateway refuses. Run by r1/flip-run.sh.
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
jvm() {  # label mode, then assignments
  local label=$1 mode=$2; shift 2
  env -u TX2_PINNED_SHORTCUT -u TX2_PINNED_CUT_LOOKUP "$@" java -Xmx512m -XX:+UseSerialGC \
    -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "$cp" clojure.main -i /r1/state.clj \
    -e "(rd8-r1-state/main \"$mode\" \"$label\")" > "/out/$label.$mode.state.log" 2>&1
  grep -h '^DX-RD8R1_STATE' "/out/$label.$mode.state.log" || echo "DX-RD8R1_STATE {\"case\":\"$label\",\"mode\":\"$mode\",\"noLine\":true}"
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
    get /v1/db/r1/write-options > "/out/$label.write-options.json"
    local stats; stats=$(grep -oE '"pinnedShortcut":\{[^{}]*(\{[^{}]*\}[^{}]*)*\}' "/out/$label.scan-stats.json" || echo '"pinnedShortcut":"unreadable"')
    echo "DX-RD8R1_START {\"case\":\"$label\",\"started\":true,$stats}"
    kill "$pid"; wait "$pid" 2>/dev/null
    jvm "$label" main "$@"
  else
    wait "$pid"; local code=$?
    local why; why=$(grep -m1 -oE 'IllegalArgumentException[^"]*' "/out/$label.log" | head -c 200 | tr '"' "'")
    echo "DX-RD8R1_START {\"case\":\"$label\",\"started\":false,\"exit\":$code,\"error\":\"$why\"}"
  fi
}
case_run both-unset
case_run shortcut-1 TX2_PINNED_SHORTCUT=1
case_run cut-1-only TX2_PINNED_CUT_LOOKUP=1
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
jvm peer-unset peer
jvm peer-0 peer TX2_PINNED_SHORTCUT=0 TX2_PINNED_CUT_LOOKUP=0
jvm peer-1 peer TX2_PINNED_SHORTCUT=1 TX2_PINNED_CUT_LOOKUP=1
jvm peer-false peer TX2_PINNED_SHORTCUT=false TX2_PINNED_CUT_LOOKUP=false
jvm peer-empty peer TX2_PINNED_SHORTCUT= TX2_PINNED_CUT_LOOKUP=
