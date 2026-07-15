/**
 * Minimal MCP client to test any of the three servers.
 *
 * Usage:
 *   tsx clients/test-client.ts streamable
 *   tsx clients/test-client.ts http-sse        (deprecated dual-endpoint)
 *   tsx clients/test-client.ts stdio
 *
 * Note on terminology: "http-sse" here means the deprecated dual-endpoint
 * architecture. SSE format itself is still used internally by the streamable
 * transport — see ../src/streamable-http-server/index.ts for context.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const mode = process.argv[2] ?? "streamable";

async function main() {
  const client = new Client({ name: "transport-talk-test-client", version: "1.0.0" });

  let transport;
  switch (mode) {
    case "stdio":
      transport = new StdioClientTransport({
        command: "tsx",
        args: ["src/stdio-server/index.ts"],
      });
      break;
    case "http-sse":
    case "sse": // accept legacy alias for muscle memory
      console.warn("⚠️  Using deprecated dual-endpoint HTTP+SSE transport");
      transport = new SSEClientTransport(new URL("http://localhost:3001/sse"));
      break;
    case "streamable":
      transport = new StreamableHTTPClientTransport(new URL("http://localhost:3002/mcp"));
      break;
    default:
      throw new Error(`Unknown mode: ${mode}. Use stdio, http-sse, or streamable.`);
  }

  await client.connect(transport);
  console.log(`✓ Connected via ${mode}`);

  // List tools
  const { tools } = await client.listTools();
  console.log(`\nAvailable tools (${tools.length}):`);
  tools.forEach((t) => console.log(`  - ${t.name}: ${t.description}`));

  // Call the tool
  console.log(`\nCalling github_repo_stats(owner=harness, repo=mcp-server)...`);
  const result = await client.callTool({
    name: "github_repo_stats",
    arguments: { owner: "harness", repo: "mcp-server" },
  });

  const text = (result.content as Array<{ type: string; text?: string }>)[0]?.text;
  console.log("\nResult:");
  console.log(text);

  await client.close();
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
