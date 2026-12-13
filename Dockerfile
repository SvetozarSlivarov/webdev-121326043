FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /data && chown node:node /data
COPY src ./src
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/data/hall-booking.sqlite
EXPOSE 3000
USER node
CMD ["npm", "start"]
