# ============================================================
# Dockerfile — Microservices Project
# ============================================================
# Uses Node.js 22 (LTS) which includes node:sqlite built-in.
# All 6 services run in ONE container via start-all.js.
#
# WHY single container for dev?
#   - All services share the in-memory message bus (EventEmitter)
#   - Simpler for learning and local development
#   - In production: each service gets its own container + Redis for message bus
#
# Build:  docker build -t microservices-app .
# Run:    docker run -p 3000:3000 -p 3001:3001 -p 3002:3002 -p 3003:3003 -p 3004:3004 -p 3005:3005 microservices-app
# ============================================================

# Use Node.js 22 LTS (has built-in node:sqlite support)
FROM node:22-alpine

# Set working directory inside container
WORKDIR /app

# ── Install ROOT dependencies first (shared/ modules use these) ──
COPY package.json ./package.json
RUN npm install --omit=dev

# ── Install dependencies for each service ──
# Copy package.json files first (Docker layer caching)

COPY api-gateway/package.json         ./api-gateway/package.json
COPY user-service/package.json        ./user-service/package.json
COPY product-service/package.json     ./product-service/package.json
COPY order-service/package.json       ./order-service/package.json
COPY payment-service/package.json     ./payment-service/package.json
COPY notification-service/package.json ./notification-service/package.json

# Install all service dependencies
RUN cd api-gateway          && npm install --omit=dev && cd .. && \
    cd user-service         && npm install --omit=dev && cd .. && \
    cd product-service      && npm install --omit=dev && cd .. && \
    cd order-service        && npm install --omit=dev && cd .. && \
    cd payment-service      && npm install --omit=dev && cd .. && \
    cd notification-service && npm install --omit=dev && cd ..

# ── Copy application code ──
COPY shared/             ./shared/
COPY api-gateway/        ./api-gateway/
COPY user-service/       ./user-service/
COPY product-service/    ./product-service/
COPY order-service/      ./order-service/
COPY payment-service/    ./payment-service/
COPY notification-service/ ./notification-service/
COPY start-all.js        ./start-all.js

# ── Create data directories for SQLite databases ──
RUN mkdir -p user-service/data product-service/data order-service/data payment-service/data

# Expose all service ports
EXPOSE 3000 3001 3002 3003 3004 3005

# Health check — ping the gateway every 30 seconds
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

# Start all services
CMD ["node", "start-all.js"]
