# ─────────────────────────────────────────────────────────────
# AyuIQ — Production Dockerfile
# Target: GCP Cloud Run (amd64)
# ─────────────────────────────────────────────────────────────

# Stage 1: install dependencies
FROM node:20-alpine AS deps
WORKDIR /app

# Install build tools needed for native modules (bcrypt, pg)
RUN apk add --no-cache python3 make g++ postgresql-client

COPY package*.json ./
# Install all deps (including optionalDependencies like ioredis, nodemailer)
RUN npm ci --omit=dev

# ─────────────────────────────────────────────────────────────
# Stage 2: final runtime image (lean)
# ─────────────────────────────────────────────────────────────
FROM node:20-alpine AS runtime
WORKDIR /app

# postgresql-client provides pg_dump (used by scripts/backup.js)
RUN apk add --no-cache postgresql-client tini

# Non-root user for security
RUN addgroup -S ayuiq && adduser -S ayuiq -G ayuiq

# Copy installed node_modules from deps stage
COPY --from=deps /app/node_modules ./node_modules

# Copy application source
COPY --chown=ayuiq:ayuiq . .

# Remove dev files from the image
RUN rm -rf .env* test/ tests/ coverage/ *.test.js .github/

USER ayuiq

# Cloud Run uses PORT env var (default 8080)
ENV PORT=8080
ENV NODE_ENV=production

EXPOSE 8080

# Use tini as PID 1 for proper signal handling
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server.js"]

# ─── Labels ──────────────────────────────────────────────────
LABEL org.opencontainers.image.title="AyuIQ Admissions Agent"
LABEL org.opencontainers.image.description="AI-powered patient admissions for Ayurveda hospitals"
LABEL org.opencontainers.image.vendor="AyuIQ"
LABEL org.opencontainers.image.source="https://github.com/ayuiq/admissions-agent"
