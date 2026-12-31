#!/usr/bin/env bash
# Fetch the weapon files of titantf/Custom-Weapons (titantf/titan#886) at the commit pinned in
# game/server/plugins/custom-weapons/fork.env, into build/game/custom-weapons (not in git).
#
#   game/scripts/fetch-custom-weapons.sh
#
# plugin-release.sh, setup-addons.sh and the test on a server run it. Files that are there, whole and at the pinned commit
# are kept, so a second run needs no network. The commit id is the check: git hashes everything it receives, so other
# files cannot come in under the same id.
set -euo pipefail

G="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR=$G/server/plugins/custom-weapons
OUT=$(dirname "$G")/build/game
SRC=$OUT/custom-weapons

say() { echo "fetch-custom-weapons.sh: $*"; }
die() { say "$*" >&2; exit 1; }
pin() { sed -n "s/^$1=//p" "$DIR/fork.env" | tr -d '\r'; }

REPO=$(pin CUSTOM_WEAPONS_REPO)
COMMIT=$(pin CUSTOM_WEAPONS_COMMIT)
[[ $REPO =~ ^https://github\.com/titantf/Custom-Weapons(\.git)?$ ]] || die "bad CUSTOM_WEAPONS_REPO in fork.env"
[[ $COMMIT =~ ^[0-9a-f]{40}$ ]] || die "bad CUSTOM_WEAPONS_COMMIT in fork.env: it takes a full commit id"

if [[ -f $SRC/.commit && $(<"$SRC/.commit") == "$COMMIT" ]] && (cd "$SRC" && sha256sum -c --status .sha256 2>/dev/null); then
	say "the files are at $COMMIT"
	exit 0
fi

# Run from a git hook, these would point the commands below at titan's own repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export GIT_TERMINAL_PROMPT=0
TMP=$(mktemp -d)
NEW=$OUT/custom-weapons.new
trap 'rm -rf "$TMP" "$NEW"' EXIT

git init -q "$TMP/git"
for try in 1 2 3; do
	git -C "$TMP/git" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 fetch -q --depth 1 "$REPO" "$COMMIT" && break
	(( try < 3 )) || die "could not fetch $COMMIT from $REPO"
	sleep 5
done
[[ $(git -C "$TMP/git" rev-parse FETCH_HEAD) == "$COMMIT" ]] || die "$REPO sent another commit than $COMMIT"

mkdir "$TMP/files"
git -C "$TMP/git" -c core.autocrlf=false -c core.eol=lf archive --format=tar FETCH_HEAD LICENSE weapons | tar -x -C "$TMP/files"
# Only what the plugin reads: weapons/<class>/<name>.txt.
find "$TMP/files/weapons" -type f ! -name '*.txt' -delete
[[ -n $(find "$TMP/files/weapons" -mindepth 2 -maxdepth 2 -type f -name '*.txt') ]] || die "$COMMIT has no weapons"
(cd "$TMP/files" && find . -type f -print0 | sort -z | xargs -0 sha256sum > "$TMP/sums")
mv "$TMP/sums" "$TMP/files/.sha256"
echo "$COMMIT" > "$TMP/files/.commit"

rm -rf "$NEW"
mkdir -p "$OUT"
cp -R "$TMP/files" "$NEW"
rm -rf "$SRC"
mv "$NEW" "$SRC"
say "fetched $COMMIT"
