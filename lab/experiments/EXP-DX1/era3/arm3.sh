#!/usr/bin/env bash
# [DX-ERA3 ninth review, part A question 5] The builder's gate arm `switch-iii-override-gate-off` as first written (the
# whole database-wide gate, every option off, the replay rule off) on the flipped copy of switch (iii) with the test
# override, and the same arm on the unflipped source. When both fail the same checks, the failures are the rule's own
# cases with the rule off, not switch (iii). era2/gate.clj and the source from this checkout. One ordinary heavy token:
#   DOCKER_HOST=unix://<lab VM socket> node lab/bin/heavy.mjs --label DX-ERA3-arm3 -- \
#     bash lab/experiments/EXP-DX1/era3/arm3.sh NEW_ABSOLUTE_DIR
set -uo pipefail
out=${1:?absolute new output directory}
[[ $out == /* && ! -e $out ]] || { echo "arm3.sh: give a new absolute output directory" >&2; exit 2; }
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM docker socket}"
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
x=$repo/lab/experiments/EXP-DX1
image=${DX_ERA3_IMAGE_ID:-sha256:21a67288007d1647ad12136acef23ff23c733a911b54695835a36440bc7a08be}
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]] || { echo "arm3.sh: image $image not present" >&2; exit 2; }
mkdir -p "$out/lab" "$out/plain/src" "$out/flip/src"
git -C "$repo" rev-parse HEAD > "$out/source"
git -C "$repo" status --porcelain -- packages/datomic/gateway lab/experiments/EXP-DX1/era2 > "$out/dirty"
cp -R "$repo/packages/datomic/gateway/src/." "$out/plain/src/"; cp -R "$repo/packages/datomic/gateway/src/." "$out/flip/src/"
cp "$repo/packages/datomic/src/codec-spec.json" "$out/codec-spec.json"
cp "$x/wfix1/regression.clj" "$x/era2/gate.clj" "$out/lab/"
f=$out/flip/src/triplex/gateway/removal_commit.clj
grep -qxF "(def protection-sealed-only-default false)" "$f" || { echo "arm3.sh: the switch line is not in removal_commit.clj" >&2; exit 2; }
perl -pi -e 's/^\(def protection-sealed-only-default false\)$/(def protection-sealed-only-default true)/' "$f"
grep -qxF "(def protection-sealed-only-default true)" "$f" || { echo "arm3.sh: the flip was not written" >&2; exit 2; }
printf '%s\n' '(load-file "/lab/regression.clj") (load-file "/lab/gate.clj") (era2-gate/main)' > "$out/gate.clj"
status=0
for arm in plain flip; do
  env=(-e TX2_SUBJECT_SAVE=1 -e TX2_SUBJECT_NUMERIC_OWNER=1 -e TX2_SUBJECT_ORDERED_IDS=1
       -e TRIPLEX_ERASURE_DIRECTORY=/tmp/era2-authority -e 'DATOMIC_URI_TEMPLATE=datomic:mem://{db}' -e DF01_RECORDED_PAGE=/tmp/recorded-page.json
       -e TX2_PROTECTION_UNSEALED_FOR_TESTS=1)
  [[ $arm == flip ]] && env+=(-e ERA2_EXPECT_SEALED_ONLY=true)
  started=$(date +%s)
  docker run --rm --pull never --label tx2.holder=DX-ERA3 --name "tx2-dxera3-arm3-$$-$arm" --memory 3g --cpus 2 \
    -v "$out/$arm/src:/opt/gateway/src:ro" -v "$out/codec-spec.json:/opt/spec/codec-spec.json:ro" -v "$out/lab:/lab:ro" -v "$out/gate.clj:/opt/run.clj:ro" \
    "${env[@]}" --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && java -Xmx2g -Ddatomic.objectCacheMax=256m -Ddatomic.memoryIndexMax=256m -Dtriplex.codec.spec=/opt/spec/codec-spec.json -cp "$(DATOMIC_EXT_CLASSPATH=/opt/gateway/src bin/classpath)" clojure.main /opt/run.clj' \
    > "$out/$arm.log" 2>&1 || status=1
  echo "$arm seconds $(( $(date +%s) - started ))"
  grep -E "^ERA2_GATE|ERA2_SUMMARY|SUMMARY" "$out/$arm.log" | tail -3 | cut -c1-400
done
# the failing checks by name, each arm
for arm in plain flip; do grep -E "^FAIL " "$out/$arm.log" | sed -E 's/[0-9]{4,}//g' | cut -c1-160 | sort | uniq -c > "$out/$arm.failures"; echo "$arm failures: $(wc -l < "$out/$arm.failures")"; done
if diff "$out/plain.failures" "$out/flip.failures" > "$out/failures.diff"; then echo "ARM3 the same failing checks on both"; else echo "ARM3 the failing checks differ"; cat "$out/failures.diff" | head -20; fi
rm -rf "$out/plain/src" "$out/flip/src"
exit "$status"
