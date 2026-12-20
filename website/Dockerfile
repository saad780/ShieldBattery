# The Unspire website (unspire.phaise.com): a dependency-free Node server.
FROM node:24-alpine
WORKDIR /site
COPY --chown=node:node . .
USER node
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server.mjs"]
