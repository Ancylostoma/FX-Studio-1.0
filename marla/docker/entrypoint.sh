#!/bin/sh
set -e
# Applies pending migrations (non-destructive `migrate deploy`) when RUN_MIGRATIONS=true.
if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  echo "[marla] applying database migrations"
  npx --no-install prisma migrate deploy
fi
exec "$@"
