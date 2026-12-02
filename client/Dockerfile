# syntax=docker/dockerfile:1
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Optional build-time overrides (VITE_API_BASE defaults to /api, i.e. same origin through the proxy below)
ARG VITE_API_BASE
RUN npm run build

# Stage name "runner" = the buildTarget used by the platform pipeline templates (as in psd-bwc-frontend).
FROM nginx:1.30.7-alpine3.24 AS runner
RUN apk upgrade --no-cache && rm -rf /usr/share/nginx/html/*
# Rendered by the image entrypoint (envsubst) into /etc/nginx/conf.d/default.conf at start
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY docker-entrypoint.d/15-require-backend-url.sh /docker-entrypoint.d/
COPY --from=build /app/dist /usr/share/nginx/html
RUN chmod 0755 /docker-entrypoint.d/15-require-backend-url.sh
# API base URL without path (scheme://host:port). Default = the api Service in team3, same as the old image;
# override per environment. A value with a path or without http(s):// stops the container at start.
ENV BACKEND_URL=http://psd-bwc-web-backend.team3.svc:3000
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
