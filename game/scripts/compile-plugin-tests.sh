#!/usr/bin/env bash
# Compile the plugins' own tests (game/tf/addons/sourcemod/scripting/tests/test-*.sp), all at once
# (titantf/titan#2832). They run inside a TF2 server, by hand (.github/workflows/plugin-tests.yml),
# so without this nobody sees that a change broke one. The includes are those of game/tests/plugin-tests.sh.
#
#   game/scripts/compile-plugin-tests.sh <spcomp64>
set -euo pipefail

S="$(cd "$(dirname "${BASH_SOURCE[0]}")/../tf/addons/sourcemod/scripting" && pwd)"
SPCOMP=$(realpath "${1:?spcomp64}")
SM="$(dirname "$SPCOMP")"
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
export S SPCOMP SM OUT

one() {
	local n
	n=$(basename "$1" .sp)
	"$SPCOMP" "$1" -i"$S" -i"$SM/include" -i"$S/include" -v0 -o"$OUT/$n.smx" >"$OUT/$n.log" 2>&1 && return
	printf '==> tests/%s.sp does not compile\n%s\n' "$n" "$(cat "$OUT/$n.log")"
	return 1
}
export -f one

files=("$S"/tests/test-*.sp)
printf '%s\0' "${files[@]}" | xargs -0 -n 1 -P "$(nproc)" bash -c 'one "$0"' || exit 1
echo "${#files[@]} test plugins compile"
