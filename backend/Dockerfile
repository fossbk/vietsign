FROM node:22-alpine
RUN apk add --no-cache ffmpeg
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node src ./src
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
EXPOSE 5000
ENV PORT=5000
CMD ["node", "src/index.js"]
