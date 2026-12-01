#!/usr/bin/env bash
# [DX-ERA3 ninth review, part B question 8] J1, the fleet's acknowledgement journal: era2/gate.clj's ack-journal and
# ack-journal-fleet cases with TX2_REMOVAL_ACK_JOURNAL_DIR, every option off, per account and on the commit boundary,
# on this checkout's source. One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA3-j1 -- bash lab/experiments/EXP-DX1/era3/j1.sh NEW_ABSOLUTE_DIR
set -uo pipefail
out=${1:?absolute new output directory}
[[ $out == /* && ! -e $out ]] || { echo "j1.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "j1.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out/lab" "$out/src"
git -C "$repo" rev-parse HEAD > "$out/source"
cp -R "$repo/packages/datomic/gateway/src/." "$out/src/"; cp "$repo/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
cp "$x/wfix1/regression.clj" "$x/era2/gate.clj" "$out/lab/"
printf '%s\n' '(load-file "/lab/regression.clj") (load-file "/lab/gate.clj") (era2-gate/main)' > "$out/gate.clj"
status=0
for arm in off on commit; do
  env=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1 -e TRIPLEX_ERASURE_DIRECTORY=/tmp/era2-authority
       -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' -e DF01_RECORDED_PAGE=/tmp/recorded-page.json -e TX2_PROTECTION_UNSEALED_FOR_TESTS=1
       -e "ERA2_ONLY=ack-journal ack-journal-fleet" -e TX2_REMOVAL_ACK_JOURNAL_DIR=/tmp/era2-acks-dir -e TX2_GATEWAY_NAME=gate)
  [[ $arm == on || $arm == commit ]] && env+=(-e TX2_REMOVAL_PER_ACCOUNT=1)
  [[ $arm == commit ]] && env+=(-e TX2_REMOVAL_SUBJECT_CHECK=1 -e TX2_REMOVAL_COMMIT_BOUNDARY=1)
  docker run --rm --pull never --label tx2.holder=DX-ERA3 --name "tx2-dxera3-j1-$$-$arm" --memory 3g --cpus 2 \
    -v "$out/src:/opt/gateway/src:ro" -v "$out/codec-spec.json:/opt/spec/codec-spec.json:ro" -v "$out/lab:/lab:ro" -v "$out/gate.clj:/opt/run.clj:ro" \
    "${env[@]}" --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && java -Xmx2g -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
    > "$out/$arm.log" 2>&1 || status=1
  echo "J1 $arm $(grep -E '^ERA2_GATE' "$out/$arm.log" | tail -1)"; grep -E "^FAIL |ERA6_ACK" "$out/$arm.log" | cut -c1-400 | head -6
done
rm -rf "$out/src"
exit "$status"
