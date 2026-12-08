# Airis demo: web app, API, chat simulator and Mailpit in one container, so Dokploy can deploy
# it as a plain Dockerfile application. The API serves the built web app on port 4000, so a
# Cloudflare Tunnel needs only one address. Mailpit listens on 127.0.0.1 only. Simulated data only.
FROM node:22-bookworm-slim AS build
# Tools to compile better-sqlite3 if no prebuilt binary matches.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/simulator/package.json apps/simulator/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/mail/package.json packages/mail/
COPY packages/scenarios/package.json packages/scenarios/
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm --filter @dairis/web build

FROM axllent/mailpit:latest AS mailpit

FROM node:22-bookworm-slim
COPY --from=mailpit /mailpit /usr/local/bin/mailpit
RUN corepack enable
WORKDIR /app
COPY --from=build /app /app
# pnpm needs this to run scripts without downloading itself at start-up.
RUN corepack prepare pnpm@10.28.0 --activate

ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=4000 \
    SIM_PORT=4100 \
    WEB_DIST_DIR=/app/apps/web/dist \
    DATABASE_PATH=/app/data/airis.db \
    SMTP_HOST=127.0.0.1 \
    SMTP_PORT=1025 \
    MAILPIT_API=http://127.0.0.1:8025 \
    AI_PROVIDER=mock \
    LIVE_PRODUCTION_ENABLED=false

VOLUME ["/app/data"]
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15m --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/app/docker/entrypoint.sh"]
