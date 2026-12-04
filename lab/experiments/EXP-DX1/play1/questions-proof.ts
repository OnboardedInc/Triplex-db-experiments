import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Connection } from "../../../../examples/demo-mcp/src/store.ts";
import { repo, type Stack } from "../../../../examples/playground/stack.ts";

const run = promisify(execFile);

export async function runQuestionsProof(options: {
  out: string;
  head: string;
  prefix: string;
  slot: string;
  ready: Awaited<ReturnType<Stack["start"]>>;
  signal: AbortSignal;
}) {
  const { out, head, slot, prefix, ready, signal } = options;
  const connectionFile = join(out, "connection-questions.json");
  const env: NodeJS.ProcessEnv = { ...process.env, TRIPLEX_DEMO_STATE: connectionFile };
  delete env["TRIPLEX_QUESTION_READER_URL"];

  async function logged(label: string, args: string[]) {
    const log = join(out, label + ".log");
    try {
      const runResult = await run(process.execPath, args, {
        cwd: repo,
        env,
        signal,
        timeout: 240_000,
      });
      await writeFile(log, runResult.stdout + runResult.stderr, { flag: "wx", mode: 0o600 });
      return runResult.stdout;
    } catch (error) {
      const result = error as Error & { stdout?: string; stderr?: string };
      if (result.stdout !== undefined || result.stderr !== undefined)
        await writeFile(log, (result.stdout ?? "") + (result.stderr ?? ""), {
          flag: "wx",
          mode: 0o600,
        });
      throw error;
    }
  }

  const seed = await logged("toy-seed", [
    "examples/demo-mcp/src/toy-load.ts",
    ready.write,
    ready.read,
    "12",
  ]);
  const line = seed.split("\n").find((entry) => entry.startsWith("TOY "));
  assert(line, "Toy loader did not report its database");
  const toy = JSON.parse(line.slice(4)) as Pick<
    Connection,
    "database" | "scope" | "roster" | "clocks"
  > & {
    logicalHead: number;
    seedFacts: number;
  };
  const connection: Connection = {
    version: "triplex-demo-connection/2",
    kind: "toy",
    database: toy.database,
    scope: toy.scope,
    writeUrl: ready.write,
    readUrl: ready.read,
    workingCopy: true,
    headAtBringUp: toy.logicalHead,
    physicalTAtBringUp: 0,
    recordsAtBringUp: toy.seedFacts,
    sealed: { head: toy.logicalHead, physicalT: 0, records: toy.seedFacts },
    roster: toy.roster,
    clocks: toy.clocks,
    connectedAt: execFileSync("date", ["-u", "+%Y-%m-%dT%H:%M:%SZ"], { encoding: "utf8" }).trim(),
  };
  await writeFile(connectionFile, JSON.stringify(connection), { flag: "wx", mode: 0o600 });
  await writeFile(
    join(out, "setup.json"),
    JSON.stringify(
      {
        head,
        slot,
        prefix,
        gatewaySource: ready.source,
        seed: toy,
        sweepShapes: "all",
      },
      null,
      2,
    ) + "\n",
    { flag: "wx", mode: 0o600 },
  );

  await logged("declare-index", [
    "examples/demo-mcp/src/declare-index.ts",
    "demo/console/index-declaration.json",
  ]);
  const proof = await logged("prove-questions", [
    "examples/demo-mcp/src/prove-questions.ts",
    "--out",
    out,
  ]);
  console.log(proof.trimEnd());
}
