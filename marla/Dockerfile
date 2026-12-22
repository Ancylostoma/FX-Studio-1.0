# syntax=docker/dockerfile:1
# Juanita AI Assistant — one image for the API (which also serves the web app) and the worker.

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
# Optional: behind a TLS-intercepting proxy, pass its CA with
#   docker build --secret id=extra_ca,src=/path/to/ca.pem .
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci --no-audit --no-fund
COPY packages packages
COPY apps/server apps/server
COPY apps/web apps/web
# prisma generate needs a syntactically valid URL; no database is contacted at build time.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm run build -w @marla/server \
 && npm run build -w @marla/web

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci --omit=dev --no-audit --no-fund -w @marla/server && npm cache clean --force
COPY --from=build /app/apps/server/dist apps/server/dist
COPY apps/server/prisma apps/server/prisma
COPY apps/server/prisma.config.ts apps/server/
COPY --from=build /app/apps/web/dist apps/web/dist
COPY docker/entrypoint.sh /usr/local/bin/marla-entrypoint
# Strip CR in case the sources were checked out with Windows line endings.
RUN sed -i 's/\r$//' /usr/local/bin/marla-entrypoint && chmod +x /usr/local/bin/marla-entrypoint
WORKDIR /app/apps/server
ENV PORT=8787 SERVE_WEB_DIST=/app/apps/web/dist
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["marla-entrypoint"]
CMD ["node", "dist/index.js"]
