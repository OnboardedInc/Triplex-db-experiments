#!/bin/bash
# [DX-S7R] A private stack inside an engine image of the Datomic lane (engine.mjs build, started by image ID with
# --entrypoint /bin/bash and this file mounted read-only at /s7r): the image's own dev transactor (its
# /config/transactor.properties, data in the container) and one gateway per port in GW_PORTS (default 8080), each
# with the image's gateway sources (/opt/gateway/src). TRANSACTOR_JAVA_OPTS and GATEWAY_JAVA_OPTS come from the caller
# (the raised class-memory caps); every TX2_ variable the caller passes reaches each gateway. Logs go to /out. Runs
# until /out/stop exists. TX_PAUSE: `kill -STOP`/`-CONT` of the transactor are done by the caller through docker exec
# with the pid in /out/tx.pid.
set -u
cd /opt/datomic
export DATOMIC_EXT_CLASSPATH=/opt/gateway/src
mkdir -p /data/log
bin/transactor $TRANSACTOR_JAVA_OPTS /config/transactor.properties > /out/transactor.log 2>&1 &
echo $! > /out/tx.pid
for ((i=0; i<240; i++)); do (exec 3<>/dev/tcp/127.0.0.1/4334) 2>/dev/null && break; sleep 0.5; done
echo "DX-S7R_STACK transactor up $(date -u +%T)" >> /out/events
for port in ${GW_PORTS:-8080}; do
  DATOMIC_JAVA_OPTS="$GATEWAY_JAVA_OPTS" bin/run -m triplex.gateway.main "$port" > "/out/gw-$port.log" 2>&1 &
  echo $! > "/out/gw-$port.pid"
done
while [[ ! -f /out/stop ]]; do sleep 1; done
echo "DX-S7R_STACK stop $(date -u +%T)" >> /out/events
