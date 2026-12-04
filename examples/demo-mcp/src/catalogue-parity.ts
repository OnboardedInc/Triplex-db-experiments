import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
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
  const response = await fetch(new URL("/api/catalogue", consoleUrl), {
    signal: AbortSignal.timeout(15_000),
  });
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
  const http = new Client(clientInfo);
  const stdio = new Client(clientInfo);
  const timeout = { timeout: 15_000 };
  try {
    await http.connect(new StreamableHTTPClientTransport(new URL("/mcp", consoleUrl)), timeout);
    await stdio.connect(stdioTransport, timeout);
    const first = await http.listTools(undefined, timeout);
    const second = await stdio.listTools(undefined, timeout);
    for (const [surface, result] of [
      ["MCP HTTP", first],
      ["MCP stdio", second],
    ] as const) {
      assert.equal(result.nextCursor, undefined, surface);
      assert.deepEqual(
        result.tools.map((tool) => tool.name).sort(),
        catalogue.map((tool) => tool.name).sort(),
        surface,
      );
      for (const tool of catalogue) {
        const listed = result.tools.find(({ name }) => name === tool.name)!;
        for (const field of ["name", "title", "description", "inputSchema", "annotations"] as const)
          assert.deepEqual(listed[field], tool[field], `${surface}: ${tool.name}.${field}`);
      }
    }
    if (database !== undefined) {
      for (const client of [http, stdio]) {
        const result = await client.callTool({ name: "database_summary" }, undefined, timeout);
        assert.notEqual(result["isError"], true);
        const [content] = result["content"] as { type: string; text: string }[];
        assert.equal(content?.type, "text");
        assert.equal(JSON.parse(content!.text).database.id, database);
      }
    }
    return { httpCatalogue: catalogue, mcpHttp: first.tools, mcpStdio: second.tools };
  } finally {
    await Promise.all([http.close(), stdio.close()]);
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
