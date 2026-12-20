#!/usr/bin/env bash
# Runs the E2E smoke test against a production build. Requires PostgreSQL and Redis running,
# `npm run build` already executed in apps/server and apps/web, and Playwright + Chromium available.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${E2E_DATABASE_URL:=postgresql://marla:marla_dev_pw@localhost:5432/marla_e2e}"
: "${E2E_REDIS_URL:=redis://localhost:6379/2}"
PORT=8790
export MOCK_LLM_PORT=8799

node e2e/mock-llm.cjs & LLM_PID=$!
(
  cd apps/server
  DATABASE_URL="$E2E_DATABASE_URL" npx prisma migrate reset --force >/dev/null
  NODE_ENV=production PORT=$PORT DATABASE_URL="$E2E_DATABASE_URL" REDIS_URL="$E2E_REDIS_URL" \
    MARLA_ENCRYPTION_KEY="$(node -e "console.log(Buffer.alloc(32,9).toString('base64'))")" \
    PUBLIC_API_URL="http://localhost:$PORT" PUBLIC_WEB_URL="http://localhost:$PORT" \
    SERVE_WEB_DIST=../web/dist AGENT_EXECUTION=inline LOG_LEVEL=warn ALLOW_REGISTRATION=false \
    node dist/index.js
) & API_PID=$!
trap 'kill $LLM_PID $API_PID 2>/dev/null || true' EXIT

for _ in $(seq 1 40); do curl -sf "http://localhost:$PORT/api/health" >/dev/null && break; sleep 0.5; done
E2E_BASE_URL="http://localhost:$PORT" node e2e/smoke.cjs
