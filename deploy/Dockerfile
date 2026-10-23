# One file, two images (same Dockerfile for local, staging and production):
#   docker build -f deploy/Dockerfile --target api .
#   docker build -f deploy/Dockerfile --target web --build-arg VITE_TURNSTILE_SITE_KEY=... .
# Builds natively for the machine's CPU (arm64 on the Mac, whatever the server is in CI).

FROM node:22-slim AS base
WORKDIR /app

# ---- all dependencies (build tools included) ----
FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci

# ---- API: minified bundle ----
FROM deps AS api-build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build:prod -w @narua/api

# ---- API runtime: only production dependencies, non-root ----
FROM base AS api-deps
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev -w @narua/api && npm cache clean --force

FROM base AS api
ENV NODE_ENV=production
COPY --from=api-deps /app/node_modules node_modules
COPY apps/api/package.json apps/api/
COPY --from=api-build /app/apps/api/dist apps/api/dist
COPY apps/api/drizzle apps/api/drizzle
WORKDIR /app/apps/api
# Uploaded task images live here (a Docker volume).
# The plain-text activity log (one file per UTC day; today and yesterday are kept) lives here too.
RUN mkdir -p /data/uploads /data/logs /data/geoip && chown -R node:node /data
ENV UPLOAD_DIR=/data/uploads
# The visitor-location database (DB-IP City Lite) is downloaded here and refreshed monthly (a volume).
ENV GEOIP_DB_PATH=/data/geoip/dbip-city-lite.mmdb
ENV LOG_DIR=/data/logs
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist/server.js"]

# ---- Web: static build, compressed, with a matching CSP ----
FROM deps AS web-build
ARG VITE_TURNSTILE_SITE_KEY
ENV VITE_TURNSTILE_SITE_KEY=$VITE_TURNSTILE_SITE_KEY
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
# Prerendering talks to a throwaway local server; inside a build container "localhost" must mean IPv4.
RUN NODE_OPTIONS=--dns-result-order=ipv4first npm run build -w @narua/web

# Caddy serves the static files and proxies /api to the API container.
FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
# Empty by default; staging (and pre-launch production) mounts a password gate in gate/ (deploy/docker-compose.staging.yml)
# and production mounts the www redirect in extra/ (deploy/docker-compose.production.yml).
RUN mkdir -p /etc/caddy/gate /etc/caddy/extra
COPY --from=web-build /app/apps/web/build/csp.caddy /etc/caddy/csp.caddy
COPY --from=web-build /app/apps/web/build/client /srv
