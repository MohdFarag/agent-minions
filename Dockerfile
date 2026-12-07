FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.server.json vite.config.ts ./
COPY bin ./bin
COPY src ./src

RUN npm run build && npm prune --omit=dev

FROM node:22-slim AS runtime

RUN apt-get update \
  && apt-get install -y --no-install-recommends procps curl \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /data \
  && chown 1000:1000 /data \
  && chmod 775 /data

WORKDIR /app

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/bin ./bin
COPY --from=builder /app/dist ./dist

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4747 \
    AGENT_MINIONS_DATA_DIR=/data

EXPOSE 4747

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:4747/api/health || exit 1

CMD ["node", "dist/server/index.js"]
