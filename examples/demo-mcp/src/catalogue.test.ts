import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { checkCatalogueParity } from "./catalogue-parity.ts";

test(
  "HTTP and MCP stdio list the same 29 tools and the Console HTTP listener refuses MCP",
  { timeout: 25_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "triplex-catalogue-"));
    const state = join(directory, "connection.json");
    const scope = '["triplex-scope-v1","test","test","catalogue-parity"]';
    await writeFile(
      state,
      JSON.stringify({
        version: "triplex-demo-connection/2",
        scope,
        database: "s2-" + Buffer.from(scope).toString("base64url"),
        playground: { validAt: Date.UTC(2020, 1, 11), earlyAt: Date.UTC(2020, 0, 6) },
        roster: [
          {
            account: "catalogue-example",
            namespace: "acct/catalogue-example/",
            firstSubject: 1,
            subjects: 16,
          },
        ],
      }),
    );
    const env = { ...process.env, TRIPLEX_DEMO_STATE: state };
    const page = fork(join(import.meta.dirname, "page.ts"), ["0"], {
      env,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const exited = once(page, "exit");
    t.after(async () => {
      if (page.exitCode === null && page.signalCode === null) page.kill();
      await exited;
      await rm(directory, { recursive: true });
    });
    const port = await Promise.race([
      once(page, "message", { signal: t.signal }).then(
        ([message]) => (message as { port: number }).port,
      ),
      exited.then(() => assert.fail("Console exited before announcing its port")),
    ]);
    const host = `http://127.0.0.1:${port}`;
    const observed = await checkCatalogueParity(
      host,
      new StdioClientTransport({
        command: process.execPath,
        args: [join(import.meta.dirname, "mcp.ts")],
        env: { TRIPLEX_DEMO_STATE: state },
        stderr: "inherit",
      }),
    );
    assert.deepEqual(
      observed.httpCatalogue.find(({ name }) => name === "change_feed")?.exampleInput,
      { account: "catalogue-example", after: 0, limit: 5 },
    );
    const otherOrigin = await fetch(new URL("/api/tools/database_summary", host), {
      method: "POST",
      headers: { origin: "http://example.com" },
    });
    assert.equal(otherOrigin.status, 403);
    assert.deepEqual(await otherOrigin.json(), {
      error: {
        code: "OriginRefused",
        message: "Requests come only from the console's own page",
      },
    });
  },
);
