#!/usr/bin/env bash
# Loaded by the two runners after the engine has started their owned stack.
function run_sdk_write_cuts() {
  local target=$1
  local container=$2
  local gateway=$3
  local trial=$4
  mkdir "$target"
  git rev-parse HEAD > "$target/source"
  sha256sum lab/experiments/EXP-DX1/cat1/{sdk-writers.ts,sdk_cuts.clj,native_oracle.clj} > "$target/tape.sha256"
  docker inspect --format '{{.Id}} {{.Image}}' "$container" > "$target/container.txt"
  DATOMIC_URL="$gateway" TRIPLEX_DATOMIC_LAYOUT=lean node_modules/.bin/tsx lab/experiments/EXP-DX1/cat1/sdk-writers.ts \
    "$gateway" "$trial" "$target/cuts.json" > "$target/sdk.log" 2>&1 || return "$?"
  docker cp "$target/cuts.json" "$container:/run/cat2-sdk-cuts.json" || return "$?"
  docker cp lab/experiments/EXP-DX1/cat1/sdk_cuts.clj "$container:/run/cat2-sdk-cuts.clj" || return "$?"
  docker cp lab/experiments/EXP-DX1/cat1/native_oracle.clj "$container:/run/cat2-oracle.clj" || return "$?"
  docker exec -w /run -e DX_CAT2_SDK_CUTS=/run/cat2-sdk-cuts.json "$container" /opt/datomic/bin/run -Xms96m -Xmx400m -XX:+UseSerialGC \
    -Dclojure.main.report=stderr -i /run/cat2-oracle.clj /run/cat2-sdk-cuts.clj > "$target/compare.log" 2>&1
}
