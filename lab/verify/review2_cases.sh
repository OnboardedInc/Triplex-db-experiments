#!/usr/bin/env bash
set -eu -o pipefail

# [DX-CAT3RA] Why: load exact product bytes with fresh memory databases and authority for each leg.
# Rejected: toggling the startup option for the ordinary on/off comparison in a warmed gateway.
out=${1:?new absolute evidence directory}
target=${2:?reviewed source ref}
mode=${3:?on, off, transition or retirement}
: "${REVIEW2_JAVA:?Java 21 executable}" "${REVIEW2_DATOMIC:?read-only Datomic distribution}"
[[ $out == /* && ! -e $out ]]
case $mode in
  on|transition|retirement) flag=1 ;;
  off) flag=0 ;;
  *) exit 2 ;;
esac
source=$(git rev-parse "$target^{commit}")
fixture=lab/experiments/EXP-DX1/wfix1/regression.clj
test=lab/experiments/EXP-DX1/cat1/review2_cases.clj
mkdir -p "$out"/{src,tmp,authority}
date -u '+%FT%TZ' > "$out/started"
printf '%s\n' "$source" > "$out/source"
git archive "$source" packages/datomic/gateway/src packages/datomic/src/codec-spec.json "$fixture" | tar -xf - -C "$out/src"
cp "$test" lab/verify/review2_cases.sh "$out"
cd "$out"
sha256sum review2_cases.clj review2_cases.sh "src/$fixture" \
  "$REVIEW2_DATOMIC/datomic-transactor-pro-1.0.7745.jar" "$REVIEW2_DATOMIC/bin/bridge.clj" > inputs.sha256
"$REVIEW2_JAVA" -version > java.log 2>&1
status=0
TX2_ATTRIBUTE_CATALOGUE="$flag" TX2_ATTRIBUTE_CATALOGUE_INCARNATION=review-memory \
  TX2_REMOVAL_PER_ACCOUNT=1 TX2_PROTECTION_SEALED_ONLY=1 \
  TRIPLEX_ERASURE_JDBC='' \
  TRIPLEX_ERASURE_DIRECTORY="$out/authority" DATOMIC_URI_TEMPLATE='datomic:mem://{db}' DX_CAT3RA_MODE="$mode" \
  "$REVIEW2_JAVA" -Xms128m -Xmx768m -XX:+UseSerialGC \
  -Ddatomic.objectCacheMax=160m -Ddatomic.memoryIndexMax=160m -Dclojure.main.report=stderr \
  -Djava.io.tmpdir="$out/tmp" -Dtriplex.codec.spec="$out/src/packages/datomic/src/codec-spec.json" \
  -cp "$REVIEW2_DATOMIC/datomic-transactor-pro-1.0.7745.jar:$REVIEW2_DATOMIC/lib/*:$REVIEW2_DATOMIC/resources:$out/src/packages/datomic/gateway/src" \
  clojure.main -i "$REVIEW2_DATOMIC/bin/bridge.clj" -i "$out/src/$fixture" "$out/review2_cases.clj" \
  > cases.log 2>&1 || status=$?
printf '%s\n' "$status" > cases.exit
tail -n 20 cases.log
exit "$status"
