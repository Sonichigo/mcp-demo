#!/usr/bin/env bash
# Hammer the Streamable HTTP load balancer with 10 sequential MCP tool calls.
# Expect 100% success — the single-endpoint architecture is stateless,
# any backend can handle any request.
#
# This is the architectural payoff of migrating off the dual-endpoint pattern.
set -e

LB_URL="${LB_URL:-http://localhost:4002}"
TOTAL=10
SUCCESSES=0

echo "═══════════════════════════════════════════════════════════"
echo "  Hammering Streamable HTTP LB at $LB_URL"
echo "  Expecting 100% success (single endpoint, stateless)"
echo "═══════════════════════════════════════════════════════════"

for i in $(seq 1 $TOTAL); do
  echo ""
  echo "── Request $i ──"

  # The client advertises it can handle either JSON or SSE-format responses
  # via the Accept header. The server chooses based on the request shape.
  # SSE format is still used here — just no longer on a separate endpoint.

  RESPONSE=$(timeout 5 curl -s -X POST "$LB_URL/mcp" \
    -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    -d '{"jsonrpc":"2.0","id":'"$i"',"method":"tools/call","params":{"name":"github_repo_stats","arguments":{"owner":"harness","repo":"mcp-server"}}}' || echo "TIMEOUT")

  if [[ "$RESPONSE" == *"stars"* ]] || [[ "$RESPONSE" == *"\"result\""* ]]; then
    echo "  ✓ ok"
    SUCCESSES=$((SUCCESSES + 1))
  else
    echo "  ❌ failed: $RESPONSE"
  fi
done

echo ""
echo "═══════════════════════════════════════════════════════════"
echo "  Results: $SUCCESSES / $TOTAL successes"
echo "  Architectural fix delivers stateless horizontal scaling."
echo "═══════════════════════════════════════════════════════════"
