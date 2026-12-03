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
node "$here/admission-race.test.mjs" "$out/admission-race"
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
fixture finish "$((now - 34 * 3600))"
fixture deletion "$((now - 37 * 3600))"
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
if (step === "catalogue-pair") assert.equal(record.label, "save-path cost on an unadmitted copy");
assert.equal(record.admission.allow, code === "0");
assert(Date.parse(record.end.at) >= Date.parse(record.startedAt));
JS
}
for step in stage publish removal commits catalogue-pair q1 q2 q3 loss-order; do
  check "$step" "$step" A ok 0
  check "$step" "$step-refused" A costly 98
done
check loss loss A pair 0
check loss loss-b B pair-b 0
check loss loss-refused A costly-pair 98
check finish finish A finish 0
check finish finish-cutoff A deletion 99
for role in A B; do
  archive_out=$out/finish-body-$role
  mkdir "$archive_out"
  printf 'fresh nested evidence\n' > "$archive_out/trace.tar.gz"
  printf 'old readiness\n' > "$archive_out/deletion-ready.json"
  bash "$here/../srv2/finish.sh" "$archive_out" "$role"
  archive=$archive_out/srv2-$role-evidence.tar.gz
  [[ $(tar -xOzf "$archive" ./trace.tar.gz) == 'fresh nested evidence' ]]
  [[ $(tar -tzf "$archive") == $'./\n./trace.tar.gz' ]]
  node - "$archive_out" "$role" <<'JS'
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const [out, role] = process.argv.slice(2);
const name = "srv2-" + role + "-evidence.tar.gz";
const sha = createHash("sha256").update(fs.readFileSync(out + "/" + name)).digest("hex");
const ready = JSON.parse(fs.readFileSync(out + "/deletion-ready.json", "utf8"));
assert.deepEqual([ready.machine, ready.archive, ready.sha256], [role, name, sha]);
assert.equal(fs.readFileSync(out + "/SHA256SUMS", "utf8"), sha + "  " + name + "\n");
JS
done
check stage stage-cutoff A deletion 99
node - "$out/deletion/toy/STOP-DELETE-NOW" "$source" "$out/deletion.settings" <<'JS'
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const [file, source, settings] = process.argv.slice(2);
const marker = JSON.parse(fs.readFileSync(file, "utf8"));
assert.equal(marker.source, source);
assert.equal(marker.controller, source);
assert.equal(marker.settingsSha256, createHash("sha256").update(fs.readFileSync(settings)).digest("hex"));
assert.equal(marker.step, "finish");
assert.equal(marker.tag, "finish-cutoff");
assert.deepEqual(marker.live, ["A"]);
assert(marker.projectedDelete >= marker.deleteAt && marker.deleteAt === 39);
console.log("[srv6] deletion cutoff wrote the timer marker and blocked both launches");
JS
node - "$out/costly-pair/toy/dispatch/A/loss-refused/run-record.json" <<'JS'
const assert = require("node:assert/strict");
const rec = require(process.argv[2]);
assert.deepEqual(rec.admission.live, ["A", "B"]);
assert(rec.admission.elapsed < 36);
const extra = rec.admission.projected - rec.admission.elapsed;
assert(extra > 10.30 && extra <= 10.35500001);
console.log("[srv6] two-machine forecast includes both running clocks and A's final cleanup");
JS

status=0
run catalogue removed ok > "$out/catalogue-removed.log" 2>&1 || status=$?
[[ $status == 1 && ! -e $out/ok/toy/dispatch/A/removed ]]
printf '[srv6] obsolete catalogue history step refused\n'

cat > "$out/fixture-driver.sh" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
node - "$@" <<'JS'
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const path = require("node:path");
const [phase, source, settings, out] = process.argv.slice(2);
const label = "save-path cost on an unadmitted copy";
const output = name => path.join(out, name + ".json");
const read = name => JSON.parse(fs.readFileSync(output(name), "utf8"));
const calibration = phase === "off-off";
assert.equal(read("margin").marginMs, 2);
assert.equal(process.env.SRV6_COST_LABEL, label);
if (!calibration) assert.deepEqual(read("calibration").spreadsMs.hot, [1, 1, 1]);
const modes = calibration ? Array(6).fill("off") : ["on", "off", "off", "on", "on", "off"];
const variant = process.env.SRV6_TOY_VARIANT;
const hot = calibration ? [50, 51, 50, 49, 49, 50] :
  variant === "wide" ? [48, 50, 50, 52, 55, 49] : [51, 50, 50, 52, 49, 49];
const firstUse = calibration ? [52, 53, 52, 51, 51, 52] : [56, 52, 52, 57, 57, 52];
const time = Date.now();
const names = Array.from({ length: 10 }, (_, index) => ":fixture/base-" + index);
const newNames = Array.from({ length: 50 }, (_, index) => ":fixture/new-" + index);
const makeCell = (p99Ms, mode, fresh) => {
  const start = time + (fresh ? 100 : 0);
  const tapeFields = fresh ? [...names, ...newNames] : names;
  return { p50Ms: 9, p99Ms, n: 500, offers: 500, quiet: { p99Ms: 25, n: 50 },
    tapeSha256: (fresh ? "d" : "a").repeat(64), tapeFields, seenBefore: names, seenAfter: tapeFields,
    newNameOffers: fresh ? 50 : 0, atomicFirstUses: fresh && mode === "on" ? 50 : 0,
    setupEndedAt: new Date(start - 1).toISOString(), startedAt: new Date(start).toISOString(), endedAt: new Date(start + 10).toISOString(),
  };
};
const arms = modes.map((mode, index) => ({
  label, runId: process.env.SRV6_COST_RUN, source,
  settingsSha256: createHash("sha256").update(fs.readFileSync(settings)).digest("hex"),
  mode, copy: phase + "-" + index, slot: phase + "-" + index, readers: 256, facts: 10,
  perAccount: true, synchronous: true, declarations: 0, readinessStart: "NOT READY", readinessEnd: "NOT READY", readinessTransitions: 0,
  sealSha256: "b".repeat(64), cut: 42, hot: makeCell(hot[index], mode, false),
  firstUse: makeCell(firstUse[index], mode, true),
}));
if (!calibration && variant === "tape") arms[0].hot.tapeSha256 = "c".repeat(64);
if (!calibration && variant === "name") arms[0].hot.seenBefore = names.slice(1);
if (!calibration && variant === "ready") arms[0].readinessTransitions = 2;
fs.writeFileSync(output(phase), JSON.stringify(arms), { flag: "wx" });
JS
SH
for variant in repeat wide tape name ready; do
  mkdir "$out/$variant"
  status=0
  SRV6_TOY_VARIANT=$variant node "$here/catalogue.mjs" "$source" "$out/ok.settings" "$out/$variant" "$out/fixture-driver.sh" \
    > "$out/catalogue-$variant.log" 2>&1 || status=$?
  case $variant in
    repeat|wide) [[ $status == 0 && -s $out/$variant/comparison.json ]];;
    *) [[ $status == 1 && ! -e $out/$variant/comparison.json ]];;
  esac
done
cat "$out/catalogue-repeat.log"
node - "$out/repeat/comparison.json" "$out/wide/comparison.json" <<'JS'
const assert = require("node:assert/strict");
const record = require(process.argv[2]), wide = require(process.argv[3]);
assert.equal(record.marginMs, 2);
assert.deepEqual(record.hot.deltasMs, [1, 2, 0]);
assert.deepEqual(record.hot.intervalMs, [0, 2]);
assert.equal(record.hot.offOffSpreadMs, 1);
assert.equal(record.hot.reading, "within margin");
assert.deepEqual(record.firstUse.deltasMs, [4, 5, 5]);
assert.equal(record.firstUse.reading, "meaningful cost observed");
assert.equal(wide.hot.reading, "inconclusive");
console.log("[srv6] toy save-path cost on an unadmitted copy: fixed 2 ms, off/off spread 1 ms, wide interval inconclusive");
console.log("[srv6] toy save-path cost on an unadmitted copy: changed tape, missing seeded name and READY state refused");
JS
