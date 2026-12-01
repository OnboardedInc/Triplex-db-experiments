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
[[ -z $(git status --porcelain) ]]
printf '%s\n' "$source" > "$out/source"
for script in "$here"/*.sh "$here/../srv2/session.sh"; do bash -n "$script"; done
for file in "$here"/*.mjs "$here/notice-probe.ts" "$here/../actv-lazy/join/held-server.ts" "$here/../hasync1"/{pair,sunday,sunday-config,sunday-case,sunday-traffic}.ts \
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
fixture costly-pair "$((now - 30 * 3600))" ',{"role":"B","start":'"$now"',"timerVerified":true}'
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
const extra = rec.admission.projected - rec.admission.elapsed;
assert(extra > 10.30 && extra <= 10.35500001);
console.log("[srv6] two-machine forecast includes both running clocks and A's final cleanup");
JS

cat > "$out/fixture-driver.sh" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
node - "$@" <<'JS'
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const path = require("node:path");
const [phase, source, settings, out] = process.argv.slice(2);
const output = name => path.join(out, name + ".json");
const read = name => JSON.parse(fs.readFileSync(output(name), "utf8"));
if (phase === "approve-margin") {
  assert.equal(read("margin").marginMs, 3);
  assert(!fs.existsSync(output("on-off")));
  process.exit(0);
}
const calibration = phase === "off-off";
if (!calibration) assert.equal(read("margin").marginMs, 3);
const modes = calibration ? Array(6).fill("off") : ["on", "off", "off", "on", "on", "off"];
const p99 = calibration ? [50, 52, 50, 47, 49, 50] : [51, 50, 50, 52, 49, 49];
const arms = modes.map((mode, index) => ({
  source, settingsSha256: createHash("sha256").update(fs.readFileSync(settings)).digest("hex"),
  mode, copy: phase + "-" + index, readers: 256, facts: 10, n: 500, p50Ms: 9, p99Ms: p99[index],
  tapeSha256: "a".repeat(64), sealSha256: "b".repeat(64),
}));
if (process.env.SRV6_TOY_MISMATCH && !calibration) arms[0].tapeSha256 = "c".repeat(64);
fs.writeFileSync(output(phase), JSON.stringify(arms), { flag: "wx" });
JS
SH
mkdir "$out/repeat" "$out/repeat-mismatch"
node "$here/catalogue.mjs" catalogue-pair "$source" "$out/ok.settings" "$out/repeat" "$out/fixture-driver.sh" > "$out/catalogue-repeat.log"
cat "$out/catalogue-repeat.log"
status=0
SRV6_TOY_MISMATCH=1 node "$here/catalogue.mjs" catalogue-pair "$source" "$out/ok.settings" "$out/repeat-mismatch" "$out/fixture-driver.sh" \
  > "$out/catalogue-mismatch.log" 2>&1 || status=$?
[[ $status == 1 && ! -e $out/repeat-mismatch/comparison.json ]]
node - "$out/repeat/comparison.json" <<'JS'
const assert = require("node:assert/strict");
const record = require(process.argv[2]);
assert.equal(record.marginMs, 3);
assert.deepEqual(record.deltasMs, [1, 2, 0]);
assert.deepEqual(record.intervalMs, [0, 2]);
assert.equal(record.meanDeltaMs, 1);
console.log("[srv6] toy catalogue: 3 ms frozen, deltas 1/2/0 ms, mismatched tape refused");
JS
