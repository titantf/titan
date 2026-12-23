# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e
# Hype API (Hono on Bun). Build from the repository root:
#   docker build -f apps/server/Dockerfile -t hype-server .
#
# The server reads its config through varlock, which only loads env vars that
# are declared in the .env.schema of the WORKING DIRECTORY. The runtime stage
# therefore keeps apps/server/.env.schema next to dist/ and sets WORKDIR there
# (the ignore files keep **/.env.schema in the build context and drop every
# real .env file). Values come from the environment or NAME_FILE secrets
# (docker/env-from-files.sh), never from the image.
#
# `bun build --compile` was evaluated and rejected: varlock's auto-load shells
# out to the varlock CLI, which a single-file binary does not contain
# ("Unable to find varlock executable"). The image ships dist/ plus the
# production node_modules of the server workspace instead.
# Base images are pinned by tag + digest (Dependabot bumps both together;
# Node matches .node-version, Bun matches packageManager in package.json).

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS build
WORKDIR /repo
COPY . .
# No postinstall (it generates env types for every app); only the server's.
RUN bun install --frozen-lockfile --ignore-scripts --filter server
WORKDIR /repo/apps/server
RUN bun run env:generate && bun run build
# What the image is built from (images/hype.sh passes them; scripts/build-info):
# full commit sha, its build number (commits it contains) and the GitHub repo.
ARG HYPE_COMMIT=
ARG HYPE_BUILD=
ARG HYPE_SOURCE=
# build-info.json: answered at GET /api/version.
RUN bun ../../scripts/build-info/write.ts server build-info.json

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS deps
WORKDIR /repo
COPY . .
# --omit=peer: better-auth declares optional peers (next, react-native, expo)
# that bun would otherwise install (1.2 GB instead of ~120 MB).
RUN bun install --frozen-lockfile --production --omit=peer --omit=optional \
    --ignore-scripts --filter server

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
# lame and bzip2 make the game files of accepted Workshop sounds
# (services/workshop/publish/encode.ts).
RUN apk add --no-cache bzip2 lame
# Non-root user with a FIXED uid/gid (10001) so secret files mounted from the
# host can be chowned to it (chmod 400) instead of being world-readable.
RUN addgroup -g 10001 -S hype && adduser -u 10001 -S -G hype -H -s /sbin/nologin hype
COPY --chown=root:root --chmod=755 docker/env-from-files.sh /usr/local/bin/env-from-files
COPY --from=deps --chown=root:root /repo/node_modules /app/node_modules
COPY --from=deps --chown=root:root /repo/apps/server/node_modules /app/apps/server/node_modules
COPY --from=build --chown=root:root /repo/apps/server/package.json /repo/apps/server/.env.schema /app/apps/server/
# GET /api/version reads it from the working directory (scripts/build-info).
COPY --from=build --chown=root:root /repo/apps/server/build-info.json /app/apps/server/
COPY --from=build --chown=root:root /repo/apps/server/dist /app/apps/server/dist
# The hat-on-avatar picture of the birthday email is drawn from the site art
# (hat-avatar-render.ts reads apps/web/public next to the server).
COPY --from=build --chown=root:root /repo/apps/web/public/email/hat-*.png /repo/apps/web/public/email/titan-hat-*.png /app/apps/web/public/email/
# The class portraits a player can wear as their avatar (#434,
# services/core/avatar-portrait.ts) use all nine silhouettes.
COPY --from=build --chown=root:root /repo/apps/web/public/avatars/class/ /app/apps/web/public/avatars/class/
# varlock resolves .env.schema from the working directory: keep this.
WORKDIR /app/apps/server
USER hype
EXPOSE 3000
# Asked every 2 s until the first good answer: each deploy waits for it (#991).
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/readyz" >/dev/null || exit 1
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/env-from-files"]
# One-shot deploy step (compose `sync-indexes` service):
#   CMD ["bun", "dist/sync-indexes.mjs"]
CMD ["bun", "dist/index.mjs"]
