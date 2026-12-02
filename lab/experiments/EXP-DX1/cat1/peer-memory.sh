#!/usr/bin/env bash
# [DX-CAT2] Why: the single-peer membership checks need Datomic's physical commits and a controlled cache.
# Rejected: a mock database or a cold cache labelled as the steady-state cost tape.
set -euo pipefail
out=${1:?new evidence directory}
phase=${2:?cost or local}
[[ $phase == cost || $phase == local ]]
source lab/experiments/EXP-DX1/cat1/jvm-tools.sh
prepare_sources
fixtures="$repo/lab/experiments/EXP-DX1"
mkdir "$out/authority"
sha256sum "$fixtures/cat1"/{admission.clj,native_oracle.clj,writers.clj} "$fixtures/wfix1/regression.clj" > "$out/tape.sha256"
TX2_ATTRIBUTE_CATALOGUE=1 TX2_ATTRIBUTE_CATALOGUE_INCARNATION=cat2-memory DATOMIC_URI_TEMPLATE='datomic:mem://{db}' \
  TRIPLEX_ERASURE_DIRECTORY="$out/authority" DX_CAT2_WRITER_PHASE="$phase" \
  run_clojure head -i "$fixtures/wfix1/regression.clj" -i "$fixtures/cat1/admission.clj" \
  -i "$fixtures/cat1/native_oracle.clj" "$fixtures/cat1/writers.clj"
