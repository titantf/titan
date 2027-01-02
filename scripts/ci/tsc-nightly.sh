#!/usr/bin/env bash
# tsc-nightly.sh <packages|server|web> [output folder]: does tsc find a type error that tsrs misses?
# Every push is checked with tsrs, the quicker port of the same checker (#2054).
# This runs both on each workspace whose `check-types` uses tsrs, from nothing,
# and compares place and code of the errors. For .github/workflows/tsc-nightly.yml,
# which runs the three parts side by side: `packages` is everything but web and server.
# Exit 1: tsc found something that tsrs did not, or a check was cut off.
# An error that both report does not fail it: ci.yml is red for that one.
set -uo pipefail
case "${1:-}" in
  packages) files=(apps/*/package.json packages/*/package.json tools/*/package.json) ;;
  server | web) files=("apps/$1/package.json") ;;
  *)
    echo "usage: tsc-nightly.sh <packages|server|web> [output folder]" >&2
    exit 2
    ;;
esac
part=$1 out=${2:-$(mktemp -d)}
mkdir -p "$out"
out=$(cd "$out" && pwd)
export GOMEMLIMIT=9GiB # the server's check with tsc took 15 GB of the runner's 16
missed=0 cut=0 seen=0

# One check in the current folder: check <workspace> <tool> <arguments...>
check() {
  local name=$1 tool=$2 log="$out/$1.$2.log" rc start=$SECONDS
  shift 2
  timeout -k 10 600 bunx --no-install "$tool" "$@" --pretty false --incremental false > "$log" 2>&1
  rc=$?
  sed -nE 's/^(.*\([0-9]+,[0-9]+\): error TS[0-9]+).*/\1/p; s/^(error TS[0-9]+).*/\1/p' "$log" | sort -u > "$out/$name.$tool.errors"
  echo "$name, $tool: exit $rc, $(wc -l < "$out/$name.$tool.errors") errors, $((SECONDS - start)) s"
  # 0 is clean, 1 and 2 are type errors, which it must then name.
  if [ "$rc" -gt 2 ] || { [ "$rc" -ne 0 ] && [ ! -s "$out/$name.$tool.errors" ]; }; then
    echo "::error::$name: $tool was cut off or broke (exit $rc)"
    tail -n 5 "$log"
    cut=1
  fi
}

for file in "${files[@]}"; do
  [[ "$part" != packages || ! "$file" =~ ^apps/(server|web)/ ]] || continue
  script=$(jq -r '.scripts["check-types"] // ""' "$file")
  [[ "$script" == *"tsrs "* ]] || continue
  name=$(basename "${file%/package.json}")
  read -ra args <<< "${script##*tsrs }"
  pushd "${file%/package.json}" > /dev/null || exit 1
  [[ "$script" != *"next typegen"* ]] || bunx next typegen > /dev/null || cut=1
  check "$name" tsrs "${args[@]}"
  check "$name" tsc "${args[@]}"
  popd > /dev/null || exit 1
  seen=$((seen + 1))
  only=$(comm -13 "$out/$name.tsrs.errors" "$out/$name.tsc.errors")
  if [ -n "$only" ]; then
    missed=1
    while read -r line; do echo "::error::$name: only tsc reports $line"; done <<< "$only"
    { echo "### $name: only tsc reports"; echo '```'; echo "$only"; echo '```'; } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  fi
  comm -23 "$out/$name.tsrs.errors" "$out/$name.tsc.errors" | sed "s/^/$name: only tsrs reports /"
done

echo "$seen workspaces checked with both"
[ "$seen" -gt 0 ] && [ "$missed" -eq 0 ] && [ "$cut" -eq 0 ]
