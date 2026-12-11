#!/usr/bin/env bash
# Static handle-leak check (ratchet) over the NEW plugins: the same files as lint.sh
# (game/plugins.txt, their titan-<name>/ dirs and include/titan/**). lint.sh runs it.
# The rules are in game/scripts/leak-check.awk; reviewed hand-offs are in
# game/scripts/leak-check.allow.
#
#   game/scripts/leak-check.sh                 # the new plugins
#   game/scripts/leak-check.sh --legacy        # scripting/legacy/** (audit aid, not in CI)
#   game/scripts/leak-check.sh file.sp ...     # these files only (tests)
#
# Env: LEAK_ALLOW (default game/scripts/leak-check.allow)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRIPTING="$ROOT/game/tf/addons/sourcemod/scripting"
LIST="$ROOT/game/plugins.txt"
ALLOW="${LEAK_ALLOW:-$ROOT/game/scripts/leak-check.allow}"
AWK="${AWK:-awk}"

files=()
if [[ $# -gt 0 && "$1" == "--legacy" ]]; then
	while IFS= read -r f; do files+=("$f"); done < <(find "$SCRIPTING/legacy" -type f -name '*.sp' -not -path '*/legacy/include/*' | sort)
elif [[ $# -gt 0 ]]; then
	files=("$@")
else
	while IFS= read -r line || [[ -n "$line" ]]; do
		line="${line%%#*}"
		line="$(echo "$line" | xargs)"
		[[ -z "$line" ]] && continue
		files+=("$SCRIPTING/$line")
		dir="$SCRIPTING/${line%.sp}"
		if [[ -d "$dir" ]]; then
			while IFS= read -r f; do files+=("$f"); done < <(find "$dir" -type f -name '*.sp' | sort)
		fi
	done < "$LIST"
	while IFS= read -r f; do files+=("$f"); done < <(find "$SCRIPTING/include/titan" -type f -name '*.inc' | sort)
fi

if [[ ${#files[@]} -eq 0 ]]; then
	echo "leak-check: no files" >&2
	exit 2
fi
if "$AWK" -v ALLOW="$ALLOW" -f "$ROOT/game/scripts/leak-check.awk" "$ALLOW" pass=1 "${files[@]}" pass=2 "${files[@]}"; then
	echo "leak-check: ${#files[@]} file(s) clean"
else
	echo "leak-check: handle leaks found (fix them, or list a reviewed hand-off in $(basename "$ALLOW"))" >&2
	exit 1
fi
