#!/usr/bin/env bash
# The files a launcher release publishes, made from the signed bundles in
# $RUNNER_TEMP/assets (the sign job of .github/workflows/desktop.yml):
# latest.json, latest-portable.json, sidecars, SHA256SUMS and, with a Mac
# build, latest-mac.json. They go to $RUNNER_TEMP/publish.
#
#   VERSION  the release's version, without the v
#   MAC      true when the release has a Mac build (mac-gate.ts)
set -euo pipefail

bun scripts/release/desktop-assets.ts fragment --dir "$RUNNER_TEMP/assets/desktop-windows-x86_64" --key windows-x86_64
keep=()
if [ "$MAC" = true ]; then
  bun scripts/release/desktop-assets.ts fragment --dir "$RUNNER_TEMP/assets/desktop-darwin-aarch64" --key darwin-aarch64
else
  # titan.tf/downloads keeps the last Mac disk image, which must answer.
  curl -fsS "$DOWNLOADS_ORIGIN/launcher/latest.json" -o "$RUNNER_TEMP/live.json"
  curl -fsSI "$(jq -r '.platforms."darwin-aarch64-dmg".url' "$RUNNER_TEMP/live.json")" > /dev/null
  keep=(--keep-mac "$RUNNER_TEMP/live.json")
fi
bun scripts/release/desktop-assets.ts manifest --dir "$RUNNER_TEMP/assets" \
  --repo "$GITHUB_REPOSITORY" --tag "$GITHUB_REF_NAME" --version "$VERSION" \
  --base-url "$DOWNLOADS_ORIGIN" --notes "$(cat "$RUNNER_TEMP/meta/notes.md")" "${keep[@]}"
rm -rf "$RUNNER_TEMP/publish"
mkdir -p "$RUNNER_TEMP/publish"
cp -R "$RUNNER_TEMP/assets/release" "$RUNNER_TEMP/publish/release"
cp "$RUNNER_TEMP/meta/notes.md" "$RUNNER_TEMP/publish/notes.md"
# The Macs' own feed, only with a Mac build: without one the live file
# stays as it is, so a Mac on the last Mac version is up to date.
if [ "$MAC" = true ]; then
  jq '.platforms |= with_entries(select(.key | startswith("darwin-")))' \
    "$RUNNER_TEMP/publish/release/latest.json" > "$RUNNER_TEMP/publish/latest-mac.json"
fi
jq '{version, platforms: (.platforms | keys)}' "$RUNNER_TEMP/publish/release/latest.json"
jq '{version, url}' "$RUNNER_TEMP/publish/release/latest-portable.json"
