FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-fund --no-audit

FROM deps AS build
COPY . .
RUN npm run build

FROM deps AS runtime-deps
RUN npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=runtime-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json tsconfig.json schema.sql provision.ts admin.ts ai.ts commentary.ts db.ts engine.ts server.ts stats.ts worker.ts ./
COPY migrations ./migrations
USER node
EXPOSE 3010
CMD ["node","--import","tsx","server.ts"]
