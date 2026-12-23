#!/usr/bin/env bash
# One part of the type check, for ci.yml's "Type check" jobs:
#   packages  every package and app except web
#   web       apps/web and the packages it uses
# A check the runner cut off (out of time or memory) says nothing about the
# code, so it runs once more, one package at a time. Cut off again, it prints
# TYPECHECK CUT OFF: the release gate then reruns the job instead of calling
# the commit broken.
set -uo pipefail
case "${1:-}" in
  packages) filter='!web' ;;
  web) filter=web ;;
  *)
    echo "usage: check-types.sh <packages|web>" >&2
    exit 2
    ;;
esac
log=$(mktemp)
trap 'rm -f "$log"' EXIT

for concurrency in 4 1; do
  timeout -k 10 300 bunx turbo run check-types --continue \
    --concurrency="$concurrency" --filter="$filter" 2>&1 | tee "$log"
  rc=${PIPESTATUS[0]}
  [ "$rc" -eq 0 ] && exit 0
  case "$rc" in
    124 | 137 | 143) ;; # out of time, or killed
    *) grep -Eq 'exited \((137|143)\)' "$log" || exit "$rc" ;;
  esac
  echo "::warning::The type check was cut off (exit $rc, $concurrency at a time)"
done
echo "TYPECHECK CUT OFF"
exit 1
