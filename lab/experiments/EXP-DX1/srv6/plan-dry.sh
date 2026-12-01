#!/usr/bin/env bash
# [DX-SRV6] Why: exercise each paid path's dispatch with a fresh toy ledger and use the production parser.
# Rejected: starting an engine or contacting a service to check shell options.
set -euo pipefail
out=${1:?new absolute evidence directory}
[[ $out == /* && ! -e $out ]] || exit 2
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
cd "$repo"
mkdir -m 700 "$out"
source=$(git rev-parse HEAD)
printf '%s\n' "$source" > "$out/source"
for script in "$here"/*.sh "$here/../srv2/session.sh"; do bash -n "$script"; done
for file in "$here"/*.mjs "$here/../hasync1"/{pair,sunday,sunday-config,sunday-case,sunday-traffic}.ts \
  "$here/../srv4/protect/"{stack,run}.ts "$here/../v01/run.ts"; do
  node --no-warnings --experimental-transform-types --check "$file"
done
now=$(date +%s)
fixture() {
  local kind=$1 a=$2 b=${3:-} role=${4:-A}
  printf '{"hosts":[{"role":"A","start":%s,"timerVerified":true}%s]}\n' "$a" "$b" > "$out/$kind.ledger"
  cat > "$out/$kind.settings" <<SETTINGS
SESSION=srv6
MACHINE=$role
COMMIT=$source
OUT_ROOT=/toy
DRY_ROOT=$out/$kind
SRV6_LEDGER=$out/$kind.ledger
PRICE_PER_HOUR=1.09
SPEND_BEFORE=0
STOP_NEW_STEP=36
DELETE_AT=39
CLEANUP_MINUTES=30
MACHINE_A_STARTED=$a
CARD_PARTS=2
PUBLISH_BESIDE=1
SETTINGS
}
fixture ok "$now"
fixture costly "$((now - 34 * 3600))"
fixture pair "$((now - 3600))" ',{"role":"B","start":'"$now"',"timerVerified":true}'
fixture pair-b "$((now - 3600))" ',{"role":"B","start":'"$now"',"timerVerified":true}' B
fixture costly-pair "$((now - 20 * 3600))" ',{"role":"B","start":'"$((now - 10 * 3600))"',"timerVerified":true}'
fixture finish "$((now - 37 * 3600))"
run() { node "$here/session.mjs" "$1" "$2" --settings "$out/$3.settings" --dry-run; }
check() {
  local step=$1 tag=$2 role=$3 fixture=$4 expected=$5 status=0
  run "$step" "$tag" "$fixture" > "$out/$tag.log" 2>&1 || status=$?
  cat "$out/$tag.log"
  [[ $status == "$expected" ]]
  node - "$out/$fixture/toy/dispatch/$role/$tag/run-record.json" "$step" "$tag" "$expected" "$source" <<'JS'
const assert = require("node:assert/strict");
const [file, step, tag, code, source] = process.argv.slice(2);
const record = require(file);
assert(record.dry && record.step === step && record.tag === tag && record.end.exit === Number(code));
assert(record.source === source && record.controller === source && /^[0-9a-f]{64}$/.test(record.settingsSha256));
assert.equal(record.admission.allow, code === "0");
assert(Date.parse(record.end.at) >= Date.parse(record.startedAt));
JS
}
for step in stage catalogue publish removal commits catalogue-pair q1 q2 q3 loss-order; do
  check "$step" "$step" A ok 0
  check "$step" "$step-refused" A costly 98
done
check loss loss A pair 0
check loss loss-b B pair-b 0
check loss loss-refused A costly-pair 98
check finish finish A finish 0
node - "$out/costly-pair/toy/dispatch/A/loss-refused/run-record.json" <<'JS'
const assert = require("node:assert/strict");
const rec = require(process.argv[2]);
assert.deepEqual(rec.admission.live, ["A", "B"]);
assert(rec.admission.elapsed < 36);
assert(Math.abs(rec.admission.projected - rec.admission.elapsed - 9.81) < 0.000001);
console.log("[srv6] two-machine forecast adds USD 9.81 (work and both cleanup clocks)");
JS
