#!/usr/bin/env bash
# [DX-S5 sixth review] A fresh stack for one live SDK test file, inside the reviewer's image (s5/image3.sh; nothing
# mounted but /out): PostgreSQL with fsync, synchronous commit and full-page writes on, a real transactor, and one
# gateway of the build LIVE_GW names (default merged6) on 18081 with no TX2_ variable (every option off), published to
# the Mac by s5/live6.sh. Runs until /out/stop exists or the container is stopped.
set -uo pipefail
cd /opt/datomic
work=/out/work; mkdir -p "$work"; chmod 777 "$work"
data=$(mktemp -d); chmod 755 "$data"
install -d -o 65534 -g 65534 "$data/data" "$data/socket"
pg=/opt/thin-pg/usr/local/bin
pg_run() { setpriv --reuid=65534 --regid=65534 --clear-groups "$pg/$@"; }
addr=127.0.0.1
children=()
finish() { local s=$?; trap - EXIT; touch "$work/stop"; [[ -f $work/tx.pid ]] && { kill -CONT "$(cat "$work/tx.pid")" 2>/dev/null; kill "$(cat "$work/tx.pid")" 2>/dev/null; }
  for f in "$work"/gw-*.pid; do [[ -f $f ]] && kill "$(cat "$f")" 2>/dev/null; done
  for p in "${children[@]}"; do kill "$p" 2>/dev/null || true; done; sleep 2; exit "$s"; }
trap finish EXIT
wait_tcp() { local port=$1 i; for ((i=0; i<480; i++)); do if (exec 3<>/dev/tcp/$addr/$port) 2>/dev/null; then return; fi; sleep .5; done; return 1; }
sql() { pg_run psql -XAtq -v ON_ERROR_STOP=1 -h "$data/socket" -U postgres "$@"; }
pg_run initdb -D "$data/data" -U postgres --locale=C -E UTF8 --auth-local=trust --auth-host=scram-sha-256 >/dev/null
pg_run postgres -D "$data/data" -h $addr -k "$data/socket" -c shared_buffers=24MB &
children+=($!); wait_tcp 5432
secret=$(node -p "require('node:crypto').randomBytes(20).toString('hex')")
sql -d postgres -c "CREATE ROLE datomic LOGIN PASSWORD '$secret'"
sql -d postgres -c "CREATE DATABASE datomic TEMPLATE template0"
sql -d datomic -f bin/sql/postgres-table.sql
for s in fsync synchronous_commit full_page_writes; do printf 'DX-S5R3_SQL %s %s\n' "$s" "$(sql -d datomic -c "SHOW $s")"; done
umask 077
cat >"$data/transactor.properties" <<PROPS
protocol=sql
host=$addr
alt-host=$addr
port=4334
sql-driver-class=org.postgresql.Driver
sql-url=jdbc:postgresql://$addr:5432/datomic
sql-user=datomic
sql-password=$secret
memory-index-threshold=32m
memory-index-max=80m
object-cache-max=32m
log-dir=$data
pid-file=$data/tx.pid
PROPS
umask 022
export DATOMIC_URI_TEMPLATE="datomic:sql://{db}?jdbc:postgresql://$addr:5432/datomic?user=datomic&password=$secret"
mkdir -p /tmp/erasure; export TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure
cp=$(bin/classpath)
gw=${LIVE_GW:-merged6}
src=/opt/builds/$gw/packages/datomic/gateway/src spec=/opt/builds/$gw/packages/datomic/src/codec-spec.json
transactor_loop() { while [[ ! -f $work/stop ]]; do
    java -server -Xms96m -Xmx368m -XX:ActiveProcessorCount=1 -XX:+UseSerialGC -XX:MaxDirectMemorySize=64m -XX:+ExitOnOutOfMemoryError \
      -Ddatomic.objectCacheMax=32m -Dtriplex.codec.spec=$spec -cp "$src:$cp" clojure.main -m datomic.launcher "$data/transactor.properties" >> "$work/transactor.log" 2>&1 &
    echo $! > "$work/tx.pid"; echo "DX-S5R6_TX started $(date -u +%T)" >> "$work/events"; wait $!; sleep 1; done; }
transactor_loop & children+=($!)
wait_tcp 4334
echo "DX-S5R3_TX started $(date -u +%T)"
DATOMIC_EXT_CLASSPATH=$src java -Xmx400m -XX:+UseSerialGC -Dtriplex.codec.spec=$spec -cp "$src:$cp" clojure.main -m triplex.gateway.main 18081 >> "$work/gw-18081.log" 2>&1 &
children+=($!)
for ((i=0; i<480; i++)); do node -e "fetch('http://127.0.0.1:18081/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && break; sleep .5; done
echo "DX-S5R6_LIVE gateway $gw ($(cat /opt/builds/$gw/commit)) healthy $(date -u +%T)"
while [[ ! -f /out/stop ]]; do sleep 1; done
echo "DX-S5R6_LIVE stop $(date -u +%T)"
