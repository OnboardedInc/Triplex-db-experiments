// [DX-CON1] Console MCP over stdio, using the same tools as the local HTTP server.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { consoleMcpServer } from "./mcp-server.ts";

await consoleMcpServer().connect(new StdioServerTransport());
