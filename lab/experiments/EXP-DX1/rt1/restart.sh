#!/usr/bin/env bash
# [DX-RT1 review R1-1] The restart form of the first-save race: STARTS fresh gateway JVMs (`triplex.gateway.main`,
# in-memory storage, a tree's gateway sources mounted read-only on the pinned lab runtime), each answering eight
# simultaneous first saves (rt1/first-saves.ts) right after it is healthy, then killed. LANES gateways run side by side
# (their own ports and erasure directories), STARTS in total. Every save must be stored.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/rt1/restart.sh OUT TREE [STARTS=300] [LANES=4]
set -uo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
out=${1:?new absolute output directory under /Users}; tree=${2:?gateway tree}; starts=${3:-300}; lanes=${4:-4}
[[ $out == /Users/* && ! -e $out ]] || { echo "restart.sh: give a new absolute output directory under /Users" >&2; exit 2; }
[[ -d $tree/packages/datomic/gateway/src ]] || { echo "restart.sh: $tree has no gateway sources" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
image=$(docker image inspect -f '{{.Id}}' "${DX_RT1_RUNTIME:-tx2-datomic:dx-s4-runtime}") || exit 2
mkdir -p "$out"
echo "DX-RT1_RESTART image $image tree-head $(git -C "$tree" rev-parse HEAD 2>/dev/null) tests-head $(git -C "$here" rev-parse HEAD) starts $starts lanes $lanes" | tee "$out/image"
git -C "$tree" status --short -- packages/datomic/gateway > "$out/tree-dirty" 2>/dev/null
(cd "$repo" && node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild lab/experiments/EXP-DX1/rt1/first-saves.ts --bundle \
  --platform=node --format=esm --log-level=warning "--banner:js=import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" \
  --outfile="$out/first-saves.mjs") || exit 2
per=$(( (starts + lanes - 1) / lanes ))
# The script the container's bash runs (a file, so no shell wrapper on the host side).
cat > "$out/inside.sh" <<INSIDE
set -uo pipefail
cd /opt/datomic
export DATOMIC_URI_TEMPLATE='datomic:mem://{db}' TRIPLEX_TRACE_LEVEL=off
cp=\$(bin/classpath)
lane() {
  local lane=\$1 port=\$((18100 + \$1)) i pid ok
  mkdir -p /tmp/erasure-\$lane
  for ((i=0; i<$per; i++)); do
    TRIPLEX_ERASURE_DIRECTORY=/tmp/erasure-\$lane java -Xmx500m -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Dtriplex.codec.spec=/opt/tree/codec-spec.json \
      -cp "/opt/tree/src:\$cp" clojure.main -m triplex.gateway.main \$port >> /out/gw-\$lane.log 2>&1 &
    pid=\$!; ok=0
    for ((t=0; t<1200; t++)); do
      if node -e "fetch('http://127.0.0.1:\$port/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null; then ok=1; break; fi
      kill -0 \$pid 2>/dev/null || break; sleep .25
    done
    if [[ \$ok == 1 ]]; then node /out/first-saves.mjs http://127.0.0.1:\$port "\$lane-\$i" >> /out/rounds.jsonl 2>> /out/driver-errors.log
    else echo "{\"round\":\"\$lane-\$i\",\"ok\":0,\"refused\":[],\"startFailed\":true}" >> /out/rounds.jsonl; fi
    kill -9 \$pid 2>/dev/null; wait \$pid 2>/dev/null
  done
}
for ((l=0; l<$lanes; l++)); do lane \$l & done
wait
INSIDE
docker run --rm --name "tx2-dxrt1-restart-$$" --label dx-rt1=restart --pull never --memory 4g --cpus "$lanes" \
  -v "$tree/packages/datomic/gateway/src:/opt/tree/src:ro" -v "$tree/packages/datomic/src/codec-spec.json:/opt/tree/codec-spec.json:ro" \
  -v "$out:/out" --entrypoint /bin/bash "$image" /out/inside.sh > "$out/container.log" 2>&1
python3 -I - "$out/rounds.jsonl" "$(( per * lanes ))" <<'PY'
import json, sys
rounds = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
expected = int(sys.argv[2])
started = [r for r in rounds if not r.get("startFailed")]
setup = [r for r in started if r.get("setupFailed")]
refused = [x for r in started for x in r["refused"]]
summary = {"expected": expected, "rounds": len(rounds), "missing": expected - len(rounds), "started": len(started),
           "startFailed": len(rounds) - len(started), "setupFailed": len(setup),
           "setupKinds": sorted({r["setupFailed"][:80] for r in setup}),
           "saves": 8 * (len(started) - len(setup)), "stored": sum(r["ok"] for r in started), "refused": len(refused),
           "refusedKinds": sorted({f"{x.get('status')} {x.get('code')} {x.get('message','')[:60]}" for x in refused})}
print("DX-RT1_RESTART_SUMMARY " + json.dumps(summary))
sys.exit(0 if summary["refused"] == summary["startFailed"] == summary["setupFailed"] == summary["missing"] == 0 else 1)
PY
