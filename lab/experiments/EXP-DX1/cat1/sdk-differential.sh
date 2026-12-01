#!/usr/bin/env bash
# [DX-CAT2] Why: exercise the standing SDK differential on independently loaded base and head gateways.
# Rejected: using an unchanged SDK source hash as a substitute for the observed requests and replies.
set -euo pipefail
out=${1:?new evidence directory}
one_port=${2:?available loopback port}
head_port=${3:?another available loopback port}
[[ $one_port != "$head_port" && $one_port =~ ^18[0-9]{3}$ && $head_port =~ ^18[0-9]{3}$ ]]
source lab/experiments/EXP-DX1/cat1/jvm-tools.sh
prepare_sources
fixtures="$repo/lab/experiments/EXP-DX1/era3"
sha256sum "$fixtures"/{gwcount.clj,sdkdiff.ts,sdkdiff_cmp.py} > "$out/fixtures.sha256"
# The SDK directory is shared only after verifying that both refs have identical SDK source bytes.
git -C "$repo" diff --exit-code a974a12b6 HEAD -- packages/datomic/src packages/core/src > "$out/sdk-source.diff"
ports=("one:$one_port" "head:$head_port")
children=()
function cleanup() {
  for child in ${children[@]+"${children[@]}"}; do kill "$child" 2>/dev/null || true; done
  for child in ${children[@]+"${children[@]}"}; do wait "$child" 2>/dev/null || true; done
}
trap cleanup EXIT
for pair in "${ports[@]}"; do
  role=${pair%%:*}
  port=${pair#*:}
  source_ref=head
  if [[ $role == one ]]; then source_ref=base; fi
  mkdir "$out/authority-$role"
  launcher="$out/launch-$role.clj"
  # Reuse the standing gateway instrumentation. Only its output file, port and listener address are fixture-local.
  printf '%s\n' "(require 'ring.adapter.jetty)" \
    '(let [serve @#'"'"'ring.adapter.jetty/run-jetty]' \
    '  (with-redefs [ring.adapter.jetty/run-jetty (fn [handler config] (serve handler (assoc config :host "127.0.0.1")))]' > "$launcher"
  sed -e "s@/out/counts.jsonl@$out/counts-$role.jsonl@g" -e "s/\"8080\"/\"$port\"/g" "$fixtures/gwcount.clj" > "$out/instrument-$role.clj"
  printf '    (load-file "%s")))\n' "$out/instrument-$role.clj" >> "$launcher"
  (
    export DATOMIC_URI_TEMPLATE='datomic:mem://{db}' TRIPLEX_ERASURE_DIRECTORY="$out/authority-$role"
    export TX2_ATTRIBUTE_CATALOGUE=0 TX2_REMOVAL_PER_ACCOUNT=0 TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1
    # exec gives the cleanup handler ownership of the exact JVM PID.
    DX_CAT2_JVM_EXEC=1 run_clojure "$source_ref" "$launcher"
  ) > "$out/gateway-$role.log" 2>&1 &
  children+=("$!")
done
for pair in "${ports[@]}"; do
  port=${pair#*:}
  ready=0
  for i in {1..45}; do
    if curl -fsS --max-time 2 "http://127.0.0.1:$port/health" > /dev/null 2>&1; then ready=1; break; fi
    sleep 1
  done
  [[ $ready == 1 ]]
done
for mode in plain save-wire; do
  fast=""
  if [[ $mode == save-wire ]]; then fast=save-wire; fi
  for pair in "${ports[@]}"; do
    role=${pair%%:*}
    port=${pair#*:}
    for sdk in one1 head1 one2; do
      label="gw-$role.$mode.sdk-$sdk"
      curl -fsS --max-time 5 "http://127.0.0.1:$port/era3-count-mark?$label" > /dev/null
      TRIPLEX_DATOMIC_FAST_PATHS=$fast "$repo/node_modules/.bin/tsx" "$fixtures/sdkdiff.ts" \
        "$repo/packages/datomic/src" "http://127.0.0.1:$port" "$out/$label.jsonl" "cat${RANDOM}${RANDOM}" > "$out/$label.log" 2>&1
    done
  done
done
python3 -I "$fixtures/sdkdiff_cmp.py" "$out" > "$out/compare.txt"
[[ $(rg -c 'EQUAL' "$out/compare.txt") == 26 ]]
[[ $(rg -c 'datomic.api calls that differ in total.*\{\}' "$out/compare.txt") == 4 ]]
echo 'DX-CAT2 SDK request differential: 26 equal comparisons and four equal native call totals'
