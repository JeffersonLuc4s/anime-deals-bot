FROM node:20-slim

WORKDIR /app

COPY . .

RUN npm install --no-audit --no-fund

RUN mkdir -p /data

ENV DATA_DIR=/data
ENV NODE_ENV=production

CMD ["npx", "tsx", "src/index.ts"]