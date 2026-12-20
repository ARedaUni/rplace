# One image, two services: `node src/api.ts` (default) or `node src/replayer.ts`.
# node:22.24.0-slim, pinned by digest (bump deliberately).
FROM node:22.24.0-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e
WORKDIR /app
COPY package*.json ./
# npm is only needed for this step; removing it also drops its bundled (CVE-flagged) dependencies from the runtime image.
RUN npm ci --omit=dev && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY src ./src
COPY public ./public
USER node
CMD ["node", "src/api.ts"]
