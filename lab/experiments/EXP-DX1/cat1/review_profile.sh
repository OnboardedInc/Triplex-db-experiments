#!/usr/bin/env bash
# [DX-CAT2RA] Why: bind the independent cases to the gateway tree at the reviewed commit.
# Rejected: changing the catalogue birth or submitting raw row operations to simulate the disabled gateway.
set -euo pipefail
out=${1:?new evidence directory}
source lab/experiments/EXP-DX1/cat1/jvm-tools.sh
reviewed=6b7c423bdfd979a18c33bdb73d39115d2647db8e
git diff --exit-code "$reviewed" HEAD -- packages/datomic/gateway/src packages/datomic/src/codec-spec.json
prepare_sources
git -C "$repo" rev-parse "$reviewed" > "$out/reviewed"
git -C "$repo" rev-parse "$reviewed:packages/datomic/gateway/src" > "$out/gateway-tree"
fixture="$repo/lab/experiments/EXP-DX1/cat1/review_profile.clj"
mkdir "$out/authority"
sha256sum "$fixture" > "$out/case.sha256"
TX2_ATTRIBUTE_CATALOGUE=1 TX2_ATTRIBUTE_CATALOGUE_INCARNATION=review-profile \
  DATOMIC_URI_TEMPLATE='datomic:mem://{db}' TRIPLEX_ERASURE_DIRECTORY="$out/authority" \
  run_clojure head "$fixture"
