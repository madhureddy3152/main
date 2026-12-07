# Stage 1: Build the React application
FROM node:20-slim AS builder
 
WORKDIR /app
 
# Build-time environment variable
ARG VITE_API_URL=/api/v1
ENV VITE_API_URL=$VITE_API_URL
ARG VITE_WORKSPACE_URL=https://workspacetest.scaloz.com
ENV VITE_WORKSPACE_URL=$VITE_WORKSPACE_URL
ARG VITE_OPSIQ_BASE_DOMAIN=itsmtest.scaloz.com
ENV VITE_OPSIQ_BASE_DOMAIN=$VITE_OPSIQ_BASE_DOMAIN
ENV NODE_OPTIONS="--max-old-space-size=2048"
 
# Copy package files and install dependencies
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --legacy-peer-deps --prefer-offline --no-audit --no-fund
 
# Copy source code and build
COPY . .
RUN npm run build
 
# Stage 2: Serve the application with Nginx
FROM nginx:alpine AS production
 
# Copy custom Nginx configuration
COPY nginx.conf /etc/nginx/conf.d/default.conf
 
# Copy build artifacts from stage 1
COPY --from=builder /app/dist /usr/share/nginx/html
 
EXPOSE 80
 
CMD ["nginx", "-g", "daemon off;"]