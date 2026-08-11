# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app

COPY . .

RUN npm ci

RUN npm run build -w @commerce/shared
RUN npm run build -w @commerce/order-service

RUN npm prune --omit=dev

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/shared ./shared
COPY --from=build /app/services/order ./services/order

USER node
EXPOSE 3003
CMD ["node", "services/order/dist/index.js"]
