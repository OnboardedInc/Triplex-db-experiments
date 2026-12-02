#!/usr/bin/env bash
# [DX-CAT2] Why: the native memory and compiler gates can use an owned host workspace.
# Rejected: starting Java in the read-only Datomic extraction or reserving a live slot for an in-memory comparator.
function prepare_sources() {
  repo=$(git rev-parse --show-toplevel)
  : "${DX_CAT2_JAVA:?Java 21 executable in the assigned evidence directory}"
  : "${DX_CAT2_DATOMIC:?pinned Datomic distribution, read only}"
  [[ $out == /* && ! -e $out ]]
  mkdir -p "$out"/{base,head,tmp}
  base=${DX_CAT2_BASE:-a974a12b6}
  git rev-parse "$base" HEAD > "$out/refs"
  date -u '+%FT%TZ' > "$out/started"
  for side in base head; do
    ref=HEAD
    if [[ $side == base ]]; then ref=$base; fi
    git archive "$ref" packages/datomic/gateway/src packages/datomic/src/codec-spec.json | tar -x -C "$out/$side"
  done
  "$DX_CAT2_JAVA" -version > "$out/java.log" 2>&1
  sha256sum "$DX_CAT2_DATOMIC/datomic-transactor-pro-1.0.7745.jar" > "$out/runtime.sha256"
  cd "$out"
}

function run_clojure() {
  local side=$1
  shift
  local launch=("$DX_CAT2_JAVA" -Xms128m -Xmx768m -XX:+UseSerialGC
    -Ddatomic.objectCacheMax=160m -Ddatomic.memoryIndexMax=160m \
    -Dclojure.main.report=stderr -Djava.io.tmpdir="$out/tmp" \
    -Dtriplex.codec.spec="$out/$side/packages/datomic/src/codec-spec.json" \
    -cp "$DX_CAT2_DATOMIC/datomic-transactor-pro-1.0.7745.jar:$DX_CAT2_DATOMIC/lib/*:$DX_CAT2_DATOMIC/resources:$out/$side/packages/datomic/gateway/src" \
    clojure.main -i "$DX_CAT2_DATOMIC/bin/bridge.clj" "$@")
  if [[ ${DX_CAT2_JVM_EXEC:-0} == 1 ]]; then exec "${launch[@]}"; fi
  "${launch[@]}"
}
