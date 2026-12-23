# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e
# Hype docs (Fumadocs on Next.js, standalone output). Build from the repo root:
#   docker build -f apps/fumadocs/Dockerfile -t hype-docs:prod \
#     --build-arg NEXT_PUBLIC_DOCS_URL=https://docs.hype.example.com \
#     --build-arg NEXT_PUBLIC_SITE_URL=https://hype.example.com .
#
# BUILD ONE IMAGE PER ENVIRONMENT: both URLs are read at build time
# (metadataBase, OG images, "open on site" links) and inlined.
# Base images are pinned by tag + digest (Dependabot bumps both together;
# Node matches .node-version, Bun matches packageManager in package.json).

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
COPY --from=oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /repo
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts --filter fumadocs
ARG NEXT_PUBLIC_DOCS_URL
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_DOCS_URL=${NEXT_PUBLIC_DOCS_URL} \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
WORKDIR /repo/apps/fumadocs
# What the image is built from (images/hype.sh passes them; scripts/build-info):
# full commit sha, its build number (commits it contains) and the GitHub repo.
ARG HYPE_COMMIT=
ARG HYPE_BUILD=
ARG HYPE_SOURCE=
# 1 = next build skips its TypeScript pass (release-images.yml: the CI type check gates the deploy, #991).
ARG NEXT_SKIP_TYPECHECK=
# public/build-info.json: read by GET /api/version.
RUN test -n "$NEXT_PUBLIC_DOCS_URL" && test -n "$NEXT_PUBLIC_SITE_URL" \
 && bun ../../scripts/build-info/write.ts fumadocs public/build-info.json \
 && NODE_ENV=production bun run build
# The app's .next (with static/ and an empty cache/) goes out on its own, so the
# runtime stage copies it once as hype. A chown -R after the copy stored the
# whole 1.1 GB of prerendered pages a second time in its own layer.
RUN mv .next/standalone/apps/fumadocs/.next /repo/docs-next \
 && mv .next/static /repo/docs-next/static \
 && mkdir -p /repo/docs-next/cache

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runtime
# KEEP_ALIVE_TIMEOUT: idle keep-alive sockets outlive the edge proxy's
# (Caddy: 2 min); Node's 5 s default resets sockets the proxy is reusing (502s).
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=4000 \
    KEEP_ALIVE_TIMEOUT=130000
WORKDIR /app
RUN addgroup -g 10001 -S hype && adduser -u 10001 -S -G hype -H -s /sbin/nologin hype
COPY --from=build --chown=root:root /repo/apps/fumadocs/.next/standalone /app
# Next writes its incremental (ISR) and image caches under .next at runtime, so
# all of .next belongs to hype, set in the copy itself (no second layer).
COPY --from=build --chown=hype:hype /repo/docs-next /app/apps/fumadocs/.next
# The standalone output leaves out public/ (the docs figures).
COPY --from=build --chown=root:root /repo/apps/fumadocs/public /app/apps/fumadocs/public
WORKDIR /app/apps/fumadocs
USER hype
EXPOSE 4000
# Asked every 2 s until the first good answer: each deploy waits for it (#991).
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=2s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/" >/dev/null || exit 1
STOPSIGNAL SIGTERM
CMD ["node", "server.js"]
