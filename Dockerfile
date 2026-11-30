FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund --fetch-timeout=60000 --fetch-retries=5

FROM node:22-alpine AS prisma-cli
RUN apk add --no-cache openssl
ARG PRISMA_VERSION=6.19.3
WORKDIR /opt/prisma
RUN npm init -y > /dev/null && npm install --no-audit --no-fund --fetch-timeout=60000 --fetch-retries=5 prisma@${PRISMA_VERSION}

FROM node:22-alpine AS build
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT_STANDALONE=true \
    DATABASE_ENABLED=false
RUN npm run build:no-db

FROM node:22-alpine AS worker
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node scripts/verificacion-worker.mjs ./scripts/verificacion-worker.mjs
USER node
HEALTHCHECK NONE
ENTRYPOINT ["node", "scripts/verificacion-worker.mjs"]
CMD []

FROM node:22-alpine AS runtime
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATABASE_ENABLED=false

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=prisma-cli --chown=node:node /opt/prisma/node_modules /opt/prisma/node_modules
COPY --chown=node:node prisma/schema.prisma ./prisma/schema.prisma
COPY --chown=node:node prisma/migrations ./prisma/migrations
COPY --chown=node:node prisma/sql ./prisma/sql
COPY --chown=node:node prisma/seeds/catalogos ./prisma/seeds/catalogos
COPY --chown=node:node scripts/db-aplicar-sql.mjs ./scripts/db-aplicar-sql.mjs
COPY --chmod=0755 scripts/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN mkdir -p /app/logs && chown node:node /app/logs

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
