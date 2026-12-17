FROM node:24-bookworm-slim AS studio
WORKDIR /studio
COPY studio/ ./
RUN npm ci --no-audit --no-fund && node_modules/.bin/esbuild design.mjs --bundle --minify --format=esm --outfile=design.js

FROM node:24-bookworm-slim
WORKDIR /app
COPY backend/package*.json ./backend/
RUN npm ci --prefix backend --omit=dev --ignore-scripts --no-audit --no-fund
COPY backend/src ./backend/src
COPY src/rab.mjs src/costs.mjs ./src/
COPY rab.html ./
COPY field-survey.html ./_site/
COPY --from=studio /studio/design.js /studio/survey.js ./_site/src/
ENV NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/ready').then(r=>process.exit(r.ok?0:1))"
CMD ["node","backend/src/server.mjs"]
