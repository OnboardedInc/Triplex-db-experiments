#!/usr/bin/env bash
# [DX-RT1 second pass] s3/idents.sh with the 13 writer settings the merge agent's readiness check names (base, server,
# server-wide, server-wide-hints, serial-retire, owner-head, questions, prefetch, several, create, index, accounts,
# import) plus s3's several-serial: 14 settings. The five settings the readiness page names without their variables are
# defined here as written below. Compare two outputs with s3/compare-idents.py.
#   DOCKER_HOST=<lab VM socket> node lab/bin/heavy.mjs --label X -- \
#     bash lab/experiments/EXP-DX1/rt1/idents14.sh <gateway src dir> <out.jsonl>
# One line per setting: {"setting": ..., "idents": {...}} from s3/idents.clj. Compare two trees with s3/compare-idents.py.
set -euo pipefail
: "${DOCKER_HOST:?set DOCKER_HOST to the lab VM socket}"
src=$(cd "${1:?gateway src dir}" && pwd)
out=${2:?out.jsonl}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
image=${DX_S3_IMAGE:-tx2-datomic:dx-real2-production}
name=tx2-dxrt1-idents-$$
: > "$out"
# The server card's writer settings, then the options on top; "several" sets the new option.
server="TX2_SUBJECT_SAVE=1 TX2_SUBJECT_NUMERIC_OWNER=1 TX2_SUBJECT_ORDERED_IDS=1"
settings=(
  "base:TX2_SUBJECT_SAVE=0"
  "server:$server"
  "server-wide:$server TX2_SUBJECT_WIDE=1"
  "server-wide-hints:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_HINTS=1 TX2_GENERAL_PREFETCH=1"
  "serial-retire:$server TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1"
  "owner-head:$server TX2_SUBJECT_OWNER_HEAD=1"
  "questions:$server TX2_ID_LISTS=1 TX2_SWEEP=1"
  "prefetch:$server TX2_READ_PREFETCH=1"
  "several:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1"
  "several-serial:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_NARROW_REVISION=1 TX2_SUBJECT_REUSE_PREDECESSOR=1 TX2_SUBJECT_APPEND_RETIREMENT=1"
  "create:$server TX2_SUBJECT_WIDE=1 TX2_SUBJECT_SEVERAL_OWNERS=1 TX2_SUBJECT_CREATE=1"
  "index:$server TX2_CROSS_INDEX=1 TX2_INDEX_HINTS=1"
  "accounts:$server TX2_ACCOUNT_CLAIMS=1"
  "import:$server TX2_IMPORT_WHOLE_SUBJECT=1 TX2_IMPORT_PIPELINE=1"
)
for entry in "${settings[@]}"; do
  label=${entry%%:*} envs=()
  for kv in ${entry#*:}; do envs+=(-e "$kv"); done
  line=$(docker run --rm --name "$name" --pull never --memory 1500m "${envs[@]}" \
    -e TX2_PREDECESSOR_LOOKUP=1 -e TRIPLEX_TRACE_LEVEL=off \
    -v "$src:/opt/gateway/src:ro" -v "$repo/packages/datomic/src/codec-spec.json:/opt/gateway/codec-spec.json:ro" \
    -v "$here/../s3/idents.clj:/opt/s3/idents.clj:ro" --entrypoint /bin/bash "$image" -c \
    'cd /opt/datomic && java -Xmx1g -XX:+UseSerialGC -Dtriplex.codec.spec=/opt/gateway/codec-spec.json -cp "/opt/gateway/src:$(bin/classpath)" clojure.main /opt/s3/idents.clj 2>&1' \
    | grep '^DX-S3_IDENTS ' | cut -d' ' -f2-)
  [[ -n $line ]] || { echo "idents.sh: no output for $label" >&2; exit 1; }
  printf '{"setting":"%s","idents":%s}\n' "$label" "$line" >> "$out"
  echo "DX-S3_IDENTS_DONE $label $(printf '%s' "$line" | wc -c | tr -d ' ') bytes"
done
