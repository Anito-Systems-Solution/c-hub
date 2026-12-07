# The one chub image (ADR 0002): the server, its migrations and the web app on Node 22, run as a non-root user.
ARG NODE_IMAGE=node:22-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

FROM ${NODE_IMAGE} AS base
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/redact/package.json packages/redact/
COPY packages/cli/package.json packages/cli/
COPY packages/analysis/package.json packages/analysis/
COPY packages/graph-query/package.json packages/graph-query/

FROM base AS build
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/server apps/server
RUN pnpm exec tsc -b apps/server
COPY apps/web apps/web
RUN pnpm --filter @chub/web build

FROM base AS production-deps
RUN pnpm install --frozen-lockfile --ignore-scripts --prod --filter "@chub/server..."

FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production-deps /app/node_modules node_modules
COPY --from=production-deps /app/packages/core/node_modules packages/core/node_modules
COPY --from=production-deps /app/apps/server/node_modules apps/server/node_modules
COPY package.json ./
# The licences ship with the image (ADR 0025).
COPY LICENSE NOTICE ./
COPY packages/core/package.json packages/core/
COPY --from=build /app/packages/core/dist packages/core/dist
COPY apps/server/package.json apps/server/
COPY --from=build /app/apps/server/dist apps/server/dist
COPY apps/server/migrations apps/server/migrations
COPY --from=build /app/apps/web/dist/public apps/web/dist/public
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.CHUB_PORT ?? 8080}/healthz`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/server/dist/main.js"]
