import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { open, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { consoleGate, liveGate } from "../../../../examples/playground/live-gate.ts";
import { loadFixture } from "../../../../examples/playground/fixture.ts";
import { manifestReader } from "../../../../examples/playground/bundle.ts";
import {
  hostedSmokeSource,
  hostedSmokeTier,
  parseSnapshot,
  publicPlayground,
} from "../../../../examples/playground/snapshot.ts";
import { repo, Stack } from "../../../../examples/playground/stack.ts";

const run = promisify(execFile);
type CloneInputs = {
  out: string;
  stack: Stack;
  prefix: string;
  ownerFile: string;
  head: string;
  slot: string;
  host: string;
  store: string;
  signal: AbortSignal;
};
type SnapshotInput = {
  tier: string;
  source: string;
  sha256: string;
  chromium: (url: string, cwd: string) => Promise<void>;
};
const get = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const epoch = () => Number(execFileSync("date", ["+%s"], { encoding: "utf8" }).trim());

export async function roundTrip(input: CloneInputs & SnapshotInput) {
  const { out, tier, source } = input;
  assert(/^[a-f0-9]{64}$/.test(input.sha256));
  const url = new URL(source);
  assert.equal(url.origin, publicPlayground);
  assert.equal(
    url.href,
    // [DX-SUBJ1] Why: the smoke launcher can locate its manifest before publication.
    // Rejected: treating its fixture-addressed key as a manifest-addressed URL.
    tier === hostedSmokeTier
      ? hostedSmokeSource()
      : publicPlayground + "/v0.1/" + tier + "/" + input.sha256.slice(0, 16) + "/",
  );
  const checkout = join(out, "clone");
  try {
    return await fromClone(input, checkout, input);
  } finally {
    await rm(checkout, { recursive: true, force: true });
  }
}

export async function fromClone(
  input: CloneInputs,
  checkout: string,
  snapshot?: SnapshotInput,
  releaseConsole = false,
  hostedFallback = false,
) {
  const { out, stack, prefix, head, ownerFile, store, signal } = input;
  const manifest =
    snapshot && (await manifestReader(snapshot.source, join(out, "manifest-probe"), signal));
  const named = manifest && snapshot && parseSnapshot(manifest.initial, snapshot.tier);
  if (snapshot) {
    assert.equal(manifest?.checksum, snapshot.sha256);
    // [DX-PLAY1] Why: clone the exact tree without copying the lab's large Git object store.
    // Rejected: inheriting node_modules, a build output or a data cache from the builder.
    await run("git", ["clone", "--quiet", "--shared", "--no-checkout", repo, checkout], { signal });
    await run("git", ["checkout", "--quiet", "--detach", head], { cwd: checkout, signal });
  }
  // [DX-BLD1] Why: bind the laptop launcher to the clean checkout and this slot before running it.
  // Rejected: sharing the builder's installed workspace to prove clean-clone setup.
  assert.notEqual(await realpath(checkout), await realpath(repo));
  assert.equal(get(checkout, "rev-parse", "HEAD"), head);
  assert.equal(get(checkout, "status", "--porcelain"), "");
  for (const path of ["node_modules", ".runtime", ".cache", "packages/datomic/dist"])
    assert(!existsSync(join(checkout, path)), "Clone inherited " + path);
  assert.deepEqual(await stack.inventory(), { ps: [], volume: [], network: [], image: [] });
  const grant = join(out, "permit.json");
  await writeFile(
    grant,
    JSON.stringify({
      prefix,
      checkout: await realpath(checkout),
      head,
      ownerFile,
      pid: process.pid,
      expires: Date.now() + 30 * 60_000,
    }),
    { mode: 0o600, flag: "wx" },
  );
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DOCKER_HOST: input.host,
    PLAYGROUND_LAB_GRANT: grant,
    PLAYGROUND_LAB_ENTRY: join(import.meta.dirname, "grant.ts"),
    PLAYGROUND_PNPM_STORE: store,
    CI: "true",
  };
  delete env.DOCKER_CONTEXT;
  delete env.PLAYGROUND_DATA_URL;
  const args = [
    "--config.store-dir=" + store,
    "playground",
    "start",
    ...(snapshot ? ["--tier", snapshot.tier, "--data", snapshot.source] : []),
    ...(hostedFallback ? ["--tier", hostedSmokeTier] : []),
    "--port",
    "0",
    "--console-port",
    "0",
    "--write-port",
    "0",
    "--read-port",
    "0",
  ];
  const owner = join(checkout, ".runtime/playground/owner.json");
  const output = await open(join(out, "start.txt"), "wx");
  const starting = performance.now();
  const startEpoch = epoch();
  const child = spawn("pnpm", args, {
    cwd: checkout,
    env,
    stdio: ["ignore", output.fd, output.fd],
  });
  const exit = new Promise<number>((done) => {
    child.once("error", () => done(1));
    child.once("exit", (code) => done(code ?? 1));
  });
  let status: number | undefined;
  void exit.then((code) => {
    status = code;
  });
  await output.close();
  let api = "";
  let consoleUrl = "";
  let readyMs: number | undefined;
  let readyEpoch: number | undefined;
  let stopEpoch: number | undefined;
  let stoppedEpoch: number | undefined;
  try {
    while (performance.now() - starting < 360_000) {
      signal.throwIfAborted();
      assert.equal(status, undefined, "The cloned playground exited before readiness");
      if (existsSync(owner)) {
        const current = await readFile(owner, "utf8")
          .then(
            (text) => JSON.parse(text) as { prefix: string; port: number; consolePort?: number },
          )
          .catch(() => undefined);
        if (current?.port && current.consolePort && current.prefix === prefix) {
          api = "http://127.0.0.1:" + current.port;
          consoleUrl = "http://127.0.0.1:" + current.consolePort;
          const response = await fetch(api + "/health", {
            signal: AbortSignal.timeout(2000),
          }).catch(() => undefined);
          if (response?.ok) {
            await response.body?.cancel();
            break;
          }
        }
      }
      api = "";
      await delay(500, undefined, { signal });
    }
    assert(api, "The cloned playground did not become ready");
    // [DX-SUBJ1] Why: prove the launcher reached readiness after its own missing-manifest read.
    // Rejected: checking only the URL status (it cannot show that the CLI loaded the fixture).
    if (hostedFallback)
      assert(
        (await readFile(join(out, "start.txt"), "utf8")).includes(
          "Hosted snapshot is absent. Loading the committed fixture.",
        ),
        "The cloned playground did not load the missing-manifest fallback",
      );
    readyEpoch = epoch();
    readyMs = performance.now() - starting;
    const release = releaseConsole
      ? await (
          await import("./console-release.mjs")
        ).openReleaseConsole({ api, consoleUrl, checkout, out, head })
      : undefined;
    await release?.remove();
    const actions = await liveGate(api, manifest?.checksum ?? loadFixture().checksum, {
      ...(named ? { plan: named.plan } : {}),
      cwd: checkout,
    });
    await writeFile(join(out, "actions.json"), JSON.stringify(actions, null, 2) + "\n", {
      flag: "wx",
    });
    if (!snapshot) {
      const consoleResult = await consoleGate(consoleUrl, checkout);
      await writeFile(join(out, "console.json"), JSON.stringify(consoleResult) + "\n", {
        flag: "wx",
      });
    }
    // [DX-SUBJ1] Why: the browser and tool checks each need a result from the live clone.
    // Rejected: skipping the browser when a tool assertion fails (it loses independent UI coverage).
    try {
      await release?.check(actions);
    } finally {
      await release?.browser();
    }
    await snapshot?.chromium(api, checkout);
  } finally {
    try {
      stopEpoch = epoch();
      const stopped = await run("pnpm", ["--config.store-dir=" + store, "playground", "stop"], {
        cwd: checkout,
        env,
        timeout: 170_000,
      });
      stoppedEpoch = epoch();
      await writeFile(join(out, "stop.txt"), stopped.stdout + stopped.stderr, { flag: "wx" });
      const deadline = AbortSignal.timeout(15_000);
      for (;;) {
        deadline.throwIfAborted();
        if (status !== undefined) break;
        await delay(150, undefined, { signal: deadline });
      }
      assert.equal(status, 0);
      assert(!existsSync(join(checkout, ".runtime/playground")));
    } finally {
      if (status === undefined && existsSync(owner)) {
        const current = JSON.parse(await readFile(owner, "utf8")) as {
          prefix: string;
          pid: number;
        };
        if (current.prefix === prefix && Number.isSafeInteger(current.pid) && current.pid > 1) {
          try {
            process.kill(current.pid, "SIGTERM");
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
          }
        }
      }
      if (status === undefined) {
        await Promise.race([exit, delay(5000)]);
        if (status === undefined) child.kill("SIGTERM");
      }
      await stack.stop();
      await rm(grant, { force: true });
    }
  }
  assert.deepEqual(await stack.inventory(), { ps: [], volume: [], network: [], image: [] });
  await assert.rejects(fetch(api + "/health", { signal: AbortSignal.timeout(2000) }));
  await assert.rejects(fetch(consoleUrl + "/api/health", { signal: AbortSignal.timeout(2000) }));
  assert.equal(get(checkout, "rev-parse", "HEAD"), head);
  assert.equal(get(checkout, "status", "--porcelain"), "");
  assert.equal(get(repo, "rev-parse", "HEAD"), head);
  assert.equal(get(repo, "status", "--porcelain"), "");
  await writeFile(
    join(out, "roundtrip.json"),
    JSON.stringify(
      {
        tier: snapshot?.tier ?? (hostedFallback ? hostedSmokeTier : "small"),
        source: snapshot?.source ?? "tracked fixture",
        ...(hostedFallback ? { missingManifestFallback: true } : {}),
        sha256: manifest?.checksum ?? loadFixture().checksum,
        head,
        slot: input.slot,
        prefix,
        startEpoch,
        readyEpoch,
        stopEpoch,
        stoppedEpoch,
        readyMs,
        timingClass: "Mac diagnostic",
        ...(named ? { checkpoint: named.checkpoint, objects: named.objects } : {}),
        cleanup: { ps: [], volume: [], network: [], image: [] },
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
}
