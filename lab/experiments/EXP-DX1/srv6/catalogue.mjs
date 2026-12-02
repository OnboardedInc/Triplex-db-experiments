import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const label = "save-path cost on an unadmitted copy";
const defaultMarginMs = 2;
const maximumIntervalWidthMs = 2;
const firstUseOffers = 500;
const firstUseNames = firstUseOffers / 10;
const phases = ["hot", "firstUse"];
const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--describe") {
  console.log(`[srv6] parsed ${label}; NOT READY; fixed 2 ms margin; 10% first-use tape`);
  process.exit(0);
}
const [source, settings, out, driver] = args;
assert(args.length === 4 && /^[a-f0-9]{40}$/.test(source) &&
  [settings, out, driver].every(value => path.isAbsolute(value)));

const baseline = path.join(out, "off-off.json");
const frozen = path.join(out, "margin.json");
const comparison = path.join(out, "on-off.json");
const result = path.join(out, "comparison.json");
for (const file of [baseline, frozen, comparison, result])
  assert(!fs.existsSync(file), "Use a fresh pair evidence directory");

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const hash = file => sha(fs.readFileSync(file));
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
const settingsBytes = fs.readFileSync(settings);
const suppliedMargin = /^SRV6_CATALOGUE_MARGIN_MS=([^\n]*)$/m.exec(settingsBytes.toString())?.[1];
assert(suppliedMargin === undefined || /^\d+(\.\d+)?$/.test(suppliedMargin), "Use a numeric, owner-approved margin");
const marginMs = suppliedMargin === undefined ? defaultMarginMs : Number(suppliedMargin);
assert(Number.isFinite(marginMs) && marginMs > 0);
const binding = { label, runId: randomUUID(), source, settingsSha256: sha(settingsBytes) };
const run = phase => execFileSync("bash", [driver, phase, source, settings, out], {
  stdio: "inherit", env: { ...process.env, SRV6_COST_LABEL: label, SRV6_COST_RUN: binding.runId },
});
const digest = /^[a-f0-9]{64}$/;
const distinct = (arms, key) => new Set(arms.map(arm => arm[key])).size === arms.length;
const names = fields => {
  assert(Array.isArray(fields) && fields.every(field => typeof field === "string" && field.length > 0));
  assert.equal(new Set(fields).size, fields.length, "Duplicate field in observed set");
  return fields.slice().sort();
};

function checkPhase(cell, phase, mode) {
  assert(digest.test(cell.tapeSha256) && Number.isSafeInteger(cell.offers) && cell.offers === cell.n &&
    cell.n >= 500 && Number.isFinite(cell.p50Ms) && cell.p50Ms > 0 &&
    Number.isFinite(cell.p99Ms) && cell.p99Ms >= cell.p50Ms);
  const [setupEnd, start, end] = [cell.setupEndedAt, cell.startedAt, cell.endedAt].map(Date.parse);
  assert(Number.isFinite(setupEnd) && setupEnd <= start && start < end, "Setup must be outside timed offers");
  const expected = names(cell.tapeFields), before = names(cell.seenBefore), after = names(cell.seenAfter);
  const newNames = expected.filter(name => !before.includes(name));
  const required = phase === "hot" ? 0 : firstUseNames;
  assert(expected.length >= 10 && before.every(name => expected.includes(name)));
  assert.deepEqual(after, expected);
  assert.equal(newNames.length, required);
  assert.equal(cell.newNameOffers, required);
  assert.equal(cell.atomicFirstUses, mode === "on" ? required : 0);
  if (phase === "firstUse") assert.equal(cell.offers, firstUseOffers);
  assert(Number.isFinite(cell.quiet?.p99Ms) && cell.quiet.p99Ms > 0 &&
    Number.isSafeInteger(cell.quiet.n) && cell.quiet.n > 0);
}

function readArms(file, modes) {
  const arms = read(file);
  assert(Array.isArray(arms) && arms.length === modes.length && distinct(arms, "copy") && distinct(arms, "slot"));
  for (const [i, arm] of arms.entries()) {
    for (const [key, value] of Object.entries(binding)) assert.equal(arm[key], value);
    assert(arm.mode === modes[i] && typeof arm.copy === "string" && arm.copy &&
      typeof arm.slot === "string" && arm.slot && arm.readers === 256 && arm.facts === 10 &&
      arm.perAccount === true && arm.synchronous === true && arm.declarations === 0 &&
      arm.readinessStart === "NOT READY" && arm.readinessEnd === "NOT READY" && arm.readinessTransitions === 0 &&
      digest.test(arm.sealSha256) && Number.isSafeInteger(arm.cut) && arm.cut > 0);
    for (const phase of phases) checkPhase(arm[phase], phase, arm.mode);
    assert.notEqual(arm.hot.tapeSha256, arm.firstUse.tapeSha256);
    assert(Date.parse(arm.hot.endedAt) <= Date.parse(arm.firstUse.setupEndedAt));
    assert(arm.firstUse.tapeFields.every(field => !arm.hot.tapeFields.includes(field) ||
      arm.firstUse.seenBefore.includes(field)), "A hot name cannot be new in the later tape");
  }
  return arms;
}

function assertMatched(arms) {
  const first = arms[0];
  for (const arm of arms) {
    assert.equal(arm.sealSha256, first.sealSha256);
    assert.equal(arm.cut, first.cut);
    for (const phase of phases) {
      const [a, b] = [arm[phase], first[phase]];
      assert.equal(a.tapeSha256, b.tapeSha256);
      assert.equal(a.offers, b.offers);
      assert.deepEqual(names(a.tapeFields), names(b.tapeFields));
      assert.deepEqual(names(a.seenBefore), names(b.seenBefore));
    }
  }
}
const pairOffsets = [0, 2, 4];
const changes = (arms, phase, chronological) => pairOffsets.map(i => {
  const [a, b] = arms.slice(i, i + 2);
  const delta = a[phase].p99Ms - b[phase].p99Ms;
  return chronological || a.mode === "on" ? delta : -delta;
});

// [DX-SRV6] Why: separate the owner's cost bar from observed repeatability.
// Rejected: increasing the tolerated cost when the off/off run is noisy.
write(frozen, { ...binding, marginMs, maximumIntervalWidthMs });
console.log(`[srv6] ${label}; fixed margin ${marginMs} ms before calibration`);
run("off-off");
const off = readArms(baseline, Array(6).fill("off"));
assertMatched(off);
const noise = Object.fromEntries(phases.map(phase => [phase, changes(off, phase, true).map(Math.abs)]));
const calibration = { ...binding, offOffSha256: hash(baseline), spreadsMs: noise };
const calibrationPath = path.join(out, "calibration.json");
write(calibrationPath, calibration);
const calibrationSha256 = hash(calibrationPath);
assert(!fs.existsSync(comparison));
run("on-off");
assert.deepEqual(read(frozen), { ...binding, marginMs, maximumIntervalWidthMs });
assert.equal(hash(baseline), calibration.offOffSha256);
assert.equal(hash(calibrationPath), calibrationSha256);
const paired = readArms(comparison, ["on", "off", "off", "on", "on", "off"]);
const all = [...off, ...paired];
assert(distinct(all, "copy") && distinct(all, "slot"));
assertMatched(all);
const timed = Object.fromEntries(phases.map(phase => {
  const deltasMs = changes(paired, phase, false);
  const offOffSpreadMs = Math.max(...noise[phase]);
  const samples = deltasMs.flatMap(a => deltasMs.flatMap(b => deltasMs.map(c => (a + b + c) / 3))).sort((a, b) => a - b);
  const intervalMs = [samples[Math.floor(samples.length * 0.025)], samples[Math.ceil(samples.length * 0.975) - 1]];
  const [lower, upper] = intervalMs;
  const limit = Math.max(marginMs, offOffSpreadMs);
  let reading = "inconclusive";
  if (upper - lower <= maximumIntervalWidthMs) {
    if (lower > limit && deltasMs.every(delta => delta > limit)) reading = "meaningful cost observed";
    else if (upper <= marginMs && offOffSpreadMs <= marginMs) reading = "within margin";
  }
  return [phase, { deltasMs, offOffSpreadMs, intervalMs, reading,
    arms: paired.map(arm => {
      const { p50Ms, p99Ms, n, quiet, newNameOffers } = arm[phase];
      return { mode: arm.mode, p50Ms, p99Ms, n, quiet, newNameOffers };
    }),
  }];
}));
write(result, { ...binding, marginMs, maximumIntervalWidthMs, calibrationSha256, onOffSha256: hash(comparison), ...timed });
