# ---- build stage -----------------------------------------------------
FROM node:20-bookworm-slim AS build
WORKDIR /app

# better-sqlite3 needs a native toolchain to compile against this image's glibc
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm install

COPY client/package.json client/package-lock.json* client/
RUN npm install --prefix client

COPY . .
RUN npm run build

# ---- runtime stage -----------------------------------------------------
FROM node:20-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV DATA_DIR=/data

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/server ./server
COPY --from=build /app/client/dist ./client/dist

VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "server/index.js"]
