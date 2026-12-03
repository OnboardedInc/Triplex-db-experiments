import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { loadFixture } from "./fixture.ts";
import type { Reply } from "./actions.ts";
import { dockerClient, loopback, memoryScale, port, repo, Stack } from "./stack.ts";
import { sdkEnvironment } from "../../profiles/v0.1.mjs";

const usage = `pnpm playground start [--port 4186] [--console-port 4187] [--write-port 8486] [--read-port 8487] [--memory-scale 1|2|4] [--larger | --tier NAME [--data SOURCE] [--replay]]
pnpm playground stop
pnpm playground snapshot --tier NAME --deep N --daily N|scaled|real --out DIRECTORY [--collect] [--min-bytes N] [--max-bytes N] [--memory-scale 1|2|4]
node examples/playground/cli.ts console-mcp
node examples/playground/cli.ts mcp [--port 4186]

Apply policy to account with POST /api/publish. It selects the policy and stores one answer per subject.
Every answer in a policy run is calculated from the facts at the policy activation position, including answers stored later.
Each stored batch has its own write position. Publishing a configuration version only selects it for new saves and calculates nothing.
Poll POST /api/release with policyRunId (preferred) or releaseId for answer-writing progress.`;
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: "string", default: "4186" },
    "console-port": { type: "string", default: "4187" },
    "write-port": { type: "string", default: "8486" },
    "read-port": { type: "string", default: "8487" },
    larger: { type: "boolean" },
    tier: { type: "string", default: "small" },
    data: { type: "string" },
    replay: { type: "boolean" },
    deep: { type: "string" },
    daily: { type: "string" },
    out: { type: "string" },
    "max-bytes": { type: "string" },
    "min-bytes": { type: "string" },
    collect: { type: "boolean" },
    "memory-scale": { type: "string", default: "1" },
    help: { type: "boolean", short: "h" },
  },
});
const [cmd] = positionals;
const state = join(repo, ".runtime/playground");
const file = join(state, "owner.json");
const directory = join(state, "stack");
type Owner = {
  prefix: string;
  token: string;
  port: number;
  consolePort?: number;
  pid: number;
  dockerHost: string;
  context?: string;
};
const pnpm = (argv: string[], signal: AbortSignal) =>
  new Promise<void>((done, reject) => {
    signal.throwIfAborted();
    const store = process.env["PLAYGROUND_PNPM_STORE"];
    const child = spawn(
      "pnpm",
      [...(store ? ["--config.store-dir=" + resolve(store)] : []), ...argv],
      {
        cwd: repo,
        stdio: "inherit",
        signal,
      },
    );
    child.once("error", reject);
    child.once("exit", (status, killedBy) =>
      status === 0
        ? done()
        : reject(new Error("Playground workspace setup failed: " + (killedBy ?? status))),
    );
  });

async function prepareWorkspace(signal: AbortSignal, withConsole = false) {
  // [DX-PLAY1] Why: both portable commands start from their own frozen workspace inputs.
  // Rejected: requiring generated dist files, a global tsx install or an unpublished package.
  await pnpm(
    [
      "--filter",
      "triplex-monorepo",
      "--filter",
      "triplex-playground...",
      ...(withConsole ? ["--filter", "triplex-console", "--filter", "triplex-demo-mcp..."] : []),
      "install",
      "--frozen-lockfile",
    ],
    signal,
  );
  await pnpm(
    [
      "exec",
      "turbo",
      "run",
      "build",
      "--cache-dir",
      join(repo, ".turbo/playground"),
      "--filter=@triplex-build/triplex-datomic...",
      "--filter=@triplex-build/triplex-http...",
      ...(withConsole ? ["--filter=triplex-console"] : []),
    ],
    signal,
  );
}

function pidExists(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
async function readOwner(): Promise<Owner | undefined> {
  try {
    const found = JSON.parse(await readFile(file, "utf8")) as Owner;
    if (
      // [DX-PRF1] Why: start supports a custom owned stack prefix, and stop reads it from this run's state.
      // Rejected: the default prefix alone (it rejects a valid run started with PLAYGROUND_CONTAINER_PREFIX).
      !/^tx2-[a-z0-9]{1,18}-[a-f0-9]{12}$/.test(found.prefix) ||
      !/^[a-f0-9]{48}$/.test(found.token) ||
      !Number.isSafeInteger(found.pid) ||
      found.pid < 1 ||
      typeof found.dockerHost !== "string"
    )
      throw new Error("Invalid playground state");
    port(String(found.port));
    if (found.consolePort !== undefined) port(String(found.consolePort));
    return found;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

function checkLocalDocker(dockerHost: string) {
  if (!/^(?:unix:\/\/|npipe:\/\/|tcp:\/\/(?:127\.0\.0\.1|localhost):)/.test(dockerHost))
    throw new Error("Choose a Docker daemon on this machine");
}

async function playgroundReservation(dockerHost: string, context?: string) {
  checkLocalDocker(dockerHost);
  // [DX-BLD1] Why: a local Docker installation needs no lab checkout or reservation.
  // Rejected: treating a local socket as permission to use the lab's shared daemon.
  if (process.env["PLAYGROUND_LAB_GRANT"]) {
    const entry = process.env["PLAYGROUND_LAB_ENTRY"];
    if (!entry) throw new Error("The private lab daemon requires the engine.mjs play1 gate");
    const { labPrefix } = (await import(pathToFileURL(resolve(entry)).href)) as {
      labPrefix(checkout: string, host: string, context?: string): Promise<string>;
    };
    return labPrefix(repo, dockerHost, context);
  }
  if (dockerHost.includes("/.colima/triplex2/")) {
    // [DX-BLD1] Why: the exported release can use an explicitly selected local daemon.
    // Rejected: allowing an unreserved run from a lab checkout, or requiring lab files in the release.
    const source = join(repo, "SOURCE");
    if (!existsSync(source) || !/^[a-f0-9]{40}$/.test((await readFile(source, "utf8")).trim()))
      throw new Error("The private lab daemon requires the engine.mjs play1 gate");
  }
  return undefined;
}

function dockerSettings() {
  const explicitHost = process.env["DOCKER_HOST"];
  const context = process.env["DOCKER_CONTEXT"];
  if (explicitHost && !context) return { dockerHost: explicitHost };
  const docker = (args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
  const selected = context ?? docker(["context", "show"]);
  const dockerHost = docker([
    "context",
    "inspect",
    selected,
    "--format",
    "{{.Endpoints.docker.Host}}",
  ]);
  return { dockerHost, context: selected };
}

async function start() {
  if (existsSync(state))
    throw new Error("The playground already has a run. Use pnpm playground stop first.");
  const { hostedSmokeSource, hostedSmokeTier, openHostedSmoke, readSnapshot, tierName } =
    await import("./snapshot.ts");
  if (
    !tierName.test(values.tier) ||
    (values.larger && values.tier !== "small") ||
    (values.data && values.tier === "small") ||
    (values.replay && values.tier !== "full")
  )
    throw new Error(usage);
  const settings = dockerSettings();
  const admitted = await playgroundReservation(settings.dockerHost, settings.context);
  if (admitted && values["memory-scale"] !== "1")
    throw new Error("The lab grant covers the laptop memory profile");
  const ports = {
    api: port(values.port),
    write: port(values["write-port"]),
    read: port(values["read-port"]),
  };
  const consolePort = port(values["console-port"]);
  const explicit = [...Object.values(ports), consolePort].filter(Boolean);
  if (new Set(explicit).size !== explicit.length)
    throw new Error("Use a different port for each listener");
  const { openInstance } = await import("./instance.ts");
  Object.assign(process.env, sdkEnvironment());
  const containerPrefix = process.env["PLAYGROUND_CONTAINER_PREFIX"] ?? "tx2-dxplay1";
  if (!/^tx2-[a-z0-9]{1,18}$/.test(containerPrefix))
    throw new Error("Invalid playground container prefix");
  const prefix = admitted ?? containerPrefix + "-" + randomBytes(6).toString("hex");
  const owner: Owner = {
    prefix,
    token: randomBytes(24).toString("hex"),
    port: ports.api,
    pid: process.pid,
    ...settings,
  };
  const abort = new AbortController();
  const stop = () => abort.abort();
  let instance: Awaited<ReturnType<typeof openInstance>> | undefined;
  let consoleServer: Awaited<ReturnType<typeof import("./console.ts").openConsole>> | undefined;
  await mkdir(join(repo, ".runtime"), { recursive: true });
  await mkdir(state, { mode: 0o700 });
  try {
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    await writeFile(file, JSON.stringify(owner), { mode: 0o600, flag: "wx" });
    const source = values.data ?? process.env["PLAYGROUND_DATA_URL"];
    if (values.tier !== "small" && values.tier !== hostedSmokeTier && !source)
      throw new Error("Set PLAYGROUND_DATA_URL or pass --data for the chosen tier");
    const fixture = async (signal: AbortSignal) => {
      await prepareWorkspace(signal, true);
      if (values.tier === "small") return loadFixture(values.larger);
      const cache = join(repo, ".cache/playground-data");
      if (values.tier === hostedSmokeTier && (!source || source === hostedSmokeSource())) {
        const data = await openHostedSmoke(cache, signal);
        if ("fixture" in data)
          console.log("Hosted snapshot is absent. Loading the committed fixture.");
        return data;
      }
      const { bundleVersion, manifestReader, readBundle } = await import("./bundle.ts");
      const reader = await manifestReader(source!, cache, signal);
      const format = (JSON.parse(reader.initial.toString("utf8")) as { version: number }).version;
      if (!values.replay && format !== bundleVersion) return readSnapshot(reader, values.tier);
      if (values.tier !== "full") throw new Error("A replay bundle requires --tier full");
      const bundle = await readBundle(reader, signal);
      if (bundle.manifest.tier !== "full") throw new Error("Full tier requires a full manifest");
      return bundle;
    };
    instance = await openInstance({
      prefix,
      token: owner.token,
      docker: dockerClient(owner.dockerHost, owner.context),
      directory,
      ports,
      memoryScale: memoryScale(values["memory-scale"]),
      apiPort: ports.api,
      consoleQuestions: true,
      releaseProfile: true,
      signal: abort.signal,
      fixture,
    });
    owner.port = instance.server.port;
    await writeFile(file, JSON.stringify(owner), { mode: 0o600 });
    console.log("Starting the Datomic stack and loading synthetic data…");
    const ready = await instance.ready;
    if (ready.questionIndex) console.log(JSON.stringify({ questionIndex: ready.questionIndex }));
    const { openConsole } = await import("./console.ts");
    consoleServer = await openConsole(
      state,
      consolePort,
      ready,
      instance.signal,
      instance.server.url,
    );
    owner.consolePort = consoleServer.port;
    await writeFile(file, JSON.stringify(owner), { mode: 0o600 });
    console.log(`Triplex playground: ${instance.server.url}`);
    console.log(`OpenAPI: ${instance.server.url}/openapi.json\nMCP: ${instance.server.url}/mcp`);
    console.log(`Triplex Console: http://${loopback}:${consoleServer.port}/`);
    console.log(
      'claude mcp add --scope local triplex-playground-console -- node "$PWD/examples/playground/cli.ts" console-mcp',
    );
    if (!instance.signal.aborted)
      await new Promise<void>((resolve) =>
        instance!.signal.addEventListener("abort", () => resolve(), { once: true }),
      );
  } catch (error) {
    if (!abort.signal.aborted && !instance?.signal.aborted) throw error;
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    try {
      await consoleServer?.close();
    } finally {
      await instance?.close();
    }
    await rm(state, { recursive: true, force: true });
  }
}

async function makeSnapshot() {
  const { checkPlan, tierName } = await import("./snapshot.ts");
  const tier = values.tier;
  const plan: import("./snapshot.ts").Shape = {
    deep: Number(values.deep),
    daily:
      values.daily === "real" || values.daily === "scaled" ? values.daily : Number(values.daily),
  };
  checkPlan(plan);
  const maxBytes = values["max-bytes"] === undefined ? undefined : Number(values["max-bytes"]);
  const minBytes = values["min-bytes"] === undefined ? undefined : Number(values["min-bytes"]);
  if (
    !tierName.test(tier) ||
    tier === "small" ||
    !values.out ||
    (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 1)) ||
    (minBytes !== undefined &&
      (!Number.isSafeInteger(minBytes) ||
        minBytes < 1 ||
        (maxBytes !== undefined && minBytes > maxBytes)))
  )
    throw new Error(usage);
  const output = resolve(values.out);
  const settings = dockerSettings();
  if (await playgroundReservation(settings.dockerHost, settings.context))
    throw new Error("Use the engine.mjs play1 snapshot gate on the private lab daemon");
  const git = (...argv: string[]) =>
    execFileSync("git", argv, { cwd: repo, encoding: "utf8" }).trim();
  if (git("status", "--porcelain"))
    throw new Error("Build snapshots from a clean, committed checkout");
  const sourceHead = git("rev-parse", "HEAD");
  const abort = new AbortController();
  const stop = () => abort.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await prepareWorkspace(abort.signal);
    const { runSnapshot } = await import("./snapshot-run.ts");
    await mkdir(output);
    const receipt = await runSnapshot({
      out: output,
      tier,
      plan,
      keepBundle: true,
      sourceHead,
      prefix: "tx2-dxplay1-" + randomBytes(6).toString("hex"),
      timingClass: "standalone diagnostic",
      signal: abort.signal,
      docker: dockerClient(settings.dockerHost, settings.context),
      ports: { write: 0, read: 0 },
      memoryScale: memoryScale(values["memory-scale"]),
      ...(maxBytes === undefined ? {} : { maxBytes }),
      ...(minBytes === undefined ? {} : { minBytes }),
      ...(values.collect ? { collection: { compare: false, timeoutMs: 6 * 60 * 60_000 } } : {}),
      beforeSeal: () => {
        if (git("rev-parse", "HEAD") !== sourceHead || git("status", "--porcelain"))
          throw new Error("Snapshot source changed; choose an output outside the checkout");
      },
    });
    console.log(
      "Snapshot ready",
      join(output, "bundle"),
      receipt.downloadBytes,
      receipt.manifestSha256,
    );
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}

async function stop() {
  const owner = await readOwner();
  if (!owner) {
    if (existsSync(state)) throw new Error("Run directory is being initialized or has no owner");
    console.log("The playground is stopped.");
    return;
  }
  const admitted = await playgroundReservation(owner.dockerHost, owner.context);
  if (admitted && admitted !== owner.prefix)
    throw new Error("The lab grant covers a different stack");
  if (pidExists(owner.pid)) {
    const response = await fetch(`http://${loopback}:${owner.port}/internal/stop`, {
      method: "POST",
      headers: { authorization: "Bearer " + owner.token },
      signal: AbortSignal.timeout(3000),
    });
    if (response.status !== 202) throw new Error("The process refused the stop request");
    const until = Date.now() + 150_000;
    while (existsSync(file) && pidExists(owner.pid)) {
      if (Date.now() > until) throw new Error("Shutdown is still waiting for its Docker resources");
      await delay(400);
    }
  }
  if (existsSync(file)) {
    const again = await readOwner();
    if (again?.prefix !== owner.prefix || pidExists(owner.pid))
      throw new Error("The playground owner changed");
    await new Stack({
      prefix: owner.prefix,
      directory,
      ports: { write: 0, read: 0 },
      docker: dockerClient(owner.dockerHost, owner.context),
    }).stop();
    await rm(state, { recursive: true, force: true });
  }
  console.log("Stopped the playground and removed its database.");
}

async function mcp() {
  const { stdio } = await import("./mcp.ts");
  const owner = await readOwner();
  const target = `http://${loopback}:${owner?.port ?? port(values.port)}`;
  await stdio(async (action, body) => {
    const response = await fetch(`${target}/api/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(40_000),
    });
    return { status: response.status, reply: (await response.json()) as Reply };
  });
}

async function consoleMcp() {
  const owner = await readOwner();
  if (!owner?.consolePort || !pidExists(owner.pid))
    throw new Error("Run pnpm playground start first");
  const { connectionFile } = await import("./console.ts");
  Object.assign(process.env, sdkEnvironment());
  process.env["TRIPLEX_DEMO_STATE"] = connectionFile(state);
  process.env["TRIPLEX_CONSOLE_URL"] = `http://${loopback}:${owner.consolePort}`;
  await import("../demo-mcp/src/mcp.ts");
}

async function startWithDiagnostics() {
  try {
    await start();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    if (
      /address already in use|port is already allocated|ports are not available|EADDRINUSE/i.test(
        message,
      )
    )
      console.error(
        "A playground port is in use. Pass 0 to the relevant option: --port (API), --console-port, --write-port, or --read-port.",
      );
    process.exitCode = 1;
  }
}

if (values.help || cmd === undefined) console.log(usage);
else {
  if (positionals.length !== 1) throw new Error(usage);
  if (cmd === "start") await startWithDiagnostics();
  else if (cmd === "stop") await stop();
  else if (cmd === "snapshot") await makeSnapshot();
  else if (cmd === "mcp") await mcp();
  else if (cmd === "console-mcp") await consoleMcp();
  else throw new Error(usage);
}
