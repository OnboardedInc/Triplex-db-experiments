import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ListToolsRequestSchema, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { connectedCatalogue, errorOf, runTool, toJson, tools } from "./tools.ts";

export function consoleMcpServer() {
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
  // Rejected: letting each transport choose examples or convert schemas independently (they drifted).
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
  return server;
}
