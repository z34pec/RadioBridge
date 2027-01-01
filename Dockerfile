# Stage 1: Build frontend assets & server bundle
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci || npm install

COPY . .
RUN npm run build && npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist-server/server.mjs

# Stage 2: Lightweight production runtime with ffmpeg (libmp3lame + HTTPS/HLS)
FROM node:22-alpine AS runtime

RUN apk add --no-cache ffmpeg tzdata wget \
  && addgroup -S radiobridge && adduser -S radiobridge -G radiobridge

WORKDIR /app

COPY package.json package-lock.json* ./
RUN (npm ci --omit=dev || npm install --omit=dev) && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

RUN mkdir -p /app/data && chown -R radiobridge:radiobridge /app

USER radiobridge

ENV NODE_ENV=production \
    PORT=8123 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data \
    INACTIVITY_TIMEOUT_MINUTES=30 \
    ALLOW_PRIVATE_STREAMS=false

EXPOSE 8123

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-8123}/api/health || exit 1

CMD ["node", "dist-server/server.mjs"]
