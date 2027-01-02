#!/usr/bin/env bash
# Mark the phrases of event-phrases.txt as game events, in every language of a downloaded Attack on Teufort release
# (titantf/titan#7011): TITAN_EVENT_MARK of titan/common/tag.inc, two colour codes nobody sees, in front of the text.
# AOT writes "[AOT]" in front of every chat line: titan-chattag takes it off and shows a marked line without a tag,
# the others with "titan.tf | ".
#
#   mark-events.sh <the release's translations folder>
#
# A second run changes nothing. A phrase the release no longer has is named and does not stop the install: its line
# only keeps the tag.
set -euo pipefail

LIST=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/event-phrases.txt
DIR=${1:?usage: mark-events.sh <translations folder>}

for file in "$DIR"/aot.phrases.txt "$DIR"/*/aot.phrases.txt; do
	[[ -f $file ]] || continue
	awk '
		{ line = $0; sub(/\r$/, "", line) }
		NR == FNR { if (line != "" && line !~ /^#/) want["\t\"" line "\""] = 1; next }
		line ~ /^\t"/ { on = line in want }
		on && line ~ /^\t\t"[a-z]+"[\t ]+"/ && index(line, "\"\006\001") == 0 { sub(/^\t\t"[a-z]+"[\t ]+"/, "&\006\001") }
		{ print }
	' "$LIST" "$file" > "$file.new"
	mv "$file.new" "$file"
done
while IFS= read -r phrase; do
	phrase=${phrase%$'\r'}
	[[ -z $phrase || $phrase == \#* ]] && continue
	grep -qF "$(printf '\t"%s"' "$phrase")" "$DIR/aot.phrases.txt" \
		|| echo "mark-events.sh: Attack on Teufort has no phrase \"$phrase\" now, see event-phrases.txt"
done < "$LIST"
