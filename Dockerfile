FROM node:24.22.3-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
RUN npm install --global pnpm@10.32.1
COPY apps/server/package.json apps/server/package.json
COPY apps/client/package.json apps/client/package.json
COPY apps/studio-editor/package.json apps/studio-editor/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/world-renderer/package.json packages/world-renderer/package.json
RUN PRISMA_SKIP_POSTINSTALL_GENERATE=1 pnpm install --frozen-lockfile
COPY apps apps
COPY packages packages
COPY assets/examples/studio-claro.png assets/examples/studio-claro.png
COPY assets/examples/studio-lobo.png assets/examples/studio-lobo.png
RUN pnpm --workspace-concurrency=1 -r run build

FROM build AS server
RUN install -d -o node -g node -m 0750 /var/lib/sherwood/studio-assets
USER node
WORKDIR /app/apps/server
CMD ["node", "dist/index.js"]

FROM nginx:1.30-alpine AS client
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/client/dist /usr/share/nginx/html

FROM nginx:1.30-alpine AS studio
COPY deploy/studio-nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/studio-editor/dist /usr/share/nginx/html
