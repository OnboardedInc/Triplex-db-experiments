#!/usr/bin/env bash
# [DX-RD6, third review] The mixed fleet's driver, run inside the storage container (docker exec) once every gateway
# container has joined: rd6/fleet.clj's HTTP driver (writes through the base build's writer on 8080, every pinned read
# compared between the readers on 8081, 8082 and 8083), then r3/sweep.clj on the fresh readers 8084 and 8085.
set -uo pipefail
source /out/env
cd /opt/datomic
for port in 8080 8081 8082 8083 8084 8085; do
  for ((i=0; i<480; i++)); do (exec 3<>/dev/tcp/"$ADDR"/"$port") 2>/dev/null && break; sleep .5; done
  (exec 3<>/dev/tcp/"$ADDR"/"$port") 2>/dev/null || { echo "port $port never opened" >&2; exit 2; }
done
cp="/opt/gateway/src:$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)"
load=(-i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj -i /exp/s5/fuzz.clj -i /exp/rd7/audit.clj -i /exp/rd6/attacks.clj -i /exp/rd6/fleet.clj)
status=0
RD6_OUT=/out RD6_WRITER=http://$ADDR:8080 RD6_READERS="off=http://$ADDR:8081,on=http://$ADDR:8082,zero=http://$ADDR:8083" \
  RD6_PHASES=per-subject RD6_SECONDS=${RD6_SECONDS:-60} TRIPLEX_TRACE_LEVEL=off \
  java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "$cp" clojure.main \
  "${load[@]}" -e '(rd6-fleet/main)' > /out/driver.log 2>&1 || status=1
grep -E '^DX-RD6_FLEET(_START)? ' /out/driver.log | cut -c1-1500
java -Xmx512m -XX:+UseSerialGC -cp "$cp" clojure.main -i /r3/sweep.clj -e '(rd6-r3-sweep/main)' > /out/sweep.log 2>&1 || status=1
grep '^DX-RD6R3_SWEEP' /out/sweep.log | cut -c1-3000
echo "DX-RD6R3_MIXED_DRIVER_EXIT $status"
exit $status
