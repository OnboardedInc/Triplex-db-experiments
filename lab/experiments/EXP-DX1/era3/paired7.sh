#!/usr/bin/env bash
# [DX-ERA3, seventh review] The paired native log (era2/paired.clj and wfix1/regression.clj, both taken from TOOLS_REF)
# on the one branch's head and on the two heads under review, each arm in its own container, and the comparison:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA3-paired -- \
#     bash lab/experiments/EXP-DX1/era3/paired7.sh NEW_ABSOLUTE_DIR ONE_REF A_REF B_REF TOOLS_REF
# Arms: one (twice) every option off; A and B every option off, per account (subject check), commit boundary; and the
# workload with a save that says nothing about its frame (PAIRED_SOURCELESS=1) on one, A and B with every option off.
# One ordinary heavy token; every container carries tx2.holder=DX-ERA3. Exits 0 exactly when era3/paired7_cmp.py finds
# every expected PAIRED7_ line present and identical (PAIRED7_VERDICT OK), else 1.
set -uo pipefail
out=${1:?absolute new output directory}; one=${2:?one}; a=${3:?A}; b=${4:?B}; tools=${5:?tools ref}
[[ $out == /* && ! -e $out ]] || { echo "paired7.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "paired7.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out/lab"
git -C "$repo" archive "$tools" lab/experiments/EXP-DX1/era2/paired.clj lab/experiments/EXP-DX1/wfix1/regression.clj | tar -x -C "$out/lab"
cp "$out/lab/lab/experiments/EXP-DX1/era2/paired.clj" "$out/lab/lab/experiments/EXP-DX1/wfix1/regression.clj" "$out/lab/"
for pair in one:$one a:$a b:$b; do
  k=${pair%%:*} c=${pair#*:}; mkdir -p "$out/$k"
  git -C "$repo" archive "$c" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/$k"
  git -C "$repo" rev-parse "$c" > "$out/$k/commit"
done
printf '%s\n' '(load-file "/lab/regression.clj") (load-file "/lab/paired.clj") (era2-paired/main)' > "$out/run.clj"
run() { # NAME TREE OPTION [ENV...]
  local name=$1 tree=$2 option=$3; shift 3
  local env=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1
             -e TRIPLEX_ERASURE_DIRECTORY=/tmp/era2-authority -e DATOMIC_URI_TEMPLATE='datomic:mem://{db}'
             -e DF01_RECORDED_PAGE=/tmp/recorded-page.json)
  [[ $option == subject || $option == commit ]] && env+=(-e TX2_REMOVAL_PER_ACCOUNT=1 -e TX2_REMOVAL_SUBJECT_CHECK=1)
  [[ $option == commit ]] && env+=(-e TX2_REMOVAL_COMMIT_BOUNDARY=1)
  for kv in "$@"; do env+=(-e "$kv"); done
  docker run --rm --pull never --label tx2.holder=DX-ERA3 --name "tx2-dxera3-paired-$$-$name" --memory 3g --cpus 2 \
    -v "$out/$tree/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$out/$tree/packages/datomic/src/codec-spec.json:/opt/spec/codec-spec.json:ro" \
    -v "$out/lab:/lab:ro" -v "$out/run.clj:/opt/run.clj:ro" "${env[@]}" --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
    > "$out/$name.log" 2>&1
  echo "PAIRED7_ARM $name $(grep -c '^ERA2_PAIRED ' "$out/$name.log") lines"
}
run one-1 one off; run one-2 one off
run a-off a off; run a-subject a subject; run a-commit a commit
run b-off b off; run b-subject b subject; run b-commit b commit
run sl-one one off PAIRED_SOURCELESS=1; run sl-a a off PAIRED_SOURCELESS=1; run sl-b b off PAIRED_SOURCELESS=1
echo "$image" > "$out/image"
python3 -I "$repo/lab/experiments/EXP-DX1/era3/paired7_cmp.py" "$out"; status=$?
rm -rf "$out/one/packages" "$out/a/packages" "$out/b/packages"
exit "$status"
