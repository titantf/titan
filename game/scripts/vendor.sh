#!/usr/bin/env bash
# Download, verify and install the pinned third-party game binaries listed in
# game/vendor/lock.json (SourceMod, Metamod:Source, REST in Pawn, TF2Items). Nothing is
# extracted before its sha256 matches the lock. See docs/game/VENDOR.md.
#
#   game/scripts/vendor.sh fetch <artifact> <dir>   extract one artifact into <dir>
#   game/scripts/vendor.sh install <tf-dir>         install the server runtime
#                                                   (metamod, sourcemod + stock
#                                                   adminmenu, ripext, tf2items)
#                                                   into <tf-dir>/addons; changed files
#                                                   are renamed into place, never
#                                                   rewritten (a running server maps them)
#   game/scripts/vendor.sh check <tf-dir>           exit 0 when <tf-dir> has exactly that
#                                                   runtime, 3 and the differing paths if not
#   game/scripts/vendor.sh verify                   download + verify every artifact
#
# Env: VENDOR_CACHE (default ${XDG_CACHE_HOME:-~/.cache}/hype-game-vendor)
#      GITHUB_TOKEN (optional; sent only to github.com mirror URLs of titantf/hype)
#      KEEP_OTHER_GAMES=1 keeps the engine builds for games other than TF2
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LOCK="$ROOT/game/vendor/lock.json"
CACHE="${VENDOR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/hype-game-vendor}"

die() { echo "vendor.sh: $*" >&2; exit 1; }
field() { jq -er --arg a "$1" ".artifacts[\$a].$2" "$LOCK"; }

download() { # artifact → path of the verified archive in the cache
	local name="$1" file sha url tmp
	file="$(field "$name" file)" || die "unknown artifact: $name"
	sha="$(field "$name" sha256)"
	mkdir -p "$CACHE"
	if [[ -f "$CACHE/$file" ]] && echo "$sha  $CACHE/$file" | sha256sum -c --quiet - >/dev/null 2>&1; then
		echo "$CACHE/$file"; return
	fi
	tmp="$(mktemp "$CACHE/.dl.XXXXXX")"
	while read -r url; do
		local auth=()
		if [[ -n "${GITHUB_TOKEN:-}" && "$url" == https://github.com/titantf/hype/* ]]; then
			auth=(-H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/octet-stream")
		fi
		if curl -fsSL --retry 3 "${auth[@]}" -o "$tmp" "$url"; then
			if echo "$sha  $tmp" | sha256sum -c --quiet - >/dev/null 2>&1; then
				mv "$tmp" "$CACHE/$file"; echo "$CACHE/$file"; return
			fi
			echo "vendor.sh: checksum mismatch for $url" >&2
		else
			echo "vendor.sh: download failed: $url" >&2
		fi
	done < <(jq -r --arg a "$name" '.artifacts[$a].urls[]' "$LOCK")
	rm -f "$tmp"
	die "$name: no URL served $file with sha256 $sha"
}

extract() { # archive dir
	mkdir -p "$2"
	case "$1" in
		*.tar.gz) tar -xzf "$1" -C "$2" ;;
		*.zip) unzip -qo "$1" -d "$2" ;;
		*) die "unsupported archive: $1" ;;
	esac
}

stage_runtime() { # out-dir: the runtime files exactly as install puts them in <tf-dir>
	local out="$1" x name path
	x="$out.x"
	: >"$out.other"
	for name in metamod sourcemod ripext tf2items; do
		extract "$(download "$name")" "$x/$name"
		if [[ "${KEEP_OTHER_GAMES:-0}" != 1 && ( $name == metamod || $name == sourcemod ) ]]; then
			# Their engine builds for other games (csgo, l4d2, …): TF2 loads *.2.tf2.so. Only these
			# archives' own files go, listed in $out.other for install: a *.2.ep2v.so from elsewhere is
			# what TF2 plugins require by name (tf2items.ext.2.ep2v; the old rule deleted it on every run).
			(cd "$x/$name" && find addons -name '*.2.*.so' ! -name '*.2.tf2.so' -print -delete) >>"$out.other"
		fi
		while read -r path; do
			mkdir -p "$out/$(dirname "$path")"
			cp -a "$x/$name/$path" "$out/$(dirname "$path")/"
		done < <(jq -r --arg a "$name" '.artifacts[$a].install[]' "$LOCK")
		while read -r path; do # stock configs: installed only where the server has none
			mkdir -p "$out/.defaults/$(dirname "$path")"
			cp -a "$x/$name/$path" "$out/.defaults/$path"
		done < <(jq -r --arg a "$name" '.artifacts[$a].defaults // [] | .[]' "$LOCK")
	done
	mkdir -p "$out/.defaults/addons"
	cp -a "$x/metamod/addons/metamod.vdf" "$x/metamod/addons/metamod_x64.vdf" "$out/.defaults/addons/" 2>/dev/null || true
	[[ "${KEEP_OTHER_GAMES:-0}" == 1 ]] || rm -rf "$out/addons/metamod/bin/linuxsteamrt64"
	rm -rf "$x"
	# Files that game/tf has too (tf2.items.txt, common.phrases.txt): setup.sh puts titan's own copy on the server, so
	# that copy is the right one here. With the archive's, every setup run found a change and stopped the game (#2917).
	while IFS= read -r -d '' path; do
		path="${path#"$out"/}"
		[[ ! -f "$ROOT/game/tf/$path" ]] || cp "$ROOT/game/tf/$path" "$out/$path"
	done < <(find "$out" -path "$out/.defaults" -prune -o -type f -print0)
	[[ -z "$(find "$out" ! -type f ! -type d -print -quit)" ]] || die "unexpected link or special file in the runtime"
}

pending_runtime() { # out-dir tf-dir → the relative paths install would write
	local out="$1" tf="$2" f rel
	while IFS= read -r -d '' f; do
		rel="${f#"$out"/}"
		case "$rel" in
			.defaults/*) [[ -e "$tf/${rel#.defaults/}" ]] || echo "${rel#.defaults/}" ;;
			*) cmp -s "$f" "$tf/$rel" || echo "$rel" ;;
		esac
	done < <(find "$out" -type f -print0 | sort -z)
}

# A running server has the SourceMod and Metamod .so files mapped. Rewriting one in place (cp onto the
# same inode) changes the code under the live process and crashes it (64-bit HK server, 12 and 13 Dec
# 2026). Each changed file is copied next to its target and renamed over it, so a running server keeps
# the old inode and the next start loads the new one. Unchanged files are not touched.
# game/server/setup.sh also stops the game before it installs a runtime change.
install_runtime() { # tf-dir
	local tf="$1" stage rel src tmp n=0
	[[ -d "$tf" ]] || die "not a directory: $tf"
	stage="$(mktemp -d)"
	trap 'rm -rf "$stage"' RETURN
	stage_runtime "$stage/out"
	while IFS= read -r rel; do
		src="$stage/out/$rel"
		[[ -f "$src" ]] || src="$stage/out/.defaults/$rel"
		mkdir -p "$tf/$(dirname "$rel")"
		tmp="$(mktemp "$tf/$(dirname "$rel")/.vendor.XXXXXX")"
		cp -p "$src" "$tmp"
		mv -f "$tmp" "$tf/$rel"
		n=$((n + 1))
	done < <(pending_runtime "$stage/out" "$tf")
	if [[ "${KEEP_OTHER_GAMES:-0}" != 1 ]]; then
		while IFS= read -r rel; do rm -f "$tf/$rel"; done <"$stage/out.other"
		rm -rf "$tf/addons/metamod/bin/linuxsteamrt64"
	fi
	[[ -z "$(pending_runtime "$stage/out" "$tf")" ]] || die "runtime in $tf still differs from the lock after install"
	echo "vendor.sh: installed metamod, sourcemod, ripext, tf2items into $tf/addons ($n files changed)"
}

check_runtime() { # tf-dir → 0 when the installed runtime matches the lock; 3 and the paths when not
	local tf="$1" stage list
	[[ -d "$tf" ]] || die "not a directory: $tf"
	stage="$(mktemp -d)"
	trap 'rm -rf "$stage"' RETURN
	stage_runtime "$stage/out"
	list="$(pending_runtime "$stage/out" "$tf")"
	if [[ -z "$list" ]]; then echo "vendor.sh: runtime in $tf matches the lock"; return 0; fi
	echo "vendor.sh: $(wc -l <<<"$list") runtime files differ from the lock in $tf:"
	sed 's/^/  /' <<<"$list"
	return 3
}

case "${1:-}" in
	fetch)
		[[ $# -eq 3 ]] || die "usage: fetch <artifact> <dir>"
		archive="$(download "$2")"
		extract "$archive" "$3" ;;
	install) [[ $# -eq 2 ]] || die "usage: install <tf-dir>"; install_runtime "$2" ;;
	check) [[ $# -eq 2 ]] || die "usage: check <tf-dir>"; check_runtime "$2" ;;
	verify) for a in $(jq -r '.artifacts | keys[]' "$LOCK"); do download "$a" >/dev/null && echo "ok $a"; done ;;
	*) sed -n '2,19p' "$0"; exit 2 ;;
esac
