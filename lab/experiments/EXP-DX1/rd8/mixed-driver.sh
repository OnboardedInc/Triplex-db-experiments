#!/usr/bin/env bash
# [DX-RD8] The mixed fleet's driver (r3/mixed-driver.sh with this fleet's readers), run inside the storage container
# in two phases (rd8/mixed-run.sh): fleet, rd6/fleet.clj's HTTP driver (writes through the base build's writer on 8080, every
# pinned read compared between the readers off 8081, on 8082 and unset 8083), then sweep, rd8/sweep.clj on the four fresh readers.
set -uo pipefail
source /out/env
cd /opt/datomic
phase=${1:?fleet or sweep}
case $phase in fleet) ports="8080 8081 8082 8083" ;; sweep) ports="8080 8084 8085 8086 8087" ;; *) exit 2 ;; esac
for port in $ports; do
  for ((i=0; i<480; i++)); do (exec 3<>/dev/tcp/"$ADDR"/"$port") 2>/dev/null && break; sleep .5; done
  (exec 3<>/dev/tcp/"$ADDR"/"$port") 2>/dev/null || { echo "port $port never opened" >&2; exit 2; }
done
cp="/opt/gateway/src:$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)"
load=(-i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj -i /exp/s5/fuzz.clj -i /exp/rd7/audit.clj -i /exp/rd6/attacks.clj -i /exp/rd6/fleet.clj)
status=0
if [[ $phase == fleet ]]; then
  RD6_OUT=/out RD6_WRITER=http://$ADDR:8080 RD6_READERS="off=http://$ADDR:8081,on=http://$ADDR:8082,unset=http://$ADDR:8083" \
    RD6_PHASES=per-subject RD6_SECONDS=${RD6_SECONDS:-60} TRIPLEX_TRACE_LEVEL=off \
    java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "$cp" clojure.main \
    "${load[@]}" -e '(rd6-fleet/main)' > /out/driver.log 2>&1 || status=1
  grep -E '^DX-RD6_FLEET(_START)? ' /out/driver.log | cut -c1-1500
  # [R8-1, the same weakness] rd6/fleet.clj exits 0 on zero differences, which a fleet that compared nothing also has:
  # the phase passes only with its own result line, pass true and at least one comparison
  grep '^DX-RD6_FLEET ' /out/driver.log | tail -1 | cut -d' ' -f2- > /out/fleet.json
  node -e 'const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.exit(d.pass === true && d.compared > 0 ? 0 : 1)' /out/fleet.json 2>/dev/null \
    || { echo "fleet phase: no result line, or nothing compared" >&2; status=1; }
else
  java -Xmx1g -XX:+UseSerialGC -cp "$cp" clojure.main -i /rd8/sweep.clj -e '(rd8-sweep/main)' > /out/sweep.log 2>&1 || status=1
  grep '^DX-RD8_SWEEP' /out/sweep.log | cut -c1-4000
fi
echo "DX-RD8_MIXED_DRIVER_${phase^^}_EXIT $status"
exit $status
