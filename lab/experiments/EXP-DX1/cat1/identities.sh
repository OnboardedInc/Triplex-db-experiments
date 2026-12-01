#!/usr/bin/env bash
# [DX-CAT2] Why: collect all installer namespaces in one fresh JVM per source and setting, with the same runtime.
# Rejected: a masked comparison of generated symbols or an inventory from an earlier head.
set -euo pipefail
out=${1:?new evidence directory}
source lab/experiments/EXP-DX1/cat1/jvm-tools.sh
prepare_sources
# Keep the canonical collector and the common namespace load order. In the enabled arm load the optional
# namespace after the existing installers so discovery also covers its vars.
awk '/^\(let \[gateway-ns/ {print "(when (= \"1\" (System/getenv \"TX2_ATTRIBUTE_CATALOGUE\")) (require (quote triplex.gateway.catalogue-write)))"} {print}' \
  "$repo/lab/experiments/EXP-DX1/th1/full-idents.clj" > "$out/collector.clj"
sha256sum "$repo/lab/experiments/EXP-DX1/th1/full-idents.clj" "$out/collector.clj" > "$out/collector.sha256"
server="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1"
settings=(
  "off:TX2_PREDECESSOR_LOOKUP=0 TX2_SUBJECT_SAVE=0"
  "base:TX2_SUBJECT_SAVE=0"
  "server:$server"
  "server-wide:$server TX2_SUBJECT_WIDE=1"
  "server-wide-hints:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_HINTS=1 TX2_GENERAL_PREFETCH=1"
  "serial-retire:$server TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1"
  "owner-head:$server TX2_SUBJECT_OWNER_HEAD=1"
  "questions:$server TX2_ID_LISTS=1 TX2_SWEEP=1"
  "prefetch:$server TX2_READ_PREFETCH=1"
  "several:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1"
  "create:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
  "index:$server TX2_CROSS_INDEX=1 TX2_INDEX_HINTS=1"
  "accounts:$server TX2_ACCOUNT_CLAIMS=1"
  "import:$server TX2_IMPORT_WHOLE_SUBJECT=1 TX2_IMPORT_PIPELINE=1"
)
for arm in "${settings[@]}"; do
  name=${arm%%:*}
  if [[ -n ${DX_CAT2_ID_SETTINGS:-} && " $DX_CAT2_ID_SETTINGS " != *" $name "* ]]; then continue; fi
  printf '%s\n' "$name" >> "$out/settings"
  for side in base off on; do
    source=head
    switch=0
    if [[ $side == base ]]; then source=base; fi
    if [[ $side == on ]]; then switch=1; fi
    (
      export TX2_PREDECESSOR_LOOKUP=1 TX2_REMOVAL_PER_ACCOUNT=0 TRIPLEX_TRACE_LEVEL=off TX2_ATTRIBUTE_CATALOGUE=$switch
      for setting in ${arm#*:}; do export "$setting"; done
      run_clojure "$source" "$out/collector.clj" >> "$out/$name-$side.log" 2>&1
    )
  done
done
python3 -I "$repo/lab/experiments/EXP-DX1/cat1/compare_identities.py" "$out"
