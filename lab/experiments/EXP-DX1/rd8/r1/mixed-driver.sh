#!/usr/bin/env bash
# [DX-RD6 review of DX-RD8] The mixed fleet's driver inside the storage container (r1/mixed-run.sh), one call per step:
#   fleet NAME READERS   rd6/fleet.clj's HTTP driver through the writer on 8080, every pinned read compared between the
#                        readers named in READERS (k=port,...; the first is the reference "off"); output in /out/NAME
#   sweep LABEL A B NAME r1/sweep.clj on the fresh readers A and B over fleet NAME's database
set -uo pipefail
source /out/env
cd /opt/datomic
step=${1:?fleet or sweep}
wait_port() { local i; for ((i=0; i<480; i++)); do (exec 3<>/dev/tcp/"$ADDR"/"$1") 2>/dev/null && return 0; sleep .5; done; echo "port $1 never opened" >&2; return 1; }
cp="/opt/gateway/src:$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)"
status=0
if [[ $step == fleet ]]; then
  name=$2 readers=$3 urls=()
  wait_port 8080 || exit 2
  for kv in ${readers//,/ }; do wait_port "${kv#*=}" || exit 2; urls+=("${kv%%=*}=http://$ADDR:${kv#*=}"); done
  mkdir -p "/out/$name"
  load=(-i /exp/wfix1/regression.clj -i /exp/w2/wide_gate.clj -i /exp/s5/fuzz.clj -i /exp/rd7/audit.clj -i /exp/rd6/attacks.clj -i /exp/rd6/fleet.clj)
  RD6_OUT=/out/$name RD6_WRITER=http://$ADDR:8080 RD6_READERS=$(IFS=,; echo "${urls[*]}") \
    RD6_PHASES=per-subject RD6_SECONDS=${RD6_SECONDS:-60} TRIPLEX_TRACE_LEVEL=off \
    java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "$cp" clojure.main \
    "${load[@]}" -e '(rd6-fleet/main)' > "/out/driver-$name.log" 2>&1 || status=1
  grep -E '^DX-RD6_FLEET(_START)? ' "/out/driver-$name.log" | cut -c1-2500
  # [R8-1, the same weakness; TH3R-5's floor] fleet.clj exits 0 on zero differences, which a fleet that compared nothing
  # also has: the step passes only with exactly one result line, pass true, no difference, and at least half of all
  # comparisons answered (neither reader refused; fleet.clj counts every refused pair since DX-TH3), at least 1,000
  sed -n 's/^DX-RD6_FLEET //p' "/out/driver-$name.log" > "/out/fleet-$name.json"
  node -e 'const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const apart = Object.values(d.unavailable || {}).reduce((a, b) => a + b, 0), answered = d.compared - apart;
    process.exit(d.pass === true && d.differences === 0 && 2 * answered >= d.compared && answered >= 1000 ? 0 : 1)' \
    "/out/fleet-$name.json" || { echo "fleet step $name: no single result line, a difference, or too few answered" >&2; status=1; }
elif [[ $step == sweep ]]; then
  label=$2 a=$3 b=$4 name=$5
  for p in 8080 "$a" "$b"; do wait_port "$p" || exit 2; done
  SWEEP_LABEL=$label SWEEP_A=$a SWEEP_B=$b SWEEP_DRIVER_LOG=/out/driver-$name.log \
    java -Xmx768m -XX:+UseSerialGC -cp "$cp" clojure.main -i /r1/sweep.clj -e '(rd8-r1-sweep/main)' > "/out/sweep-$label.log" 2>&1 || status=1
  grep '^DX-RD8R1_SWEEP' "/out/sweep-$label.log" | cut -c1-4000
else
  exit 2
fi
echo "DX-RD8R1_DRIVER_EXIT $step ${2:-} $status"
exit $status
