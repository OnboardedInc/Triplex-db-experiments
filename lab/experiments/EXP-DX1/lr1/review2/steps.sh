#!/usr/bin/env bash
# [DX-LR1R2] The second review's steps, one ordinary heavy token each:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-LR1R2-<step> -- \
#     bash lab/experiments/EXP-DX1/lr1/review2/steps.sh STEP OUT_DIR IMAGE_ID [BASE_IMAGE_ID]
# STEP cases:  review1 inventory, hook2, reply-throws; review2 observer-throws, shared-serve, deploy-start; review1
#              fleet.clj (the unloading loop); lr1/lr2c fleet-restart.clj (LR2C_DIR); review1 served.clj, two trials.
#      pg:     a PostgreSQL authority (postgres by ID, a network of its own, tmpfs, fsync off, throwaway password and
#              wrapping key), then lr2c fleet-restart.clj and one served.clj trial on it.
#      suites: the gateway's Clojure suites as b2-keys/gate.sh runs them, on IMAGE_ID and on BASE_IMAGE_ID.
set -uo pipefail
step=${1:?step}; out=${2:?out}; image=${3:?image}; base=${4:-}
here=$(cd "$(dirname "$0")" && pwd)
run() { bash "$here/run.sh" "$out" "$1" "${@:2}"; }
case $step in
  cases)
    run "$image" inventory '(load-file "/review/inventory.clj")'
    run "$image" hook2 '(load-file "/review/hook2.clj")' -e LR1R_ROUNDS=100
    run "$image" reply-throws '(load-file "/review/reply-throws.clj")'
    run "$image" observer-throws '(load-file "/review2/observer-throws.clj")' -e HA1_FLEET_HTTP=1
    run "$image" shared-serve '(load-file "/review2/shared-serve.clj")' \
      -e 'HA1_SHARED_SCOPE=["triplex-scope-v1","test","lr1r2","shared",0]' -e HA1_ADMIN_TOKEN=lr1r2-test-token
    docker run --rm --pull never --name "tx2-dxlr1r-$$-deploy-start" --label tx2.lab-holder=DX-LR1R --memory 3g --cpus 2 \
      -v "$here:/review2:ro" --entrypoint /bin/bash "$image" /review2/deploy-start.sh > "$out/deploy-start.log" 2>&1
    echo "deploy-start exit=$? image=$image" >> "$out/ran.txt"
    run "$image" fleet-unload '(load-file "/review/fleet.clj")' -e HA1_FLEET_HTTP=1
    run "$image" fleet-restart '(load-file "/lr2c/fleet-restart.clj")' -e HA1_FLEET_HTTP=1
    for i in 1 2; do run "$image" "served-$i" '(load-file "/review/served.clj")'; done ;;
  shared)
    run "$image" shared-serve '(load-file "/review2/shared-serve.clj")' \
      -e 'HA1_SHARED_SCOPE=["triplex-scope-v1","test","lr1r2","shared",0]' -e HA1_ADMIN_TOKEN=lr1r2-test-token ;;
  pg)
    pgimage=sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32
    tag=tx2-dxlr1r-$$; net=$tag-net; pg=$tag-pg; password=$(openssl rand -hex 16)
    cleanup() { docker rm -f "$pg" > /dev/null 2>&1; docker network rm "$net" > /dev/null 2>&1; }
    trap cleanup EXIT
    docker network create --label tx2.lab-holder=DX-LR1R "$net" > /dev/null || exit 1
    docker run -d --pull never --label tx2.lab-holder=DX-LR1R --name "$pg" --network "$net" -e "POSTGRES_PASSWORD=$password" \
      --memory 1g --tmpfs /var/lib/postgresql/data:rw,size=512m "$pgimage" -c fsync=off -c full_page_writes=off > /dev/null || exit 1
    for i in $(seq 1 60); do docker exec "$pg" pg_isready -U postgres > /dev/null 2>&1 && break; sleep 1; done; sleep 2
    pgenv=(--network "$net" -e "TRIPLEX_ERASURE_JDBC=jdbc:postgresql://$pg:5432/postgres?user=postgres&password=$password"
           -e "TRIPLEX_ERASURE_WRAPPING_KEY=$(openssl rand -base64 32)")
    run "$image" pg-fleet-restart '(load-file "/lr2c/fleet-restart.clj")' "${pgenv[@]}" -e HA1_FLEET_HTTP=1
    run "$image" pg-served-1 '(load-file "/review/served.clj")' "${pgenv[@]}" ;;
  suites)
    plain="triplex.gateway.selftest triplex.gateway.cache-key-test triplex.gateway.commit-order-test triplex.gateway.cross-index-test triplex.gateway.feed-test triplex.gateway.group-test triplex.gateway.ids-test triplex.gateway.omit-protected-test triplex.gateway.pinned-test triplex.gateway.question-reader-test triplex.gateway.recent-test triplex.gateway.sweep-gates-test triplex.gateway.trace-test"
    form() { echo "(require 'clojure.test) (def nss (quote [$1])) (apply require nss)
(let [r (apply clojure.test/run-tests nss)] (println \"B2_SUITES\" (pr-str (select-keys r [:test :pass :fail :error])))
  (shutdown-agents) (System/exit (if (zero? (+ (:fail r) (:error r))) 0 1)))"; }
    for pair in "pin $image" "base $base"; do
      side=${pair%% *} img=${pair#* }
      run "$img" "suites-$side" "$(form "$plain")"
      run "$img" "suites-$side-sweep-shapes" "$(form triplex.gateway.sweep-shapes-test)" -e TX2_SWEEP=1 -e TX2_SWEEP_SHAPES=all
    done ;;
  *) echo "steps.sh: unknown step $step" >&2; exit 2 ;;
esac
