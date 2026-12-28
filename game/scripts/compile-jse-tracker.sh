#!/usr/bin/env bash
# Build JSE Tracker (titantf/titan#3540) with the pinned SourceMod 1.12 compiler: upstream's source at the commit in
# game/server/plugins/jse-tracker/pin.env with titan's sqlite.patch, so it needs no MySQL database. Used by
# game/server/setup-addons.sh on the server, plugin-release.sh and CI (.github/workflows/game.yml).
#
#   game/scripts/compile-jse-tracker.sh <spcomp64> <out.smx>
#
# The version of the plugin names this build (`sm plugins list`): 0.3.4-titan-<8 characters of the sha256 of sqlite.patch and
# our includes>. Third-party code: its compiler warnings are printed, not made errors.
set -euo pipefail

G="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SPCOMP=${1:?spcomp64 path}
OUT=${2:?output .smx}
DIR=$G/server/plugins/jse-tracker
INC="$(dirname "$SPCOMP")/include"

die() { echo "compile-jse-tracker.sh: $*" >&2; exit 1; }
pin() { sed -n "s/^$1=//p" "$DIR/pin.env" | tr -d '\r'; }

[[ -x $SPCOMP ]] || die "spcomp not found: $SPCOMP"
REPO=$(pin JSE_REPO) COMMIT=$(pin JSE_COMMIT) VERSION=$(pin JSE_VERSION)
[[ $REPO =~ ^https://github\.com/Jump-Academy/jse(\.git)?$ ]] || die "bad JSE_REPO in pin.env"
[[ $COMMIT =~ ^[0-9a-f]{40}$ ]] || die "bad JSE_COMMIT in pin.env: it takes a full commit id"
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "bad JSE_VERSION in pin.env"
SUM=$(cat "$DIR/sqlite.patch" "$DIR/include/multicolors.inc" "$DIR"/include/smlib/{clients,entities}.inc | tr -d '\r' | sha256sum)
BUILD=$VERSION-titan-${SUM:0:8}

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

mkdir "$TMP/jse"
git -C "$TMP/git" -c core.autocrlf=false -c core.eol=lf archive --format=tar FETCH_HEAD scripting | tar -x -C "$TMP/jse"
find "$TMP/jse/scripting" -type f -exec sed -i 's/\r$//' {} +
# The ceiling: never as a part of a git repository above this folder, where git apply would skip the files.
# The patch has no context lines: the commit id already fixes what it goes on.
tr -d '\r' < "$DIR/sqlite.patch" | (cd "$TMP/jse" && GIT_CEILING_DIRECTORIES=$TMP git -c core.autocrlf=false apply --unidiff-zero -) \
	|| die "sqlite.patch does not apply to $COMMIT"
SP=$TMP/jse/scripting
grep -q 'SQL_TConnect(DB_Callback_Connect, "storage-local")' "$SP/jse_tracker_database.sp" || die "sqlite.patch changed nothing"
sed -i "s/^\(#define PLUGIN_VERSION[[:space:]]*\)\"$VERSION\"/\1\"$BUILD\"/" "$SP/jse_tracker.sp"
grep -q "PLUGIN_VERSION[[:space:]]*\"$BUILD\"" "$SP/jse_tracker.sp" || die "could not set the version"

# Our small smlib and multicolors, upstream's own includes, SourceMod's, then the repo's (ripext).
(cd "$SP" && "$SPCOMP" jse_tracker.sp -i"$DIR/include" -i"$SP/include" -i"$INC" \
	-i"$G/tf/addons/sourcemod/scripting/include" -O2 -v0 -o"$OUT")
[[ -s $OUT ]] || die "no output"
echo "compile-jse-tracker.sh: $OUT, build $BUILD"
