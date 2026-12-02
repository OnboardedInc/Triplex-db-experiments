#!/usr/bin/env bash
# [DX-CAT3RB] Why: run fresh fixtures against archived product source at the reviewed tree.
# Rejected: loading gateway code from a working tree while other cases are being edited.
set -euo pipefail
out=${1:?new evidence directory}
case ${2:?case name} in
  routes) fixture=review2_routes.clj ;;
  bounds) fixture=review2_bounds.clj ;;
  *) exit 2 ;;
esac
source lab/experiments/EXP-DX1/cat1/jvm-tools.sh
reviewed=2eddda71b17a1ed863cc2a1ca6c1a16a8220bcae
git diff --exit-code "$reviewed" HEAD -- packages/datomic/gateway/src packages/datomic/src/codec-spec.json
DX_CAT2_BASE=$reviewed
prepare_sources
git -C "$repo" rev-parse "$reviewed:packages/datomic/gateway/src" > "$out/gateway-tree"
cp "$repo/lab/experiments/EXP-DX1/cat1/$fixture" "$out/$fixture"
sha256sum "$out/$fixture" > "$out/case.sha256"
mkdir "$out/authority"
TX2_ATTRIBUTE_CATALOGUE=1 TX2_ATTRIBUTE_CATALOGUE_INCARNATION=review2 TX2_CROSS_INDEX=1 \
  DATOMIC_URI_TEMPLATE='datomic:mem://{db}' TRIPLEX_ERASURE_DIRECTORY="$out/authority" \
  run_clojure head "$out/$fixture"
