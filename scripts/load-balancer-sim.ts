/**
 * Load balancer simulator — the centerpiece of the live demo.
 *
 * Spins up 3 instances of each transport on different ports, then exposes
 * a single round-robin endpoint that distributes requests across them.
 *
 * Two LBs run in parallel:
 *   - One in front of the deprecated dual-endpoint HTTP+SSE servers
 *     → fails intermittently (sticky-session mismatch)
 *   - One in front of the Streamable HTTP servers
 *     → handles all requests cleanly (stateless architecture)
 *
 * This is the slide-7-vs-slide-8 contrast made live.
 *
 * Run alongside the actual servers:
 *
 *   # Terminal 1: 3 deprecated dual-endpoint instances
 *   INSTANCE_ID=dual-1 PORT=3101 pnpm dev:http-sse
 *   INSTANCE_ID=dual-2 PORT=3102 pnpm dev:http-sse
 *   INSTANCE_ID=dual-3 PORT=3103 pnpm dev:http-sse
 *
 *   # Terminal 2: 3 Streamable HTTP instances
 *   INSTANCE_ID=str-1 PORT=3201 pnpm dev:streamable
 *   INSTANCE_ID=str-2 PORT=3202 pnpm dev:streamable
 *   INSTANCE_ID=str-3 PORT=3203 pnpm dev:streamable
 *
 *   # Terminal 3: the load balancer
 *   pnpm demo:lb
 *
 * The dual-endpoint LB will fail intermittently. The Streamable LB won't.
 */

import express from "express";
import http from "node:http";

const DUAL_ENDPOINT_LB_PORT = 4001;
const STREAMABLE_LB_PORT = 4002;

const dualEndpointBackends = [
  "http://localhost:3101",
  "http://localhost:3102",
  "http://localhost:3103",
];
const streamableBackends = [
  "http://localhost:3201",
  "http://localhost:3202",
  "http://localhost:3203",
];

let dualEndpointCounter = { v: 0 };
let streamableCounter = { v: 0 };

function pickRoundRobin(backends: string[], counter: { v: number }) {
  const b = backends[counter.v % backends.length];
  counter.v++;
  return b;
}

// ── Dual-endpoint LB (the broken one) ──
// Demonstrates why the deprecated architecture can't survive a standard LB.
// Each request gets routed to a different backend, but the GET /sse session
// state lives on a specific backend. The POST /message lands on the wrong
// pod → 404 → mysterious failure.
const dualLB = express();
dualLB.use("*", async (req, res) => {
  const backend = pickRoundRobin(dualEndpointBackends, dualEndpointCounter);
  const url = backend + req.originalUrl;
  console.log(`[DUAL-LB] ${req.method} ${req.originalUrl} → ${backend}`);

  const proxyReq = http.request(url, {
    method: req.method,
    headers: req.headers,
  }, (proxyRes) => {
    res.writeHead(proxyRes.statusCode ?? 500, proxyRes.headers);
    proxyRes.pipe(res);
  });

  req.pipe(proxyReq);
  proxyReq.on("error", (err) => {
    res.status(502).json({ error: "Backend unreachable", details: err.message });
  });
});

dualLB.listen(DUAL_ENDPOINT_LB_PORT, () => {
  console.log(
    `[DUAL-LB] Round-robin LB for dual-endpoint HTTP+SSE on http://localhost:${DUAL_ENDPOINT_LB_PORT}`
  );
  console.log(`         backends: ${dualEndpointBackends.join(", ")}`);
  console.log(`         ⚠️  Expect intermittent 404s on POST /message`);
  console.log(`         ⚠️  This is what happens behind a real load balancer with the deprecated architecture`);
});

// ── Streamable HTTP LB (the one that works) ──
// Stateless requests; any backend can handle any request. This is what
// the architectural fix buys you.
const streamableLB = express();
streamableLB.use("*", async (req, res) => {
  const backend = pickRoundRobin(streamableBackends, streamableCounter);
  const url = backend + req.originalUrl;
  console.log(`[STR-LB] ${req.method} ${req.originalUrl} → ${backend}`);

  const proxyReq = http.request(url, {
    method: req.method,
    headers: req.headers,
  }, (proxyRes) => {
    res.writeHead(proxyRes.statusCode ?? 500, proxyRes.headers);
    proxyRes.pipe(res);
  });

  req.pipe(proxyReq);
  proxyReq.on("error", (err) => {
    res.status(502).json({ error: "Backend unreachable", details: err.message });
  });
});

streamableLB.listen(STREAMABLE_LB_PORT, () => {
  console.log(
    `[STR-LB] Round-robin LB for Streamable HTTP on http://localhost:${STREAMABLE_LB_PORT}`
  );
  console.log(`         backends: ${streamableBackends.join(", ")}`);
  console.log(`         ✅  Handles all requests successfully (stateless single-endpoint architecture)`);
});
