#!/usr/bin/env bash
# The titan.tf website image, and the build cache that makes it quick (#991).
#   scripts/ci/web-image.sh image <cache folder>  hype-web:<sha7>, built with the cache in the folder (may be empty)
#   scripts/ci/web-image.sh cache <cache folder>  puts a new cache in the folder, no image
# One script for both, because a cache only helps a build with the same arguments.
# release-images.yml makes the image, web-cache.yml the cache.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
MODE=$1
CACHE=$2
SHA=$(git rev-parse HEAD)
S7=${SHA::7}
TMP=$(mktemp -d)
mkdir -p "$CACHE"

# Valve's TF2 fonts (the web Dockerfile's ADD lines from zeus.titan.tf) never go into this public build: the
# titan.tf box adds them after the download, checked against the same sha256 pins (hype.sh).
bash scripts/ci/web-dockerfile.sh > "$TMP/Dockerfile"

ARGS=(-f "$TMP/Dockerfile" --build-context "next-cache=$CACHE"
	--build-arg SERVER_URL=http://api:3000
	--build-arg NEXT_PUBLIC_APP_URL=https://titan.tf
	--build-arg NEXT_PUBLIC_DOCS_URL=https://docs.titan.tf
	--build-arg CLIENT_IP_HEADER=x-real-ip
	--build-arg DOCS_SERVER_URL=http://docs:4000
	--build-arg TRUSTED_PROXY_HOPS=0
	--build-arg TF2_ASSETS_DIR=/srv/hype-assets/tf2
	--build-arg NEXT_SKIP_TYPECHECK=1
	--build-arg HYPE_COMMIT="$SHA" --build-arg HYPE_BUILD="$(git rev-list --count HEAD)"
	--build-arg HYPE_SOURCE="$GITHUB_REPOSITORY")
echo "web build cache: $(du -sm "$CACHE" | cut -f1) MB"

if [ "$MODE" = cache ]; then
	# Compiled from nothing: a cache made on top of an older one is bigger and helps less. 27 Dec: 1.8 to 2.8 minutes
	# of compiling with a first one, 2.4 to 3.6 with one made on top of it. The Brotli copies are taken over.
	rm -rf "$CACHE/turbopack"
	docker build "${ARGS[@]}" --build-arg NEXT_BUILD_CACHE=save --target next-cache-out \
		--output "type=local,dest=$CACHE-new" .
	[ -d "$CACHE-new/turbopack" ]
	rm -rf "$CACHE"
	mv "$CACHE-new" "$CACHE"
	echo "web build cache for the next builds: $(du -sm "$CACHE" | cut -f1) MB"
	exit 0
fi

docker build "${ARGS[@]}" --build-arg NEXT_BUILD_CACHE=1 --target runtime \
	--label hype.valve-assets=box --label hype.builder=github --label hype.commit="$S7" \
	--label org.opencontainers.image.source="https://github.com/$GITHUB_REPOSITORY" \
	-t "hype-web:$S7" . 2>&1 | tee "$TMP/log"

# With a good cache next build compiles in 6 to 37 seconds. A new package or a change that most pages use makes the
# cache useless: 64 to 264 seconds, for every later commit too, until there is a new one (68 builds of 31 Dec).
took=$(sed 's/\x1b\[[0-9;]*m//g' "$TMP/log" |
	sed -nE 's/.*Compiled successfully in ([0-9.]+) ?(ms|s|min).*/\1 \2/p' | tail -1 |
	awk '{ print int($2 == "min" ? $1 * 60 : $2 == "ms" ? $1 / 1000 : $1) }')
echo "compiled in ${took:-an unknown number of} seconds"
if [ "${took:-999}" -gt 50 ]; then
	echo "cache=old" >> "$GITHUB_OUTPUT"
fi
