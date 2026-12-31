#!/usr/bin/env bash
# Release build of titan's plugins for plugin-pull.py --target github (titantf/titan#60). Run by
# .github/workflows/plugin-release.yml through titantf/.github sourcemod-plugin.yml
# (its `build` command), or by hand. Into $DIST/addons/sourcemod/plugins:
#   - every plugin of game/plugins.txt, each standalone, warnings are errors
#     (compile.sh), stamped with $VERSION and the commit; titan-saysounds with the
#     last good list merged in titantf/Saysounds (saysounds.py, titantf/titan#153);
#   - the server's own plugins (game/server/plugins/*.sp), as setup.sh builds them;
#   - Slender Fortress (compile-sf2.sh), for plugins/disabled/slender/ on the servers that have it;
#   - Ultimate Mapchooser (compile-umc.sh, #3341), the ten umc-* plugins, for plugins/ on the servers that have them;
#   - Roll the Dice (compile-rtd.sh, #1813), for plugins/ and plugins/disabled/ on the servers that have it;
#   - Randomizer (compile-randomizer.sh, #2904), for plugins/disabled/randomizer/ on the servers that have it;
#   - MannVsMann (compile-mannvsmann.sh, #6331), for plugins/disabled/mannvsmann/ on the servers that have it;
#   - JSE Tracker (compile-jse-tracker.sh, #3540), for plugins/disabled/jump/ on the servers that have it;
#   - Freak Fortress 2's main plugin (compile-ff2.sh, #5209), for plugins/disabled/freakfortress/ on the servers that have it.
# With them go the weapon files of titantf/Custom-Weapons (fetch-custom-weapons.sh, #886), for titan-tf2loadout.
# The compiler is the one pinned in game/vendor/lock.json (artifact `compiler`).
#
#   DIST=<dir> VERSION=<major.minor.patch.n> game/scripts/plugin-release.sh
set -euo pipefail

G="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT="$(dirname "$G")"
: "${DIST:?set DIST}" "${VERSION:?set VERSION}"
COMMIT="${GITHUB_SHA:-$(git -C "$ROOT" rev-parse HEAD)}"
SM="$ROOT/.sm/addons/sourcemod/scripting"

[[ -x $SM/spcomp64 ]] || "$G/scripts/vendor.sh" fetch compiler "$ROOT/.sm"
OUT="$DIST/addons/sourcemod/plugins"
mkdir -p "$OUT"
# A broken list is skipped for the last good one. When none can be read (GitHub does not answer), this release has no
# titan-saysounds.smx: the servers keep the one they have, with its list.
LIST=$(mktemp -d)
HAS_LIST=1
python3 "$G/scripts/saysounds.py" build "$LIST" || HAS_LIST=0
SPCOMP="$SM/spcomp64" SM_INCLUDE="$SM/include" bash "$G/scripts/compile.sh" \
	--each-standalone --out "$OUT" --version "$VERSION" --commit "$COMMIT" --include "$LIST"
if (( HAS_LIST )); then
	# manifest.json then names the list in this release: saysounds.yml compares it with the newest one.
	[[ -z ${EXTRA:-} ]] || cp "$LIST/saysounds-commit.txt" "$EXTRA/"
else
	rm -f "$OUT/titan-saysounds.smx"
	echo "::warning::The list of say sounds could not be read, this release has no titan-saysounds.smx"
fi
rm -rf "$LIST"
# The events these plugins send: a server waits with this release until the live site knows them (plugin_events.py, #2033).
[[ -z ${EXTRA:-} ]] || python3 "$G/scripts/event_types.py" "$EXTRA/event-types.json"
# The server's own titan-* plugins carry the build number too (titantf/titan#952): the same
# include/titan/version.inc that compile.sh --version writes, first in their include path.
VINC=$(mktemp -d)
mkdir -p "$VINC/titan"
printf '#if defined _titan_version_included\n #endinput\n#endif\n#define _titan_version_included\n#define TITAN_VERSION "%s"\n#define TITAN_COMMIT "%s"\n' \
	"$VERSION" "$COMMIT" > "$VINC/titan/version.inc"
bash "$G/scripts/compile-server-plugins.sh" "$SM/spcomp64" "$OUT" "$VINC"
rm -rf "$VINC"
bash "$G/scripts/compile-sf2.sh" "$SM/spcomp64" "$OUT/sf2.smx"
bash "$G/scripts/compile-umc.sh" "$SM/spcomp64" "$OUT"
# Its source comes from upstream's repository: without it the release still goes out, and the servers keep the rtd.smx they have.
bash "$G/scripts/compile-rtd.sh" "$SM/spcomp64" "$OUT/rtd.smx" || { rm -f "$OUT/rtd.smx"; echo "::warning::Roll the Dice did not compile, this release has no rtd.smx"; }
# The same for Randomizer.
bash "$G/scripts/compile-randomizer.sh" "$SM/spcomp64" "$OUT/randomizer.smx" || { rm -f "$OUT/randomizer.smx"; echo "::warning::Randomizer did not compile, this release has no randomizer.smx"; }
# And for MannVsMann.
bash "$G/scripts/compile-mannvsmann.sh" "$SM/spcomp64" "$OUT/mannvsmann.smx" || { rm -f "$OUT/mannvsmann.smx"; echo "::warning::MannVsMann did not compile, this release has no mannvsmann.smx"; }
# And for JSE Tracker.
bash "$G/scripts/compile-jse-tracker.sh" "$SM/spcomp64" "$OUT/jse_tracker.smx" || { rm -f "$OUT/jse_tracker.smx"; echo "::warning::JSE Tracker did not compile, this release has no jse_tracker.smx"; }
# And for Freak Fortress 2.
bash "$G/scripts/compile-ff2.sh" "$SM/spcomp64" "$OUT/freak_fortress_2.smx" || { rm -f "$OUT/freak_fortress_2.smx"; echo "::warning::Freak Fortress 2 did not compile, this release has no freak_fortress_2.smx"; }
# The custom weapons of titan-tf2loadout: a server keeps the files it has when these can not be fetched.
WEAPONS=$DIST/addons/sourcemod/configs/titan/custom-weapons
{ bash "$G/scripts/fetch-custom-weapons.sh" && mkdir -p "$WEAPONS" && cp -R "$ROOT/build/game/custom-weapons/weapons/." "$WEAPONS/"; } \
	|| { rm -rf "$WEAPONS"; echo "::warning::the custom weapons were not fetched, this release has none"; }
# The release notes and manifest.json name the compiler version.
if [[ -n ${GITHUB_ENV:-} ]]; then
	echo "SM_VERSION=$(jq -r .artifacts.compiler.version "$G/vendor/lock.json")" >> "$GITHUB_ENV"
fi
