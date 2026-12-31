# Stage 1: Build
FROM node:22-alpine AS builder

WORKDIR /app

# Install pnpm
RUN npm install -g pnpm@10.30.2

# Copy workspace manifests
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

# Install all dependencies for build
RUN pnpm install --frozen-lockfile

# Copy source code and build scripts
COPY scripts/ ./scripts/
COPY shared/ ./shared/
COPY server/ ./server/
COPY client/ ./client/

# Build frozen lexicon + all packages (shared, server, client)
RUN pnpm build

# Stage 2: Production runtime
FROM node:22-alpine AS runner

WORKDIR /app

RUN npm install -g pnpm@10.30.2

ENV NODE_ENV=production
ENV PORT=3001
ENV DB_PATH=/app/data/wordchain.sqlite

# Copy package manifests for prod dependency install
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

# Install production dependencies only
RUN pnpm install --prod --frozen-lockfile

# Copy built artifacts and frozen lexicon from builder stage
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/data ./server/data
COPY --from=builder /app/client/dist ./client/dist

COPY LICENSE THIRD_PARTY_NOTICES.md ./

# Ensure writable data directory for SQLite telemetry under non-root user
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/api/health > /dev/null || exit 1

CMD ["node", "server/dist/index.js"]
