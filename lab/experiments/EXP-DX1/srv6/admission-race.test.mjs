import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const here = import.meta.dirname;
const out = process.argv[2];
assert(path.isAbsolute(out ?? ""), "Give an absolute new fixture directory");
fs.mkdirSync(out, { mode: 0o700 });
const source = execFileSync("git", ["-C", here, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const now = Number(execFileSync("date", ["+%s"], { encoding: "utf8" }));

function runCase(name, step, { nextSpend, marker = false, exit, starts = false }) {
  const root = path.join(out, name);
  fs.mkdirSync(root, { mode: 0o700 });
  const settings = path.join(root, "settings");
  const ledger = path.join(root, "ledger.json");
  const output = path.join(root, "output");
  fs.writeFileSync(ledger, JSON.stringify({ hosts: [{ role: "A", start: now - 3600 }],
    usage: { observedAt: now, percent: 1, resetsAt: now + 172800 } }), { mode: 0o600 });
  fs.writeFileSync(settings, [
    "SESSION=srv6", "MACHINE=A", `COMMIT=${source}`, "RELEASE_TAG=v9.9.9-rc1", `OUT_ROOT=${output}`,
    `SRV6_LEDGER=${ledger}`, "PRICE_PER_HOUR=1.09", "STOP_NEW_STEP=36", "DELETE_AT=39", "CLEANUP_MINUTES=30",
  ].join("\n") + "\n", { mode: 0o600 });
  const result = spawnSync(process.execPath, ["--require", path.join(here, "admission-standin.cjs"),
    path.join(here, "session.mjs"), step, "first-dispatch", "--settings", settings], {
    env: { ...process.env, SRV6_ADMISSION_FIXTURE: JSON.stringify({ source, settings, ledger, output, now, nextSpend, marker }) },
    encoding: "utf8", timeout: 12_000,
  });
  const log = (result.stdout ?? "") + (result.stderr ?? "");
  fs.writeFileSync(path.join(root, "dispatch.log"), log);
  assert.equal(log.includes("first-dispatch worker started"), starts, log);
  assert.equal(log.includes("second order fits the spend forecast"), step === "loss-order" && exit === 0, log);
  assert.equal(result.status, exit, result.error?.message ?? log);
  const first = JSON.parse(fs.readFileSync(path.join(output, "dispatch", "A", "first-dispatch", "run-record.json")));
  const digest = createHash("sha256").update(fs.readFileSync(settings)).digest("hex");
  assert.equal(first.end.exit, exit);
  assert.equal(first.controller, source);
  assert.equal(first.settingsSha256, digest);
  const stopFile = path.join(output, "STOP-DELETE-NOW");
  assert.equal(fs.existsSync(stopFile), marker);
  if (marker) {
    const stop = JSON.parse(fs.readFileSync(stopFile));
    assert.deepEqual([stop.source, stop.controller, stop.settingsSha256, stop.machine, stop.tag],
      [source, source, digest, "A", "second-dispatch"]);
    assert.match(log, /second dispatch finished with STOP-DELETE-NOW before first took the lock/);
    console.log(`[fixture] ${step}: second dispatch set STOP-DELETE-NOW; first exited 99 without ${step === "loss-order" ? "clearance" : "a worker"}`);
  }
}

test("stage cannot launch after a second dispatch publishes the marker", () => {
  runCase("stage-cutoff", "stage", { nextSpend: 39, marker: true, exit: 99 });
});
test("loss-order cannot approve after a second dispatch publishes the marker", () => {
  runCase("clearance-cutoff", "loss-order", { nextSpend: 39, marker: true, exit: 99 });
});
test("stage reprices a newer ledger when no deletion marker exists", () => {
  runCase("stage-repriced", "stage", { nextSpend: 36.1, exit: 98 });
});
test("an admitted stage launches and completes", () => {
  runCase("stage-admitted", "stage", { exit: 0, starts: true });
});
