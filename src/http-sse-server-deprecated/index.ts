/**
 * ⚠️ HTTP+SSE transport (dual-endpoint architecture) — DEPRECATED
 *    Deprecated by MCP spec version 2025-03-26.
 *
 * IMPORTANT TERMINOLOGY CLARIFICATION:
 *
 *   What's deprecated:  the ARCHITECTURE that uses two separate HTTP endpoints
 *                       (GET /sse for a persistent stream + POST /message
 *                       for client→server requests) coordinated via sticky
 *                       sessions.
 *
 *   What's NOT deprecated:  SSE the format (text/event-stream). It still
 *                           lives inside the new Streamable HTTP transport
 *                           as one of two response modes.
 *
 *   See ../streamable-http-server/index.ts to see SSE format used the
 *   right way — as a streaming response mode on a single endpoint.
 *
 * This file exists to demonstrate the dual-endpoint pattern you should
 * migrate AWAY from. Do not use this for new code.
 *
 * Why the dual-endpoint architecture was deprecated:
 *   1. Two endpoints must hit the SAME server instance — sticky sessions required
 *   2. The persistent SSE connection blocks horizontal scaling and serverless deploys
 *   3. Connection drops have no recovery story — session is lost
 *   4. Auth surface is split across two endpoints
 *   5. Standard load balancers route requests independently, breaking the session
 */

import express, { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import {
  GITHUB_REPO_STATS_SCHEMA,
  githubRepoStats,
  TOOL_NAME,
  TOOL_DESCRIPTION,
} from "../shared-tool.js";

const PORT = Number(process.env.PORT ?? 3001);
const INSTANCE_ID = process.env.INSTANCE_ID ?? `dual-endpoint-${process.pid}`;

const app = express();
app.use(express.json());

const server = new McpServer({
  name: "github-stats-dual-endpoint-deprecated",
  version: "1.0.0",
});

server.tool(TOOL_NAME, TOOL_DESCRIPTION, GITHUB_REPO_STATS_SCHEMA, async (args) => {
  const stats = await githubRepoStats(args);
  return { content: [{ type: "text", text: JSON.stringify(stats, null, 2) }] };
});

// ❌ The core problem: per-process session storage tied to a specific endpoint.
// If you scale this horizontally, sessions on Pod A are invisible to Pod B.
const transports = new Map<string, SSEServerTransport>();

// Endpoint #1 (deprecated pattern): opens the persistent SSE stream.
// Note: SSE format itself is fine — the problem is binding a session lifecycle
// to a persistent connection AND requiring a separate POST endpoint for input.
app.get("/sse", async (_req: Request, res: Response) => {
  const transport = new SSEServerTransport("/message", res);
  transports.set(transport.sessionId, transport);

  res.on("close", () => {
    transports.delete(transport.sessionId);
    console.log(`[${INSTANCE_ID}] SSE closed for session ${transport.sessionId}`);
  });

  await server.connect(transport);
  console.log(`[${INSTANCE_ID}] SSE opened for session ${transport.sessionId}`);
});

// Endpoint #2 (deprecated pattern): receives client requests — and MUST hit
// the same process as the GET /sse that opened the session.
app.post("/message", async (req: Request, res: Response) => {
  const sessionId = req.query.sessionId as string | undefined;
  if (!sessionId) {
    res.status(400).json({ error: "Missing sessionId query parameter" });
    return;
  }

  const transport = transports.get(sessionId);
  if (!transport) {
    // ⚠️ This 404 is what you see behind a round-robin load balancer.
    // The session exists, but on a DIFFERENT pod. You get cryptic failures.
    res.status(404).json({
      error: `Session ${sessionId} not found on this instance (${INSTANCE_ID})`,
      architectural_problem: "Dual-endpoint pattern requires sticky sessions",
      fix: "Migrate to single-endpoint Streamable HTTP — see ../streamable-http-server",
    });
    return;
  }

  await transport.handlePostMessage(req, res, req.body);
});

app.get("/health", (_req, res) => {
  res.json({
    instance: INSTANCE_ID,
    transport: "http-sse-dual-endpoint-DEPRECATED",
    architecture: "two endpoints, sticky-session-coupled",
    active_sessions: transports.size,
  });
});

app.listen(PORT, () => {
  console.log(`[${INSTANCE_ID}] HTTP+SSE dual-endpoint server (DEPRECATED) listening on http://localhost:${PORT}`);
  console.log(`[${INSTANCE_ID}] Endpoints: GET /sse + POST /message — sticky sessions required`);
  console.log(`[${INSTANCE_ID}] ⚠️  Deprecated by MCP spec 2025-03-26. See ../streamable-http-server for the replacement.`);
});
