# One file for the three app images, picked by the target in docker-compose.yml.

FROM node:26-alpine AS manifests
# The version in "packageManager" of package.json.
RUN npm install --global pnpm@11.1.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/operator/package.json apps/operator/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/

FROM manifests AS build
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY apps apps
COPY packages packages
RUN pnpm run build

FROM manifests AS api
RUN pnpm install --frozen-lockfile --prod --filter '@no-lost-topups/api...'
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
USER node
CMD ["node", "apps/api/dist/index.js"]

FROM manifests AS operator
RUN pnpm install --frozen-lockfile --prod --filter '@no-lost-topups/operator...'
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/operator/dist apps/operator/dist
USER node
CMD ["node", "apps/operator/dist/index.js"]

FROM manifests AS web
# With the development dependencies, because "vite preview" serves the built page.
RUN pnpm install --frozen-lockfile --filter '@no-lost-topups/web...'
COPY apps/web/vite.config.ts apps/web/
COPY --from=build /app/apps/web/dist apps/web/dist
WORKDIR /app/apps/web
USER node
# The "native" loader has Node read the TypeScript config. The default loader writes a temporary
# file first, which this user cannot.
CMD ["node_modules/.bin/vite", "preview", "--configLoader", "native", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]
