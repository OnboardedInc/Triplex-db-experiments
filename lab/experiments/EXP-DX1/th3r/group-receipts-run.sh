#!/usr/bin/env bash
# [DX-TH3 review] th3r/group_receipts.clj (both members of one grouped commit name their own transaction) in one JVM,
# inside one container from the lab runtime image by its ID, on each exported tree given (TREE: as suites-run.sh's),
# every option off. Checks the coordinator's two waits (guard.sh) before each container and exits 75 when one holds.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- bash lab/experiments/EXP-DX1/th3r/group-receipts-run.sh OUT TREE...
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; shift
here=$(cd "$(dirname "$0")" && pwd)
TH3R_ROOT=$here; source "$here/guard.sh"
[[ $out == /Users/* && ! -e $out ]] || { echo "group-receipts-run.sh: give a new absolute output directory under /Users" >&2; exit 2; }
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
cat > "$out/inside.sh" <<'INSIDE'
set -u
cd /opt/datomic
mkdir -p /tmp/erasure
export TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure TRIPLEX_TRACE_LEVEL=off
java -Xmx1500m -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "/opt/gateway/src:$(bin/classpath)" clojure.main \
  -i /repo/lab/experiments/EXP-DX1/wfix1/regression.clj -i /th3r/group_receipts.clj -e "
    (let [r (clojure.test/run-tests 'th3r-group-receipts)]
      (println \"TH3R_GROUP_SUITE\" (select-keys r [:test :pass :fail :error]))
      (shutdown-agents) (System/exit (if (zero? (+ (:fail r) (:error r))) 0 1)))"
INSIDE
status=0
for tree in "$@"; do
  th3r_must_yield && exit 75
  commit=$(cat "$tree/COMMIT"); log=$out/group-${commit:0:9}.log
  docker run --rm --name "tx2-dxth3r-group-$$" --label dx-th3r=group --pull never --memory 3g --entrypoint /bin/bash \
    -v "$tree/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
    -v "$tree:/repo:ro" -v "$here:/th3r:ro" -v "$out:/out" "$image" /out/inside.sh > "$log" 2>&1
  s=$?; [[ $s == 0 ]] || status=1
  echo "TH3R_GROUP_RUN ${commit:0:9} exit $s $(grep -h 'TH3R_GROUP_SUITE' "$log")"
done
exit $status
