#!/usr/bin/env bash
# Part of step 4 of setup.sh on the MvM server: the robot icons of game/custom/mvm/mode-mvm-additions.txt
# (titantf/titan#805) until mode-mvm ships them. Sourced by setup-potato-memes.sh (it uses potato_blob and
# the variables and helpers of setup.sh), never run alone.
# titan-mvm sends a mission's files only when they are on this disk (#890), so they go in as
# tf/custom/titan-mvm-additions, the same copies players download from the FastDL. Root fetches each one
# into the vendor cache and checks its git blob hash (the 6th column when the FastDL holds another copy
# than the pinned source, else the 1st), then tf2 copies it in. Paths stay in lower case: titan-mvm tries a
# popfile's spelling, then lower case, and the FastDL has the lower case names. A file that left the list
# leaves the folder. A failed download is logged and skipped, it never stops setup.
mvm_add_cache=$VENDOR_CACHE/titan-mvm-additions mvm_add_dst=$TF/custom/titan-mvm-additions mvm_add_n=0 mvm_add_bad=0
mkdir -p "$mvm_add_cache"
declare -A mvm_add_there=()   # already right on this server: no download, no copy (#5310)
mvm_add_rows=$(grep -v '^#' "$G/custom/mvm/mode-mvm-additions.txt" | tr -d '\r' | awk -F'\t' 'NF == 5 || NF == 6 { print (NF == 6 ? $6 : $1) "\t" $5 }' | sort -u)
while IFS=$'\t' read -r sha p; do
	[[ -n $p ]] || continue
	if ! [[ $sha =~ ^[0-9a-f]{40}$ && $p =~ ^(materials|models|sound|particles)/[a-z0-9_./-]+$ && $p != *..* ]]; then
		say "titan-mvm-additions: bad mode-mvm-additions.txt line for $p, skipped"; continue
	fi
	mvm_add_n=$((mvm_add_n + 1)); f=$mvm_add_cache/$p
	if [[ -f $mvm_add_dst/$p && $(potato_blob "$mvm_add_dst/$p") == "$sha" ]]; then mvm_add_there[$p]=1; continue; fi
	if [[ ! -f $f || $(potato_blob "$f") != "$sha" ]]; then
		mkdir -p "${f%/*}"
		curl -fsSL --retry 3 -A "Half-Life 2" "https://zeus.titan.tf/tf/$p.bz2" 2>>"$LOG" | bzip2 -dc >"$f.part" 2>>"$LOG" && mv -f "$f.part" "$f"
		rm -f "$f.part"
		[[ -f $f && $(potato_blob "$f") == "$sha" ]] || { rm -f "$f"; mvm_add_bad=$((mvm_add_bad + 1)); echo "titan-mvm-additions FAILED: $p" >>"$LOG"; }
	fi
done <<<"$mvm_add_rows"
chmod -R a+rX "$mvm_add_cache" || true
mvm_add_paths=$(cut -f2 <<<"$mvm_add_rows")
while IFS=$'\t' read -r sha p; do
	if [[ -n $p && -z ${mvm_add_there[$p]:-} && -f $mvm_add_cache/$p ]]; then tf2_install -D "$mvm_add_cache/$p" "$mvm_add_dst/$p"; fi
done <<<"$mvm_add_rows"
if [[ -d $mvm_add_dst ]]; then
	while IFS= read -r -d '' f; do
		grep -qxF -- "${f#"$mvm_add_dst"/}" <<<"$mvm_add_paths" || as_tf2 rm -f -- "$f"
	done < <(find "$mvm_add_dst" -type f -print0)
fi
say "MvM icon additions (#805): $((mvm_add_n - mvm_add_bad)) of $mvm_add_n in tf/custom/titan-mvm-additions$([[ $mvm_add_bad == 0 ]] || echo ", $mvm_add_bad download or hash FAILED (see $LOG)")"
