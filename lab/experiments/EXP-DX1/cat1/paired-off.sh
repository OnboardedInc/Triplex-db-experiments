#!/usr/bin/env bash
# [DX-CAT2] Why: use the existing paired native log/reply tape from two source trees in the same Datomic build.
# Rejected: comparing uncontrolled native timestamps or including the catalogue in either arm.
set -euo pipefail
out=${1:?new evidence directory}
source lab/experiments/EXP-DX1/cat1/jvm-tools.sh
prepare_sources
fixtures="$repo/lab/experiments/EXP-DX1"
printf '%s\n' '(era2-paired/main)' '(shutdown-agents)' '(System/exit 0)' > "$out/run.clj"
sha256sum "$fixtures"/{wfix1/regression.clj,era2/paired.clj} > "$out/tape.sha256"
for side in base-a base-b head; do
  source=head
  if [[ $side != head ]]; then source=base; fi
  mkdir -p "$out/authority-$side"
  DATOMIC_URI_TEMPLATE='datomic:mem://{db}' TRIPLEX_ERASURE_DIRECTORY="$out/authority-$side" \
    DF01_RECORDED_PAGE="$out/authority-$side/recorded.json" TX2_ATTRIBUTE_CATALOGUE=0 \
    TX2_REMOVAL_PER_ACCOUNT=0 TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1 \
    run_clojure "$source" -i "$fixtures/wfix1/regression.clj" -i "$fixtures/era2/paired.clj" "$out/run.clj" \
    > "$out/$side.log" 2>&1
  rg '^ERA2_PAIRED ' "$out/$side.log" > "$out/$side.native"
  rg '^ERA2_PAIRED_REPLIES ' "$out/$side.log" > "$out/$side.replies"
  [[ $(wc -l < "$out/$side.native") == 2 && $(wc -l < "$out/$side.replies") == 2 ]]
done
cmp "$out/base-a.native" "$out/base-b.native"
cmp "$out/base-a.replies" "$out/base-b.replies"
cmp "$out/base-a.native" "$out/head.native"
cmp "$out/base-a.replies" "$out/head.replies"
echo 'DX-CAT2 paired option-off: both native log summaries and reply streams byte-equal'
python3 -I "$fixtures/cat1/compare_authority.py" "$out" --controlled
