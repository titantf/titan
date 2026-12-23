#!/usr/bin/env bash
# Part of step 4 of setup.sh: the Golden and Ice skins' class models (game/server/golden-files.txt, titantf/titan#1346,
# #1487), the stock class models pointed at a gold and an ice statue material. titan-cosmetics (skin_statue.sp) shows a
# living statue player as one only when the class's model is on disk, else it keeps a tint. Sourced by setup.sh (it
# uses the variables and helpers that setup.sh defines), never run alone. Root fetches each file from the FastDL
# into the vendor cache and checks its git blob hash, then tf2 copies it into tf/custom/titan-golden. A failed
# download is logged and skipped, it never stops setup.
gold_blob() { { printf 'blob %d\0' "$(stat -c %s "$1")"; cat "$1"; } | sha1sum | cut -c1-40; }
gold_cache=$VENDOR_CACHE/titan-golden gold_dst=$TF/custom/titan-golden gold_n=0 gold_bad=0
mkdir -p "$gold_cache"
gold_rows=$(grep -v '^#' "$G/server/golden-files.txt" | tr -d '\r' | awk -F'\t' 'NF == 3 { print $1 "\t" $3 }' | sort -u)
while IFS=$'\t' read -r sha p; do
	[[ -n $p ]] || continue
	if ! [[ $sha =~ ^[0-9a-f]{40}$ && $p =~ ^(materials|models)/[a-z0-9_./-]+$ && $p != *..* ]]; then
		say "titan-golden: bad golden-files.txt line for $p, skipped"; continue
	fi
	gold_n=$((gold_n + 1)); f=$gold_cache/$p
	if [[ ! -f $f || $(gold_blob "$f") != "$sha" ]]; then
		mkdir -p "${f%/*}"
		curl -fsSL --retry 3 -A "Half-Life 2" "https://zeus.titan.tf/tf/$p.bz2" 2>>"$LOG" | bzip2 -dc >"$f.part" 2>>"$LOG" && mv -f "$f.part" "$f"
		rm -f "$f.part"
		[[ -f $f && $(gold_blob "$f") == "$sha" ]] || { rm -f "$f"; gold_bad=$((gold_bad + 1)); echo "titan-golden FAILED: $p" >>"$LOG"; }
	fi
done <<<"$gold_rows"
chmod -R a+rX "$gold_cache" || true
while IFS=$'\t' read -r sha p; do
	if [[ -n $p && -f $gold_cache/$p ]]; then tf2_install -D "$gold_cache/$p" "$gold_dst/$p"; fi
done <<<"$gold_rows"
say "Golden, Ice, Civilian and Yeti skin models (#1346, #1487, #1591): $((gold_n - gold_bad)) of $gold_n files in tf/custom/titan-golden$([[ $gold_bad == 0 ]] || echo ", $gold_bad download or hash FAILED (see $LOG)")"
