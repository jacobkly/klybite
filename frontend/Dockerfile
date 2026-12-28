# The web app. Build from the repo root, since the app reads documentation/api:
#   docker build -f frontend/Dockerfile \
#     --build-arg NEXT_PUBLIC_SITE_URL=https://klybite.com \
#     --build-arg NEXT_PUBLIC_KLYBITE_API_URL=https://api.klybite.com/v1 .

FROM node:24-alpine AS deps
WORKDIR /repo/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

FROM node:24-alpine AS build
WORKDIR /repo
COPY --from=deps /repo/frontend/node_modules ./frontend/node_modules
COPY frontend ./frontend
COPY documentation/api ./documentation/api
WORKDIR /repo/frontend
# These end up in the browser code, so they're fixed at build time and a missing one stops the build.
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_KLYBITE_API_URL
ENV NEXT_TELEMETRY_DISABLED=1 KLYBITE_STANDALONE=true
RUN : "${NEXT_PUBLIC_SITE_URL:?build arg is required}" \
    && : "${NEXT_PUBLIC_KLYBITE_API_URL:?build arg is required}" \
    && npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# Tracing starts at the repo root, so the server sits in a frontend folder.
COPY --from=build --chown=node:node /repo/frontend/.next/standalone ./
COPY --from=build --chown=node:node /repo/frontend/.next/static ./frontend/.next/static
COPY --from=build --chown=node:node /repo/frontend/public ./frontend/public
USER node
EXPOSE 3000
CMD ["node", "frontend/server.js"]
