#!/usr/bin/env bash
# Fetch the Roll the Dice source (titantf/titan#1813) at the upstream commit pinned in
# game/server/plugins/rtd/fork.env and put titan's patches on it, into build/game/rtd (not in git).
#
#   game/scripts/fetch-rtd.sh
#
# compile-rtd.sh runs it before each build, setup-addons.sh also for the perks and phrases. A source that is
# there, whole, at the pinned commit and with the same patches is kept, so a second run needs no network. The commit
# id is the check: git hashes everything it receives, so another source cannot come in under the same id.
set -euo pipefail

G="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR=$G/server/plugins/rtd
OUT=$(dirname "$G")/build/game
SRC=$OUT/rtd
# In this order: pumpkintrail.patch, faults.patch and events.patch change files the sm112 patches change too.
PATCHES=("$DIR/sm112-core.patch" "$DIR/sm112-perks-a-h.patch" "$DIR/sm112-perks-i-z.patch" "$DIR/pumpkintrail.patch"
	"$DIR/faults.patch" "$DIR/events.patch")

say() { echo "fetch-rtd.sh: $*"; }
die() { say "$*" >&2; exit 1; }
pin() { sed -n "s/^$1=//p" "$DIR/fork.env" | tr -d '\r'; }

REPO=$(pin RTD_REPO)
COMMIT=$(pin RTD_COMMIT)
[[ $REPO =~ ^https://github\.com/Phil25/RTD(\.git)?$ ]] || die "bad RTD_REPO in fork.env"
[[ $COMMIT =~ ^[0-9a-f]{40}$ ]] || die "bad RTD_COMMIT in fork.env: it takes a full commit id"
SUM=$(cat "${PATCHES[@]}" | tr -d '\r' | sha256sum)
STAMP="$COMMIT ${SUM%% *}"

if [[ -f $SRC/.commit && $(<"$SRC/.commit") == "$STAMP" ]] && (cd "$SRC" && sha256sum -c --status .sha256 2>/dev/null); then
	say "source is at $COMMIT with titan's patches"
	exit 0
fi

# Run from a git hook, these would point the commands below at titan's own repository.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export GIT_TERMINAL_PROMPT=0
TMP=$(mktemp -d)
NEW=$OUT/rtd.new
trap 'rm -rf "$TMP" "$NEW"' EXIT

git init -q "$TMP/git"
for try in 1 2 3; do
	git -C "$TMP/git" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 fetch -q --depth 1 "$REPO" "$COMMIT" && break
	(( try < 3 )) || die "could not fetch $COMMIT from $REPO"
	sleep 5
done
[[ $(git -C "$TMP/git" rev-parse FETCH_HEAD) == "$COMMIT" ]] || die "$REPO sent another commit than $COMMIT"

# Only what a build and an install need: upstream's repository also has a compiler and its own scripts.
mkdir "$TMP/rtd"
git -C "$TMP/git" -c core.autocrlf=false -c core.eol=lf archive --format=tar FETCH_HEAD LICENSE \
	scripting/rtd.sp scripting/rtd scripting/include configs/rtd2_perks.default.cfg \
	translations/rtd2.phrases.txt translations/rtd2_perks.phrases.txt | tar -x -C "$TMP/rtd"
# Upstream's sources have mixed line endings, the patches have LF.
find "$TMP/rtd/scripting" -type f -exec sed -i 's/\r$//' {} +
for patch in "${PATCHES[@]}"; do
	# The ceiling: never as a part of a git repository above this folder, where git apply would skip the files.
	tr -d '\r' < "$patch" | (cd "$TMP/rtd" && GIT_CEILING_DIRECTORIES=$TMP git -c core.autocrlf=false apply -) \
		|| die "$(basename "$patch") does not apply to $COMMIT"
done
grep -q 'IsClientInGame(client)' "$TMP/rtd/scripting/rtd/perks/pumpkintrail.sp" || die "pumpkintrail.patch changed nothing"
(( $(grep -l 'titan#6531' "$TMP"/rtd/scripting/rtd/perks/*.sp | wc -l) == 7 )) || die "faults.patch did not change its seven perks"
(( $(cat "$TMP/rtd/scripting/rtd.sp" "$TMP/rtd/scripting/rtd/stocks.sp" | grep -c '(client, EVENT_MARK') == 15 )) || die "events.patch did not mark its 15 lines"
(cd "$TMP/rtd" && find . -type f -print0 | sort -z | xargs -0 sha256sum > "$TMP/sums")
mv "$TMP/sums" "$TMP/rtd/.sha256"
echo "$STAMP" > "$TMP/rtd/.commit"

rm -rf "$NEW"
mkdir -p "$OUT"
cp -R "$TMP/rtd" "$NEW"
rm -rf "$SRC"
mv "$NEW" "$SRC"
say "fetched $COMMIT, patched"
