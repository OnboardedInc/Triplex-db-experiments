#!/usr/bin/env bash
# [DX-ERA6, the load hook's second commit; lr1/REVIEW-1.md Q8 point 3] Stored-function identities with each removal
# option on, after a served start (the load fix's lr1/review1/idents-served.clj: serve!, a fresh gateway's first
# requests, then every identity variable and every installed function), on the one branch REF and on COMMIT; and
# removal-commit's stored function loaded at start against at the first removal (era6/commit-fn-order.clj). A copy of
# era3/idents7.sh's container (the reviewer's file is left as it is). One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA2-idents-removal -- \
#     bash lab/experiments/EXP-DX1/era6/idents-removal.sh NEW_ABSOLUTE_DIR REF COMMIT
set -uo pipefail
out=${1:?absolute new output directory}; ref=${2:?reference commit}; this=${3:?commit}
[[ $out == /* && ! -e $out ]] || { echo "idents-removal.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd); x=$repo/lab/experiments/EXP-DX1
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "image $image not present" >&2; exit 2; }
mkdir -p "$out"
server="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1"
settings=(
  "per-account:$server TX2_REMOVAL_PER_ACCOUNT=1"
  "subject-check:$server TX2_REMOVAL_PER_ACCOUNT=1 TX2_REMOVAL_SUBJECT_CHECK=1"
  "worker:$server TX2_REMOVAL_WORKER_COMPLETE_MS=30000"
)
tree() { local c=$1; mkdir -p "$out/tree-$c"; git -C "$repo" archive "$c" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tree-$c"; }
run() { # COMMIT NAME FILE ENV...
  local c=$1 name=$2 file=$3; shift 3; local envs=(); for kv in "$@"; do envs+=(-e "$kv"); done
  docker run --rm --name "tx2-dxera2-idr-$$-$name" --label tx2.holder=DX-ERA2 --pull never --memory 1500m "${envs[@]}" \
    -e TX2_PREDECESSOR_LOOKUP=1 -e TRIPLEX_TRACE_LEVEL=off -e DATOMIC_URI_TEMPLATE='datomic:mem://{db}' -e TRIPLEX_ERASURE_DIRECTORY=/tmp/era6-authority \
    -v "$out/tree-$c/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$out/tree-$c/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
    -v "$x/lr1/review1:/review:ro" -v "$x/era6:/era6:ro" --entrypoint /bin/bash "$image" -c \
    "cd /opt/datomic && java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp \"/opt/gateway/src:\$(bin/classpath)\" clojure.main $file 2>&1" > "$out/$name.log"
}
r=$(git -C "$repo" rev-parse --short=9 "$ref"); t=$(git -C "$repo" rev-parse --short=9 "$this")
tree "$r"; tree "$t"
for entry in "${settings[@]}"; do
  s=${entry%%:*}
  run "$r" "base-$s" /review/idents-served.clj ${entry#*:}
  run "$t" "this-$s" /review/idents-served.clj ${entry#*:}
done
for o in start first-removal; do run "$t" "fn-$o" /era6/commit-fn-order.clj ORDER=$o; done
python3 -I - "$out" <<'PY'
import json, sys, os
out = sys.argv[1]; ok = True
def line(path, prefix):
    for l in open(path, errors="replace"):
        if l.startswith(prefix): return l.rstrip("\n").split(" ", 1)[1]
    return None
for s in ["per-account", "subject-check", "worker"]:
    b = line(f"{out}/base-{s}.log", "DX-S3_IDENTS "); p = line(f"{out}/this-{s}.log", "DX-S3_IDENTS ")
    if not b or not p: print("ERA6_IDENTS_REMOVAL", s, "dump missing"); ok = False; continue
    b, p = json.loads(b), json.loads(p)
    differ = sorted(k for k in b if k in p and b[k] != p[k]); missing = sorted(k for k in b if k not in p)
    new = sorted(k for k in p if k not in b)
    newns = sorted(set(k.split("/")[0] for k in new))
    stored = {}
    for side in ["base", "this"]:
        for l in open(f"{out}/{side}-{s}.log", errors="replace"):
            if l.startswith("LR1R_STORED "):
                _, layout, js = l.rstrip("\n").split(" ", 2); stored.setdefault(layout, {})[side] = json.loads(js)
    sd = []
    for layout, v in sorted(stored.items()):
        x, y = v.get("base", {}), v.get("this", {})
        d = sorted(k for k in x if k in y and x[k] != y[k]); m = sorted(k for k in x if k not in y); n = sorted(k for k in y if k not in x)
        sd.append(f"{layout} {len(x)}/{len(y)} differ {len(d)} missing {len(m)} new {n}")
        ok = ok and not d and not m
    print("ERA6_IDENTS_REMOVAL", s, f"vars {len(b)} base, {len(p)} this; equal {len(b) - len(differ) - len(missing)}; differ {differ}; missing {missing}; new {len(new)} in {newns} | stored: " + "; ".join(sd))
    ok = ok and not differ and not missing
fs = {o: line(f"{out}/fn-{o}.log", "ERA6_COMMIT_FN ") for o in ["start", "first-removal"]}
same = fs["start"] is not None and fs["first-removal"] is not None and fs["start"].split(" ", 1)[1] == fs["first-removal"].split(" ", 1)[1]
print("ERA6_COMMIT_FN_ORDER", "identical" if same else "DIFFERENT", fs)
ok = ok and same
print("ERA6_IDENTS_REMOVAL_SUMMARY", "OK" if ok else "MISMATCH")
sys.exit(0 if ok else 1)
PY
st=$?; rm -rf "$out/tree-$r" "$out/tree-$t"; exit $st
