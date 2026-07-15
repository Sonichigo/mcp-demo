/**
 * ✅ Streamable HTTP transport — current MCP spec (March 2025 onwards)
 *
 * NOTE ON SSE: This transport still uses SSE format (text/event-stream)
 * for streaming responses. SSE the format wasn't deprecated — the
 * dual-endpoint architecture was. Here, SSE shows up as one of two
 * possible response Content-Types from the single endpoint:
 *
 *   POST /mcp  → Content-Type: application/json    (one-shot response)
 *               OR
 *   POST /mcp  → Content-Type: text/event-stream   (streaming response)
 *
 * The SDK's handleRequest() picks the response mode automatically based
 * on whether the server needs to send multiple messages back. SSE format
 * lives on — just not as a separate persistent endpoint.
 *
 * Architectural improvements over the deprecated dual-endpoint pattern:
 *   1. Single endpoint (POST /mcp) — no dual-endpoint coordination problem
 *   2. Stateless by default — works with any load balancer, no sticky sessions
 *   3. Sessions are OPT-IN, not required
 *   4. Standard HTTP — works on serverless, behind CDNs, with HTTP/2
 *   5. One auth surface (Authorization header), not split across two routes
 *
 * Also includes a backward-compatibility shim for clients still using the
 * old dual-endpoint pattern (GET /sse) — instead of a silent 404, return
 * a clear 405 with migration guidance.
 */

import express, { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  GITHUB_REPO_STATS_SCHEMA,
  githubRepoStats,
  TOOL_NAME,
  TOOL_DESCRIPTION,
} from "../shared-tool.js";

const PORT = Number(process.env.PORT ?? 3002);
const INSTANCE_ID = process.env.INSTANCE_ID ?? `streamable-${process.pid}`;

// Toggle this to demonstrate stateless vs stateful modes
const STATEFUL_MODE = process.env.STATEFUL === "true";

const app = express();
app.use(express.json());

const server = new McpServer({
  name: "github-stats-streamable",
  version: "1.0.0",
});

server.tool(TOOL_NAME, TOOL_DESCRIPTION, GITHUB_REPO_STATS_SCHEMA, async (args) => {
  const stats = await githubRepoStats(args);
  return { content: [{ type: "text", text: JSON.stringify(stats, null, 2) }] };
});

// Session store is OPTIONAL — only needed if your tools maintain server-side state
// For most MCP servers (including this one), you can run fully stateless
const sessions = new Map<string, StreamableHTTPServerTransport>();

// ✅ Single endpoint — handles all MCP communication.
// The SDK internally chooses between JSON and SSE-format responses based on
// what the server needs to send. The CLIENT sets `Accept: application/json,
// text/event-stream` to advertise it can handle both.
app.post("/mcp", async (req: Request, res: Response) => {
  try {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    let transport = sessionId ? sessions.get(sessionId) : undefined;

    if (!transport) {
      transport = new StreamableHTTPServerTransport({
        // sessionIdGenerator: undefined  ← fully stateless mode
        sessionIdGenerator: STATEFUL_MODE ? () => randomUUID() : undefined,
        onsessioninitialized: (sid) => {
          console.log(`[${INSTANCE_ID}] Session initialized: ${sid}`);
        },
      });

      transport.onclose = () => {
        if (transport!.sessionId) {
          sessions.delete(transport!.sessionId);
        }
      };

      await server.connect(transport);

      // Only store the transport if we're actually using sessions
      if (STATEFUL_MODE && transport.sessionId) {
        sessions.set(transport.sessionId, transport);
      }
    }

    // handleRequest internally decides whether to respond with:
    //   - Content-Type: application/json (one-shot response)
    //   - Content-Type: text/event-stream (SSE-formatted streaming)
    // based on the request and what the tool implementation produces.
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error(`[${INSTANCE_ID}] Request error:`, err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal server error" });
    }
  }
});

// ── Backward compatibility shim for the deprecated dual-endpoint pattern ──
// Old clients may still send GET /sse. Give them a clear error, not a silent 404.
app.get("/sse", (_req: Request, res: Response) => {
  res.status(405).json({
    error: "Dual-endpoint HTTP+SSE architecture deprecated",
    message:
      "The two-endpoint pattern (GET /sse + POST /message) was deprecated in MCP spec 2025-03-26. " +
      "Use the single endpoint POST /mcp instead — it still uses SSE format for streaming responses " +
      "when appropriate, just on one endpoint with proper HTTP semantics.",
    use_instead: "POST /mcp with Streamable HTTP transport",
    migration_guide: "https://modelcontextprotocol.io/specification/2025-03-26/basic/transports",
    instance: INSTANCE_ID,
  });
});

// Old clients also might POST to /message — same story
app.post("/message", (_req: Request, res: Response) => {
  res.status(405).json({
    error: "Dual-endpoint HTTP+SSE architecture deprecated",
    use_instead: "POST /mcp with Streamable HTTP transport",
    instance: INSTANCE_ID,
  });
});

app.get("/health", (_req, res) => {
  res.json({
    instance: INSTANCE_ID,
    transport: "streamable-http",
    architecture: "single endpoint, stateless-by-default",
    response_modes: ["application/json", "text/event-stream (SSE format, still used here)"],
    mode: STATEFUL_MODE ? "stateful" : "stateless",
    active_sessions: sessions.size,
  });
});

app.listen(PORT, () => {
  console.log(`[${INSTANCE_ID}] Streamable HTTP server listening on http://localhost:${PORT}`);
  console.log(`[${INSTANCE_ID}] Mode: ${STATEFUL_MODE ? "stateful" : "stateless"}`);
  console.log(`[${INSTANCE_ID}] Endpoint: POST /mcp — single endpoint, JSON or SSE-stream responses`);
  console.log(`[${INSTANCE_ID}] Compat shims: GET /sse and POST /message return 405 with migration info`);
});
