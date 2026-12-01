#!/usr/bin/env bash
# [DX-ERA7, the ninth review's V2, V3 and V8] era7/options.clj on two gateway sources (ONE_REF, HEAD_REF), in-memory
# Datomic, the file removal authority, in two settings: every option off (`off`), and the replay rule's and the stamp
# requirement's permissions on (`rule`: TX2_REMOVAL_REPLAY_RULE=1 TX2_REMOVAL_STAMP_REQUIRED=1). Then
# era7/options_cmp.py: with every option off both sources answer alike, and the head shows each fix. One ordinary heavy
# token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA7-options -- \
#     bash lab/experiments/EXP-DX1/era7/options.sh NEW_ABSOLUTE_DIR ONE_REF HEAD_REF
set -uo pipefail
out=${1:?absolute new output directory}; one=${2:?one ref}; head=${3:?head ref}
[[ $out == /* && ! -e $out ]] || { echo "options.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd); x=$repo/lab/experiments/EXP-DX1
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "options.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out"
{ echo "one $(git -C "$repo" rev-parse "$one")"; echo "head $(git -C "$repo" rev-parse "$head")"; echo "tests $(git -C "$repo" rev-parse HEAD)"; } > "$out/refs"
trap 'rm -rf "$out/tree-one" "$out/tree-head"' EXIT
for side in one head; do
  ref=$([[ $side == one ]] && echo "$one" || echo "$head"); mkdir -p "$out/tree-$side"
  git -C "$repo" archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/tree-$side"
done
for setting in off rule; do
  env=(-e TX2_PREDECESSOR_LOOKUP=1 -e TRIPLEX_TRACE_LEVEL=off -e TRIPLEX_ERASURE_DIRECTORY=/tmp/era7-authority)
  [[ $setting == rule ]] && env+=(-e TX2_REMOVAL_REPLAY_RULE=1 -e TX2_REMOVAL_STAMP_REQUIRED=1)
  for side in one head; do
    echo "== $setting $side $(date '+%H:%M:%S')"
    docker run --rm --name "tx2-dxera7-options-$$-$side-$setting" --label tx2.holder=DX-ERA7 --pull never --memory 1500m "${env[@]}" \
      -v "$out/tree-$side/packages/datomic/gateway/src:/opt/gateway/src:ro" -v "$out/tree-$side/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
      -v "$x/wfix1/regression.clj:/lab/regression.clj:ro" -v "$x/b2-keys/paired.clj:/lab/paired.clj:ro" -v "$x/era7/options.clj:/era7/options.clj:ro" \
      --entrypoint /bin/bash "$image" -c \
      'cd /opt/datomic && java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "/opt/gateway/src:$(bin/classpath)" clojure.main -e "(load-file \"/lab/regression.clj\") (load-file \"/lab/paired.clj\") (load-file \"/era7/options.clj\")" 2>&1' > "$out/$side-$setting.log"
    grep -h '^ERA7_OPT' "$out/$side-$setting.log" | cut -c1-400
  done
done
python3 -I "$x/era7/options_cmp.py" "$out"
