#!/usr/bin/env bash
# Runs the E2E smoke test against a production build. Requires PostgreSQL running,
# `npm run build` already executed in apps/server and apps/web, and Playwright + Chromium available.
# Non-destructive: it creates a brand-new database for this run and drops only that database at the end.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${E2E_PG_ADMIN_URL:=postgresql://marla:marla_dev_pw@localhost:5432/postgres}"
DB="marla_e2e_$(date +%s)_$$"
DB_URL="${E2E_PG_ADMIN_URL%/*}/$DB"
PORT=${E2E_PORT:-8790}
export MOCK_LLM_PORT=${MOCK_LLM_PORT:-8799}
export E2E_LLM_URL="http://127.0.0.1:$MOCK_LLM_PORT/v1"

psql "$E2E_PG_ADMIN_URL" -qc "CREATE DATABASE \"$DB\""
cleanup() {
  kill "${LLM_PID:-}" "${API_PID:-}" "${WORKER_PID:-}" 2>/dev/null || true
  wait 2>/dev/null || true
  psql "$E2E_PG_ADMIN_URL" -qc "DROP DATABASE IF EXISTS \"$DB\"" || true
}
trap cleanup EXIT

(cd apps/server && DATABASE_URL="$DB_URL" npx prisma migrate deploy >/dev/null)
node e2e/mock-llm.cjs & LLM_PID=$!
server() {
  cd apps/server
  exec env NODE_ENV=production PORT=$PORT DATABASE_URL="$DB_URL" \
    MARLA_ENCRYPTION_KEY="$(node -e "console.log(Buffer.alloc(32,9).toString('base64'))")" \
    PUBLIC_API_URL="http://localhost:$PORT" PUBLIC_WEB_URL="http://localhost:$PORT" \
    ANTHROPIC_BASE_URL="http://localhost:$MOCK_LLM_PORT" TELEGRAM_API_URL="http://localhost:$MOCK_LLM_PORT/telegram" \
    SERVE_WEB_DIST=../web/dist AGENT_EXECUTION=inline BROWSER_ALLOW_LOCALHOST=true WHATSAPP_STATUSES_PER_DAY=20 LOG_LEVEL=warn ALLOW_REGISTRATION=false \
    node "dist/$1.js"
}
(server index) & API_PID=$!
(server worker) & WORKER_PID=$!

for _ in $(seq 1 60); do curl -sf "http://localhost:$PORT/api/health" >/dev/null && break; sleep 0.5; done
E2E_BASE_URL="http://localhost:$PORT" node e2e/smoke.cjs
# Browsers with the extension, one for each thing it helps with. The last eight work for the same person, so
# they go one after another.
node e2e/extension.cjs & EXT_PID=$!
E2E_BASE_URL="http://localhost:$PORT" node e2e/facebook.cjs
E2E_BASE_URL="http://localhost:$PORT" node e2e/composer.cjs
E2E_BASE_URL="http://localhost:$PORT" node e2e/auto.cjs
E2E_BASE_URL="http://localhost:$PORT" node e2e/messages.cjs
E2E_BASE_URL="http://localhost:$PORT" node e2e/whatsapp.cjs
E2E_BASE_URL="http://localhost:$PORT" node e2e/together.cjs
E2E_BASE_URL="http://localhost:$PORT" node e2e/campaign.cjs
E2E_BASE_URL="http://localhost:$PORT" node e2e/agent.cjs
wait "$EXT_PID"
