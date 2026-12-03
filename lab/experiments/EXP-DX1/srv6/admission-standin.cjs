const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { EventEmitter } = require("node:events");
const { syncBuiltinESMExports } = require("node:module");

const { source, settings, ledger, output, now, nextSpend, marker } = JSON.parse(process.env.SRV6_ADMISSION_FIXTURE);
const [, dispatcher, step, tag] = process.argv;
const stopFile = path.join(output, "STOP-DELETE-NOW");
Object.defineProperty(process, "platform", { value: "linux" });
process.getuid = () => 0;
Date.now = () => now * 1000;
const lstat = fs.lstatSync;
fs.lstatSync = (file, ...args) => {
  const stat = lstat(file, ...args);
  if (file === settings || file === ledger) stat.uid = 0;
  return stat;
};
const read = fs.readFileSync;
fs.readFileSync = (file, ...args) => file === "/run/srv4-self-delete/verified" ? "HTTP 200\n" : read(file, ...args);
cp.execFileSync = (bin, args) => {
  if (bin === "systemctl") {
    assert.deepEqual(args, ["is-active", "--quiet", "srv4-self-delete.timer"]);
    return "";
  }
  assert.equal(bin, "git");
  assert(["rev-parse", "merge-base", "status"].includes(args[2]));
  return args[2] === "rev-parse" ? source : "";
};
cp.spawn = (bin, args) => {
  assert.equal(bin, "bash");
  assert.equal(args[1], step);
  console.log(`[stand-in] ${tag} worker started with STOP-DELETE-NOW ${fs.existsSync(stopFile) ? "already present" : "absent"}`);
  const child = new EventEmitter();
  setImmediate(() => child.emit("exit", 0));
  return child;
};

// [DX-SRV7] Why: schedule the second real dispatcher at the first one's last pre-lock evidence write.
// Rejected: racing two launches with sleeps, which can pass without exercising this order.
const mkdir = fs.mkdirSync;
fs.mkdirSync = (dir, options) => {
  if (tag === "first-dispatch" && typeof nextSpend === "number" && dir === path.join(output, "dispatch", "A", tag)) {
    const start = now - Math.round(nextSpend * 3600 / 1.09);
    fs.writeFileSync(ledger, JSON.stringify({ hosts: [{ role: "A", start }],
      usage: { observedAt: now, percent: 1, resetsAt: now + 172800 } }));
    const second = cp.spawnSync(process.execPath, ["--require", __filename, dispatcher, "stage", "second-dispatch", "--settings", settings], {
      encoding: "utf8", timeout: 5000,
    });
    process.stdout.write((second.stdout ?? "") + (second.stderr ?? ""));
    assert.equal(second.status, marker ? 99 : 98, second.error?.message);
    assert.equal(fs.existsSync(stopFile), marker);
    console.log(`[stand-in] second dispatch finished ${marker ? "with" : "without"} STOP-DELETE-NOW before first took the lock`);
  }
  return mkdir(dir, options);
};
syncBuiltinESMExports();
