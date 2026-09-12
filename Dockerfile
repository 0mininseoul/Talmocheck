FROM node:24.14.0-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY public ./public
COPY docs/designs/character-policy.js ./docs/designs/character-policy.js
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["node", "server/app.mjs"]
