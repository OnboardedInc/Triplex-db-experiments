#!/usr/bin/env bash
# [DX-CAT2] Why: record the actual gateway JVM PID for the restart check. Rejected: killing a launcher wrapper.
set -euo pipefail
case ${1:?peer action} in
  start)
    printf '%s\n' "$$" > /run/catalogue-second.pid
    extra=()
    if [[ -n ${3:-} ]]; then extra=(-i "$3"); fi
    exec java -Xms128m -Xmx400m -XX:MaxMetaspaceSize=512m -XX:MaxDirectMemorySize=128m -XX:+UseSerialGC \
      -cp '/opt/datomic/datomic-transactor-pro-1.0.7745.jar:/opt/datomic/lib/*:/opt/datomic/resources:/opt/gateway/src' \
      clojure.main -i /opt/datomic/bin/bridge.clj "${extra[@]}" -m triplex.gateway.main 8082 > "/run/catalogue-second-$2.log" 2>&1
    ;;
  wait)
    for i in {1..60}; do
      if (exec 3<>/dev/tcp/localhost/8082) 2>/dev/null; then exit 0; fi
      sleep 1
    done
    exit 1
    ;;
  stop)
    read -r old < /run/catalogue-second.pid
    test "$old" -gt 1
    kill "$old"
    for i in {1..30}; do
      kill -0 "$old" 2>/dev/null || exit 0
      sleep 1
    done
    exit 1
    ;;
  *) exit 2 ;;
esac
