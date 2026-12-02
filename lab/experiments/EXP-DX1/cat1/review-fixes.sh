#!/usr/bin/env bash
# [DX-CAT2] Why: run the two reviewers' cases against fresh independent JVMs and exact source bytes.
# Rejected: counting a cold-off namespace observation from an already enabled peer.
set -euo pipefail
out=${1:?new evidence directory}
source lab/experiments/EXP-DX1/cat1/jvm-tools.sh
prepare_sources
fixtures=lab/experiments/EXP-DX1
repo_cases="$repo/$fixtures/cat1"
fixture="$repo/$fixtures/wfix1/regression.clj"
sha256sum "$repo_cases"/{review_profile.clj,review_catalogue_b.clj,review-fixes.sh} "$fixture" > "$out/cases.sha256"
export DATOMIC_URI_TEMPLATE='datomic:mem://{db}' TX2_ATTRIBUTE_CATALOGUE_INCARNATION=review-fixes
for case_id in a b-off b-on; do
  mkdir "$out/authority-$case_id"
  export TRIPLEX_ERASURE_DIRECTORY="$out/authority-$case_id"
  status=0
  case $case_id in
    a) TX2_ATTRIBUTE_CATALOGUE=1 run_clojure head "$repo_cases/review_profile.clj" > "$out/$case_id.log" 2>&1 || status=$? ;;
    b-off) TX2_ATTRIBUTE_CATALOGUE=0 DX_CAT2RB_MODE=off run_clojure head -i "$fixture" "$repo_cases/review_catalogue_b.clj" > "$out/$case_id.log" 2>&1 || status=$? ;;
    b-on) TX2_ATTRIBUTE_CATALOGUE=1 DX_CAT2RB_MODE=on run_clojure head -i "$fixture" "$repo_cases/review_catalogue_b.clj" > "$out/$case_id.log" 2>&1 || status=$? ;;
  esac
  printf '%s\n' "$status" > "$out/$case_id.exit"
  [[ $status == 0 ]]
done
