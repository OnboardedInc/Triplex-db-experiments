import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

const writers = [
  "correct_past_value",
  "create_account",
  "create_entity",
  "create_subject",
  "define_entity_type",
  "move_live",
  "remove_on_request",
  "retire_fact",
  "save_facts",
];
const destructive = ["correct_past_value", "remove_on_request", "retire_fact", "save_facts"];
const warning =
  "CHANGES THE DATABASE: a real, durable, synchronous commit through the write gateway. Refused unless the connection is a demo working copy.";

export async function checkCatalogueParity(
  consoleUrl: string,
  stdioTransport: StdioClientTransport,
  database?: string,
) {
  const request = (path: string, init?: RequestInit) =>
    fetch(new URL(path, consoleUrl), { signal: AbortSignal.timeout(15_000), ...init });
  // [DX-CON5] Why: check the Console's own listener for both stdio-only MCP and its REST write rule.
  // Rejected: probing the separate playground API, which has its own MCP actions over HTTP.
  const mcpRoute = await request("/mcp", {
    method: "POST",
    headers: { accept: "application/json, text/event-stream", "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(mcpRoute.status, 405);
  const mcpBody = await mcpRoute.json();
  assert.deepEqual(mcpBody, { error: { code: "MethodNotAllowed", message: "POST" } });
  const write = await request("/api/tools/save_facts", { method: "POST" });
  assert.equal(write.status, 403);
  const writeBody = await write.json();
  assert.deepEqual(writeBody, {
    error: {
      code: "OriginRequired",
      message: "A tool that changes data runs only from the console's own page (Origin header)",
    },
  });
  const response = await request("/api/catalogue");
  assert.equal(response.status, 200);
  const catalogue = (
    (await response.json()) as {
      tools: (Tool & { changes: boolean; exampleInput?: Record<string, unknown> })[];
    }
  ).tools;
  assert.equal(new Set(catalogue.map(({ name }) => name)).size, 29);
  assert.equal(catalogue.length, 29);
  assert.deepEqual(
    catalogue
      .filter(({ changes }) => changes)
      .map(({ name }) => name)
      .sort(),
    writers,
  );
  assert.deepEqual(
    catalogue
      .filter(({ description }) => description?.includes(warning))
      .map(({ name }) => name)
      .sort(),
    writers.filter((name) => name !== "remove_on_request"),
  );
  assert.deepEqual(
    catalogue
      .filter(({ annotations }) => annotations?.destructiveHint)
      .map(({ name }) => name)
      .sort(),
    destructive,
  );
  for (const tool of catalogue)
    assert.equal(tool.annotations?.readOnlyHint, !tool.changes, tool.name);

  const clientInfo = { name: "triplex-catalogue-check", version: "0.1.0" };
  const stdio = new Client(clientInfo);
  const timeout = { timeout: 15_000 };
  try {
    await stdio.connect(stdioTransport, timeout);
    const listing = await stdio.listTools(undefined, timeout);
    assert.equal(listing.nextCursor, undefined);
    assert.deepEqual(
      listing.tools.map((tool) => tool.name).sort(),
      catalogue.map((tool) => tool.name).sort(),
    );
    for (const tool of catalogue) {
      const listed = listing.tools.find(({ name }) => name === tool.name)!;
      for (const field of ["name", "title", "description", "inputSchema", "annotations"] as const)
        assert.deepEqual(listed[field], tool[field], `${tool.name}.${field}`);
    }
    if (database !== undefined) {
      const result = await stdio.callTool({ name: "database_summary" }, undefined, timeout);
      assert.notEqual(result["isError"], true);
      const [content] = result["content"] as { type: string; text: string }[];
      assert.equal(content?.type, "text");
      assert.equal(JSON.parse(content!.text).database.id, database);
    }
    return {
      httpCatalogue: catalogue,
      mcpStdio: listing.tools,
      httpBoundary: {
        mcpPost: { status: mcpRoute.status, body: mcpBody },
        restWriteWithoutOrigin: { status: write.status, body: writeBody },
      },
    };
  } finally {
    await stdio.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , consoleUrl, database] = process.argv;
  assert(consoleUrl && database);
  const checks = await checkCatalogueParity(
    consoleUrl,
    new StdioClientTransport({
      command: process.execPath,
      args: ["examples/playground/cli.ts", "console-mcp"],
      stderr: "inherit",
    }),
    database,
  );
  console.log(JSON.stringify({ database, ...checks }));
}
