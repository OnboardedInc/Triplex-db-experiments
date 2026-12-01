#!/usr/bin/env bash
# [DX-LR1R2] Q6: a failover option B gateway started as a deployment starts it, inside one container of the image under
# test: `bin/run -m triplex.gateway.ha-observer 8080` in its own JVM with HA1_FLEET_HTTP=1 and hasync1/v2/fleet.ts's
# Java options (storage datomic:mem instead of the fleet's PostgreSQL URI; -Dtriplex.codec.spec added because these
# review images keep the spec at /opt/spec). For each of LR1R_TRIALS fresh processes: wait for /health, open a lean
# scope and declare protection (no failure yet), then 16 failing requests at once from 16 curl processes (the process's
# first failures, the four kinds of review1/fleet.clj), and print each answer's status, content type and code.
# Run as the container's entrypoint: --entrypoint /bin/bash IMAGE /review2/deploy-start.sh
set -u
cd /opt/datomic
export HA1_FLEET_HTTP=1 DATOMIC_URI_TEMPLATE='datomic:mem://{db}' GATEWAY_SOURCE_SHA256=lr1r2-deploy-start
export DATOMIC_JAVA_OPTS="-Xms64m -Xmx192m -XX:ActiveProcessorCount=2 -Ddatomic.objectCacheMax=36m -Dtriplex.codec.spec=/opt/spec/codec-spec.json"
post() { curl -s -m 30 -o "$3" -w '%{http_code} %{content_type}' -X POST -H 'Content-Type: application/json' --data "$2" "http://127.0.0.1:8080$1"; }
for trial in $(seq 1 "${LR1R_TRIALS:-3}"); do
  bin/run -m triplex.gateway.ha-observer 8080 > "/tmp/gw-$trial.log" 2>&1 &
  gw=$!
  for i in $(seq 1 600); do curl -s -o /dev/null -m 2 http://127.0.0.1:8080/health && break; sleep 0.2; done
  scope=$(printf '{"scope":"[\\"triplex-scope-v1\\",\\"test\\",\\"lr1r2\\",\\"deploy-%s-%s\\",0]","layout":"lean"}' "$trial" "$RANDOM")
  post /v1/db/create "$scope" /tmp/create.json > /dev/null
  db=$(sed -E 's/.*"db":"([^"]+)".*/\1/' /tmp/create.json)
  post "/v2/db/$db/protection" '{"attributes":[":v"],"sealed":false}' /tmp/decl.json > /dev/null
  for i in $(seq 0 15); do
    case $((i % 4)) in
      0) kind=protection path="/v2/db/$db/protection" data='{"attributes":[":w"],"sealed":false}' ;;
      1) kind=read path="/v1/db/$db/read" data='{"entityIds":7}' ;;
      2) kind=fence path="/v1/db/$db/fence" data='{"operationId":"acct-id/v1/1/a/x"}' ;;
      3) kind=transact path="/v1/db/$db/transact" data='{}' ;;
    esac
    ( r=$(post "$path" "$data" "/tmp/r-$trial-$i.body"); code=$(sed -nE 's/.*"code":"([^"]+)".*/\1/p' "/tmp/r-$trial-$i.body")
      leak=$(grep -c -E 'Exception|unbound|java\.lang\.' "/tmp/r-$trial-$i.body"); echo "LR1R2_DEPLOY $trial $kind $r ${code:-none} leak=$leak" ) &
  done
  wait $(jobs -p | grep -v "^$gw$") 2> /dev/null
  sleep 0.5
  kill "$gw"; wait "$gw" 2> /dev/null
  echo "LR1R2_DEPLOY_TRIAL $trial db=${db:0:12} create=$(cut -c1-40 /tmp/create.json)"
done
