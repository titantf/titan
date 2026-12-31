#!/usr/bin/env bash
# Part of step 4 of setup.sh: Potato's Memes vs Machines missions (titantf/titan#962, GPL-3.0, credits in
# game/custom/mvm/potato-memes/README.md). Sourced by setup.sh, never run alone: it uses the variables and
# helpers that setup.sh defines.

# The folder goes in as tf/custom/potato-memes. The game reads tf/custom folders in name order before
# tf/scripts/population, so these copies win over older ones in tf/custom/titan-mvm-archive. A popfile
# that left the repo leaves the server too.
potato_src=$G/custom/mvm/potato-memes
potato_dst=$TF/custom/potato-memes
as_tf2 mkdir -p "$potato_dst/scripts/population"
tf2_install "$potato_src/LICENSE" "$potato_src/README.md" "$potato_dst/"
for f in "$potato_dst"/scripts/population/*.pop; do
	if [[ -e $f && ! -e $potato_src/scripts/population/${f##*/} ]]; then
		as_tf2 rm -f -- "$f"
	fi
done
tf2_install "$potato_src"/scripts/population/*.pop "$potato_dst/scripts/population/"
say "Memes vs Machines missions: $(find "$potato_dst/scripts/population" -name 'mvm_*.pop' | wc -l) popfiles in tf/custom/potato-memes"

# The rest of the folder's scripts (VScript, Lua and upgrade lists of the missions) go in as they are.
while IFS= read -r -d '' f; do
	tf2_install -D "$f" "$potato_dst/${f#"$potato_src"/}"
done < <(find "$potato_src/scripts" -type f ! -path '*/scripts/population/*' -print0)

# MvM servers: the models, materials and sounds the missions bring (content.txt), the same copies players
# download from the FastDL. Root fetches them into the vendor cache and checks each file's git blob hash,
# then tf2 copies them into tf/custom/potato-memes. Maps are left to the map fetcher, `titan` files are the
# folder's own (above), and scripts come with setup.sh. A failed download is logged and skipped, it never stops setup.
# configs/map-downloads.txt ("<map>\t<path>" lines) tells map-downloads.smx what to send on which map; a file that the
# map itself names and lacks (#4696) has "map" between the two.
potato_blob() { { printf 'blob %d\0' "$(stat -c %s "$1")"; cat "$1"; } | sha1sum | cut -c1-40; }
if [[ $TITAN_GAMEMODES == mvm ]]; then
	potato_cache=$VENDOR_CACHE/potato-memes potato_n=0 potato_bad=0
	mkdir -p "$potato_cache"
	declare -A potato_there=()   # already right on this server: no download, no copy (#5310)
	potato_rows=$(grep -v '^#' "$potato_src/content.txt" | awk -F'\t' 'NF == 5 && $4 != "titan" && $5 !~ /^(maps|scripts)\// { print $2 "\t" $5 }' | sort -u)
	while IFS=$'\t' read -r sha p; do
		[[ -n $p ]] || continue
		if ! [[ $sha =~ ^[0-9a-f]{40}$ && $p =~ ^(materials|models|sound|particles)/[A-Za-z0-9_./()-]+$ && $p != *..* ]]; then
			say "potato-memes: bad content.txt line for $p, skipped"; continue
		fi
		potato_n=$((potato_n + 1)); f=$potato_cache/$p
		if [[ -f $potato_dst/$p && $(potato_blob "$potato_dst/$p") == "$sha" ]]; then potato_there[$p]=1; continue; fi
		if [[ ! -f $f || $(potato_blob "$f") != "$sha" ]]; then
			mkdir -p "${f%/*}"
			curl -fsSL --retry 3 -A "Half-Life 2" "https://zeus.titan.tf/tf/$p.bz2" 2>>"$LOG" | bzip2 -dc >"$f.part" 2>>"$LOG" && mv -f "$f.part" "$f"
			rm -f "$f.part"
			[[ -f $f && $(potato_blob "$f") == "$sha" ]] || { rm -f "$f"; potato_bad=$((potato_bad + 1)); echo "potato-memes FAILED: $p" >>"$LOG"; }
		fi
	done <<<"$potato_rows"
	chmod -R a+rX "$potato_cache" || true
	while IFS=$'\t' read -r sha p; do
		if [[ -n $p && -z ${potato_there[$p]:-} && -f $potato_cache/$p ]]; then tf2_install -D "$potato_cache/$p" "$potato_dst/$p"; fi
	done <<<"$potato_rows"
	grep -v '^#' "$potato_src/content.txt" | awk -F'\t' 'NF == 5 { print $1 "\t" ($4 ~ /-mvm-map-files$/ ? "map\t" : "") $5 }' | tf2_write "$SM/configs/map-downloads.txt" 644
	say "Memes vs Machines files: $((potato_n - potato_bad)) of $potato_n in tf/custom/potato-memes$([[ $potato_bad == 0 ]] || echo ", $potato_bad download or hash FAILED (see $LOG)")"
	. "$G/server/setup-mvm-additions.sh"   # #805: the robot icons of mode-mvm-additions.txt, from the FastDL
fi
