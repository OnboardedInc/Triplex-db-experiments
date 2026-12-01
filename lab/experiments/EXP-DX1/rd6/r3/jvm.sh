#!/usr/bin/env bash
# [DX-RD6, third review] Inside the container (r3/clj-run.sh): one JVM with the image's gateway sources, the head's
# harness and r3.clj, evaluating $1.
set -euo pipefail
mkdir -p /tmp/erasure
cd /opt/datomic
exec java -Xmx2g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json \
  -cp "/opt/gateway/src:$(bin/classpath)" clojure.main \
  -i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj -i /exp/s5/fuzz.clj -i /rd7/audit.clj -i /rd6/attacks.clj \
  -i /r3/r3.clj -e "$1"
