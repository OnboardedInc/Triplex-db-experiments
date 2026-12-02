#!/usr/bin/env bash
# [DX-CAT2RB] Why: use exact product bytes, fresh authority and separate JVMs for each setting.
# Rejected: reporting an off namespace check after the enabled probe has loaded it.
set -eu -o pipefail
out=${1:?new absolute evidence directory}
[[ $out == /* && ! -e $out ]]
: "${DX_CAT2_JAVA:?Java 21 executable}" "${DX_CAT2_DATOMIC:?read-only Datomic distribution}"
repo=$(git rev-parse --show-toplevel)
target=$(git rev-parse 6b7c423bd^{commit})
fixture=lab/experiments/EXP-DX1/wfix1/regression.clj
review=lab/experiments/EXP-DX1/cat1/review_catalogue_b.clj
mkdir -p "$out"/{src,tmp,authority-off,authority-on}
date -u '+%FT%TZ' > "$out/started"
printf '%s\n' "$target" > "$out/source"
git archive "$target" packages/datomic/gateway/src packages/datomic/src/codec-spec.json "$fixture" | tar -xf - -C "$out/src"
cp "$repo/$review" "$repo/lab/verify/review_catalogue_b.sh" "$out"
cd "$out"
sha256sum review_catalogue_b.clj review_catalogue_b.sh "src/$fixture" \
  "$DX_CAT2_DATOMIC/datomic-transactor-pro-1.0.7745.jar" > inputs.sha256
"$DX_CAT2_JAVA" -version > java.log 2>&1
for mode in off on; do
  switch=0
  if [[ $mode == on ]]; then switch=1; fi
  status=0
  TX2_ATTRIBUTE_CATALOGUE=$switch TX2_ATTRIBUTE_CATALOGUE_INCARNATION=review-memory \
    TRIPLEX_ERASURE_DIRECTORY="$out/authority-$mode" DATOMIC_URI_TEMPLATE='datomic:mem://{db}' \
    DX_CAT2RB_MODE=$mode "$DX_CAT2_JAVA" -Xms128m -Xmx768m -XX:+UseSerialGC \
    -Ddatomic.objectCacheMax=160m -Ddatomic.memoryIndexMax=160m -Dclojure.main.report=stderr \
    -Djava.io.tmpdir="$out/tmp" -Dtriplex.codec.spec="$out/src/packages/datomic/src/codec-spec.json" \
    -cp "$DX_CAT2_DATOMIC/datomic-transactor-pro-1.0.7745.jar:$DX_CAT2_DATOMIC/lib/*:$DX_CAT2_DATOMIC/resources:$out/src/packages/datomic/gateway/src" \
    clojure.main -i "$DX_CAT2_DATOMIC/bin/bridge.clj" -i "$out/src/$fixture" "$out/review_catalogue_b.clj" \
    > "$mode.log" 2>&1 || status=$?
  printf '%s\n' "$status" > "$mode.exit"
  if [[ $status != 0 ]]; then exit "$status"; fi
done
