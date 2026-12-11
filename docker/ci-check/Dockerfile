# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e
# The server-side check (docs/ops/ci.md): building this image IS the check.
# The ship script builds it in the capped builder before the three image
# builds; a failed check fails the build, and nothing ships.
#   docker buildx build --builder hype-build -f docker/ci-check/Dockerfile \
#     --build-arg GIT_SHA=<sha> --output type=local,dest=<empty dir> .
#
# It runs `bun run ci` (scripts/ci/check.ts --profile light) with --bail:
# install check, codegen, lint, types, hygiene, the game and docs checks, the
# tests of every workspace (the MongoDB suites against a throwaway mongod in
# the same RUN), then the production builds of apps/web and apps/fumadocs.
# Memory: the builder has 2 CPUs and 1.6 GB of RAM on a host shared with
# production, so every step runs alone (one workspace at a time, turbo
# concurrency 1), Node's heap is capped for the type check and the builds, and
# mongod keeps a 256 MB WiredTiger cache.
#
# Base: the mongo image the production compose file pins (same tag and
# digest), because mongod has no musl (alpine) build. Bun and Node are the
# glibc builds of the versions the repo pins (packageManager, .node-version);
# scripts/hygiene/supply-chain.test.ts keeps all of it in step.
# Context: Dockerfile.dockerignore next to this file (BuildKit reads it
# instead of the root .dockerignore), which keeps the whole source tree.

FROM mongo:8.0.34@sha256:b9924c330a8bbc5800fe9c69f04a84e221eca7b28fd049a0354147d9908fa142 AS check
COPY --from=oven/bun:1.4.5-debian@sha256:3dddea58e1f8f2240eca906b023fedb944f9a8352515a35309fd0c879fe00aaa /usr/local/bin/bun /usr/local/bin/bun
COPY --from=node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 /usr/local/bin/node /usr/local/bin/node
# git: the hygiene suites list tracked files with `git ls-files`.
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && node --version && bun --version && mongod --version | head -n 1
WORKDIR /repo
COPY . .
# The context has no .git: an index of the copied tree (minus .gitignore)
# stands in for the tracked files.
RUN git init -q \
    && git add -A
# No postinstall here: the check's codegen steps run the root one and every
# workspace's own (apps/extension: wxt prepare) with the test environment
# set. The cache mount keeps downloaded packages between builds.
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --ignore-scripts
ENV CI_CONCURRENCY=1 \
    CI_NODE_HEAP_MB=1280 \
    TEST_MONGO_URL=mongodb://127.0.0.1:27017/?replicaSet=rs0 \
    TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1
ARG GIT_SHA=unknown
# mongod lives only for this RUN (single-member replica set rs0, as in the
# tests' default TEST_MONGO_URL); its exit code never hides the check's.
RUN mkdir -p /tmp/ci-db \
    && mongod --fork --quiet --logpath /tmp/ci-db/mongod.log --dbpath /tmp/ci-db \
       --bind_ip 127.0.0.1 --port 27017 --replSet rs0 --wiredTigerCacheSizeGB 0.25 \
    && mongosh --quiet --eval "rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] }).ok" \
    && i=0 \
    && until mongosh --quiet --eval "db.hello().isWritablePrimary" | grep -q true; do \
         i=$((i + 1)); [ "$i" -lt 60 ] || exit 1; sleep 1; \
       done \
    && { bun scripts/ci/check.ts --profile light --bail; rc=$?; \
         mongod --dbpath /tmp/ci-db --shutdown > /dev/null 2>&1; \
         [ "$rc" -eq 0 ] || exit "$rc"; } \
    && echo "ci-check passed for ${GIT_SHA}" > /ci-check-passed

# A passing build leaves only this marker file (no large image).
FROM scratch AS result
COPY --from=check /ci-check-passed /ci-check-passed
