#!/usr/bin/env bash
# [DX-ERA6 ninth pass, J1 of the eighth review] A copy of era3/stack6.sh (the reviewer's file, left as it is) with one
# scenario of its own: the fleet's journal directory. The setup and helpers are stack6.sh's, unchanged but for the
# container prefix (tx2-dxera6j-). Why a copy: stack6.sh's restore-journal gives each gateway its own journal file
# inside its container, which J1 found is the gap; this scenario gives both gateways one directory outside both
# backups (the stack's trace folder, which up.sh mounts read-write at /trace in both gateways, on the host), so
# every gateway's start check reads every gateway's file.
#   DOCKER_HOST=unix://<lab VM socket> BOUNDARY=<log|commit> SEALED=<0|1> \
#     node lab/bin/heavy.mjs --label DX-ERA2-stack9 -- \
#     bash lab/experiments/EXP-DX1/era6/stack9.sh NEW_ABSOLUTE_DIR BODIES_DIR journal-fleet
# SCENARIO journal-fleet: TX2_REMOVAL_ACK_JOURNAL_DIR=/trace/ack on both gateways (TX2_GATEWAY_NAME gw-w and gw-r).
#   a1, b1, c1 seeded; the data and the authority's records and keys backed up; a1 removed on the write gateway, b1 on
#   the read gateway; the read gateway then stopped for good (replaced or scaled down: its container's own files are
#   gone with it, its journal file stays in the shared directory). The data and the authority restored to the backup;
#   the transactor and the write gateway started ALONE: its start check must name both lost removals. Then the read
#   gateway started again: its start check names both too. Step 5 (each lost removal sent again under a new command,
#   both on the write gateway); reads; both gateways restarted: no lost line.
set -euo pipefail
out=${1:?new absolute output directory}; bodies=${2:?bodies directory}; scenario=${3:?all6}
[[ $out == /* && ! -e $out ]] || { echo "give a new absolute output directory" >&2; exit 2; }
[[ -s $bodies/values.json ]] || { echo "missing $bodies/values.json" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
export DOCKER_HOST
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
cd "$repo"
mkdir -p "$out/evidence" "$out/replies" "$out/tmp"
git rev-parse HEAD > "$out/source"
prefix=tx2-dxera6j-$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')
echo "$prefix" > "$out/prefix"
port_w=${DX_ERA3_PORT_WRITE:-19051} port_r=${DX_ERA3_PORT_READ:-19055}
for p in "$port_w" "$port_r"; do
  if lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $p is in use" >&2; exit 2; fi
done
sealed=$([[ ${SEALED:-0} == 1 ]] && echo true || echo false)
cleanup() {
  for role in gw-r gw-w tx; do docker logs "$prefix-$role" > "$out/evidence/$role.log" 2>&1 || true; done
  docker rm -f "$prefix-restore" >/dev/null 2>&1 || true
  bash lab/experiments/EXP-DX1/stack/down.sh "$prefix" --volumes >/dev/null 2>&1 || true
  rm -rf "$out/gw" "$out/gwtmp" "$out/backup"
}
trap cleanup EXIT
mkdir -p "$out/gw" "$out/gwtmp"
ref=${SOURCE_REF:-HEAD}
git archive "$ref" packages/datomic/gateway packages/datomic/src/codec-spec.json | tar -x -C "$out/gwtmp"
cp -R "$out/gwtmp/packages/datomic/gateway/." "$out/gw/"
cp "$out/gwtmp/packages/datomic/src/codec-spec.json" "$out/gw/codec-spec.json"
git rev-parse "$ref" > "$out/sources-placed"
profile=()
while IFS= read -r line; do profile+=("$line"); done < <(node demo/server/profile.mjs toy)
envs=() args=() sep=0
for line in "${profile[@]}"; do
  if [[ $line == -- ]]; then sep=1; elif [[ $sep == 0 ]]; then envs+=("$line"); else args+=("$line"); fi
done
gateway=(TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 DX_W1_EXTRA=1 DX_W1_PREDECESSOR=1
  DX_W1_FAST_REPLY=1 DX_W1_JOURNAL_QUERY=1 DX_GROUP_COMMIT=0 DX_PINNED_SHORTCUT=0 DX_PINNED_CUT_LOOKUP=0
  DX_ERASURE_SQL=1 DX_INT1_NATIVE_WRITE_READBACK=1 DX_REMOVAL_PER_ACCOUNT=1 DX_REMOVAL_SUBJECT_CHECK=1)
[[ ${BOUNDARY:-log} == commit ]] && gateway+=(DX_REMOVAL_COMMIT_BOUNDARY=1)
echo "boundary ${BOUNDARY:-log} sealed $sealed" > "$out/boundary"
env "${envs[@]}" "${gateway[@]}" DX_STACK_EVIDENCE="$out/evidence" DX_STACK_WAIT_FOR_TRANSACTOR=1 DX_QUIET_LOGS=1 \
  TRIPLEX_TRACE_LEVEL=off bash lab/experiments/EXP-DX1/stack/up.sh "$prefix" --port-write "$port_w" --port-read "$port_r" \
  --gateway-src "$out/gw" "${args[@]}" > "$out/up.log" 2>&1 || { echo "stack did not start; see $out/up.log" >&2; exit 1; }
pinned=$(cut -d'|' -f1 "$out/evidence/$prefix/config/java-image.txt")
pg_pinned=$(docker image inspect --format '{{.Id}}' postgres:17-alpine)
check_images() {
  for role in tx gw-w gw-r pg; do
    ran=$(docker inspect --format '{{.Image}}' "$prefix-$role")
    echo "$1 $prefix-$role $ran" >> "$out/images-ran"
    want=$pinned; [[ $role == pg ]] && want=$pg_pinned
    [[ $ran == "$want" ]] || { echo "container $prefix-$role runs $ran, not the pinned $want" >&2; exit 1; }
  done
}
check_images start
echo "pinned $pinned pg $pg_pinned" >> "$out/images-ran"
W=http://127.0.0.1:$port_w R=http://127.0.0.1:$port_r
step() { echo "$(date +%H:%M:%S) $*" | tee -a "$out/steps.log"; }
n=0
post() { # URL BODY NAME
  local url=$1 body=$2 name=$3 data
  n=$((n + 1)); name="$(printf '%03d' $n)-$name"
  if [[ -f $body ]]; then data=@$body; else data=$body; fi
  curl -sS -m 90 -o "$out/replies/$name.json" -w '%{http_code}' -H 'Content-Type: application/json' -X POST "$url" --data-binary "$data" \
    > "$out/replies/$name.status" || echo 000 > "$out/replies/$name.status"
  local code; code=$(grep -o '"code":"[^"]*"' "$out/replies/$name.json" 2>/dev/null | head -1 || true)
  step "$name -> $(cat "$out/replies/$name.status") $code"
  last=$out/replies/$name.json
}
psql_auth() { docker exec -i "$prefix-pg" psql -XtA -v ON_ERROR_STOP=1 -U postgres -d removal_authority "$@"; }
value() { node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1]))[process.argv[2]])' "$bodies/values.json" "$1"; }
headcopy() { psql_auth -c "select payload from triplex_removal.records where scope='$1' and record='head.json'" 2>/dev/null | head -c 300; }
answered() { local f=$1; shift; local c=0 v; for v in "$@"; do [[ -z $v ]] && continue; c=$((c + $(grep -c -- "$v" "$f" || true))); done; echo $c; }
wait_up() { for i in $(seq 1 120); do curl -sS -m 5 -o /dev/null "$1/health" && return 0; sleep 1; done; return 1; }
new_db() { # URL NAME SEALED
  local scope; scope=$(node -e 'console.log(JSON.stringify(JSON.stringify(["triplex-scope-v1","test","era3-stack6",require("crypto").randomUUID(),0])))')
  post "$1/v1/db/create" "{\"scope\":$scope,\"layout\":\"lean\",\"strictRecordClocks\":true}" "create-$2"
  db=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).db)' "$last")
  echo "$2 $db" >> "$out/dbs"
  post "$1/v2/db/$db/protection" "{\"attributes\":[\":v\"],\"sealed\":$3}" "protection-$2"
  post "$1/v2/db/$db/removal-per-account" '{}' "move-$2"
  [[ ${BOUNDARY:-log} == commit ]] && post "$1/v2/db/$db/removal-commit-boundary" '{}' "commit-boundary-$2"
  return 0
}
uri_of() { docker exec "$prefix-gw-r" sh -c 'printf %s "$DATOMIC_URI_TEMPLATE"' | sed "s/{db}/$1/"; }
backup() { # DB TAG
  local u; u=$(uri_of "$1")
  docker exec "$prefix-gw-r" sh -ceu "cd /opt/datomic 2>/dev/null || true; rm -rf /tmp/era3-backup-$2; exec bin/datomic -Xms64m -Xmx256m backup-db '$u' file:/tmp/era3-backup-$2" > "$out/backup-$2.log" 2>&1
  mkdir -p "$out/backup"; docker cp "$prefix-gw-r:/tmp/era3-backup-$2" "$out/backup/$2" > /dev/null
  step "backed up $2 ($1)"
}
restore_all() { # TAG:DB ...
  step "stop the gateways and the transactor; restore the data from the backups"
  for role in gw-w gw-r tx; do docker stop --time 12 "$prefix-$role" > /dev/null; done
  net=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$prefix-pg" | awk '{print $1}')
  local pair tag dbn u
  for pair in "$@"; do
    tag=${pair%%:*} dbn=${pair#*:}; u=$(uri_of_stopped "$dbn")
    docker create --name "$prefix-restore" --network "$net" --entrypoint /bin/sh "$pinned" -ceu \
      "cd /opt/datomic; exec bin/datomic -Xms96m -Xmx800m restore-db file:/tmp/era3-backup '$u'" > /dev/null
    docker cp "$out/backup/$tag" "$prefix-restore:/tmp/era3-backup" > /dev/null
    docker start -a "$prefix-restore" > "$out/restore-$tag.log" 2>&1; step "restore-db $tag exit $(docker inspect -f '{{.State.ExitCode}}' "$prefix-restore")"
    echo "restore $prefix-restore $(docker inspect --format '{{.Image}}' "$prefix-restore")" >> "$out/images-ran"
    docker rm -f "$prefix-restore" > /dev/null
  done
}
start_all() { docker start "$prefix-tx" > /dev/null; sleep 5; docker start "$prefix-gw-w" "$prefix-gw-r" > /dev/null; wait_up "$W"; wait_up "$R"; check_images "$1"; }
erase_subject() { echo "{\"commandId\":\"$1\",\"selectors\":[{\"entityId\":\"$2\"}]}"; }
reads() { # URL DB TAG VALUES...
  local u=$1 d=$2 tag=$3; shift 3
  post "$u/v1/db/$d/read" '{"entityIds":["acct/a/one"]}' "read-a1-$tag"; local c1; c1=$(answered "$last" "$@")
  post "$u/v1/db/$d/read" '{"entityIds":["acct/a/one"],"history":true}' "read-a1-history-$tag"; local c2; c2=$(answered "$last" "$@")
  step "RESULT $tag a1 values answered: current $c1, history $c2"
}

case $scenario in
journal-fleet)
  va=$(value a1) vb=$(value b1)
  new_db "$W" j1 "$sealed"; J1=$db
  uri_of "$J1" > "$out/tmp/uri-$J1"
  uri_of_stopped() { cat "$out/tmp/uri-$1"; }
  host_ack=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/trace"}}{{.Source}}{{end}}{{end}}' "$prefix-gw-w")/ack
  echo "$host_ack" > "$out/journal-dir"
  for s in a1 b1 c1; do post "$W/v1/db/$J1/transact" "$bodies/seed-$s.json" "seed-$s"; done
  backup "$J1" j1
  psql_auth -c "create table public.bk_r_j1 as select * from triplex_removal.records where scope='$J1'; create table public.bk_k_j1 as select * from triplex_removal.keys where scope='$J1';" > /dev/null
  post "$W/v2/db/$J1/erase" "$(erase_subject "rm-a1-$J1" acct/a/one)" "removal-a1-on-the-write-gateway"
  post "$R/v2/db/$J1/erase" "$(erase_subject "rm-b1-$J1" acct/b/one)" "removal-b1-on-the-read-gateway"
  sleep 3
  ls -la "$host_ack" > "$out/journal-files-before.log" 2>&1 || true
  for f in "$host_ack"/*.jsonl; do [[ -f $f ]] && sed "s#^#$(basename "$f") #" "$f" >> "$out/journal-before.log"; done
  step "journal files before the restore: $(ls "$host_ack" 2>/dev/null | tr '\n' ' ')lines $(cat "$host_ack"/*.jsonl 2>/dev/null | grep -c . || echo 0)"
  step "the read gateway leaves the fleet (stopped, never started again until the end)"
  docker stop --time 12 "$prefix-gw-r" > /dev/null
  step "stop the write gateway and the transactor; restore the data and the authority to the backup"
  for role in gw-w tx; do docker stop --time 12 "$prefix-$role" > /dev/null; done
  net=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$prefix-pg" | awk '{print $1}')
  u=$(uri_of_stopped "$J1")
  docker create --name "$prefix-restore" --network "$net" --entrypoint /bin/sh "$pinned" -ceu \
    "cd /opt/datomic; exec bin/datomic -Xms96m -Xmx800m restore-db file:/tmp/era3-backup '$u'" > /dev/null
  docker cp "$out/backup/j1" "$prefix-restore:/tmp/era3-backup" > /dev/null
  docker start -a "$prefix-restore" > "$out/restore-j1.log" 2>&1; step "restore-db j1 exit $(docker inspect -f '{{.State.ExitCode}}' "$prefix-restore")"
  docker rm -f "$prefix-restore" > /dev/null
  psql_auth -c "delete from triplex_removal.records where scope='$J1'; insert into triplex_removal.records select * from public.bk_r_j1; delete from triplex_removal.keys where scope='$J1'; insert into triplex_removal.keys select * from public.bk_k_j1;" > /dev/null
  since1=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  docker start "$prefix-tx" > /dev/null; sleep 5; docker start "$prefix-gw-w" > /dev/null; wait_up "$W"; sleep 3
  docker logs --since "$since1" "$prefix-gw-w" 2>&1 | grep -E "removal-start-check|removal-start-state" | sed "s/^/gw-w /" >> "$out/start-check-1.log" || true
  step "RESULT the write gateway alone after the restore names: $(grep -o 'rm-[ab]1-[A-Za-z0-9_-]*' "$out/start-check-1.log" | sort -u | tr '\n' ' ')"
  reads "$W" "$J1" "a1-after-the-restore" "$va"
  since1b=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  docker start "$prefix-gw-r" > /dev/null; wait_up "$R"; sleep 3; check_images restored
  docker logs --since "$since1b" "$prefix-gw-r" 2>&1 | grep -E "removal-start-check|removal-start-state" | sed "s/^/gw-r /" >> "$out/start-check-1b.log" || true
  step "RESULT the read gateway, back, names: $(grep -o 'rm-[ab]1-[A-Za-z0-9_-]*' "$out/start-check-1b.log" | sort -u | tr '\n' ' ')"
  post "$R/v1/db/$J1/read" '{"entityIds":["acct/b/one"]}' "read-b1-after-the-restore"; step "RESULT b1 after the restore: $(answered "$last" "$vb")"
  post "$W/v2/db/$J1/erase" "$(erase_subject "rm-a1-again-$J1" acct/a/one)" "step5-removal-a1-again"
  post "$W/v2/db/$J1/erase" "$(erase_subject "rm-b1-again-$J1" acct/b/one)" "step5-removal-b1-again"
  sleep 3
  reads "$R" "$J1" "a1-after-step-5" "$va"
  post "$R/v1/db/$J1/read" '{"entityIds":["acct/b/one"]}' "read-b1-after-step-5"; step "RESULT b1 after step 5: $(answered "$last" "$vb")"
  since2=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  docker restart --time 12 "$prefix-gw-w" "$prefix-gw-r" > /dev/null; wait_up "$W"; wait_up "$R"; sleep 3
  for g in gw-w gw-r; do docker logs --since "$since2" "$prefix-$g" 2>&1 | grep -E "removal-start-check|removal-start-state" | sed "s/^/$g /" >> "$out/start-check-2.log" || true; done
  step "RESULT start check after step 5 and a restart: $(grep -c RemovalAcknowledgedLost "$out/start-check-2.log" 2>/dev/null || echo 0) RemovalAcknowledgedLost lines"
  for f in "$host_ack"/*.jsonl; do [[ -f $f ]] && sed "s#^#$(basename "$f") #" "$f" >> "$out/journal-after.log"; done
  ;;
*) echo "unknown scenario $scenario" >&2; exit 2 ;;
esac
step "done"
