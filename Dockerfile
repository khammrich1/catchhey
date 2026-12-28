FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
# The app runs as an unprivileged user that can write only to the upload folder and Next's cache.
RUN mkdir -p /data/storage && chown -R node:node /data .next
USER node
EXPOSE 3000
CMD ["npm", "start"]
