#!/usr/bin/env bash
# One job of ci.yml's test matrix, on a 4-core GitHub-hosted runner:
#   0    query-plan guards (no COLLSCAN, no blocking sort, bounded
#        docsExamined) and security regressions (rate-limit store cost, IPv6
#        /64 buckets, staff grant expiry, atomic ban appeal, Discord relay
#        escaping), each named on its own, then the other packages' tests; beside
#        and after them the server tests of APART below, so that this job takes
#        about as long as the others (#991);
#   1-   the other server tests: shards 3g-2, 3g-1 and 3g of SHARDS, side by side,
#        the slow files spread over them by their seconds (SLOW in test-shared.ts)
#        (each test process has a database of its own, packages/db/src/testing.ts).
#        SHARDS must stay 3 x the server groups: 15 for the five of ci.yml (#991),
#        12 (the default) for the four of a trial (try.yml, trial-lines.ts). Each shard
#        loads the app once for all its files, and runs every file that failed again
#        on its own: only that second run can fail the job (apps/server
#        src/scripts/test-shared.ts, #966). ALONE=1 runs every file on its own.
# NO_SERVER=1 (trials of a change without server code, scripts/ci/trial-lines.ts) makes
# group 0 the other packages' tests, the server tests that read other folders, such as
# those that look for a picture in apps/web/public or a line in the docs, and the
# server tests in the change itself.
# First waits for the MongoDB replica set ci.yml starts in the background
# ($RUNNER_TEMP/mongo.rc). Each part's output is one log group; each failed
# part is an ::error:: line, and the job fails when any part failed. A server
# part in which only docs and API list tests failed counts as passed: they are
# a ::warning::, and CI OK (never Ship OK) goes red on them (paperwork.ts, #966).
set -uo pipefail
group="${1:?usage: test-group.sh <0 to SHARDS/3>}"
shards="${SHARDS:-12}"
tmp="${RUNNER_TEMP:-/tmp}"
# Every route as every kind of user: 2 minutes in one file.
ROUTE_ACCESS="src/authz/matrix.test.ts"
# Has one file of 1.5 minutes (3,000 chests in one press).
BULK_JOBS="src/services/bulk-jobs/"
COMMERCE="src/services/commerce/"
# Group 0 runs these, the shards leave them out: a path here must be started in
# group 0 below, or nobody runs it.
APART=("$ROUTE_ACCESS" "$BULK_JOBS" "$COMMERCE")
script=test:shared
[ "${ALONE:-}" = 1 ] && script=test
if ! [[ "$group" =~ ^[0-9]+$ ]] || [ $((group * 3)) -gt "$shards" ]; then
  echo "::error::There is no test group $group: 0 to $((shards / 3)) hold all tests"
  exit 1
fi
failed=()
paperwork="$tmp/paperwork.txt"
: > "$paperwork"

# mongo-replset.sh gives up on its own within about 6 minutes.
for _ in $(seq 1 420); do [ -f "$tmp/mongo.rc" ] && break; sleep 1; done
echo "::group::MongoDB replica set"
cat "$tmp/mongo.log" 2>/dev/null
echo "::endgroup::"
if [ "$(cat "$tmp/mongo.rc" 2>/dev/null)" != 0 ]; then
  echo "::error::The MongoDB replica set did not start"
  exit 1
fi

part() { # <name> <command...>: one part, in order, named in the log
  local name="$1"
  shift
  echo "::group::$name"
  "$@" || failed+=("$name")
  echo "::endgroup::"
}

names=()
pids=()
start() { # <name> <package script> <bun test arguments...>: server tests in the background
  names+=("$1")
  shift
  bun run --cwd apps/server "$@" > "$tmp/server-${#pids[@]}.log" 2>&1 &
  pids+=("$!")
}

finish() { # waits for all of them, each one's output in the log
  local i rc
  for i in "${!pids[@]}"; do
    rc=0
    wait "${pids[$i]}" || rc=$?
    case $rc in
      0) ;;
      1) bun scripts/ci/paperwork.ts "$tmp/server-$i.log" >> "$paperwork" || failed+=("${names[$i]}") ;;
      *) failed+=("${names[$i]}") ;;
    esac
    echo "::group::${names[$i]}"
    cat "$tmp/server-$i.log"
    echo "::endgroup::"
  done
}

if [ "$group" = 0 ] && [ "${NO_SERVER:-}" = 1 ]; then
  # A client folder as a path or as one part of it: "../web/public", join("..", "web").
  names_client="[\"'\`./](web|native|desktop|extension)[\"'/]|packages/(site|ui|tf-stage)"
  # Files read by the test, or by a helper it imports (docs, API list, map pictures, game modes).
  reads_files="node:fs|from \"bun\"|import\.meta\.|process\.cwd|(\.\./){4,}|/(docs|openapi-snapshot|mode-build|renders|store|targets)\""
  mapfile -t readers < <(
    {
      (cd apps/server && grep -rlE --include='*.test.ts' --include='*.test.tsx' "$names_client|$reads_files" src) | grep -vxF "$ROUTE_ACCESS"
      git diff --cached --name-only --diff-filter=d -- apps/server | sed -nE 's#^apps/server/(.*\.test\.tsx?)$#\1#p'
    } | sort -u
  )
  if [ "${#readers[@]}" -lt 50 ]; then
    echo "::error::Only ${#readers[@]} server tests read other folders: the search in test-group.sh is wrong"
    exit 1
  fi
  start "Server tests that read other folders (${#readers[@]} files)" "$script" "${readers[@]/#/./}"
  part "Tests (other packages)" bunx turbo run test --continue --filter=!server
elif [ "$group" = 0 ]; then
  start "Route access (every route as every kind of user)" test "$ROUTE_ACCESS"
  start "Server tests: shop and trades ($COMMERCE)" "$script" "$COMMERCE"
  part "Query plans" bun run test:query-plans
  part "Security regressions" bun run test:security
  # Before the other packages, not after them: at the end it held this job up on its own (#991).
  start "Server tests: bulk openings ($BULK_JOBS)" "$script" "$BULK_JOBS"
  part "Tests (other packages)" bunx turbo run test --continue --filter=!server
else
  apart=()
  for path in "${APART[@]}"; do
    case "$path" in */) path="$path**" ;; esac
    apart+=("--path-ignore-patterns=$path")
  done
  for s in $((group * 3 - 2)) $((group * 3 - 1)) $((group * 3)); do
    start "Server shard $s of $shards" "$script" "${apart[@]}" --shard="$s/$shards"
  done
fi
finish

if [ -s "$paperwork" ]; then
  sed 's/^/::warning::Docs or API list out of date, does not hold the release: /' "$paperwork"
  echo "paperwork=$(paste -sd ';' "$paperwork")" >> "${GITHUB_OUTPUT:-/dev/null}"
fi
for name in "${failed[@]}"; do
  echo "::error::$name failed"
  for i in "${!names[@]}"; do
    [ "${names[$i]}" = "$name" ] && grep -E '^\(fail\)' "$tmp/server-$i.log"
  done
done
[ "${#failed[@]}" -eq 0 ]
