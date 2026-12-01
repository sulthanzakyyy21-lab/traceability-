FROM node:22-alpine AS client-builder
WORKDIR /client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY server/ ./server/
COPY public/ ./public/
COPY scripts/ ./scripts/
COPY schema.sql pa_schema.sql ./
COPY --from=client-builder /client/dist ./client/dist

RUN npm run build:html && mkdir -p /app/backups /app/file_penghubung

EXPOSE 3000
CMD ["node", "server/index.js"]
