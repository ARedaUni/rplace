# One image, two services: `node src/api.ts` (default) or `node src/replayer.ts`.
# node:22.18-slim, pinned by digest (bump deliberately).
FROM node:22.18-slim@sha256:752ea8a2f758c34002a0461bd9f1cee4f9a3c36d48494586f60ffce1fc708e0e
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
USER node
CMD ["node", "src/api.ts"]
