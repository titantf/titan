# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e
# Hype web (Next.js, standalone output). Build from the repository root:
#   docker build -f apps/web/Dockerfile -t hype-web:prod \
#     --build-arg SERVER_URL=http://server:3000 \
#     --build-arg NEXT_PUBLIC_APP_URL=https://hype.example.com \
#     --build-arg NEXT_PUBLIC_DOCS_URL=https://docs.hype.example.com \
#     --build-arg TRUSTED_PROXY_HOPS=1 .
#
# BUILD ONE IMAGE PER ENVIRONMENT. SERVER_URL and ASSET_ORIGIN become the
# /api and /assets rewrites in the routes manifest, and the non-sensitive
# varlock values (NEXT_PUBLIC_*, SERVER_URL, TRUSTED_PROXY_HOPS,
# CLIENT_IP_HEADER) are inlined at build time: setting them on the running
# container changes nothing. A staging image cannot be promoted to production.
# Base images are pinned by tag + digest (Dependabot bumps both together;
# Node matches .node-version, Bun matches packageManager in package.json).

# Next's build cache of an earlier build, empty here. release-images.yml puts one
# in its place with --build-context next-cache=<folder> (#991).
FROM scratch AS next-cache

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
COPY --from=oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /repo
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts --filter web
ARG SERVER_URL=http://server:3000
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_DOCS_URL
ARG TRUSTED_PROXY_HOPS=1
ARG CLIENT_IP_HEADER=
ARG ASSET_ORIGIN=
# Set (to any path) only where /assets/tf2/* is served in front of this app:
# it turns on the live 3D figures (servers lobby, wardrobe). Frozen at build
# time like the values above; empty keeps the class pictures.
ARG TF2_ASSETS_DIR=
ENV NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1 \
    SERVER_URL=${SERVER_URL} \
    NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL} \
    NEXT_PUBLIC_DOCS_URL=${NEXT_PUBLIC_DOCS_URL} \
    TRUSTED_PROXY_HOPS=${TRUSTED_PROXY_HOPS} \
    CLIENT_IP_HEADER=${CLIENT_IP_HEADER} \
    ASSET_ORIGIN=${ASSET_ORIGIN} \
    TF2_ASSETS_DIR=${TF2_ASSETS_DIR}
WORKDIR /repo/apps/web
# What the image is built from (images/hype.sh passes them; scripts/build-info):
# full commit sha, its build number (commits it contains) and the GitHub repo.
ARG HYPE_COMMIT=
ARG HYPE_BUILD=
ARG HYPE_SOURCE=
# 1 = next build skips its TypeScript pass (release-images.yml: the CI type check gates the deploy, #991).
ARG NEXT_SKIP_TYPECHECK=
# 1 = use the build cache of `next-cache`; save = also keep the new one for the
# stage next-cache-out (release-images.yml).
ARG NEXT_BUILD_CACHE=
# public/build-info.json: read by GET /api/version, which the account menu asks
# for its build line, and by the sitemap. The commit and the build time stay out of
# next build: as values in the code they made its cache useless for every commit
# (#991: 3 to 4 minutes of compiling instead of less than one).
# /out/next is .next as the server needs it: moved out of the standalone folder,
# so the image holds it once and with its owner. The standalone folder also has
# most of public/, which is copied whole below.
RUN --mount=type=bind,from=next-cache,target=/repo/apps/web/.next/cache,rw \
    test -n "$NEXT_PUBLIC_APP_URL" && test -n "$NEXT_PUBLIC_DOCS_URL" \
 && bun ../../scripts/build-info/write.ts web public/build-info.json \
 && unset HYPE_COMMIT HYPE_BUILD HYPE_SOURCE \
 && bun run env:generate \
 && NODE_ENV=production bun run build \
 && bun src/static-br/write.ts .next/static .next/cache/static-br \
 && mkdir -p /out /next-cache-out \
 && if [ "$NEXT_BUILD_CACHE" = save ]; then cp -a .next/cache/turbopack .next/cache/static-br /next-cache-out/; fi \
 && rm -rf .next/standalone/apps/web/public \
 && mv .next/standalone/apps/web/.next /out/next \
 && mv .next/static /out/next/static \
 && mkdir -p /out/next/cache

FROM scratch AS next-cache-out
COPY --from=build /next-cache-out /

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runtime
# KEEP_ALIVE_TIMEOUT: idle keep-alive sockets outlive the edge proxy's
# (Caddy: 2 min); Node's 5 s default resets sockets the proxy is reusing (502s).
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3001 \
    KEEP_ALIVE_TIMEOUT=130000
WORKDIR /app
# Security fixes Alpine released after the base image was built, and no npm,
# npx or corepack: the server never runs them and the image scan in CI fails on
# a fixable high finding in what they bring along (#1424).
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
RUN addgroup -g 10001 -S hype && adduser -u 10001 -S -G hype -H -s /sbin/nologin hype
COPY --chown=root:root --chmod=755 docker/env-from-files.sh /usr/local/bin/env-from-files
# Standalone server (traced node_modules incl. workspace packages), then its
# .next with the scripts and styles, and public/. Next writes its incremental
# (ISR) and image caches under .next at runtime, so that folder is the hype
# user's: set here, as a chown in a later step stores every file twice (#991).
COPY --from=build --chown=root:root /repo/apps/web/.next/standalone /app
COPY --from=build --chown=hype:hype /out/next /app/apps/web/.next
COPY --from=build --chown=root:root /repo/apps/web/public /app/apps/web/public
# Valve's TF2 fonts for /update are not in git (AGPL repo, Valve files): they
# come from our FastDL, pinned by sha256 (scripts/valve-assets/manifest.json;
# the hygiene test keeps these lines and the manifest in step). The build
# machine's address must be on the zeus.titan.tf allow-list.
ADD --chown=root:root --chmod=644 --checksum=sha256:95a87a65da0b20911b7606dae8096b2b31134a4f7c712627c36a6da9b6973a31 https://zeus.titan.tf/tf/resource/hype-web/tf2-build.ttf /app/apps/web/public/update/tf2-build.ttf
ADD --chown=root:root --chmod=644 --checksum=sha256:a541a60b559fb54a138c02e155d7da81beb3aa205f85e4b7ee5fefb16d53e89f https://zeus.titan.tf/tf/resource/hype-web/tf2-secondary.ttf /app/apps/web/public/update/tf2-secondary.ttf
ADD --chown=root:root --chmod=644 --checksum=sha256:1c36e9e8f8e305fb0a889889bf55a06d0ab9aba13f88d5188ddf87122d5c1af1 https://zeus.titan.tf/tf/resource/hype-web/TF2.ttf /app/apps/web/public/update/tf2-numbers.ttf
# ADD --chmod also sets the mode of the folder it creates (update/ became
# 644, so the hype user could not open it and the fonts answered 500).
RUN chmod 755 /app/apps/web/public/update
# varlock loads .env.schema from the working directory at startup.
COPY --from=build --chown=root:root /repo/apps/web/.env.schema /app/apps/web/.env.schema
# Sends the Brotli copies written beside the scripts and styles above (#1459).
COPY --from=build --chown=root:root /repo/apps/web/src/static-br/serve.ts /app/apps/web/static-br.mts
# Logs each of Node's own warnings once, with its place (#2104). Both are .mts
# here: the image's package.json does not say that .ts files are modules.
COPY --from=build --chown=root:root /repo/apps/web/src/node-warnings/log.ts /app/apps/web/node-warnings.mts
# The launcher's release notes: /docs/help/launcher-releases lists them, and the
# site draws its docs pages per visit (components/docs/launcher-releases.tsx).
COPY --from=build --chown=root:root /repo/apps/desktop/release-notes /app/apps/desktop/release-notes
WORKDIR /app/apps/web
USER hype
EXPOSE 3001
# Asked every 2 s until the first good answer: each deploy waits for it (#991).
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/env-from-files"]
CMD ["node", "--import", "./node-warnings.mts", "--import", "./static-br.mts", "server.js"]
