FROM node:22-bookworm-slim AS frontend-build

WORKDIR /app/water-billing-frontend
COPY water-billing-frontend/package*.json ./
RUN npm ci
COPY water-billing-frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim AS backend-build

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/water-billing-backend
COPY water-billing-backend/package*.json ./
RUN npm ci
COPY water-billing-backend/ ./
RUN npm run generate:client

FROM node:22-bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PATH="/app/water-billing-backend/node_modules/.bin:${PATH}"

WORKDIR /app/water-billing-backend

COPY --from=backend-build --chown=node:node /app/water-billing-backend/package.json ./package.json
COPY --from=backend-build --chown=node:node /app/water-billing-backend/node_modules ./node_modules
COPY --from=backend-build --chown=node:node /app/water-billing-backend/index.js ./index.js
COPY --from=backend-build --chown=node:node /app/water-billing-backend/src ./src
COPY --from=backend-build --chown=node:node /app/water-billing-backend/scripts ./scripts
COPY --from=backend-build --chown=node:node /app/water-billing-backend/prisma ./prisma
COPY --from=frontend-build --chown=node:node /app/water-billing-frontend/dist /app/water-billing-frontend/dist

USER node
EXPOSE 3000
CMD ["node", "index.js"]
