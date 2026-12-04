FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

RUN DATABASE_URL=postgresql://localhost:5432/swiftalk?schema=public npm run build

FROM build AS test

FROM build AS production-deps
RUN npm prune --omit=dev

FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=production-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/prisma ./prisma
COPY --from=build --chown=node:node /app/prisma.config.ts ./prisma.config.ts
RUN mkdir -p /app/uploads && chown node:node /app/uploads && chmod 700 /app/uploads
ENV UPLOAD_STORAGE_DIR=/app/uploads
USER node

EXPOSE 4000

CMD ["node", "dist/main"]
