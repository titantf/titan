#!/usr/bin/env bash
# Build Randomizer (titantf/titan#2904) with the pinned SourceMod 1.12 compiler: upstream's source at the commit in
# game/server/plugins/randomizer/pin.env with titan's holds.patch, so no class gets a weapon it has no pose for. Used by
# game/server/setup-addons.sh on the server, plugin-release.sh and CI (.github/workflows/game.yml).
#
#   game/scripts/compile-randomizer.sh <spcomp64> <out.smx>
#
# The version of the plugin names this build (`sm plugins list`): 1.11.3.<revision>-titan-<8 characters of the sha256 of
# holds.patch and holds_pure.sp>. Third-party code: its compiler warnings are printed, not made errors.
set -euo pipefail

G="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SPCOMP=${1:?spcomp64 path}
OUT=${2:?output .smx}
DIR=$G/server/plugins/randomizer
INC="$(dirname "$SPCOMP")/include"

die() { echo "compile-randomizer.sh: $*" >&2; exit 1; }
pin() { sed -n "s/^$1=//p" "$DIR/pin.env" | tr -d '\r'; }

[[ -x $SPCOMP ]] || die "spcomp not found: $SPCOMP"
REPO=$(pin RND_REPO) COMMIT=$(pin RND_COMMIT) REVISION=$(pin RND_REVISION)
[[ $REPO =~ ^https://github\.com/FortyTwoFortyTwo/Randomizer(\.git)?$ ]] || die "bad RND_REPO in pin.env"
[[ $COMMIT =~ ^[0-9a-f]{40}$ ]] || die "bad RND_COMMIT in pin.env: it takes a full commit id"
[[ $REVISION =~ ^[0-9]{1,6}$ ]] || die "bad RND_REVISION in pin.env"
SUM=$(cat "$DIR/holds.patch" "$DIR/holds_pure.sp" | tr -d '\r' | sha256sum)
BUILD=$REVISION-titan-${SUM:0:8}

mkdir -p "$(dirname "$OUT")"
OUT="$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"

# Run from a git hook, these would point the commands below at titan's own repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export GIT_TERMINAL_PROMPT=0
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# The commit id is the check: git hashes everything it receives, so another source cannot come in under the same id.
git init -q "$TMP/git"
for try in 1 2 3; do
	git -C "$TMP/git" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 fetch -q --depth 1 "$REPO" "$COMMIT" && break
	(( try < 3 )) || die "could not fetch $COMMIT from $REPO"
	sleep 5
done
[[ $(git -C "$TMP/git" rev-parse FETCH_HEAD) == "$COMMIT" ]] || die "$REPO sent another commit than $COMMIT"

mkdir "$TMP/rnd"
git -C "$TMP/git" -c core.autocrlf=false -c core.eol=lf archive --format=tar FETCH_HEAD scripting | tar -x -C "$TMP/rnd"
find "$TMP/rnd/scripting" -type f -exec sed -i 's/\r$//' {} +
# The ceiling: never as a part of a git repository above this folder, where git apply would skip the files.
# The patch has no context lines: the commit id already fixes what it goes on.
tr -d '\r' < "$DIR/holds.patch" | (cd "$TMP/rnd" && GIT_CEILING_DIRECTORIES=$TMP git -c core.autocrlf=false apply --unidiff-zero -) \
	|| die "holds.patch does not apply to $COMMIT"
SP=$TMP/rnd/scripting
grep -q 'Loadout_AddSharedWeapon(eLoadout, eWeapon)' "$SP/randomizer/loadout.sp" || die "holds.patch changed nothing"
tr -d '\r' < "$DIR/holds_pure.sp" > "$SP/randomizer/holds_pure.sp"
sed -i "s/^\(#define PLUGIN_VERSION_REVISION[[:space:]]*\)\".*\"/\1\"$BUILD\"/" "$SP/randomizer.sp"
grep -q "PLUGIN_VERSION_REVISION[[:space:]]*\"$BUILD\"" "$SP/randomizer.sp" || die "could not set the version"

# From the source dir, so `#include "randomizer/..."` resolves next to randomizer.sp. Its own includes go first: the
# tf2attributes.inc of this repo is older and has no TF2Attrib_HookValueFloat.
(cd "$SP" && "$SPCOMP" randomizer.sp -i"$DIR/include" -i"$INC" -O2 -v0 -o"$OUT")
[[ -s $OUT ]] || die "no output"
echo "compile-randomizer.sh: $OUT, build $BUILD"
