import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { scaleHost } from "../../scale1/bench.ts";

test("a partial removal stack can be cleaned up before startup returns", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dx-removal-cleanup-"));
  const oldPath = process.env.PATH;
  t.after(() => {
    process.env.PATH = oldPath;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const stack = path.join(root, "stack"), state = path.join(root, "containers.json");
  fs.mkdirSync(stack);
  fs.writeFileSync(state, JSON.stringify(["unrelated-pg"]));
  fs.writeFileSync(path.join(root, "docker"), `#!${process.execPath}
const fs = require("node:fs");
const file = ${JSON.stringify(state)};
const [command, flag, value, name] = process.argv.slice(2);
const containers = JSON.parse(fs.readFileSync(file));
if (command === "ps") console.log(containers.join("\\n"));
if (command === "inspect") console.log(value === "{{.State.Running}}" ? "true" : "{}");
if (command === "rm") fs.writeFileSync(file, JSON.stringify(containers.filter(container => container !== flag)));
if (command === "stop" && !containers.includes(name)) process.exit(1);
`, { mode: 0o700 });
  process.env.PATH = root + path.delimiter + oldPath;
  const slot = "tx2-dxscale1-removal-toy", source = "a".repeat(40), nonce = "toy-attempt";
  scaleHost.claim(stack, slot, source, nonce);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(stack, "attempt.json"), "utf8")), { source, slot, nonce, tag: "stack" });
  const started = ["pg", "tx", "gw-w", "gw-r"].map((role) => `${slot}-${role}`);
  fs.writeFileSync(state, JSON.stringify([...started, "unrelated-pg"]));
  assert.throws(() => scaleHost.claim(stack, slot, source, "different-attempt"), /already in use/);
  scaleHost.clean(stack, slot);
  const inventory = JSON.parse(fs.readFileSync(path.join(stack, "cleanup", "inventory.json"), "utf8"));
  assert.deepEqual(inventory.before.containers, started);
  assert.deepEqual(inventory.after, { containers: [], networks: [], volumes: [] });
  assert.deepEqual(JSON.parse(fs.readFileSync(state, "utf8")), ["unrelated-pg"]);
});
