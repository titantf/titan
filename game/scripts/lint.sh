#!/usr/bin/env bash
# Lint the NEW plugins (game/plugins.txt, their titan-<name>/ dirs and include/titan/**)
# for the forbidden patterns of docs/game/ARCHITECTURE.md §10.4 / §14.2:
#   - SQL / Database outside titan-api (no SQL except inside titan-api)
#   - SteamWorks HTTP
#   - snapshot getters (TitanAPI_Get*) inside OnGameFrame / OnPlayerRunCmd
#   - HTTPResponse.Data read without a Status / IsJsonResponse check nearby (titan-api)
#   - a variable used as the format string of a print (remote text injection)
#   - committed server tokens (gs_...)
#   - handle leaks (game/scripts/leak-check.sh, reviewed hand-offs in leak-check.allow)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRIPTING="$ROOT/game/tf/addons/sourcemod/scripting"
LIST="$ROOT/game/plugins.txt"
errors=0

report() {
	echo "lint: $1" >&2
	errors=$((errors + 1))
}

files=()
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

for f in "${files[@]}"; do
	rel="${f#"$ROOT/"}"
	case "$rel" in
		*/titan-api.sp|*/titan-api/*) in_api=1 ;;
		*) in_api=0 ;;
	esac
	if [[ $in_api -eq 0 ]] && grep -nE '\bSQL_[A-Za-z]+\(|\bDatabase\b|SQLite_UseDatabase' "$f" >/dev/null; then
		report "$rel: SQL is only allowed inside titan-api"
	fi
	if grep -nE 'SteamWorks_(CreateHTTPRequest|SendHTTPRequest)' "$f" >/dev/null; then
		report "$rel: SteamWorks HTTP is forbidden (use titan-api)"
	fi
	if grep -nE 'gs_[A-Za-z0-9_-]{20,}' "$f" >/dev/null; then
		report "$rel: looks like a committed server token"
	fi
	# Getters in per-frame callbacks: track the body of OnGameFrame / OnPlayerRunCmd*.
	awk -v rel="$rel" '
		/^(public )?[A-Za-z]+ (OnGameFrame|OnPlayerRunCmd|OnPlayerRunCmdPost)\(/ { inside = 1 }
		inside && /TitanAPI_Get(Int|Bool|Float|String|JSON|ArrayLength|Setting|SettingString)\(/ {
			printf "lint: %s:%d: snapshot getter inside a per-frame callback\n", rel, NR > "/dev/stderr"; bad = 1
		}
		inside && /^}/ { inside = 0 }
		END { exit bad }
	' "$f" || errors=$((errors + 1))
	# Print functions must take a literal format string.
	if grep -nE '\b(PrintToChat|PrintCenterText|PrintHintText|ReplyToCommand|PrintToConsole)\([^,()]+,[[:space:]]*[A-Za-z_][A-Za-z0-9_.]*[[:space:]]*[,)]' "$f" >/dev/null \
		|| grep -nE '\b(PrintToChatAll|PrintCenterTextAll|PrintHintTextToAll|PrintToServer|LogMessage|LogError)\([[:space:]]*[A-Za-z_][A-Za-z0-9_.]*[[:space:]]*[,)]' "$f" >/dev/null; then
		report "$rel: a variable is used as a format string (print it as \"%s\")"
	fi
	if [[ $in_api -eq 1 ]]; then
		awk -v rel="$rel" '
			{ lines[NR] = $0 }
			/\.Data\b/ && !/IsJsonResponse/ {
				ok = 0
				for (i = NR - 20; i < NR; i++) if (i > 0 && (lines[i] ~ /IsJsonResponse|Status/)) ok = 1
				if (!ok) { printf "lint: %s:%d: .Data read without a Status/IsJsonResponse check\n", rel, NR > "/dev/stderr"; bad = 1 }
			}
			END { exit bad }
		' "$f" || errors=$((errors + 1))
	fi
done

# Every LAW_* code of include/titan/law/codes.inc must be fired somewhere (by macro
# name or by its string), built from a `law-dynamic` prefix, or listed as
# `law-dead` there: content using a code nobody fires never progresses.
LAW_INC="$SCRIPTING/include/titan/law/codes.inc"
dynamic="$(sed -n 's|^// law-dynamic: ||p' "$LAW_INC")"
dead="$(sed -n 's|^// law-dead: ||p' "$LAW_INC")"
law_sources=()
for f in "${files[@]}"; do
	[[ "$f" == "$LAW_INC" ]] || law_sources+=("$f")
done
while read -r name code; do
	code="${code//\"/}"
	if grep -qw "$name" "${law_sources[@]}" || grep -qF "\"$code\"" "${law_sources[@]}"; then
		continue
	fi
	ok=0
	for d in $dead; do [[ "$code" == "$d" ]] && ok=1; done
	for p in $dynamic; do [[ "$code" == "$p"* ]] && ok=1; done
	[[ $ok -eq 1 ]] || report "include/titan/law/codes.inc: $name (\"$code\") is never fired and not listed as law-dead"
done < <(grep -E '^#define LAW_[A-Z0-9_]+ "' "$LAW_INC" | awk '{print $2, $3}')

# Every custom voice item sound (titan-effects/voice.sp table, each random
# variant) must be in the precache list: the game will not play a sound that
# was never precached, and a wrong file name there means silence in game.
VOICE="$SCRIPTING/titan-effects/voice.sp"
PRECACHE="$ROOT/game/tf/addons/sourcemod/configs/titan/precache.default.txt"
SNIPER=2 # TFClassType; Voice_Resolve re-rolls the sniper's 2nd death cry variant
while IFS='|' read -r category function class path variants; do
	[[ "$path" == Titan2.1/* ]] || continue
	for ((v = 1; v <= variants; v++)); do
		[[ "$category" == death && "$class" == "$SNIPER" && $v -eq 2 ]] && continue
		# shellcheck disable=SC2059 # the table row is the format by design
		sound="$(printf "${path//%i/%d}" "$v")"
		[[ "$sound" == "$path" && $v -gt 1 ]] && break
		grep -qxF "sound	$sound" "$PRECACHE" \
			|| report "titan-effects/voice.sp: $category $function plays $sound, which is not in precache.default.txt"
	done
done < <(sed -nE 's/^[[:space:]]*"([a-z]+)\|([^|]+)\|([0-9]+)\|([^|]+)\|([0-9]+)",?[[:space:]]*$/\1|\2|\3|\4|\5/p' "$VOICE")

# Handle leaks (Panel, Menu, DataPack, KeyValues, JSON, files, traces): the
# static ratchet of game/scripts/leak-check.sh over the same files.
"$ROOT/game/scripts/leak-check.sh" >/dev/null || report "handle leaks (see the leak-check output above)"

if [[ $errors -gt 0 ]]; then
	echo "lint: $errors problem(s)" >&2
	exit 1
fi
echo "lint: ${#files[@]} file(s) clean"
