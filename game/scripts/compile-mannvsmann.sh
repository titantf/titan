#!/usr/bin/env bash
# Build MannVsMann (titantf/titan#6331) with the pinned SourceMod 1.12 compiler: upstream's source at the commit in
# game/server/plugins/mannvsmann/pin.env with titan's patches: no script error for a player who leaves, and revive markers have a model. Used by
# game/server/setup-addons.sh on the server, plugin-release.sh and CI (.github/workflows/game.yml).
#
#   game/scripts/compile-mannvsmann.sh <spcomp64> <out.smx>
#
# The version of the plugin names this build (`sm plugins list`): <version>-titan-<8 characters of the sha256 of pin.env and
# the patches>. Third-party code: its compiler warnings are printed, not made errors.
set -euo pipefail

G="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SPCOMP=${1:?spcomp64 path}
OUT=${2:?output .smx}
DIR=$G/server/plugins/mannvsmann
INC="$(dirname "$SPCOMP")/include"

die() { echo "compile-mannvsmann.sh: $*" >&2; exit 1; }
pin() { sed -n "s/^$1=//p" "$DIR/pin.env" | tr -d '\r'; }

[[ -x $SPCOMP ]] || die "spcomp not found: $SPCOMP"
VERSION=$(pin MVM_VERSION)
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "bad MVM_VERSION in pin.env"
SUM=$(cat "$DIR/pin.env" "$DIR"/{sound,marker}.patch | tr -d '\r' | sha256sum)
BUILD=$VERSION-titan-${SUM:0:8}

mkdir -p "$(dirname "$OUT")"
OUT="$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"

# Run from a git hook, these would point the commands below at titan's own repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export GIT_TERMINAL_PROMPT=0
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# The commit id is the check: git hashes everything it receives, so another source cannot come in under the same id.
fetch() { # name in pin.env, the repository it must be, the folder to take
	local repo commit try
	repo=$(pin "$1_REPO") commit=$(pin "$1_COMMIT")
	[[ $repo == "https://github.com/$2.git" ]] || die "bad $1_REPO in pin.env"
	[[ $commit =~ ^[0-9a-f]{40}$ ]] || die "bad $1_COMMIT in pin.env: it takes a full commit id"
	git init -q "$TMP/$1.git"
	for try in 1 2 3; do
		git -C "$TMP/$1.git" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 fetch -q --depth 1 "$repo" "$commit" && break
		(( try < 3 )) || die "could not fetch $commit from $repo"
		sleep 5
	done
	[[ $(git -C "$TMP/$1.git" rev-parse FETCH_HEAD) == "$commit" ]] || die "$repo sent another commit than $commit"
	mkdir "$TMP/$1"
	git -C "$TMP/$1.git" -c core.autocrlf=false -c core.eol=lf archive --format=tar FETCH_HEAD "$3" | tar -x -C "$TMP/$1"
	find "$TMP/$1" -type f -exec sed -i 's/\r$//' {} +
}
fetch MVM Mikusch/MannVsMann addons/sourcemod/scripting
fetch PSM Mikusch/PluginStateManager addons/sourcemod/scripting/include
fetch SS nosoop/SMExt-SourceScramble scripting/include

# The ceiling: never as a part of a git repository above this folder, where git apply would skip the files.
# The patches have no context lines: the commit id already fixes what they go on.
for name in sound marker; do
	tr -d '\r' < "$DIR/$name.patch" | (cd "$TMP/MVM" && GIT_CEILING_DIRECTORIES=$TMP git -c core.autocrlf=false apply --unidiff-zero -) \
		|| die "$name.patch does not apply"
done
SP=$TMP/MVM/addons/sourcemod/scripting
grep -q 'if (entity > MaxClients && IsValidEntity(entity))' "$SP/mannvsmann.sp" || die "sound.patch changed nothing"
! grep -rq 'PrecacheModel(MARKER_MODEL_TEAMCOLOR)' "$SP" || die "marker.patch changed nothing"
sed -i "s/^\(#define PLUGIN_VERSION[[:space:]]*\)\"$VERSION\"/\1\"$BUILD\"/" "$SP/mannvsmann.sp"
grep -q "PLUGIN_VERSION[[:space:]]*\"$BUILD\"" "$SP/mannvsmann.sp" || die "could not set the version"

# tf2attributes.inc is Randomizer's: the one of this repo's own plugins is older and has no TF2Attrib_HookValueFloat.
(cd "$SP" && "$SPCOMP" mannvsmann.sp -i"$TMP/PSM/addons/sourcemod/scripting/include" -i"$TMP/SS/scripting/include" \
	-i"$G/server/plugins/randomizer/include" -i"$INC" -O2 -v0 -o"$OUT")
[[ -s $OUT ]] || die "no output"
echo "compile-mannvsmann.sh: $OUT, build $BUILD"
