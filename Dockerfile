# syntax=docker/dockerfile:1

# Docker Hub rate-limited? The same official image is mirrored on AWS:
#   docker build --build-arg NODE_IMAGE=public.ecr.aws/docker/library/node:22-alpine .
ARG NODE_IMAGE=node:22-alpine

# ── Build the client ──────────────────────────────────────────────
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

# ── Run: Node and the app's own files, no npm packages ────────────
FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    PORT=8085 \
    HOST=0.0.0.0 \
    DATA_DIR=/data
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY server ./server
# The MCP tools edit maps with the same model code as the editor.
COPY src/core ./src/core
COPY src/io/markdown.js ./src/io/markdown.js
COPY package.json ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8085
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1
CMD ["node", "server/server.mjs"]
