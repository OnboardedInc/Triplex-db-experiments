import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const [step, source, settings, out, driver] = process.argv.slice(2);
assert(["catalogue", "catalogue-pair"].includes(step) && /^[a-f0-9]{40}$/.test(source) &&
  [settings, out, driver].every(value => path.isAbsolute(value)));
const run = (...args) => execFileSync("bash", [driver, ...args, source, settings, out], { stdio: "inherit" });
const hash = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const baseline = path.join(out, "off-off.json");
const frozen = path.join(out, "margin.json");
const comparison = path.join(out, "on-off.json");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
const binding = { source, settingsSha256: hash(settings) };
const distinct = arms => new Set(arms.map(arm => arm.copy)).size === arms.length;
function readArms(file, modes) {
  const arms = read(file);
  assert(Array.isArray(arms) && arms.length === modes.length && distinct(arms));
  for (const [index, arm] of arms.entries()) {
    assert(arm.source === source && arm.settingsSha256 === binding.settingsSha256 && arm.mode === modes[index] &&
      typeof arm.copy === "string" && arm.copy.length > 0 && arm.readers === 256 && arm.facts === 10 &&
      Number.isSafeInteger(arm.n) && arm.n >= 500 && Number.isFinite(arm.p50Ms) &&
      arm.p50Ms > 0 && Number.isFinite(arm.p99Ms) && arm.p99Ms >= arm.p50Ms &&
      /^[a-f0-9]{64}$/.test(arm.tapeSha256) && /^[a-f0-9]{64}$/.test(arm.sealSha256));
  }
  assert(arms.every(arm => arm.tapeSha256 === arms[0].tapeSha256 && arm.sealSha256 === arms[0].sealSha256));
  return arms;
}
if (step === "catalogue") {
  run("prepare");
} else {
  // [DX-SRV6] Why: freeze calibration before launching the first catalogue-on cell.
  // Rejected: widening the accepted difference after observing the candidate.
  for (const file of [baseline, frozen, comparison]) assert(!fs.existsSync(file), "Use a fresh pair evidence directory");
  run("off-off");
  const off = readArms(baseline, Array(6).fill("off"));
  assert(!fs.existsSync(comparison));
  const differences = [0, 2, 4].map(index => Math.abs(off[index].p99Ms - off[index + 1].p99Ms));
  const marginMs = Math.max(1, Math.ceil(Math.max(...differences)));
  const seal = { ...binding, offOffSha256: hash(baseline), differences, marginMs };
  write(frozen, seal);
  console.log(`[srv6] catalogue margin frozen at ${marginMs} ms`);
  run("approve-margin");
  assert.deepEqual(read(frozen), seal);
  assert.equal(hash(baseline), seal.offOffSha256);
  assert(!fs.existsSync(comparison));
  run("on-off");
  assert.deepEqual(read(frozen), seal);
  assert.equal(hash(baseline), seal.offOffSha256);
  const paired = readArms(comparison, ["on", "off", "off", "on", "on", "off"]);
  assert(distinct([...off, ...paired]) && paired.every(arm =>
    arm.tapeSha256 === off[0].tapeSha256 && arm.sealSha256 === off[0].sealSha256));
  const deltasMs = [0, 2, 4].map(index => {
    const pair = paired.slice(index, index + 2);
    return pair.find(arm => arm.mode === "on").p99Ms - pair.find(arm => arm.mode === "off").p99Ms;
  });
  // Enumerate every three-pair bootstrap resample. This interval describes
  // variation across the measured pairs, including their randomized tape clocks.
  const resamples = deltasMs.flatMap(a => deltasMs.flatMap(b => deltasMs.map(c => (a + b + c) / 3))).sort((a, b) => a - b);
  const intervalMs = [resamples[Math.floor(resamples.length * 0.025)], resamples[Math.ceil(resamples.length * 0.975) - 1]];
  write(path.join(out, "comparison.json"), { ...seal, onOffSha256: hash(comparison), deltasMs, intervalMs,
    meanDeltaMs: deltasMs.reduce((sum, n) => sum + n, 0) / deltasMs.length,
    arms: paired.map(({ mode, p50Ms, p99Ms, n }) => ({ mode, p50Ms, p99Ms, n })),
  });
}
