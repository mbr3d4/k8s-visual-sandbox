# Multi-stage Dockerfile:
# Stage 1: Build the React frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /app/client
COPY client/package*.json ./
RUN npm install
COPY client/ ./
RUN npm run build

# Stage 2: Production container with Docker CLI, kubectl, and kind
FROM node:20-bullseye-slim

ENV DEBIAN_FRONTEND=noninteractive

# Install curl, iptables, ca-certificates
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    git \
    iptables \
    procps \
    && rm -rf /var/lib/apt/lists/*

# Install Docker CLI (client only) to interact with host daemon
RUN install -m 0755 -d /etc/apt/keyrings && \
    curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc && \
    chmod a+r /etc/apt/keyrings/docker.asc && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
    tee /etc/apt/sources.list.d/docker.list > /dev/null && \
    apt-get update && apt-get install -y --no-install-recommends \
    docker-ce-cli \
    && rm -rf /var/lib/apt/lists/*

# Install kubectl
RUN curl -LO "https://dl.k8s.io/release/$(curl -L -s https://dl.k8s.io/release/stable.txt)/bin/linux/$(dpkg --print-architecture)/kubectl" && \
    chmod +x kubectl && \
    mv kubectl /usr/local/bin/

# Install Kind
RUN curl -Lo ./kind https://kind.sigs.k8s.io/dl/v0.22.0/kind-linux-$(dpkg --print-architecture) && \
    chmod +x ./kind && \
    mv ./kind /usr/local/bin/

WORKDIR /app

# Copy server dependencies and code
COPY server/package*.json ./server/
WORKDIR /app/server
RUN npm install --omit=dev

COPY server/ ./

# Copy built frontend into client/dist for express static serving
COPY --from=frontend-builder /app/client/dist /app/client/dist

# Expose Web Interface & API port
EXPOSE 4000

ENV PORT=4000
ENV NODE_ENV=production

CMD ["node", "src/index.js"]
