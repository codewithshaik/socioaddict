# The agency app for a server that is always on. compose.yaml adds HTTPS in front of it.
FROM node:26-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium ffmpeg fonts-noto-core fonts-noto-color-emoji && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server ./server
COPY public ./public
RUN mkdir /data && chown node:node /data
USER node
# The container is the wall around the hidden browser, which only ever opens the app's own page.
ENV NODE_ENV=production AGENCY_HOST=0.0.0.0 AGENCY_DATA=/data PORT=4700 AGENCY_BROWSER=/usr/bin/chromium AGENCY_BROWSER_ARGS=--no-sandbox AGENCY_FFMPEG=/usr/bin/ffmpeg
VOLUME /data
EXPOSE 4700
HEALTHCHECK --interval=30s --timeout=5s CMD ["node", "-e", "fetch('http://127.0.0.1:4700/').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server/index.js"]
