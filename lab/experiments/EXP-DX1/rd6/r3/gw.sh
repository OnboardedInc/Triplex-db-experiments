#!/usr/bin/env bash
# [DX-RD6, third review] One gateway of the mixed fleet, inside a container of the image under test (its own gateway
# sources), sharing the storage container's network: reads /out/env and serves on port $1. Settings come from the
# container's environment, as an operator would give them.
set -euo pipefail
until [[ -f /out/env ]]; do sleep .5; done
source /out/env
cd /opt/datomic
mkdir -p /out/erasure
exec env TRIPLEX_ERASURE_DIRECTORY=/out/erasure TRIPLEX_TRACE_LEVEL=off \
  java -server -Xms96m -Xmx512m -XX:+UseSerialGC -XX:+ExitOnOutOfMemoryError -Ddatomic.objectCacheMax=32m \
  -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" \
  clojure.main -m triplex.gateway.main "$1" >> "/out/gateway-$1.log" 2>&1
