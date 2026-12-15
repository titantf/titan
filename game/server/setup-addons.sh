#!/usr/bin/env bash
# Add-ons from upstream releases, pinned by sha256: RTD 2.5.5 and WarioWare v6. setup.sh calls addons_fetch
# in step 2+3 (downloads, before the game stops) and addons_install in step 4 (after its own plugins).
# Sourced by setup.sh, never run alone: it uses the variables and the pinned, say, tf2_install, as_tf2 helpers
# that setup.sh defines.

addons_fetch() {
	local u
	# TITAN_MODE=x1000: RTD 2.5.5 (Phil25): rtd.smx with its perks and phrases, all from the one release zip.
	if [[ $TITAN_MODE == x1000 ]]; then
		X_RTD=$(pinned https://github.com/Phil25/RTD/releases/download/2.5.5/rtd-2.5.5.zip eeab7a400b77f43b14a91df1d2c5b200c1826cb66c8eedaad0b1a1eee000dcc7) || exit 1
	fi
	# TITAN_GAMEMODES=1 on x1000: WarioWare (gemidyne MicroTF2 v6.0.0, map warioware_redux_v6rc, last
	# upstream release) and what it requires: TF2Items 1.6.4-hg279 (32-bit, the newest build) and
	# tf_econ_data 0.19.1.8 (nosoop; the archive's gamedata has outdated offsets). Their gamedata comes from this
	# repo, checked against the server binary (gamedata/microtf2.txt, tf2.items.txt).
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]]; then
		W_ZIP=$(pinned https://github.com/gemidyne/microtf2/releases/download/v6.0.0/warioware.zip 17bf4e6f3bb1ebc217b6b865097d9fecd7d169e0b9816e31e9fd18f1be3aa68b) || exit 1
		W_TI=$(pinned https://builds.limetech.io/files/tf2items-1.6.4-hg279-linux.zip bb34f8011ce7c7034e0988b496fb32c1c7d7e4b686571919aa1fb92c02b03849) || exit 1
		u=https://github.com/nosoop/SM-TFEconData/releases/download/0.19.1.8
		W_ECON=$(pinned "$u/tf_econ_data.smx" bcabda17e600c5bd878872abbc81945e2d84091f40974cd9b3b0de59714eb369) || exit 1
		W_ECON_GD=$(pinned "$u/tf2.econ_data.txt" 252616eb4d70e6da88029702fa69ab51f68611e7a5c01557bd2f52b8020fc1a6) || exit 1
	fi
}

addons_install() {
	local w ws p d
	# RTD (!rtd, the Pocket RTD item): rtd.smx, perks and phrases from the pinned release (X_RTD), cvars
	# from this repo (on, no Updater). With TITAN_GAMEMODES=1 map-cfg/load_base.cfg loads
	# plugins/disabled/rtd.smx on each map; with 0 and mvm nothing would, so it also goes into plugins/.
	if [[ -n ${X_RTD:-} ]]; then
		rm -rf "$BUILD/rtd"; unzip -qo "$X_RTD" -d "$BUILD/rtd"; chmod -R a+rX "$BUILD/rtd"
		tf2_install "$BUILD/rtd/plugins/rtd.smx" "$SM/plugins/disabled/"
		tf2_install "$BUILD/rtd/configs/rtd2_perks.default.cfg" "$SM/configs/"
		tf2_install "$BUILD"/rtd/translations/rtd2*.phrases.txt "$SM/translations/"
		tf2_install "$G/custom/hub/cfg/plugin.rtd.cfg" "$TF/cfg/sourcemod/"
		if [[ $TITAN_GAMEMODES != 1 ]]; then tf2_install "$BUILD/rtd/plugins/rtd.smx" "$SM/plugins/"; want+="rtd.smx "; fi
	fi
	# WarioWare (W_ZIP): game/custom/hub/map-cfg/minigame/warioware loads disabled/tf_econ_data and
	# disabled/warioware/AS-MicroTF2 on warioware_redux_ maps; AS-MicroTF2 loads the tf2items extension.
	if [[ -n ${W_ZIP:-} ]]; then
		w=$BUILD/warioware; rm -rf "$w"
		unzip -qo "$W_ZIP" -d "$w/mtf2"; unzip -qo "$W_TI" -d "$w/tf2items"; chmod -R a+rX "$w"
		ws=$w/mtf2/rel/tf/addons/sourcemod
		as_tf2 mkdir -p "$SM/plugins/disabled/warioware" "$SM/data/microtf2"
		tf2_install "$ws/plugins/AS-MicroTF2.smx" "$SM/plugins/disabled/warioware/"
		tf2_install "$ws"/data/microtf2/*.txt "$SM/data/microtf2/"
		for p in "$ws"/translations/microtf2.phrases.txt "$ws"/translations/*/microtf2.phrases.txt; do
			d=$(dirname "$SM/translations/${p#"$ws/translations/"}"); as_tf2 mkdir -p "$d"; tf2_install "$p" "$d/"
		done
		tf2_install "$w/tf2items/addons/sourcemod/extensions/tf2items.ext.2.ep2v.so" "$SM/extensions/"
		tf2_install "$G/tf/addons/sourcemod/gamedata/microtf2.txt" "$G/tf/addons/sourcemod/gamedata/tf2.items.txt" "$SM/gamedata/"
		tf2_install "$W_ECON" "$SM/plugins/disabled/"
		tf2_install "$W_ECON_GD" "$SM/gamedata/"
	fi
}
