# Zero npm dependencies at runtime in Docker (local-disk storage) -> tiny image.
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY api ./api
COPY lib ./lib
COPY public ./public
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
# the volume must be writable by the unprivileged node user
RUN mkdir -p /data/faces && chown -R node:node /data
VOLUME /data
EXPOSE 3000
USER node
CMD ["node", "server.js"]
