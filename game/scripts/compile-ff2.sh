#!/usr/bin/env bash
# Build Freak Fortress 2 (titantf/titan#5209) with the pinned SourceMod 1.12 compiler: upstream's source at the commit in
# game/server/plugins/freakfortress/pin.env with titan's respawn.patch, so a round start respawns nobody twice and
# the players win when they and the boss die together (#5360). Only the main plugin, freak_fortress_2.smx: the abilities
# stay the release's. Used by game/server/setup-addons.sh on the server,
# plugin-release.sh, CI (.github/workflows/game.yml) and the tests (game/tests/ff2-server.sh).
#
#   game/scripts/compile-ff2.sh <spcomp64> <out.smx>
#
# The version of the plugin names this build (`sm plugins list`): 1.3.<revision>-titan-<8 characters of the sha256 of
# respawn.patch>. The console variable ff2_version stays the release's: FF2 writes its config anew when it changes.
# Third-party code: its compiler warnings are printed, not made errors.
set -euo pipefail

G="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SPCOMP=${1:?spcomp64 path}
OUT=${2:?output .smx}
DIR=$G/server/plugins/freakfortress
INC="$(dirname "$SPCOMP")/include"

die() { echo "compile-ff2.sh: $*" >&2; exit 1; }
pin() { sed -n "s/^$1=//p" "$DIR/pin.env" | tr -d '\r'; }

[[ -x $SPCOMP ]] || die "spcomp not found: $SPCOMP"
REPO=$(pin FF2_REPO) COMMIT=$(pin FF2_COMMIT) REVISION=$(pin FF2_REVISION)
[[ $REPO =~ ^https://github\.com/Batfoxkid/Freak-Fortress-2-Rewrite(\.git)?$ ]] || die "bad FF2_REPO in pin.env"
[[ $COMMIT =~ ^[0-9a-f]{40}$ ]] || die "bad FF2_COMMIT in pin.env: it takes a full commit id"
[[ $REVISION =~ ^[0-9]{1,6}$ ]] || die "bad FF2_REVISION in pin.env"
SUM=$(tr -d '\r' < "$DIR/respawn.patch" | sha256sum)
BUILD=$REVISION-titan-${SUM:0:8}

mkdir -p "$(dirname "$OUT")"
OUT="$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"

# Run from a git hook, these would point the commands below at titan's own repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export GIT_TERMINAL_PROMPT=0
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# The commit id is the check: git hashes everything it receives, so another source cannot come in under the same id.
# Upstream also keeps 116 MB of models and sounds there, so git asks only for the files of the folder it checks out.
git init -q "$TMP/git"
git -C "$TMP/git" remote add origin "$REPO"
git -C "$TMP/git" config core.sparseCheckout true
git -C "$TMP/git" config core.autocrlf false
mkdir -p "$TMP/git/.git/info"
echo '/addons/sourcemod/scripting/' >"$TMP/git/.git/info/sparse-checkout"
source_files() {
	git -C "$TMP/git" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 fetch -q --depth 1 --filter=blob:none origin "$COMMIT" &&
		git -C "$TMP/git" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 checkout -q -f --detach FETCH_HEAD
}
for try in 1 2 3; do
	source_files && break
	(( try < 3 )) || die "could not fetch $COMMIT from $REPO"
	sleep 5
done
[[ $(git -C "$TMP/git" rev-parse HEAD) == "$COMMIT" ]] || die "$REPO sent another commit than $COMMIT"

mkdir "$TMP/ff2"
mv "$TMP/git/addons" "$TMP/ff2/"
find "$TMP/ff2/addons" -type f -exec sed -i 's/\r$//' {} +
# The ceiling: never as a part of a git repository above this folder, where git apply would skip the files.
# The patch has no context lines: the commit id already fixes what it goes on.
tr -d '\r' < "$DIR/respawn.patch" | (cd "$TMP/ff2" && GIT_CEILING_DIRECTORIES=$TMP git -c core.autocrlf=false apply --unidiff-zero -) \
	|| die "respawn.patch does not apply to $COMMIT"
SP=$TMP/ff2/addons/sourcemod/scripting
(( $(grep -c '== MercTeam)$' "$SP/freak_fortress_2/core/gamemode.sp") == 2 )) && grep -q 'titan#5360' "$SP/freak_fortress_2/core/dhooks.sp" &&
	grep -q 'titan#5934' "$SP/freak_fortress_2/core/sdkhooks.sp" && grep -q 'titan#5936' "$SP/freak_fortress_2/core/weapons.sp" &&
	grep -q 'titan#6117' "$SP/freak_fortress_2/core/music.sp" && grep -q 'titan#6531' "$SP/freak_fortress_2/core/menu.sp" &&
	(( $(grep -c 'titan#6531' "$SP/freak_fortress_2/core/preference.sp") == 3 )) &&
	grep -q 'titan#6833' "$SP/freak_fortress_2/vscript.sp" && grep -q 'VScript_MapStart' "$SP/freak_fortress_2.sp" &&
	grep -A2 'titan#6298' "$SP/freak_fortress_2/core/client.sp" | grep -q 'GetBool("crits", value' ||
	die "respawn.patch changed nothing"
# The revision of the release for all that FF2 compares and shows, our build only in the plugin's own version.
sed -i -e "s/^\(#define PLUGIN_VERSION_REVISION[[:space:]]*\)\".*\"/\1\"$REVISION\"/" \
	-e "s/^\([[:space:]]*version[[:space:]]*=[[:space:]]*PLUGIN_VERSION \.\.\. \"\.\" \.\.\. \)PLUGIN_VERSION_REVISION,/\1\"$BUILD\",/" "$SP/freak_fortress_2.sp"
grep -q "PLUGIN_VERSION_REVISION[[:space:]]*\"$REVISION\"" "$SP/freak_fortress_2.sp" && grep -q "version.*\"$BUILD\"," "$SP/freak_fortress_2.sp" || die "could not set the version"

# From the source dir, so `#include "freak_fortress_2/..."` resolves next to freak_fortress_2.sp. Without one of these
# includes FF2 builds all the same, but leaves out what it does with that plugin or extension. Two are Randomizer's.
for need in "$DIR"/include/{SteamWorks,cwx,filenetwork,goomba,morecolors,tf2items,tf2utils,tf_custom_attributes,tf_econ_dynamic,tf_ontakedamage,vscript}.inc \
	"$G"/server/plugins/randomizer/include/{tf2attributes,tf_econ_data}.inc; do [[ -s $need ]] || die "$need is missing"; done
(cd "$SP" && "$SPCOMP" freak_fortress_2.sp -E -O2 -v0 -i"$SP/include" -i"$DIR/include" -i"$G/server/plugins/randomizer/include" -i"$INC" -o"$OUT")
[[ -s $OUT ]] || die "no output"
echo "compile-ff2.sh: $OUT, build $BUILD"
