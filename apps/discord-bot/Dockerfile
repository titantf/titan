# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e
# Build from the repository root:
#   docker build -f apps/discord-bot/Dockerfile -t hype-discord-bot .
# Secrets never enter the build context: apps/discord-bot/Dockerfile.dockerignore
# (BuildKit) and the root .dockerignore (any other builder) exclude .env*,
# data/ and secrets/, and the runtime stage copies only what runs.
# Base images are pinned by tag + digest (Dependabot bumps both together;
# Bun matches packageManager in package.json).
# The image cards (src/cards) need: satori and @resvg/resvg-wasm (no native
# build, so the same image works on any CPU), the brand fonts in assets/fonts,
# the country flags from apps/web/public/flags, and two Alpine fallback fonts
# for names in other scripts (Noto Sans for Latin/Greek/Cyrillic, Droid Sans
# Fallback for CJK). Only those two font files are copied, not the packages.

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS deps
WORKDIR /repo
COPY . .
# Only the discord-bot workspace, production deps, no postinstall (varlock codegen is for other apps).
RUN bun install --frozen-lockfile --production --ignore-scripts --filter discord-bot \
 && mkdir -p node_modules apps/discord-bot/node_modules

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS fonts
RUN apk add --no-cache font-noto font-droid-nonlatin \
 && test -s /usr/share/fonts/noto/NotoSans-Bold.ttf \
 && test -s /usr/share/fonts/droid-nonlatin/DroidSansFallbackFull.ttf

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080
WORKDIR /app
# Non-root user with a FIXED uid/gid (10001) so host secret files can be
# chowned to it (chmod 400) instead of being made world-readable.
RUN addgroup -g 10001 -S bot && adduser -u 10001 -S -G bot -H -s /sbin/nologin bot
COPY --from=deps --chown=root:root /repo/node_modules /app/node_modules
COPY --from=deps --chown=root:root /repo/apps/discord-bot/node_modules /app/apps/discord-bot/node_modules
COPY --from=deps --chown=root:root /repo/apps/discord-bot/package.json /repo/apps/discord-bot/tsconfig.json /app/apps/discord-bot/
COPY --from=deps --chown=root:root /repo/apps/discord-bot/src /app/apps/discord-bot/src
COPY --from=deps --chown=root:root /repo/apps/discord-bot/assets /app/apps/discord-bot/assets
COPY --from=deps --chown=root:root /repo/apps/web/public/flags /app/apps/web/public/flags
COPY --from=fonts --chown=root:root /usr/share/fonts/noto/NotoSans-Bold.ttf /usr/share/fonts/noto/NotoSans-Bold.ttf
COPY --from=fonts --chown=root:root /usr/share/fonts/droid-nonlatin/DroidSansFallbackFull.ttf /usr/share/fonts/droid-nonlatin/DroidSansFallbackFull.ttf
WORKDIR /app/apps/discord-bot
USER bot
EXPOSE 8080
# Asked every 2 s until the first good answer: each deploy waits for it (#991).
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --start-interval=2s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
STOPSIGNAL SIGTERM
CMD ["bun", "run", "src/index.ts"]
