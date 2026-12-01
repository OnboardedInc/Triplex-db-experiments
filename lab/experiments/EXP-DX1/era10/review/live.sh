#!/usr/bin/env bash
# [DX-ERA10R] The SDK's live files (every file under packages/datomic/test that reads DATOMIC_INTEGRATION, listed here
# and checked against the tree), each in its own vitest run on its own fresh datomic stack (LIVE_SLOT) of RECEIPT's engine image,
# from this checkout as it is. MODE plain, or the SDK fast paths to name (TRIPLEX_DATOMIC_FAST_PATHS=MODE: save-wire, or
# save-wire,fresh-texts). FILE... after MODE runs only those files of the list (a comparison on another source).
# One stack per file: a file that ends the gateway (the default class-memory cap did, during reach and
# layout-differential) makes every file vitest runs after it on that stack fail in milliseconds, and vitest orders files
# from its cache, so on a shared stack a result depends on the order of the previous run. When a file fails, the container's last log lines and its state are kept
# before the stack goes down. Before each start (never with the slot held by another: --fresh would replace their stack)
# waits (LIVE_WAIT_MIN minutes, default 30) while another holder has the slot or two live stacks are up (the agents'
# rule: at most two besides the merge agent's). LIVE_SLOT (default dev) names the datomic slot: s3 with a slot file that gives
# it the dev settings when the merge agent needs the dev slot.
# The dev slot's class-memory cap (MaxMetaspaceSize=160m on each JVM) runs out during reach.test.ts on every branch;
# until the test repairs branch (DX-TH1, which raises the dev caps to 512m and 768m and the container to 5 GiB) is merged,
# give its slot file: TX2_SLOTS_FILE=<that branch's lab/config/slots.json>. The log names the slot file and the caps
# each container launched with.
# Pass mark: exit status 0 only when every file ran and no test failed (live_sum.py); LIVE_FILE / LIVE_FAILED /
# LIVE_SKIPPED lines per file, LIVE_FILES / LIVE_TESTS totals. Usage (one ordinary heavy token):
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA10R-live -- \
#     bash lab/experiments/EXP-DX1/era10/review/live.sh NEW_ABSOLUTE_DIR RECEIPT MODE [FILE...]
set -uo pipefail
out=${1:?absolute new output directory}; receipt=${2:?engine image receipt}; mode=${3:?plain or a fast-path list}; shift 3
[[ $out == /* && ! -e $out ]] || { echo "live.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../../../.." && pwd); cd "$repo" || exit 2
holder=${LIVE_HOLDER:-DX-ERA10R}
# the slot's lock lives in the main checkout (lab/bin/lib.mjs LOCKS), not in this worktree
main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)"); locks=${TX2_LOCKS_DIR:-$main/lab/locks}
[[ -d $locks/heavy ]] || { echo "live.sh: no lab lock directory at $locks" >&2; exit 2; }  # datomic-dev exists only while held
slot=${LIVE_SLOT:-dev}; owner=$locks/datomic-$slot/owner.json; wait_min=${LIVE_WAIT_MIN:-30}
files=(test/adapter.test.ts test/cache-budget.test.ts test/clock-order.test.ts test/commit-fast.test.ts
  test/concurrent-commits.test.ts test/head-version.test.ts test/history-grouping.test.ts test/journal-fast.test.ts
  test/layout-differential.test.ts test/layout-unsupported.test.ts test/position-regularity.test.ts
  test/predecessor.test.ts test/reach.test.ts test/read-pins.test.ts test/record-time-peer.test.ts
  test/route-equivalence.test.ts test/strict-order.test.ts test/w0-page.test.ts)
listed=$(printf '%s\n' "${files[@]}" | sort)
found=$(cd packages/datomic && grep -l DATOMIC_INTEGRATION test/*.ts | sort)
[[ $listed == "$found" ]] || { echo "live.sh: the live file list differs from the tree:"; diff <(echo "$listed") <(echo "$found"); exit 2; }
if (($#)); then
  for f in "$@"; do [[ " ${files[*]} " == *" $f "* ]] || { echo "live.sh: $f is not a live file" >&2; exit 2; }; done
  files=("$@")
fi
mkdir -p "$out"
echo "head $(git rev-parse HEAD) mode $mode slot $slot files ${#files[@]} start $(date '+%H:%M:%S')${LIVE_VITEST_T:+ tests matching: $LIVE_VITEST_T}" > "$out/log"
echo "slot file ${TX2_SLOTS_FILE:-unset, the main checkout lab/config/slots.json}" >> "$out/log"
[[ -n ${TX2_SLOTS_FILE:-} ]] && shasum -a 256 "$TX2_SLOTS_FILE" | cut -c1-64 | sed 's/^/slot file sha256 /' >> "$out/log"
export DX_DATOMIC_IMAGE_RECEIPT=$receipt
fp=(); [[ $mode != plain ]] && fp=("TRIPLEX_DATOMIC_FAST_PATHS=$mode")
vargs=(); [[ -n ${LIVE_VITEST_T:-} ]] && vargs=(-t "$LIVE_VITEST_T")  # diagnostic only: run the tests matching a name
big_stacks() { # 5 GiB live stacks up besides the merge agent's (the agents' rule: at most two): tx2-datomic-dev,
  # tx2-datomic-s3 and any other container of 5 GiB or more, not counting one whose holder label starts with DX-INT
  docker ps -q | xargs docker inspect --format '{{.Name}} {{.HostConfig.Memory}} {{index .Config.Labels "tx2.holder"}}' 2> /dev/null \
    | awk '($1 ~ /^\/tx2-datomic-(dev|s3)$/ || $2 >= 5368709120) && $3 !~ /^DX-INT/ {n++} END {print n + 0}'
}
free_slot() { # waits while another holder has the slot, or two live stacks are up (the agents' rule); 1 after wait_min
  local i n
  for ((i = 0; i < wait_min * 3; i++)); do
    if [[ -s $owner ]]; then
      grep -q "\"holder\": \"$holder\"" "$owner" && { echo "live.sh: slot $slot is already held by $holder" >> "$out/log"; return 1; }
      ((i % 15 == 0)) && echo "slot $slot held by another holder $(date '+%H:%M:%S')" >> "$out/log"
    else
      n=$(big_stacks)
      ((n < 2)) && return 0
      ((i % 15 == 0)) && echo "$n live stacks of 5 GiB up, waiting $(date '+%H:%M:%S')" >> "$out/log"
    fi
    sleep 20
  done
  return 1
}
caps() { # CONTAINER LABEL: the memory limit and each JVM's class-memory cap it launched with
  local mem opts
  mem=$(docker inspect --format '{{.HostConfig.Memory}}' "$1" 2>&1)
  opts=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$1" 2>&1 | sed -nE "$capre" | tr '\n' ' ')
  echo "caps $2: memory $mem $opts"
}
capre='s/^(TRANSACTOR|GATEWAY)_JAVA_OPTS=.*(MaxMetaspaceSize=[0-9a-z]+).*/\1 \2/p'
code=0
for f in "${files[@]}"; do
  label=$(basename "$f" .test.ts)
  free_slot || { echo "slot never free for $label" >> "$out/log"; code=7; continue; }
  started=0
  for ((t = 0; t <= wait_min; t++)); do  # the lab's memory pool can refuse a start while others hold it: wait and retry
    if node lab/bin/engine.mjs up --lane datomic --slot "$slot" --holder "$holder" --fresh > "$out/up-$label.out" 2>&1; then
      started=1; break
    fi
    grep -q "pool refuses" "$out/up-$label.out" || break
    ((t % 10 == 0)) && echo "pool full for $label, waiting $(date '+%H:%M:%S')" >> "$out/log"
    sleep 60
    free_slot || break
  done
  if ((!started)); then
    echo "up $label failed" >> "$out/log"
    grep -q "\"holder\": \"$holder\"" "$owner" 2>/dev/null && node lab/bin/engine.mjs down --lane datomic --slot "$slot" --holder "$holder" > /dev/null 2>&1
    code=7; continue
  fi
  url=$(grep -o "DATOMIC_GATEWAY_URL='[^']*'" "$out/up-$label.out" | cut -d"'" -f2)
  container=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["container"])' "$owner")
  caps "$container" "$label" >> "$out/log"
  (cd packages/datomic && env DATOMIC_INTEGRATION=1 DATOMIC_GATEWAY_URL="$url" DATOMIC_URL="$url" ${fp[@]+"${fp[@]}"} \
    "$repo/node_modules/.bin/vitest" run --no-file-parallelism --reporter=verbose --reporter=json \
    --outputFile.json="$out/vitest-$label.json" ${vargs[@]+"${vargs[@]}"} "$f") > "$out/vitest-$label.out" 2>&1
  rc=$?; ((rc)) && code=1
  echo "vitest $label exit $rc $(date '+%H:%M:%S')" >> "$out/log"
  if ((rc)); then
    docker inspect --format '{{json .State}}' "$container" > "$out/state-$label.json" 2>&1
    docker logs --tail 400 "$container" > "$out/container-$label.log" 2>&1
  fi
  node lab/bin/engine.mjs down --lane datomic --slot "$slot" --holder "$holder" > "$out/down-$label.out" 2>&1
  echo "down $label exit $? $(date '+%H:%M:%S')" >> "$out/log"
done
# route-equivalence.test.ts leaves seed folders (untracked) under EXP-DA01/round5/oracle: moved into the evidence
mkdir -p "$out/oracle-seeds"
for p in $(git status --porcelain=v1 --untracked-files=normal | sed -n 's#^?? \(lab/experiments/EXP-DA01/round5/oracle/seed-[0-9a-f-]*\)/$#\1#p'); do
  mv "$p" "$out/oracle-seeds/" && echo "moved $p" >> "$out/log"
done
python3 -I "$here/live_sum.py" --expect "${#files[@]}" "$out" || code=${code/#0/1}
echo "end $(date '+%H:%M:%S') exit $code" >> "$out/log"
exit $code
