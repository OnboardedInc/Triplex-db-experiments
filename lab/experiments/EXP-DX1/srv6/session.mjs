import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { releaseProfile } from "../../../../profiles/v0.1.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../../..");
const dx = "lab/experiments/EXP-DX1";
const rows = {
  stage: [40, 1, "stage"],
  publish: [100, 1, "p1"],
  removal: [100, 1, "removal"],
  commits: [120, 1, "commits"],
  "catalogue-pair": [290, 1, "catalogue-pair"],
  q1: [100, 1, "q1"],
  q2: [130, 1, "q2"],
  q3: [170, 1, "q3"],
  "loss-order": [240, 2, null],
  loss: [240, 2, "loss"],
  finish: [30, 1, "finish"],
};
const optional = ["q1", "q2", "q3", "catalogue-pair"];
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    settings: { type: "string" },
    "dry-run": { type: "boolean" },
  },
});
const [step, tag] = positionals;
assert(positionals.length === 2 && Object.hasOwn(rows, step) && /^[a-z0-9][a-z0-9-]{0,63}$/.test(tag ?? ""),
  "usage: session.mjs STEP TAG --settings FILE [--dry-run]");
const [minutes, machines, legacyStep] = rows[step];
const dry = values["dry-run"] === true;
assert(values.settings && path.isAbsolute(values.settings), "Give an absolute private settings file");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
const settingsBytes = fs.readFileSync(values.settings);
const settings = Object.create(null);
for (const line of settingsBytes.toString().split("\n").filter(line => line && !line.startsWith("#"))) {
  const m = /^([A-Z][A-Z0-9_]*)=([A-Za-z0-9_./:,+@=-]*)$/.exec(line);
  assert(m, "Settings must be KEY=plain-value");
  assert(!Object.hasOwn(settings, m[1]), "Settings contain a duplicate key");
  settings[m[1]] = m[2];
}
assert(settings.SESSION === "srv6" && ["A", "B"].includes(settings.MACHINE));
assert.match(settings.COMMIT ?? "", /^[a-f0-9]{40}$/);
assert(settings.PRICE_PER_HOUR === "1.09" && settings.CLEANUP_MINUTES === "30" &&
  settings.STOP_NEW_STEP === "36" && settings.DELETE_AT === "39", "Use the plan's fixed limits");
const rate = Number(settings.PRICE_PER_HOUR);
const booking = Number(settings.STOP_NEW_STEP);
const deleteAt = Number(settings.DELETE_AT);
const reserveMinutes = Number(settings.CLEANUP_MINUTES);
for (const key of ["OUT_ROOT", "SRV6_LEDGER"]) assert(path.isAbsolute(settings[key] ?? ""), `Missing absolute ${key}`);
const outRoot = dry ? path.resolve(settings.DRY_ROOT, "." + settings.OUT_ROOT) : settings.OUT_ROOT;
if (dry) assert(path.isAbsolute(settings.DRY_ROOT ?? ""));
else {
  assert(process.platform === "linux" && process.getuid() === 0, "Server mode requires root on Linux");
  for (const file of [values.settings, settings.SRV6_LEDGER]) {
    const stat = fs.lstatSync(file);
    assert(stat.isFile() && stat.uid === 0 && (stat.mode & 0o077) === 0, "Use a root-owned private file");
  }
  if (step !== "finish") {
    // [DX-SRV7] Why: validate the tag before constructing its full Git ref.
    // Rejected: selecting a specific release candidate in the driver.
    assert.match(settings.RELEASE_TAG ?? "", /^v[0-9]+\.[0-9]+\.[0-9]+-rc[1-9][0-9]*$/, "Set RELEASE_TAG in the private settings");
    assert(git("rev-parse", "HEAD") === settings.COMMIT &&
      git("rev-parse", "--verify", `refs/tags/${settings.RELEASE_TAG}^{commit}`) === settings.COMMIT, "Run from the release candidate checkout");
    git("merge-base", "--is-ancestor", settings.COMMIT, "origin/exp/DX-INT1");
    assert(!git("status", "--porcelain"), "Use a clean release checkout");
    assert(fs.readFileSync("/run/srv4-self-delete/verified", "utf8").trim() === "HTTP 200");
    execFileSync("systemctl", ["is-active", "--quiet", "srv4-self-delete.timer"]);
  }
}
const now = () => Math.floor(Date.now() / 1000);
function readLedger() {
  const ledger = JSON.parse(fs.readFileSync(settings.SRV6_LEDGER));
  const at = now();
  const hosts = ledger.hosts;
  assert(Array.isArray(hosts) && hosts.length >= 1 && hosts.length <= 2, "Ledger needs one or two orders");
  assert(hosts[0].role === "A" && (hosts.length === 1 || hosts[1].role === "B"), "Ledger order is A followed by B");
  let elapsed = 0;
  const live = [];
  for (const host of hosts) {
    assert(Number.isInteger(host.start) && host.start > 0 && host.start <= at);
    assert(host.end === undefined || (Number.isInteger(host.end) && host.start <= host.end && host.end <= at));
    elapsed += (host.end ?? at) - host.start;
    if (host.end === undefined) live.push(host.role);
  }
  return { elapsed: elapsed * rate / 3600, live, ledger };
}
const dollars = (minutes) => minutes * rate / 60;
const stopFile = path.join(outRoot, "STOP-DELETE-NOW");
const launchLock = path.join(outRoot, "dispatch", ".launch");
// [DX-SRV7] Why: final decisions and marker publication share a short lock across this output root.
// Rejected: using the worker's active lock, which would defer a cutoff until that worker exits.
async function withLaunchLock(action) {
  const deadline = performance.now() + 5000;
  for (;;) {
    try {
      fs.mkdirSync(launchLock, { mode: 0o700 });
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (performance.now() >= deadline) throw new Error("Timed out waiting for the SRV6 launch lock");
      await delay(25);
    }
  }
  try { return action(); }
  finally { fs.rmdirSync(launchLock); }
}
function deleteForecast({ elapsed, live }) {
  return elapsed + dollars(reserveMinutes * live.length);
}
function admission(clocks) {
  const { elapsed, live, ledger } = clocks;
  const projectedDelete = deleteForecast(clocks);
  if (projectedDelete >= deleteAt) {
    return { elapsed, live, projected: projectedDelete, allow: false, deletion: true };
  }
  if (step === "finish") {
    assert(live.includes(settings.MACHINE), "Finish only on a still-billed machine");
    return { elapsed, live, projected: elapsed, allow: true };
  }
  const loss = step === "loss" || step === "loss-order";
  assert(live.includes(settings.MACHINE) && live.length === (step === "loss" ? 2 : 1), "Unexpected live machine count");
  if (step !== "loss") assert(settings.MACHINE === "A", "Run this step on A");
  if (!dry && (step === "loss-order" || step === "loss")) {
    assert(ledger.lossCompleted === undefined && (step !== "loss-order" || ledger.hosts.length === 1), "One machine-loss attempt per session");
    if (step === "loss") assert(ledger.hosts.every(host => host.timerVerified === true), "Both timers need HTTP 200 before paired work");
    if (step === "loss-order") {
      const { observedAt, percent, resetsAt } = ledger.usage;
      assert(Number.isInteger(observedAt) && observedAt <= now() && now() - observedAt <= 300 &&
        Number.isFinite(percent) && percent >= 0 && percent <= 80 && Number.isInteger(resetsAt) &&
        resetsAt - now() > 86400, "No order above 80% usage or in the last 24 hours");
    }
  }
  const holdLoss = optional.includes(step) && ledger.lossCompleted !== true;
  // [DX-SRV6] Why: reserve both machine clocks before optional work or the second order.
  // Rejected: waiting until B is billed to discover the paired work does not fit.
  const remaining = step === "loss" ? minutes - (now() - ledger.hosts[1].start) / 60 : minutes;
  const projected = elapsed + dollars(Math.max(0, remaining) * machines + reserveMinutes * machines +
    (loss ? reserveMinutes : 0) + (holdLoss ? rows.loss[0] * 2 + reserveMinutes * 2 : 0));
  return { elapsed, live, projected, allow: projected <= booking && remaining > 0 };
}
const out = path.join(outRoot, "dispatch", settings.MACHINE, tag);
fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
fs.mkdirSync(out, { mode: 0o700 });
const record = {
  step, tag, source: settings.COMMIT, controller: git("rev-parse", "HEAD"),
  releaseProfile: releaseProfile.name,
  ...(step === "catalogue-pair" ? { label: "save-path cost on an unadmitted copy" } : {}),
  settingsSha256: sha(settingsBytes), machine: settings.MACHINE, dry,
  stepMinutes: minutes, billedMachines: machines, reserveMinutes,
};
const recordPath = path.join(out, "run-record.json");
const write = () => {
  const next = recordPath + ".next";
  fs.writeFileSync(next, JSON.stringify(record, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  fs.renameSync(next, recordPath);
};
const close = (exit) => {
  record.end = { at: new Date().toISOString(), exit };
  write();
  console.log(`[srv6] ${step} exit ${exit}; record written dispatch/${settings.MACHINE}/${tag}/run-record.json`);
  process.exitCode = exit;
};
function markDeletion(clocks) {
  // [DX-SRV7] Why: latch the hard stop for the timer and future dispatches.
  // Rejected: signaling only this child, which leaves the machine billed.
  const projectedDelete = deleteForecast(clocks);
  try {
    fs.writeFileSync(stopFile, JSON.stringify({
      at: new Date().toISOString(), source: record.source, controller: record.controller,
      settingsSha256: record.settingsSha256, machine: record.machine, step, tag,
      elapsed: clocks.elapsed, live: clocks.live, projectedDelete, deleteAt,
    }) + "\n", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  console.error(`[srv6] STOP: deletion cutoff USD ${deleteAt}; elapsed USD ${clocks.elapsed.toFixed(2)}, forecast with cleanup USD ${projectedDelete.toFixed(2)}; STOP-DELETE-NOW set`);
}
function startWorker() {
  if (step !== "finish" && fs.existsSync(path.join(outRoot, legacyStep))) {
    console.error("[srv6] legacy step evidence already exists; preserve it and stop");
    return 2;
  }
  // [DX-SRV6] Why: the second role may start in parallel on B. Locally a single
  // paid step owns the slot. Rejected: letting two detached launches share scratch.
  const lock = path.join(outRoot, "dispatch", settings.MACHINE, "active");
  try { fs.mkdirSync(lock, { mode: 0o700 }); } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.error("[srv6] another local step owns the slot; list machines and reconcile");
    return 2;
  }
  const releaseWorker = () => {
    fs.rmSync(path.join(lock, "tag"), { force: true });
    fs.rmdirSync(lock);
  };
  let child;
  try {
    fs.writeFileSync(path.join(lock, "tag"), tag + "\n");
    child = spawn("bash", [path.join(repo, dx, "srv2/session.sh"), legacyStep, "--settings", values.settings], {
      detached: true, stdio: "inherit", env: { ...process.env, SRV6_DISPATCH: legacyStep },
    });
  } catch (error) {
    releaseWorker();
    throw error;
  }
  let stopping = false;
  let finished = false;
  let checking = false;
  let terminate;
  const stop = () => {
    if (child.pid && !stopping) {
      stopping = true;
      try { process.kill(-child.pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
      terminate = setTimeout(() => {
        try { process.kill(-child.pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") throw error; }
      }, 30_000);
    }
  };
  const watch = setInterval(() => {
    if (Date.now() - Date.parse(record.startedAt) >= minutes * 60_000) {
      console.error("[srv6] time ceiling reached; preserve available evidence and delete promptly");
      stop();
    }
    if (checking) return;
    checking = true;
    void withLaunchLock(() => {
      if (finished) return;
      if (fs.existsSync(stopFile)) {
        stop();
        return;
      }
      const clocks = readLedger();
      if (deleteForecast(clocks) >= deleteAt) {
        markDeletion(clocks);
        stop();
        return;
      }
      const { live, ledger } = clocks;
      const expiredPair = step === "loss" && now() - ledger.hosts[1].start >= minutes * 60;
      if (!live.includes(settings.MACHINE) || (step === "loss" && live.length !== 2) || expiredPair) {
        console.error("[srv6] stop line reached; collect evidence and delete promptly");
        stop();
      }
    }).catch(() => {
      console.error("[srv6] could not check the ledger or set the deletion marker; stop and list the machines");
      stop();
    }).finally(() => { checking = false; });
  }, 5000);
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  const done = (code) => {
    if (finished) return;
    finished = true;
    clearInterval(watch);
    clearTimeout(terminate);
    releaseWorker();
    close(stopping ? 99 : code ?? 1);
  };
  child.on("error", () => done(1));
  child.on("exit", done);
}

const exit = await withLaunchLock(() => {
  // [DX-SRV7] Why: reject a latched deletion even if the ledger is temporarily unavailable.
  // Rejected: admitting from a snapshot taken before this lock.
  const markerPresent = fs.existsSync(stopFile);
  const fit = markerPresent ? { allow: false, deletion: true, markerPresent } : admission(readLedger());
  record.startedAt = new Date().toISOString();
  record.admission = fit;
  write();
  if (markerPresent) {
    console.error("[srv6] STOP: STOP-DELETE-NOW already present; no dispatch started");
    return 99;
  }
  console.log(`[srv6] ${step} elapsed USD ${fit.elapsed.toFixed(2)}; forecast USD ${fit.projected.toFixed(2)}; ${machines} billed machine(s)`);
  if (fit.deletion) {
    markDeletion(fit);
    return 99;
  }
  if (!fit.allow) {
    console.log(`[srv6] REFUSED ${step}: forecast exceeds USD ${booking} including reserve`);
    return 98;
  }
  if (dry) return;
  if (legacyStep === null) {
    console.log("[srv6] second order fits the spend forecast; apply the usage, timer and scheduled-deletion rules");
    return 0;
  }
  return startWorker();
});
if (exit !== undefined) close(exit);
else if (dry) {
  // [DX-SRV6] Why: use the same step mapping and parse the chosen launcher without starting an engine.
  // Rejected: passing a server step to a fake provider or reusing production evidence.
  const code = legacyStep ? execFileSync("bash", ["-n", path.join(repo, dx, "srv2/session.sh")]) : undefined;
  assert(code === undefined || code.length === 0);
  const dryArgs = legacyStep ? ["bash", path.join(repo, dx, "srv2/session.sh"), legacyStep, "--settings", values.settings, "--action", "srv6-describe"] : null;
  if (dryArgs) console.log(execFileSync(dryArgs[0], dryArgs.slice(1), { encoding: "utf8" }).trim());
  console.log(`[srv6] parsed ${step} (toy dry-run)`);
  close(0);
}
