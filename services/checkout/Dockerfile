# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app

COPY . .

RUN npm ci

# Compile the shared library first, then the service against it.
RUN npm run build -w @commerce/shared
RUN npm run build -w @commerce/checkout-service

# Strip dev dependencies from the whole workspace.
RUN npm prune --omit=dev

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/shared ./shared
COPY --from=build /app/services/checkout ./services/checkout

USER node
EXPOSE 3001
CMD ["node", "services/checkout/dist/index.js"]
