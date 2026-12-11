#!/usr/bin/env bash
# Build the Expo app's web target (static export) for the native runtime probe.
#
#   apps/web/e2e/native/build.sh <out-dir>
#
# The export loads metro.config.js the way every platform build does, so a
# config Metro cannot load fails here too. EXPO_PUBLIC_SERVER_URL /
# EXPO_PUBLIC_SITE_URL come from the environment (or apps/native/.env): the
# API the browser calls and the site origin. --clear: Metro's transform
# cache is shared per machine and does not key on those values, so a module
# cached by an export for another port would keep the old URL.
set -euo pipefail

OUT="${1:?usage: build.sh <out-dir>}"
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"

rm -rf "$OUT"
cd "$ROOT/apps/native"
CI=1 bunx expo export --platform web --clear --output-dir "$OUT"
