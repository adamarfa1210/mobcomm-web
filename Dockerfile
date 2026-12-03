FROM node:22-slim AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/erp/package.json apps/erp/package.json
COPY apps/mcp/package.json apps/mcp/package.json
RUN npm ci

FROM deps AS shared-build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
RUN npm run build --workspace=@mobcomm/shared

FROM shared-build AS api
COPY apps/api apps/api
RUN npm run build --workspace=@mobcomm/api
RUN mkdir -p /app/uploads && chown -R node:node /app
USER node
ENV NODE_ENV=production
ENV API_PORT=4000
ENV STORAGE_LOCAL_DIR=/app/uploads
EXPOSE 4000
CMD ["sh", "-c", "node apps/api/dist/db/migrate.js && node apps/api/dist/index.js"]

FROM shared-build AS erp
COPY apps/erp apps/erp
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build --workspace=@mobcomm/erp
RUN chown -R node:node /app
USER node
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
EXPOSE 3000
CMD ["npm", "run", "start", "--workspace=@mobcomm/erp"]
