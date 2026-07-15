/**
 * stdio transport — for local tools (Claude Desktop, Claude Code, etc.)
 *
 * Important: stdio is NOT deprecated. The MCP transport deprecation in
 * spec 2025-03-26 only applied to the dual-endpoint HTTP+SSE architecture
 * for REMOTE servers. stdio for local tools is still the right choice when:
 *
 *   - The MCP server runs on the same machine as the client
 *   - You don't need network discoverability
 *   - You want zero auth complexity
 *
 * Communication happens via process stdin/stdout. The client spawns
 * this process as a subprocess.
 *
 * Try it from Claude Desktop by adding to claude_desktop_config.json:
 *
 *   {
 *     "mcpServers": {
 *       "github-stats": {
 *         "command": "tsx",
 *         "args": ["/absolute/path/to/this/file.ts"]
 *       }
 *     }
 *   }
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  GITHUB_REPO_STATS_SCHEMA,
  githubRepoStats,
  TOOL_NAME,
  TOOL_DESCRIPTION,
} from "../shared-tool.js";

const server = new McpServer({
  name: "github-stats-stdio",
  version: "1.0.0",
});

server.tool(
  TOOL_NAME,
  TOOL_DESCRIPTION,
  GITHUB_REPO_STATS_SCHEMA,
  async (args) => {
    const stats = await githubRepoStats(args);
    return {
      content: [{ type: "text", text: JSON.stringify(stats, null, 2) }],
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);

// IMPORTANT: never console.log in a stdio server — it corrupts the protocol stream
// All logs must go to stderr instead:
console.error("[stdio] github-stats server ready on stdin/stdout");
