#!/usr/bin/env bash
# [DX-ERA3 ninth review, part A question 1] The load review's identity check after a served start (DX-LR1R
# lr1/review1/idents-served.clj, taken from LR1R_REF): serve! first, a fresh gateway's first requests over HTTP, then
# every triplex.gateway variable holding a triplex keyword, a 64-hex string or quoted code, and the stored functions
# actually installed per scope. On ONE_REF and HEAD_REF's gateway source (mounted, no image built), in b2-keys/gate.sh's
# eleven writer settings plus import; the comparison per setting. One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA3-idents9 -- \
#     bash lab/experiments/EXP-DX1/era3/idents9.sh NEW_ABSOLUTE_DIR ONE_REF HEAD_REF LR1R_REF
# Exits 0 exactly when era3/idents9_cmp.py finds every setting clean (IDENTS9_VERDICT OK); new keys pass unless
# IDENTS_NO_NEW_KEYS=1.
set -uo pipefail
out=${1:?absolute new output directory}; one=${2:?one ref}; headref=${3:?head ref}; lr1r=${4:?LR1R ref}
[[ $out == /* && ! -e $out ]] || { echo "idents9.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "idents9.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out/review" "$out/tmp"
git -C "$repo" archive "$lr1r" lab/experiments/EXP-DX1/lr1/review1 | tar -x -C "$out/tmp"
cp "$out/tmp/lab/experiments/EXP-DX1/lr1/review1/"*.clj "$out/review/"; rm -rf "$out/tmp"
{ echo "one $(git -C "$repo" rev-parse "$one")"; echo "head $(git -C "$repo" rev-parse "$headref")"; echo "lr1r $(git -C "$repo" rev-parse "$lr1r")"; } > "$out/refs"
server="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1"
settings=("base:TX2_SUBJECT_SAVE=0" "server:$server" "server-wide:$server TX2_SUBJECT_WIDE=1"
  "server-wide-hints:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_HINTS=1 TX2_GENERAL_PREFETCH=1"
  "serial-retire:$server TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1"
  "owner-head:$server TX2_SUBJECT_OWNER_HEAD=1" "several:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1"
  "create:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
  "questions:$server TX2_ID_LISTS=1 TX2_SWEEP=1" "index:$server TX2_CROSS_INDEX=1"
  "accounts:$server TX2_SUBJECT_WIDE=1 TX2_ACCOUNT_CLAIMS=1"
  "import:$server TX2_IMPORT_WHOLE_SUBJECT=1 TX2_READ_SET_BOUND=1")
printf '%s\n' '(load-file "/review/idents-served.clj")' > "$out/run.clj"
for side in one head; do
  ref=$one; [[ $side == head ]] && ref=$headref
  mkdir -p "$out/src-$side"; git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/src-$side"
  for entry in "${settings[@]}"; do
    label=${entry%%:*}; envs=(); for kv in ${entry#*:}; do envs+=(-e "$kv"); done
    docker run --rm --pull never --name "tx2-dxera3-idents9-$$-$side-$label" --label tx2.holder=DX-ERA3 --memory 3g --cpus 2 \
      -v "$out/review:/review:ro" -v "$out/run.clj:/opt/run.clj:ro" \
      -v "$out/src-$side/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$out/src-$side/packages/datomic/src/codec-spec.json:/opt/spec/codec-spec.json:ro" \
      -e TRIPLEX_ERASURE_DIRECTORY=/tmp/lr1r-authority -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' "${envs[@]}" \
      --entrypoint /bin/bash "$image" -c \
      'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
      > "$out/$side-$label.log" 2>&1
    echo "IDENTS9 $side $label exit $? $(grep -c '^DX-S3_IDENTS\|^LR1R_STORED' "$out/$side-$label.log") lines"
  done
  rm -rf "$out/src-$side"
done
python3 -I "$repo/lab/experiments/EXP-DX1/era3/idents9_cmp.py" "$out"; status=$?
exit "$status"
