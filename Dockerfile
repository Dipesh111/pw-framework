# Test-runner image (optional). Keep the tag in sync with @playwright/test in package.json
FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /app
COPY package*.json ./
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 sh -c '[ -f package-lock.json ] && npm ci || npm install'
COPY . .
CMD ["npx", "playwright", "test"]
