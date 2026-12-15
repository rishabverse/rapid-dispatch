# syntax=docker/dockerfile:1

# ---- build: compile TypeScript with dev dependencies ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- runtime: production dependencies + compiled JS only ----
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY migrations ./migrations

# Run as the unprivileged user that ships with the node image.
USER node
EXPOSE 4000
# The API applies migrations and the seed on start, then serves HTTP.
# The worker (M6) reuses this image with a different command.
CMD ["node", "dist/server.js"]
