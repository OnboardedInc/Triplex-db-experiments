import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { gatewayEnvironment, releaseProfile } from "../../profiles/v0.1.mjs";
import { repo } from "./stack.ts";

test(
  "playground start serves both gateways with the checked-in release profile",
  { timeout: 420_000 },
  async () => {
    // [DX-PRF1] Why: exercise the portable start command on a fresh stack at unused ports.
    // Rejected: comparing only the environment assembled before either gateway starts.
    const child = spawn(
      process.execPath,
      [
        "examples/playground/cli.ts",
        "start",
        "--port",
        "0",
        "--console-port",
        "0",
        "--read-port",
        "0",
        "--write-port",
        "0",
      ],
      { cwd: repo, stdio: ["ignore", "pipe", "inherit"] },
    );
    const exit = once(child, "close");
    const prefix = "TRIPLEX_RELEASE_PROFILE ";
    const observed = new Map();
    const lines = createInterface({ input: child.stdout });
    try {
      for await (const line of lines) {
        console.log(line);
        if (line.startsWith(prefix)) {
          const state = JSON.parse(line.slice(prefix.length));
          assert(!observed.has(state.role));
          observed.set(state.role, state);
        }
        if (line.startsWith("Triplex Console: ")) break;
      }
      assert.equal(observed.size, 2);
      assert.match(observed.get("write").source, /^[0-9a-f]{64}$/);
      for (const role of ["write", "read"] as const) {
        const { TX2_RELEASE_PROFILE, TX2_RELEASE_GATEWAY_ROLE, ...settings } =
          gatewayEnvironment(role);
        if (role === "read") {
          settings["reader.cores"] = String(releaseProfile.reader.playground.cores);
          settings["reader.cache"] = `${releaseProfile.reader.playground.cacheMiB}m`;
        }
        assert.deepEqual(observed.get(role), {
          profile: TX2_RELEASE_PROFILE,
          role: TX2_RELEASE_GATEWAY_ROLE,
          source: observed.get("write").source,
          settings,
        });
      }
    } finally {
      lines.close();
      child.kill("SIGTERM");
      assert.deepEqual(await exit, [0, null]);
    }
  },
);
