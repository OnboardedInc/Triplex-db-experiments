import { fork } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ownedSubjects, type Profile } from "./model.ts";
import type { openInstance } from "./instance.ts";
import { repo } from "./stack.ts";

type Ready = Awaited<Awaited<ReturnType<typeof openInstance>>["ready"]>;

export const connectionFile = (directory: string) => join(directory, "console.json");

// [DX-CON4] Why: count the actual records generated for each subject shape across its ten-subject cycle.
function recordsPerSubject(profile: Profile) {
  const sample = Math.min(profile.count, 10);
  if (!sample) return 0;
  const counts = Array.from(
    { length: sample },
    (_, index) => 1 + [...ownedSubjects(profile, index)].length,
  );
  return Math.round(counts.reduce((total, count) => total + count, 0) / sample);
}

export async function openConsole(
  directory: string,
  port: number,
  ready: Ready,
  signal: AbortSignal,
  actionUrl: string,
) {
  const live = await ready.consoleConnection();
  const file = connectionFile(directory);
  const connection = {
    version: "triplex-demo-connection/2",
    kind: "toy",
    playground: {
      validAt: live.fixture.currentAt,
      earlyAt: live.fixture.earlyAt,
      actionUrl,
      removalExample: live.removalExample,
      policyRun: live.policyRun,
    },
    database: live.database,
    scope: live.scope,
    writeUrl: ready.urls.write,
    readUrl: ready.urls.read,
    workingCopy: true,
    recordsAtBringUp: live.initialFacts,
    headAtBringUp: live.head,
    physicalTAtBringUp: live.physicalT,
    sealed: { head: live.head, physicalT: live.physicalT, records: live.initialFacts },
    roster: live.fixture.accounts.map((profile) => ({
      account: profile.id,
      namespace: `acct/${profile.id}/`,
      firstSubject: 1,
      subjects: profile.count,
      recordsPerSubject: recordsPerSubject(profile),
    })),
    clocks: null,
    connectedAt: new Date().toISOString(),
  };
  await writeFile(file, JSON.stringify(connection), { mode: 0o600, flag: "wx" });
  signal.throwIfAborted();
  // [DX-BLD1] Why: reuse the existing HTTP server with a per-run connection and announce its actual port.
  // Rejected: a shared connection file or a second server implementation for the playground.
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TRIPLEX_DEMO_STATE: file,
    TRIPLEX_CONSOLE_DEV_PORTS: "",
    PLAYGROUND_MANAGED_CONSOLE: "1",
  };
  delete env["TRIPLEX_CONSOLE_URL"];
  const child = fork(join(repo, "examples/demo-mcp/src/page.ts"), [String(port)], {
    cwd: repo,
    env,
  });
  const exit = new Promise<void>((done) => child.once("close", () => done()));
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exit;
  };
  try {
    const [message] = await Promise.race([
      once(child, "message", { signal }),
      exit.then(() => {
        throw new Error("The Triplex Console exited during startup");
      }),
    ]);
    const actual = (message as { port?: unknown }).port;
    if (
      typeof actual !== "number" ||
      !Number.isSafeInteger(actual) ||
      actual < 1024 ||
      actual > 65535
    )
      throw new Error("The Triplex Console did not report its loopback port");
    return { port: actual, close };
  } catch (error) {
    await close();
    throw error;
  }
}
