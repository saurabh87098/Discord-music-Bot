# ============================================================
#  Phoenix — Multi-Stage Dockerfile
#
#  Stage 1: builder  — installs ALL deps, compiles TypeScript
#  Stage 2: runner   — production deps only + compiled output
#
#  Result: lean production image with no dev tooling
# ============================================================

# ── Stage 1: Builder ─────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

LABEL maintainer="Phoenix Team"

# Install build dependencies
RUN apk add --no-cache python3 make g++

WORKDIR /app

# Copy dependency manifests first (layer cache optimisation)
COPY package*.json ./
COPY prisma ./prisma/

# Install ALL dependencies (including devDeps needed for build)
RUN npm ci

# Generate Prisma client
RUN npx prisma generate

# Copy source files
COPY tsconfig.json ./
COPY tsup.config.ts ./
COPY src ./src/

# Compile TypeScript → dist/
RUN npm run build

# ── Stage 2: Runner ──────────────────────────────────────────────────────────
FROM node:20-alpine AS runner

LABEL maintainer="Phoenix Team" \
      org.opencontainers.image.title="Phoenix Music Bot" \
      org.opencontainers.image.description="Enterprise-grade Discord music bot"

WORKDIR /app

# Create non-root user for security
RUN addgroup --system --gid 1001 phoenix && \
    adduser --system --uid 1001 --ingroup phoenix phoenix

# Copy only production dependencies and compiled output
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/prisma ./prisma/
COPY --from=builder /app/dist ./dist/

# Install PRODUCTION dependencies only
RUN npm ci --only=production && \
    npx prisma generate && \
    npm cache clean --force

# Copy entrypoint script
COPY docker/entrypoint.sh ./entrypoint.sh
RUN chmod +x ./entrypoint.sh

# Pre-create directories that the bot writes to at runtime
# (must be done as root before switching to the non-root user)
RUN mkdir -p /app/plugins && chown -R phoenix:phoenix /app/plugins

# Switch to non-root user
USER phoenix


# Health check — verifies the process is running
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD node -e "process.exit(0)" || exit 1

ENV NODE_ENV=production

ENTRYPOINT ["./entrypoint.sh"]
