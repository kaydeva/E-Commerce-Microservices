# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app

COPY . .

RUN npm ci

RUN npm run build -w @commerce/shared
RUN npm run build -w @commerce/payment-service

RUN npm prune --omit=dev

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/shared ./shared
COPY --from=build /app/services/payment ./services/payment

USER node
EXPOSE 3002
CMD ["node", "services/payment/dist/index.js"]
