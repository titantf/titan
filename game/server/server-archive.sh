#!/usr/bin/env bash
# The files only a running game server has, for a server set up from zero (game/server/NEW-SERVER.md):
# third-party plugins without a source or a download (NativeVotes, the old Hub's game modes, the Slender bots),
# the missions of tf/custom/titan-mvm-archive and three navigation meshes made for Attack on Teufort.
#   sudo server-archive.sh pack > files.tgz      on a running server of the same kind: reads only, needs no disk
#   sudo server-archive.sh unpack < files.tgz    on the new one, after its first setup.sh; then run setup.sh again
#   server-archive.sh check [mvm]                what this server's settings ask for and it does not have; with
#                                                mvm: what an MvM server needs, whatever the settings say
# unpack never replaces a file. Configs are not packed, they can hold keys: pack names them on stderr.
set -euo pipefail
export LC_ALL=C
G=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
TF=${TITAN_TF:-/srv/tf2/server/tf}
ENV=${TITAN_ENV:-/etc/titan/server.env}
PULL=${TITAN_PULL:-/etc/plugin-pull}
SM=addons/sourcemod
NAVS="cp_steel cp_degrootkeep cp_yukon_final"   # rotations/mvm.txt: not on the download server
COPIES=(! -name '*.bak*' ! -name '*.old' ! -name '*.pre-*' ! -path '*backup*' ! -path '*.bak*/*')
die() { echo "server-archive: $*" >&2; exit 2; }
# tf2 owns the game folder, so root never writes there itself (setup.sh)
as_tf2() { if [[ $(id -u) -eq 0 && -z ${TITAN_TF:-} ]]; then sudo -u tf2 "$@"; else "$@"; fi; }

pack() {
	[[ ! -t 1 ]] || die "pack writes the archive to stdout: send it to a file"
	cd "$TF"
	{
		# Titan's own plugins are built by setup.sh: an old build of one must not travel
		find "$SM/plugins/disabled" -type f -name '*.smx' ! -name 'titan-*' -print0
		# and no copies somebody kept of a file, nor a plugin that landed in the wrong folder
		find "$SM/extensions" "$SM/gamedata" "$SM/translations" -type f ! -name '*.autoload' ! -name '*.smx' "${COPIES[@]}" -print0
		[[ ! -d custom/titan-mvm-archive ]] || find custom/titan-mvm-archive -type f -print0
		for n in $NAVS; do [[ ! -f maps/$n.nav ]] || printf 'maps/%s.nav\0' "$n"; done
	} | tar -cz --null --no-recursion --owner=0 --group=0 -T -
	{
		echo "Configs this server has and the repo does not. Copy what the new server needs by hand, never keys:"
		(cd "$SM/configs" && find . -type f ! -path './titan/*' "${COPIES[@]}" | sort) | while read -r f; do
			[[ -e $G/tf/$SM/configs/$f ]] || echo "  ${f#./}"
		done
	} >&2
}

unpack() {
	local bad # t is not local: the trap reads it after the function
	[[ -d $TF/$SM/plugins ]] || die "no SourceMod in $TF: run setup.sh first"
	t=$(mktemp); trap 'rm -f "$t"' EXIT; cat > "$t"
	tar -tzf "$t" > /dev/null || die "not a whole archive"
	# only plain files, only in the folders pack takes
	bad=$(tar -tvzf "$t" | grep -vc '^-' || true)
	[[ $bad == 0 ]] || die "$bad entries are not plain files: nothing unpacked"
	bad=$(tar -tzf "$t" | grep -vcE "^($SM/(plugins/disabled|extensions|gamedata|translations)|custom/titan-mvm-archive|maps)/" || true)
	bad=$((bad + $(tar -tzf "$t" | grep -cE '(^|/)\.\.(/|$)' || true)))
	[[ $bad == 0 ]] || die "$bad entries lie outside the folders of a server archive: nothing unpacked"
	as_tf2 tar -xz --skip-old-files --no-same-owner -C "$TF" < "$t"
	echo "unpacked $(tar -tzf "$t" | wc -l) files, those already here kept. Now run setup.sh again."
}

# names on stdin, one line for them: "<n> <what>: the first five"
report() {
	local l n
	mapfile -t l; n=${#l[@]}
	(( n > 0 )) || return 0
	echo "$n $1 only a running server has: ${l[*]:0:5}$( (( n <= 5 )) || echo ' ...')"
}

check() {
	local hub p d found mode
	if [[ -r $ENV ]]; then set -a; . "$ENV"; set +a; fi
	compgen -G "$PULL/*.env" > /dev/null || echo "no plugin updates: plugin-pull-install.sh never ran here" # #6462
	mode=${1:-${TITAN_GAMEMODES:-0}}
	cd "$TF"
	hub=" ${TITAN_HUB_PLUGINS:-} "
	[[ $mode != mvm ]] || hub+="nativevotes "
	{
		for p in $hub; do
			found=
			for d in . disabled/hub disabled disabled/archive/{multi-mod,aot,hub-aot,hub-dev}; do
				[[ ! -f $SM/plugins/$d/$p.smx ]] || found=1
			done
			[[ -n $found ]] || echo "$p"
		done
		if [[ $mode != 0 ]]; then
			d=$G/custom/hub/map-cfg; [[ $mode != mvm ]] || d=$G/custom/mvm/map-cfg
			{ grep -rhoE '^sm plugins load disabled/[A-Za-z0-9_./-]+' "$d" || true; } | awk '{ print $4 }' | sort -u | while read -r p; do
				p=${p%.smx} # one that is always loaded needs no copy in disabled/
				[[ -f $SM/plugins/$p.smx || -f $SM/plugins/${p##*/}.smx ]] || echo "$p"
			done
		fi
	} | report plugins
	[[ $mode == mvm ]] || return 0
	comm -23 <(grep -v '^//' "$G/custom/mvm/missions-archive.txt" | awk 'NF { print tolower($1) }' | sort -u) \
		<(find scripts/population custom -path '*scripts/population/*' -name '*.pop' 2>/dev/null | sed 's#.*/##; s#\.pop$##' | tr '[:upper:]' '[:lower:]' | sort -u) \
		| report missions
	for p in $NAVS; do [[ -f maps/$p.nav ]] || echo "$p"; done | report "navigation meshes"
}

case ${1:-} in
	pack|unpack) [[ $(id -u) -eq 0 || -n ${TITAN_TF:-} ]] || die "run as root (sudo)"; "$1" ;;
	check) check "${2:-}" ;;
	*) sed -n '2,10p' "${BASH_SOURCE[0]}"; exit 2 ;;
esac
