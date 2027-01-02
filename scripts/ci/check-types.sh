#!/usr/bin/env bash
# One part of the type check, for ci.yml's "Type check" jobs and its job Build:
#   packages  every package and app except web and server (in Build)
#   server    apps/server alone. With tsc it took 3 to 4 minutes and was often the last job
#             a release waited for (#991); tsrs takes seconds (#2054). Not through turbo:
#             without the packages before it, turbo's cache would not see a change in them.
#   web       apps/web and the packages it uses
# tsrs checks the TypeScript 7 packages, and tsc looks at them once a night (tsc-nightly.sh).
# Web and server are checked from nothing each time. With what tsc had saved of the run
# before (tsconfig.tsbuildinfo) it was faster, but it left out files that use a changed
# one, so main was green with type errors in it (#6989).
# A check the runner cut off (out of time or memory) says nothing about the
# code, so it runs once more, one package at a time. Cut off again, it prints
# TYPECHECK CUT OFF: the release gate then reruns the job instead of calling
# the commit broken.
set -uo pipefail
case "${1:-}" in
  packages) filters=('--filter=!web' '--filter=!server') ;;
  server) filters=() ;;
  web) filters=(--filter=web) ;;
  *)
    echo "usage: check-types.sh <packages|server|web>" >&2
    exit 2
    ;;
esac
log=$(mktemp)
trap 'rm -f "$log"' EXIT
# The memory of the biggest check, in the log: may it run before a push (#966)?
# With tsc the server's check took 15 GB of the runner's 16 and killed it; with tsrs
# it takes 3 GB (#2054).
measure=()
[ -x /usr/bin/time ] && measure=(/usr/bin/time -f 'Biggest type check: %M KB of memory, %e s in all')

for concurrency in 4 1; do
  if [ "$1" = server ]; then
    check=(bun run --cwd apps/server check-types)
  else
    check=(bunx turbo run check-types --continue --concurrency="$concurrency" "${filters[@]}")
  fi
  timeout -k 10 480 "${measure[@]}" "${check[@]}" 2>&1 | tee "$log"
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
