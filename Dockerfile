FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/protocol/package.json packages/protocol/
COPY apps/core/package.json apps/core/
COPY apps/mobile/package.json apps/mobile/
COPY apps/screen/package.json apps/screen/

RUN npm ci --ignore-scripts

COPY packages ./packages
COPY apps ./apps

RUN npm run build

ENV NODE_ENV=production
ENV PORT=7420

EXPOSE 7420

CMD ["node", "apps/core/dist/index.js"]
