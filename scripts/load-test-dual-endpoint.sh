#!/usr/bin/env bash
# Hammer the dual-endpoint HTTP+SSE load balancer with 10 sequential MCP tool calls.
# Expect failures roughly 2/3 of the time — sessions live on a specific backend,
# but round-robin LB routes each request independently.
#
# This reproduces the architectural failure mode that got the dual-endpoint
# pattern deprecated in MCP spec 2025-03-26.
set -e

LB_URL="${LB_URL:-http://localhost:4001}"
TOTAL=10
FAILURES=0

echo "═══════════════════════════════════════════════════════════"
echo "  Hammering dual-endpoint HTTP+SSE LB at $LB_URL"
echo "  Expecting failures (round-robin breaks the architecture)"
echo "═══════════════════════════════════════════════════════════"

for i in $(seq 1 $TOTAL); do
  echo ""
  echo "── Request $i ──"

  # The dual-endpoint pattern requires POST /message?sessionId=... to land on
  # the same backend that handled the original GET /sse. Round-robin LB
  # makes that fail probabilistically.

  RESPONSE=$(timeout 3 curl -s -X POST "$LB_URL/message?sessionId=fake-$i" \
    -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"github_repo_stats","arguments":{"owner":"harness","repo":"mcp-server"}}}' || echo "TIMEOUT")

  if [[ "$RESPONSE" == *"not found on this instance"* ]] || [[ "$RESPONSE" == "TIMEOUT" ]]; then
    echo "  ❌ FAILED — session not on this backend (the architectural problem)"
    FAILURES=$((FAILURES + 1))
  else
    echo "  ✓ ok"
  fi
done

echo ""
echo "═══════════════════════════════════════════════════════════"
echo "  Results: $FAILURES / $TOTAL failures"
echo "  This is the production incident from slide 3 — reproduced."
echo "  Fix: migrate to single-endpoint Streamable HTTP architecture."
echo "═══════════════════════════════════════════════════════════"
