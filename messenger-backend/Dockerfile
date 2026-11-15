FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

RUN DATABASE_URL=postgresql://localhost:5432/swiftalk?schema=public npx prisma generate
RUN npm run build

ENV NODE_ENV=production
RUN chown -R node:node /app
USER node

EXPOSE 4000

CMD ["npm", "run", "start:prod"]
