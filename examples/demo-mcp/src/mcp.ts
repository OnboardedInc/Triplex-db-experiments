// [DX-CON1] Console MCP over stdio, using the same tools as the local HTTP server.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListToolsRequestSchema, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { connectedCatalogue, errorOf, runTool, toJson, tools } from "./tools.ts";

const server = new McpServer({ name: "triplex-demo", version: "0.2.0" });
for (const tool of tools)
  server.registerTool(tool.name, { inputSchema: tool.input }, async (input: unknown) => {
    try {
      return {
        content: [
          { type: "text" as const, text: toJson(await runTool(tool.name, input, "assistant")) },
        ],
      };
    } catch (error) {
      return {
        content: [{ type: "text" as const, text: toJson(errorOf(error)) }],
        isError: true,
      };
    }
  });

// [DX-CON5] Why: advertise the Console's exact descriptions, annotations and wire schemas.
// Rejected: choosing examples and converting schemas apart from the Console catalogue (they drifted).
server.server.setRequestHandler(ListToolsRequestSchema, () => ({
  tools: connectedCatalogue().tools.map(
    ({ name, title, description, inputSchema, annotations }) => ({
      name,
      title,
      description,
      inputSchema: inputSchema as Tool["inputSchema"],
      annotations,
    }),
  ),
}));

await server.connect(new StdioServerTransport());
