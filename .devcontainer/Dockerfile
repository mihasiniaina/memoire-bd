FROM mcr.microsoft.com/devcontainers/javascript-node:24-trixie

RUN npm install -g @nestjs/cli

# Bibliothèques système de Chrome, utilisé par Puppeteer pour générer les PDF
# d'attestation. Chrome lui-même est téléchargé par le postinstall de
# puppeteer (npm install) dans /home/node/.cache/puppeteer.
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    libnss3 libnspr4 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 \
    libdbus-1-3 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
    libgbm1 libpango-1.0-0 libcairo2 libasound2t64 libx11-xcb1 libxshmfence1 \
    fonts-liberation \
  && rm -rf /var/lib/apt/lists/*

USER node
