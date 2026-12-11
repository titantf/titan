# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e
# Build from the repository root:
#   docker build -f apps/trade-bot/Dockerfile -t hype-trade-bot .
# Secrets never enter the build context: apps/trade-bot/Dockerfile.dockerignore
# (BuildKit) and the root .dockerignore (any other builder) exclude .env*,
# data/, secrets/ and *.maFile, and the runtime stage copies only what runs.
# Base images are pinned by tag + digest (Dependabot bumps both together;
# Node matches .node-version, Bun matches packageManager in package.json).

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS deps
WORKDIR /repo
COPY . .
# Only the trade-bot workspace, production deps, no postinstall (varlock codegen is for other apps).
RUN bun install --frozen-lockfile --production --ignore-scripts --filter trade-bot

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS runtime
ENV NODE_ENV=production \
    DATA_DIR=/data \
    HEALTH_HOST=0.0.0.0 \
    HEALTH_PORT=8080
WORKDIR /app
# Non-root user with a FIXED uid/gid (10001) so host secret files can be
# chowned to it (chmod 400) instead of being made world-readable.
RUN addgroup -g 10001 -S bot && adduser -u 10001 -S -G bot -H -s /sbin/nologin bot \
 && mkdir -p /data && chown bot:bot /data && chmod 700 /data
COPY --from=deps --chown=root:root /repo/node_modules /app/node_modules
COPY --from=deps --chown=root:root /repo/apps/trade-bot/node_modules /app/apps/trade-bot/node_modules
COPY --from=deps --chown=root:root /repo/apps/trade-bot/package.json /repo/apps/trade-bot/tsconfig.json /app/apps/trade-bot/
COPY --from=deps --chown=root:root /repo/apps/trade-bot/src /app/apps/trade-bot/src
WORKDIR /app/apps/trade-bot
USER bot
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
STOPSIGNAL SIGTERM
CMD ["bun", "run", "src/index.ts"]
