#!/usr/bin/env bash
# [DX-SRV4] Inside the container (run.sh). /src is the checkout (read-only), /out the evidence folder.
set -uo pipefail
src=/src session=/src/lab/experiments/EXP-DX1/srv2/session.sh
B=/b A=/out/actions.log
mkdir -p $B/tools/bin $B/repository/demo /w /var/tmp
: > $A
# The build: a receipt naming COMMIT; the repository holds only stand-ins for the programs a step starts.
printf '{"source":"%s","images":{}}\n' "$COMMIT" > $B/BUILD-v0.1.json
stub() {  # $1 path under the repository: a bash stand-in that records its call
  mkdir -p "$(dirname "$B/repository/$1")"
  printf '#!/usr/bin/env bash\necho "FIRST ACTION %s $* | DEMO_INDEXED_COPY=${DEMO_INDEXED_COPY:-} DEMO_TRACE_LEVEL=${DEMO_TRACE_LEVEL:-} TRACE_COMPONENTS=${TRIPLEX_TRACE_COMPONENTS:-} DEMO_ORIGINAL=${DEMO_ORIGINAL:-} DX_CROSS_INDEX=${DX_CROSS_INDEX:-} DEMO_QUESTION_READER=${DEMO_QUESTION_READER:-} DOCKER_HOST=${DOCKER_HOST:-} RECEIPT=${DX_V01_BUILD_RECEIPT:-} DX_RD3_WINDOWS=${DX_RD3_WINDOWS:-} TX2_PUBLISH_BESIDE=${TX2_PUBLISH_BESIDE:-} DX_ACT3_RELEASE=${DX_ACT3_RELEASE:-} DX_RD3_READ_PERMITS=${DX_RD3_READ_PERMITS:-}" >> %s\n%s\n' "$1" "$A" "${2:-}" > "$B/repository/$1"
}
stub demo/server-up.sh 'mkdir -p "$DEMO_ROOT"; echo tx2-dxdemo1-1b-0000 > "$DEMO_ROOT/stack.prefix"; printf "{\"version\":\"triplex-demo-ready/1\",\"prefix\":\"tx2-dxdemo1-1b-0000\",\"database\":\"s2-x\",\"readPort\":18495,\"writePort\":18491,\"roster\":[{\"account\":\"account-003\",\"namespace\":\"acct/account-003/\"}]}\n" > "$DEMO_ROOT/ready.json"'
stub demo/server-down.sh 'rm -f "$DEMO_ROOT/stack.prefix" "$DEMO_ROOT/ready.json"'
stub lab/experiments/EXP-DX1/v01/study-server.sh
stub lab/experiments/EXP-DX1/actv-lazy/join/held-server.sh
stub lab/experiments/EXP-DX1/actv-lazy/act7/prepare-copy.sh 'mkdir -p "$2" "$3"'
# node: the real one for -e/-p (session.sh's own records and reads); a stand-in for any program.
printf '#!/usr/bin/env bash\nif [[ $1 == -e || $1 == -p ]]; then exec /usr/local/bin/node "$@"; fi\n[[ $* == *v01/build.ts* ]] && { mkdir -p "${@: -1}"; ln -s /b/repository "${@: -1}/repository"; }\necho "FIRST ACTION node $* | DOCKER_HOST=${DOCKER_HOST:-} RECEIPT=${DX_V01_BUILD_RECEIPT:-} PATHTOOLS=$([[ :$PATH: == *:%s/tools/bin:* ]] && echo yes) DX_XQ7_PLAN=${DX_XQ7_PLAN:-} SCORECARD_WAL=${SCORECARD_WAL_DIRECTORY:-} CARD_EXTRA=${DX_S2_PRODUCT:-}" >> %s\n' "$B" "$A" > $B/tools/bin/node
# git: the checkout at COMMIT, clean (the container has no git).
printf '#!/usr/bin/env bash\nfor a; do [[ $a == rev-parse ]] && { echo %s; exit 0; }; [[ $a == status ]] && exit 0; done; exit 0\n' "$COMMIT" > $B/tools/bin/git
# df: 900 GiB free for make_copy's headroom rule (the container's disk is the lab VM's); otherwise the real df.
printf '#!/usr/bin/env bash\nif [[ $* == *-Pk* ]]; then printf "F 1 2 3 4\\nx 1 1 %%d 1 /\\n" $((900*1024*1024)); else exec /bin/df "$@"; fi\n' > $B/tools/bin/df
printf '#!/usr/bin/env bash\necho "FIRST ACTION rclone $*" >> %s\n' "$A" > $B/tools/bin/rclone
chmod +x $B/tools/bin/* $(find $B/repository -name '*.sh')
cp $B/tools/bin/git /usr/local/bin/git; cp $B/tools/bin/rclone /usr/local/bin/rclone
# A stopped PostgreSQL 17 tree as the sealed cluster; the handoff and the storage file.
mkdir -p /w/aged/global /w/aged/pg_wal /w/aged/base/1
echo 17 > /w/aged/PG_VERSION; head -c 8192 /dev/urandom > /w/aged/global/pg_control; head -c 65536 /dev/urandom > /w/aged/base/1/16384
echo '{}' > /w/handoff.json; printf 'AWS_ACCESS_KEY_ID=a\nAWS_SECRET_ACCESS_KEY=b\nS3_ENDPOINT=https://s3.invalid\nS3_BUCKET=c\n' > /w/storage.env
# The settings: the repository's template with this run's values (as the orchestrator fills it).
now=$(date +%s)
sed -e "s|^COMMIT=.*|COMMIT=$COMMIT|" -e "s|^MACHINE_A_STARTED=.*|MACHINE_A_STARTED=$((now - 600))|" -e "s|^BUILD=.*|BUILD=$B|" \
    -e "s|^WAL_DEVICE=.*|WAL_DEVICE=none|" -e "s|^WAL_ROOT=.*|WAL_ROOT=/mnt/wal/srv2|" -e "s|^AGED_PGDATA_SOURCE=.*|AGED_PGDATA_SOURCE=/w/aged|" \
    -e "s|^AGE_HANDOFF_JSON=.*|AGE_HANDOFF_JSON=/w/handoff.json|" -e "s|^STORAGE_ENV=.*|STORAGE_ENV=/w/storage.env|" \
    $src/lab/experiments/EXP-DX1/srv2/session.settings.example > /root/srv2.settings
chmod 600 /root/srv2.settings
fail=0
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fail=1; fi; }
step() { echo "=== $1"; ( cd /tmp && bash $session "$1" --settings /root/srv2.settings ) > /out/step-$1.log 2>&1; echo "    exit $?"; }
has() { grep -F -- "$1" $A | grep -F -- "$2" >/dev/null; }   # no -q: under pipefail an early close fails the pipe
# stage: folders before df, then the build, then the fetch bring-up; it stops at the seal metadata's digest (no bucket).
sed "s|^BUILD=.*|BUILD=/b2|" /root/srv2.settings > /root/stage.settings; chmod 600 /root/stage.settings
echo "=== stage"; ( cd /tmp && PATH=$B/tools/bin:$PATH bash $session stage --settings /root/stage.settings ) > /out/step-stage.log 2>&1; echo "    exit $? (expected: stops at the seal metadata's digest; no bucket here)"
ok "stage: DEMO_ROOT made before df (SRV3 machine A's first stop)" 'grep -q "free GB under DEMO_ROOT" /out/step-stage.log && [[ -d /var/tmp/triplex-demo ]]'
ok "stage: WAL folders card-wal and study-wal made" '[[ -d /mnt/wal/srv2/card-wal && -d /mnt/wal/srv2/study-wal ]]'
ok "stage: build.ts at COMMIT, then server-up --fetch, then the metadata copy" 'has "node --no-warnings" "v01/build.ts $COMMIT /b2" && has demo/server-up.sh "--fetch" && has "rclone copy" "fresh-a"'
mkdir -p /var/tmp/srv2-copies
step q1
ok "q1: the backfill with samples 1000 and the rebuild dry run on, Docker socket and receipt set" 'has "xq1/server.ts backfill" "--verify-samples 1000 --rebuild-dry-run on" && has "xq1/server.ts backfill" "DOCKER_HOST=unix:///var/run/docker.sock RECEIPT=$B/BUILD-v0.1.json PATHTOOLS=yes"'
ok "q1: the backfilled copy made from the seal" '[[ -f /var/tmp/srv2-copies/backfilled/PG_VERSION ]]'
echo '{"slot":"tx2-dxscale1-v01-xq4-x"}' > /var/tmp/srv2-copies/backfilled/.triplex-v01-used   # what xq1 leaves on it
step q1; ok "q1 again: refused while the backfilled copy exists" 'grep -q "a backfill already ran" /out/step-q1.log'
step q2
ok "q2: bring-up of the backfilled copy as an indexed copy, tracing summary, question reader, index" 'has demo/server-up.sh "DEMO_INDEXED_COPY=1 DEMO_TRACE_LEVEL=summary TRACE_COMPONENTS=gateway DEMO_ORIGINAL=/var/tmp/srv2-copies/backfilled DX_CROSS_INDEX=1 DEMO_QUESTION_READER=1"'
ok "q2: the agreement gate with the question reader URL, then xq7's index plan" 'has "xq10/server.ts" "account-003 http://127.0.0.1:18505" && has "xq7/server.ts" "DX_XQ7_PLAN=index"'
ok "q2: scan-stats recorded at start and end; stack down" '[[ -f /var/tmp/srv2/q2/scan-stats-start.json && -f /var/tmp/srv2/q2/scan-stats-end.json ]] && has demo/server-down.sh ""'
step q3
ok "q3: the verify copy made first, checked, used marker removed" 'grep -q "used marker removed from the copy" /out/step-q3.log && has "xq1/server.ts verify" "--pgdata /var/tmp/srv2-copies/verify-copy"'
ok "q3: card parts on copies of the backfilled database, index off then on, 12 permits" '[[ $(grep -c "scorecard.mjs --commit" $A) -ge 2 ]] && has "scorecard.mjs" "--cross-index off" && has "scorecard.mjs" "--cross-index lab/experiments/EXP-DX1/xq1/declarations/deep-6.json" && has "scorecard.mjs" "--read-permits 12"'
ok "q3: the copies removed after use" '[[ -z $(ls /var/tmp/srv2-copies | grep -v "^backfilled$") ]]'
step q4; ok "q4: the bench on a copy made first" 'has "xq1/server.ts bench" "--pgdata /var/tmp/srv2-copies/bench-copy" && grep -q "used marker removed" /out/step-q4.log'
step k1; step k2
ok "k1: the protection runner on its own copy, per-subject writer, one removal; the copy removed" 'has "srv4/protect/stack.ts" "--writer per-person-ordered --removal on" && has "srv4/protect/stack.ts" "--pgdata /var/tmp/srv2-copies/k-k1" && [[ ! -e /var/tmp/srv2-copies/k-k1 ]]'
ok "k2: the grouped writer, no removal" 'has "srv4/protect/stack.ts" "--writer grouped --removal off"'
for p in p1 p2 p3 p4; do step $p; done
ok "p1: held runner, beside settings, prepared copy" 'has held-server.sh "TX2_PUBLISH_BESIDE=1" && has prepare-copy.sh "/w/aged"'
ok "p1 to p4: the stamp printed before each held run" '[[ $(grep -c "srv2/stamp.ts build" $A) == 4 ]]'
ok "p3: one subject in ten owes 200 forms" 'has held-server.sh "DX_ACT3_RELEASE=forms=200,policies=200,permille=100"'
ok "p4: 5,000 forms by reference" 'has held-server.sh "DX_ACT3_RELEASE=forms=5000,policies=5000,permille=100"'
ok "p1 to p4: run records carry the beside settings and the code that ran" 'grep -q "\"TX2_PUBLISH_BESIDE\": \"1\"" /var/tmp/srv2/p1/run-record.json && grep -q "\"codeRan\": \"$COMMIT\"" /var/tmp/srv2/p4/run-record.json'
step r1
ok "r1: three study runs, all windows, at 3, 6 and 12 permits, each in r1/pfN" '[[ $(grep -c "FIRST ACTION lab/experiments/EXP-DX1/v01/study-server.sh" $A) == 3 ]] && has study-server.sh "DX_RD3_WINDOWS=all" && [[ -d /var/tmp/srv2/r1/pf3 && -d /var/tmp/srv2/r1/pf6 && -d /var/tmp/srv2/r1/pf12 ]]'
step b1
ok "b1: the ready file read by its real field names" 'grep -q "b1 database s2-x namespace acct/account-003/" /out/step-b1.log && has "jrn1/probe.ts" "acct/account-003/i9:00050000"'
step carddry; ok "carddry: card part 1 to its first offer on its own copy" 'has "scorecard.mjs" "--arm 1"'
step finish; ok "finish: archive and its digest" '[[ -f /var/tmp/srv2/srv2-A-evidence.tar.gz && -f /var/tmp/srv2/SHA256SUMS ]]'
ok "every step's record names the Docker socket and the receipt (server steps)" 'grep -q "\"DOCKER_HOST\": \"unix:///var/run/docker.sock\"" /var/tmp/srv2/q1/run-record.json'
cp $A /out/actions.log 2>/dev/null; tar -czf /out/srv2-records.tar.gz -C /var/tmp srv2 2>/dev/null
echo "first-action checks: $([[ $fail == 0 ]] && echo all passed || echo FAILED)"
exit $fail
