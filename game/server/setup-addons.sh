#!/usr/bin/env bash
# Add-ons from upstream releases, pinned by sha256: StAC, Machine Attacks weapon bans, WarioWare, Freak Fortress 2, Attack on Teufort, VPhysics, Bowling, Deathrun Rebalance and
# Slender Fortress (CBaseNPC, CollisionHook; the plugin is built from titantf's fork). CBaseNPC also makes pets walk.
# RTD is built here from upstream's source at a pinned commit, with a fix (titantf/titan#1813).
# setup.sh calls addons_fetch in step 2+3 (downloads, before the game stops) and addons_install in step 4 (after
# its own plugins). Sourced by setup.sh, never run alone: it uses the variables and the pinned, say, tf2_install,
# as_tf2 helpers that setup.sh defines.

# CBaseNPC hold-back (titantf/titan#1289): lifted server by server with TITAN_CBASENPC=1 in the settings file; without
# it the extension stays off (or comes off). The pin is titantf/CBaseNPC 1.15.4.130, which finds TheNavMesh by
# symbol; upstream 1.15.4.126 crashed TF2 build 11345174 and .127 hung it on the first animation with an event (see addons_install). Slender Fortress needs it on x1000,
# and pets_tf2 walks pets on the nav mesh wherever it loads (titantf/titan#1378). It is a 32-bit build: on a 64-bit
# server SourceMod does not load it and the pets fly, as they do without it. A running server keeps the failed load
# it tried at start: restart it while empty, or unload that entry (sm exts list) and reload pets_tf2.
CBASENPC_HOLD=1
if [[ ${TITAN_CBASENPC:-0} == 1 ]]; then CBASENPC_HOLD=0; fi

# Supply drops, vaults, chests, faucets and oddities go with the item plugins (titantf/titan#39), also on a
# server whose settings file is older than them. TITAN_SUPPLY=0 in that file keeps them off.
addons_supply() {
	local all=" $TITAN_PLUGINS "
	[[ ${TITAN_SUPPLY:-1} == [01] ]] || { say "bad TITAN_SUPPLY in $ENV (0 or 1)"; exit 2; }
	if [[ ${TITAN_SUPPLY:-1} == 0 ]]; then
		TITAN_PLUGINS=${all// titan-supply / }
	elif [[ $all != *" titan-supply "* && ( $all == *" titan-economy "* || $all == *" titan-consumables "* ) ]]; then
		TITAN_PLUGINS+=" titan-supply"
	fi
}

# TF2 loadouts from titan.tf go with the weapons kept from MvM (titantf/titan#1726), also on a server whose settings
# file is older than them. TITAN_TF2LOADOUT=0 in that file keeps them off.
addons_loadout() {
	local all=" $TITAN_PLUGINS "
	[[ ${TITAN_TF2LOADOUT:-1} == [01] ]] || { say "bad TITAN_TF2LOADOUT in $ENV (0 or 1)"; exit 2; }
	if [[ ${TITAN_TF2LOADOUT:-1} == 0 ]]; then
		TITAN_PLUGINS=${all// titan-tf2loadout / }
	elif [[ $all != *" titan-tf2loadout "* && $all == *" titan-robotweapons "* ]]; then
		TITAN_PLUGINS+=" titan-tf2loadout"
	fi
}

# The farm market goes with every idle server (titantf/titan#1758), also when its settings file is older.
addons_hire() {
	if [[ ${TITAN_IDLE:-0} == 1 && " $TITAN_PLUGINS " != *" titan-hire "* ]]; then TITAN_PLUGINS+=" titan-hire"; fi
}

# Bunny hopping (fc, the x1000 servers' own) and hats on buildings go with every idle server too (titantf/titan#3577).
# Hats on buildings also go with pets, on every server: they are one item, and the Loadout has slots for both (titantf/titan#1998).
addons_idle() {
	local p
	if [[ " $TITAN_HUB_PLUGINS " == *" pets_tf2 "* && " $TITAN_HUB_PLUGINS " != *" buildinghats "* ]]; then TITAN_HUB_PLUGINS+=" buildinghats"; fi
	[[ ${TITAN_IDLE:-0} == 1 ]] || return 0
	for p in fc buildinghats; do
		if [[ " $TITAN_HUB_PLUGINS " != *" $p "* ]]; then TITAN_HUB_PLUGINS+=" $p"; fi
	done
}

# The Hunt goes with the item plugins (titantf/titan#387), also on a server whose settings file is older than it: the
# nine cards are items. TITAN_HUNT=0 in that file keeps it off.
addons_hunt() {
	local all=" $TITAN_PLUGINS "
	[[ ${TITAN_HUNT:-1} == [01] ]] || { say "bad TITAN_HUNT in $ENV (0 or 1)"; exit 2; }
	if [[ ${TITAN_HUNT:-1} == 0 ]]; then
		TITAN_PLUGINS=${all// titan-hunt / }
	elif [[ $all != *" titan-hunt "* && $all == *" titan-economy "* ]]; then
		TITAN_PLUGINS+=" titan-hunt"
	fi
}

# The merchants go with the item plugins too (titantf/titan#340): their menus are there. TITAN_MERCHANTS=0 in the
# settings file keeps them off.
addons_merchants() {
	local all=" $TITAN_PLUGINS "
	[[ ${TITAN_MERCHANTS:-1} == [01] ]] || { say "bad TITAN_MERCHANTS in $ENV (0 or 1)"; exit 2; }
	if [[ ${TITAN_MERCHANTS:-1} == 0 ]]; then
		TITAN_PLUGINS=${all// titan-merchants / }
	elif [[ $all != *" titan-merchants "* && $all == *" titan-economy "* ]]; then
		TITAN_PLUGINS+=" titan-merchants"
	fi
}

# A bot plays for AFK players (titantf/titan#1417, titantf/titan#2917): with titan-players, which knows who is AFK, also on
# a server whose settings file is older than it. Its own settings say in which game modes it plays. Not on an idle
# server, where players stand still on purpose. TITAN_AUTOPLAY=0 in the settings file keeps it off.
addons_autoplay() {
	local all=" $TITAN_PLUGINS "
	[[ ${TITAN_AUTOPLAY:-1} == [01] ]] || { say "bad TITAN_AUTOPLAY in $ENV (0 or 1)"; exit 2; }
	if [[ ${TITAN_AUTOPLAY:-1} == 0 ]]; then
		TITAN_PLUGINS=${all// titan-autoplay / }
	elif [[ ${TITAN_IDLE:-0} != 1 && $all != *" titan-autoplay "* && $all == *" titan-players "* ]]; then
		TITAN_PLUGINS+=" titan-autoplay"
	fi
}

addons_fetch() {
	local u
	# Every server: StAC 6.4.0 (sapphonie), the anti-cheat, with the extensions it needs (titantf/titan#614).
	A_STAC=$(pinned https://github.com/sapphonie/StAC-tf2/releases/download/v6.4.0/stac.zip 470752bd23d3df010eabd7bc4783ebc3c2dac02969e748ef5cbe65e1f911c7b5) || exit 1
	# TITAN_GAMEMODES=mvm: Attack on Teufort, Mann vs. Machine on normal maps (titantf/titan#612).
	if [[ $TITAN_GAMEMODES == mvm ]]; then
		# The release: plugins/aot/pin.env, the one the servers run (#2938).
		A_AOT=$(pinned "$(sed -n 's/^AOT_URL=//p' "$G/server/plugins/aot/pin.env")" "$(sed -n 's/^AOT_SHA256=//p' "$G/server/plugins/aot/pin.env")") || exit 1
		# Machine Attacks weapon bans (titantf/Machine-Attacks, titantf/titan#1201). This is the first install;
		# plugin-pull (`Machine-Attacks stable`) keeps it on the newest release after that.
		A_MAWB=$(pinned https://github.com/titantf/Machine-Attacks/releases/download/v1.0.2/machine-attacks.zip 13ea517fd7725067adc577bfbdadf0e29d320fb8de434fc873ec86b81e7c5fbe) || exit 1
	fi
	# TITAN_MODE=x1000 and TITAN_IDLE=1 (#1816): RTD 2.5.5 (Phil25), the source at the commit in game/server/plugins/rtd/fork.env with titan's
	# patches (#1813): the plugin is built from it below, its perks and phrases are installed as they are.
	if [[ $TITAN_MODE == x1000 || ${TITAN_IDLE:-0} == 1 ]]; then
		bash "$G/scripts/fetch-rtd.sh" >>"$LOG" 2>&1 || { say "RTD source FAILED (see $LOG)"; exit 1; }
		X_RTD=$G/../build/game/rtd
	fi
	# TITAN_GAMEMODES=1 on x1000: WarioWare (gemidyne MicroTF2 v6.0.0, map warioware_redux_v6rc, last
	# upstream release) and tf_econ_data 0.19.1.10 (nosoop, release of 16 Dec 2026: gamedata for TF2 11345174, whose
	# CEconItemSchema offsets moved; the archive's and 0.19.1.8's are outdated), which it requires. Its TF2Items extension is the one game/vendor/lock.json pins (vendor.sh installs it): the
	# limetech 1.6.4-hg279 build stopped loading after the 23 Nov 2026 TF2 update (titantf/titan#593).
	# MicroTF2's gamedata comes from this repo, checked against the server binary (gamedata/microtf2.txt).
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]]; then
		W_ZIP=$(pinned https://github.com/gemidyne/microtf2/releases/download/v6.0.0/warioware.zip 17bf4e6f3bb1ebc217b6b865097d9fecd7d169e0b9816e31e9fd18f1be3aa68b) || exit 1
		u=https://github.com/nosoop/SM-TFEconData/releases/download/0.19.1.10
		W_ECON=$(pinned "$u/tf_econ_data.smx" 80fc257d32165fd14fa71cb8616a66dcf2e233a0ee0155e78bc36be85180ca67) || exit 1
		W_ECON_GD=$(pinned "$u/tf2.econ_data.txt" cdeb0421fa235e208d9df394f147e559a32e684345e9b0a70a8f71906eec7abe) || exit 1
	fi
	# TITAN_GAMEMODES=1 on x1000: Freak Fortress 2 Rewrite 1.3.319 (Batfoxkid, release of 9 Dec 2026, GPL-3.0)
	# and its three boss packs, for the vsh_ and ff2_ maps (titantf/titan#626).
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]]; then
		u=https://github.com/Batfoxkid/Freak-Fortress-2-Rewrite/releases/download/1.3.319
		F_NEW=$(pinned "$u/New-Install-Package-1.3.319.zip" 08ce8ab9d53809f1f5d7b8fb899d73ee1e481973f690bf03bdfbe5eeeccc48a4) || exit 1
		F_BLITZ=$(pinned "$u/Blitzkrieg-DLC.zip" ec849e7c718960ebfd0523186f00bea8c5697fb9c3663a73865b46cc30335d05) || exit 1
		F_SCOUT=$(pinned "$u/Epic-Scout-DLC.zip" 831ab484224573e6c671b400ad31caf5e1545c60fdbe8e3cc9df89727b29bbd0) || exit 1
		F_GRAY=$(pinned "$u/Gray-Mann-DLC.zip" 0a70b6673a5b6d1b54526c1fb6308f96453e2bf7eeab05ae48ccec54c3884a34) || exit 1
	fi
	# TITAN_GAMEMODES=1: TF2 Utils 1.5.1.2 (nosoop, GPL-3.0, release of 9 Dec 2026). The archive's build has
	# outdated gamedata, so every mode that needs it failed.
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]]; then
		u=https://github.com/nosoop/SM-TFUtils/releases/download/1.5.1.2
		U_SMX=$(pinned "$u/tf2utils.smx" 5e5245674c987ba4493bf0b56b8a5cf857671c70431d6368152e8c5a0fd9c0e8) || exit 1
		U_GD=$(pinned "$u/tf2.utils.nosoop.txt" 2b25355214dde7aec76d349e65daf6feb14ab165ba3855f4fa8f5b720d796ebb) || exit 1
	fi
	# trailgun in TITAN_HUB_PLUGINS (32-bit x1000 server): VPhysics 1.0.0-r100 (gaejuck's build of asherkin's
	# extension, release of 28 Nov 2026). The archive's build no longer loads on today's TF2 (titantf/titan#593).
	if [[ $TITAN_MODE == x1000 && " $TITAN_HUB_PLUGINS " == *" trailgun "* ]]; then
		u=https://github.com/gaejuck/vphysics/releases/download/v1.0.0-r100-d060fe3
		V_TGZ=$(pinned "$u/vphysics-v1.0.0-r100-d060fe3-linux.tar.gz" f465b50b5624b348c5cf09a48ac5510265e97c30fe29260bb22775701ea5ce28) || exit 1
	fi
	# TITAN_GAMEMODES=1 on x1000: what the game modes of the #708 map sweep missed (titantf/titan#593). The 13 Dec
	# clean-up moved the archive's extensions aside, so these come from pinned releases, all 32-bit, checked
	# against today's server_srv.so (gamedata-check.py: no wrong offset, no stale signature) on 19 Dec 2026.
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]]; then
		M_SS=$(pinned https://github.com/nosoop/SMExt-SourceScramble/releases/download/0.8.2.5/package.tar.gz 62c7fe5b0c48f442e0cbefcb25eaf270859590f01e5a03a2ee195c9a7c198931) || exit 1
		M_MVM=$(pinned https://github.com/Mikusch/MannVsMann/releases/download/1.22.6/MannVsMann.zip b8a155cb81dcea99affa69858e9d4864aa59e312d353dc5bdf435d0415b69481) || exit 1
		M_RND=$(pinned https://github.com/FortyTwoFortyTwo/Randomizer/releases/download/1.11.3.282/Randomizer-1.11.3.282.zip 8a465ae0e9bd847a4f35ba9aef9111104f87aecedb0ad9eab43a443a2fce8718) || exit 1
		M_BC=$(pinned https://github.com/voided/sourcemod-botcontroller/releases/download/v0.1.0.29/botcontroller-0.1.0.29-sm1.12-linux.tar.gz 8099d1f1750d785ad94a1cd7ee29c3f7791231f9009a74d7f320251ac4e7cb6e) || exit 1
		M_LSS=$(pinned https://github.com/haxtonsale/LoadSoundScript/releases/download/1.1.0/LoadSoundScript-linux-14.zip c4e5102527e854a57aa27ff94fb852a36617d7f6205efe7f7943281d52007980) || exit 1
		M_STT=$(pinned https://github.com/akowald/StopThatTank/releases/download/v1.6.0/StopThatTank-v1.6.0.zip e7be11e2eab43880e167cc62d6d8be38b1159e3359435507f27552fae9e8d864) || exit 1
		# jse_jumpbot also requires socket.ext; JSE names JoinedSenses' build (v0.2, socket 3.0.2, 32-bit, libstdc++ linked in).
		M_SOCK=$(pinned https://github.com/JoinedSenses/sm-ext-socket/releases/download/v0.2/socket.ext.so 37c8fe10b8e026efbf33f4868e854ad8ea7e995aa559d76d111240a2f2f6e6a6) || exit 1
		u=https://raw.githubusercontent.com/Serafeline/tfgungame-redux/5644108dccf1feef7ba551bc57033c65e5419c1a/addons/sourcemod
		M_GG=$(pinned "$u/plugins/tfgungame.smx" d7123ed0eb116f6077f4ec1fe2861c93858f78752f52110f03e39b7ab8e06d7e) || exit 1
		M_GG_DATA=$(pinned "$u/data/gungame-data.txt" 9fbebe275a2600292476785a46de4e759ddfcce3c38154d67857a057132e9e79) || exit 1
		M_GG_GD=$(pinned "$u/gamedata/tf2gungame.txt" 22f9b85622a3c211ba8f1cab6399375381324f7412eea6231a6204b60ec189d1) || exit 1
		M_GG_TR=$(pinned "$u/translations/tfgungame.phrases.txt" 090f0c19eb19bf1531054409e1ea27cd62fdc858c51c115687e84ce1bac68ffb) || exit 1
	fi
	# TITAN_GAMEMODES=1 on x1000, and TITAN_IDLE=1: Bowling for bowl_ maps (titantf/Bowling v1.4.17, titantf/titan#322): plugin, lane
	# positions and texts from the release's bowling-update.zip, which has no map and no sounds. The two sounds
	# have not changed since the commit below; the map comes from FastDL like any other.
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 || ${TITAN_IDLE:-0} == 1 ]]; then
		B_ZIP=$(pinned https://github.com/titantf/Bowling/releases/download/v1.4.17/bowling-update.zip 933cc42f6e38d02a23bba63f0879c52d66fc617e1e021858e9f40024c041e8e5) || exit 1
		u=https://raw.githubusercontent.com/titantf/Bowling/e7a5d0a7f88f0bd3ac3cdf375523916de24de318/sound/bowling
		B_HIT=$(pinned "$u/hit.wav" 5bebcef567a58213f89e4064404afda40016b517fa3d4f370c357c0fdced8bf8) || exit 1
		B_ROLL=$(pinned "$u/roll.wav" eef5d7396eb367aa3c560a675aa677409cd24fec218690a7fb2ac6bccaec1be9) || exit 1
	fi
	# TITAN_GAMEMODES=1 on x1000: Prop Hunt's prop names and its weapons, classes and sounds, by the plugin's author
	# (GPL-3.0, titantf/titan#1609). The prop list of each map is in this repo's data/prophunt.
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]]; then
		u=https://raw.githubusercontent.com/powerlord/sourcemod-prophunt/235b9356e3133cb4e62e5ceea3bcc0f3fca1c229/addons/sourcemod/data/prophunt
		P_NAMES=$(pinned "$u/prop_common.txt" 18d35f39f344d5d956a9ddc60b483c76745190fa92d9babe48e5794048c9990b) || exit 1
		P_CFG=$(pinned "$u/prophunt_config.cfg" a8e70eb7b8bbcc28982d829e8f9e9af15043e107c9c8c914afa74a1a90420226) || exit 1
	fi
	# TITAN_GAMEMODES=1 on x1000: Deathrun Rebalance for dr_ maps (titantf/Deathrun-Rebalance v1.0.3, release of
	# 28 Dec 2026, titantf/titan#1117): plugin, attribute limits and its cvars, all from the release zip.
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]]; then
		D_ZIP=$(pinned https://github.com/titantf/Deathrun-Rebalance/releases/download/v1.0.3/deathrun-rebalance.zip c363fba727b72f61625b66d38e0a15eaa8304a6cc18cff08836fe47730b59281) || exit 1
	fi
	# TITAN_GAMEMODES=1 on x1000: Zombie Mod (titantf/Zombie-Mod v1.0.20, release of 24 Dec 2026, titantf/titan#110):
	# plugin, class and weapon stats, gamedata and texts, all from the release zip.
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]]; then
		Z_ZIP=$(pinned https://github.com/titantf/Zombie-Mod/releases/download/v1.0.20/zombie-mod.zip 44852f438a622357b99cd354ae0ee303ed85e493a4398acf63d8371517a50a3c) || exit 1
	fi
	# TITAN_GAMEMODES=1 on x1000: the extensions Slender Fortress needs (titantf/titan#43), CBaseNPC 1.15.4.130
	# (titantf fork of TF2-DMB 1.15.4.126, 32-bit only) and CollisionHook 1.4.0.102 (voided, SourceMod 1.12 build,
	# release of 3 Dec 2026). The plugin itself is built from titantf's fork, fetched here at the commit in
	# game/server/plugins/slender/fork.env (#1737). With CBASENPC_HOLD=0
	# every server fetches CBaseNPC, for the walking pets (#1378).
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]] || [[ $CBASENPC_HOLD == 0 ]]; then
		S_NPC=$(pinned https://github.com/titantf/CBaseNPC/releases/download/1.15.4.130/cbasenpc1.15.4.130_linux.tar.gz 1ebab01c44e800902466c086f2ad82c20194416dc86e43a20a913833ace26f62) || exit 1
	fi
	if [[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]]; then
		S_CH=$(pinned https://github.com/voided/CollisionHook/releases/download/v1.4.0.102/collisionhook-1.4.0.102-sm1.12-linux.tar.gz b1db85aec6ffe8138b8fe5fec64faa039ddb76a3c23ac9df04f28f6e454d4e24) || exit 1
		bash "$G/scripts/fetch-sf2.sh" >>"$LOG" 2>&1 || { say "Slender Fortress source FAILED (see $LOG)"; exit 1; }
	fi
	addons_dances fetch
}

# default-dance and smugdance in TITAN_HUB_PLUGINS (titantf/titan#916, built by setup.sh from plugins/): the server
# needs their models and music in tf/ as well. The Titan Core pack's files, pinned in dances.sha256. fetch: root
# downloads and checks them into the vendor cache; install: tf2 copies them into tf/.
addons_dances() {
	local h=" $TITAN_HUB_PLUGINS " sum p f
	while read -r -u 3 sum p; do
		[[ -z $sum || $sum == '#'* ]] && continue
		if [[ $p == */tf2_fdd/* ]]; then [[ $h == *" default-dance "* ]] || continue; else [[ $h == *" smugdance "* ]] || continue; fi
		[[ $sum =~ ^[0-9a-f]{64}$ && $p =~ ^(models|materials|sound)/[A-Za-z0-9_./-]+$ && $p != *..* ]] \
			|| { say "dances.sha256: bad line for $p"; exit 2; }
		f=$VENDOR_CACHE/dances/$p
		if [[ $1 == install ]]; then as_tf2 mkdir -p "$TF/${p%/*}"; tf2_install "$f" "$TF/$p"; continue; fi
		echo "$sum  $f" | sha256sum -c --quiet - >/dev/null 2>&1 && continue
		mkdir -p "${f%/*}"
		curl -fsSL --retry 3 -o "$f.dl" "https://downloads.titan.tf/content/core/$p" && echo "$sum  $f.dl" | sha256sum -c --quiet - >/dev/null 2>&1 \
			|| { rm -f "$f.dl"; say "download or sha256 FAILED: $p"; exit 1; }
		mv -f "$f.dl" "$f"
	done 3<"$G/server/dances.sha256"
	if [[ $1 == fetch && -d $VENDOR_CACHE/dances ]]; then chmod -R a+rX "$VENDOR_CACHE/dances"; fi
}

addons_install() {
	local w ws p d a f s x
	# StAC watches and logs (addons/sourcemod/logs/stac), it never bans or kicks: server/cfg/stac.cfg says why.
	# SteamWorks only where the server has none; webcon stays out, nothing here serves web pages over rcon.
	a=$BUILD/stac; rm -rf "$a"; unzip -qo "$A_STAC" -d "$a"; chmod -R a+rX "$a"
	tf2_install "$a/plugins/stac.smx" "$SM/plugins/"; want+="stac.smx "
	tf2_install "$a/extensions/connect.ext.2.tf2.so" "$a/extensions/conplex.ext.so" "$a/extensions/sourcetvmanager.ext.2.tf2.so" "$SM/extensions/"
	[[ -f $SM/extensions/SteamWorks.ext.so ]] || tf2_install "$a/extensions/SteamWorks.ext.so" "$SM/extensions/"
	tf2_install "$a"/gamedata/{connect.games,conplex.games,sourcetvmanager.games,stac}.txt "$SM/gamedata/"
	tf2_install "$a/translations/stac.phrases.txt" "$SM/translations/"
	as_tf2 mkdir -p "$TF/cfg/sourcemod" # a new server has none yet (#2263)
	tf2_install "$G/server/cfg/stac.cfg" "$TF/cfg/sourcemod/"
	# Attack on Teufort (A_AOT): always loaded, it changes a normal map while the map loads and idles on mvm_.
	# Its settings are custom/mvm/cfg/aot.cfg (setup.sh installs them), without its Updater link.
	if [[ -n ${A_AOT:-} ]]; then
		a=$BUILD/aot; rm -rf "$a"; unzip -qo "$A_AOT" -d "$a"; chmod -R a+rX "$a"
		as_tf2 mkdir -p "$SM/configs/aot/maps" "$TF/scripts/population"
		tf2_install "$a/addons/sourcemod/plugins/aot.smx" "$SM/plugins/"; want+="aot.smx "
		tf2_install "$a/addons/sourcemod/gamedata/aot.games.txt" "$SM/gamedata/" # new since 1.5.7
		tf2_install "$a/addons/sourcemod/configs/aot/missions.cfg" "$SM/configs/aot/"
		tf2_install "$a"/addons/sourcemod/configs/aot/maps/*.ini "$SM/configs/aot/maps/"
		tf2_install "$a"/scripts/population/*.pop "$TF/scripts/population/"
		# What players read, by language, new since 1.5.16. Without these files everybody reads English.
		for p in "$a"/addons/sourcemod/translations/aot.phrases.txt "$a"/addons/sourcemod/translations/*/aot.phrases.txt; do
			d=$(dirname "$SM/translations/${p#"$a/addons/sourcemod/translations/"}"); as_tf2 mkdir -p "$d"; tf2_install "$p" "$d/"
		done
	fi
	# Machine Attacks weapon bans (A_MAWB): the Machine Attacks map configs load disabled/ma-weapon-bans and
	# unload_gamemodes.cfg unloads it. A copy plugin-pull already put there is newer: leave it. The old servers'
	# blockweapons_ma, which it replaces, goes.
	if [[ -n ${A_MAWB:-} ]]; then
		a=$BUILD/machine-attacks; rm -rf "$a"; mkdir -p "$a"; unzip -qo "$A_MAWB" -d "$a"; chmod -R a+rX "$a"
		as_tf2 mkdir -p "$SM/plugins/disabled"
		[[ -e $SM/plugins/disabled/ma-weapon-bans.smx ]] || tf2_install "$a/addons/sourcemod/plugins/ma-weapon-bans.smx" "$SM/plugins/disabled/"
		as_tf2 rm -f "$SM/plugins/disabled/blockweapons_ma.smx"
	fi
	# RTD (!rtd, the Pocket RTD item): rtd.smx built from the pinned source (X_RTD) by game/scripts/compile-rtd.sh,
	# perks and phrases from that source, cvars from this repo (on, no Updater). With TITAN_GAMEMODES=1 map-cfg/load_base.cfg loads
	# plugins/disabled/rtd.smx on each map; with 0 and mvm nothing would, so it also goes into plugins/.
	if [[ -n ${X_RTD:-} ]]; then
		rm -rf "$BUILD/rtd"; mkdir -p "$BUILD/rtd"; cp -R "$X_RTD/configs" "$X_RTD/translations" "$BUILD/rtd/"
		bash "$G/scripts/compile-rtd.sh" "$BUILD/sm/addons/sourcemod/scripting/spcomp64" "$BUILD/rtd/plugins/rtd.smx" >>"$LOG" 2>&1 \
			|| { say "RTD compile FAILED (see $LOG)"; exit 1; }
		chmod -R a+rX "$BUILD/rtd"
		tf2_install "$BUILD/rtd/plugins/rtd.smx" "$SM/plugins/disabled/"
		tf2_install "$BUILD/rtd/configs/rtd2_perks.default.cfg" "$SM/configs/"
		tf2_install "$BUILD"/rtd/translations/rtd2*.phrases.txt "$SM/translations/"
		tf2_install "$G/custom/hub/cfg/plugin.rtd.cfg" "$TF/cfg/sourcemod/"
		if [[ $TITAN_GAMEMODES != 1 ]]; then tf2_install "$BUILD/rtd/plugins/rtd.smx" "$SM/plugins/"; want+="rtd.smx "; fi
	fi
	# WarioWare (W_ZIP): game/custom/hub/map-cfg/minigame/warioware loads disabled/tf_econ_data and
	# disabled/warioware/AS-MicroTF2 on warioware_redux_ maps; AS-MicroTF2 loads the tf2items extension.
	if [[ -n ${W_ZIP:-} ]]; then
		w=$BUILD/warioware; rm -rf "$w"; mkdir -p "$w"   # unzip -d makes one level only
		unzip -qo "$W_ZIP" -d "$w/mtf2"; chmod -R a+rX "$w"
		ws=$w/mtf2/rel/tf/addons/sourcemod
		as_tf2 mkdir -p "$SM/plugins/disabled/warioware" "$SM/data/microtf2"
		tf2_install "$ws/plugins/AS-MicroTF2.smx" "$SM/plugins/disabled/warioware/"
		tf2_install "$ws"/data/microtf2/*.txt "$SM/data/microtf2/"
		for p in "$ws"/translations/microtf2.phrases.txt "$ws"/translations/*/microtf2.phrases.txt; do
			d=$(dirname "$SM/translations/${p#"$ws/translations/"}"); as_tf2 mkdir -p "$d"; tf2_install "$p" "$d/"
		done
		tf2_install "$G/tf/addons/sourcemod/gamedata/microtf2.txt" "$SM/gamedata/"
		tf2_install "$W_ECON" "$SM/plugins/disabled/"
		tf2_install "$W_ECON_GD" "$SM/gamedata/"
	fi
	# Freak Fortress 2 (F_NEW and the boss packs): map-cfg/freakfortress/vsh_.cfg loads it from
	# plugins/disabled/freakfortress. data/freak_fortress_2 gets the release's maps.cfg and this repo's
	# characters.cfg (the boss list), modifiers.cfg (difficulties, #4296) and empty loadout.cfg (FF2 reads it on every
	# map, #1122); never the release's loadout.cfg or weapons_*.cfg: their rebalance would stack on tf2x10's x10 one.
	# Boss configs: the release's, then this repo's over them (titan's balance). Models,
	# materials and sounds go into tf/ (FastDL has the same files). gamedata/ff2.txt is this repo's (setup.sh).
	if [[ -n ${F_NEW:-} ]]; then
		f=$BUILD/ff2; rm -rf "$f"; mkdir -p "$f"
		for a in "$F_NEW" "$F_BLITZ" "$F_SCOUT" "$F_GRAY"; do unzip -qo "$a" -d "$f"; done; chmod -R a+rX "$f"
		p=$f/New-Install-Package/addons/sourcemod; d=$SM/plugins/disabled
		as_tf2 mkdir -p "$d/freakfortress" "$d/deathrun" "$SM/configs/freak_fortress_2" "$SM/data/freak_fortress_2" "$SM/translations/ru"
		tf2_install "$p"/plugins/*.smx "$d/freakfortress/"
		tf2_install "$p/data/freak_fortress_2/maps.cfg" "$G"/tf/addons/sourcemod/data/freak_fortress_2/{characters,loadout,modifiers}.cfg "$SM/data/freak_fortress_2/"
		tf2_install "$f"/*/addons/sourcemod/configs/freak_fortress_2/*.cfg "$SM/configs/freak_fortress_2/"
		tf2_install "$G"/tf/addons/sourcemod/configs/freak_fortress_2/*.cfg "$SM/configs/freak_fortress_2/"
		tf2_install "$p/translations/ff2_rewrite.phrases.txt" "$G/tf/addons/sourcemod/translations/goomba.phrases.txt" "$SM/translations/"
		tf2_install "$p/translations/ru/ff2_rewrite.phrases.txt" "$SM/translations/ru/"
		for a in "$f"/*/; do for x in models materials sound scripts; do [[ -d $a$x ]] && as_tf2 cp -r "$a$x" "$TF/"; done; done
		# Ninja Spy's model names two eye materials that its pack lacks: they point at the eyes of TF2's Spy (#3720).
		for x in l r; do
			printf 'patch\n{\n\tinclude "materials/models/player/spy/eyeball_%s.vmt"\n}\n' "$x" >"$f/eyeball_$x.vmt"
			tf2_install -D "$f/eyeball_$x.vmt" "$TF/materials/freak_fortress_2/ninjaspy/eyeball_$x.vmt"
		done
		# x10's own configs (titantf/Freak-Fortress-x10): vsh_.cfg sets sm_tf2x10_setmod vshff2.
		tf2_install "$G"/tf/addons/sourcemod/configs/x10.{default,vshff2}.txt "$SM/configs/"
		# Built here: the bots' walking (plugins/vshbots_move.sp, deathrun's copy has the same bug) and the boss
		# abilities without slow motion (plugins/titan-ff2-abilities.sp, #3580).
		s=$BUILD/sm/addons/sourcemod/scripting
		for x in vshbots_move titan-ff2-abilities; do
			"$s/spcomp64" "$G/server/plugins/$x.sp" -i"$s/include" -i"$G/tf/addons/sourcemod/scripting/include" -E -O2 -v0 -o"$f/$x.smx" >>"$LOG" 2>&1 \
				|| { say "$x compile FAILED (see $LOG)"; exit 1; }
			tf2_install "$f/$x.smx" "$d/freakfortress/"
		done
		tf2_install "$f/vshbots_move.smx" "$d/deathrun/"
		# Deathrun's !freerun (plugins/freerun.sp, #4070): the archive's build left the traps on.
		"$s/spcomp64" "$G/server/plugins/freerun.sp" -i"$s/include" -i"$G/tf/addons/sourcemod/scripting/include" -E -O2 -v0 -o"$f/freerun.smx" >>"$LOG" 2>&1 \
			|| { say "freerun compile FAILED (see $LOG)"; exit 1; }
		tf2_install "$f/freerun.smx" "$d/deathrun/"
	fi
	# TF2 Utils (U_SMX): map-cfg/load_base.cfg, freakfortress, mannvsmann and scp load plugins/disabled/tf2utils.
	if [[ -n ${U_SMX:-} ]]; then
		tf2_install "$U_SMX" "$SM/plugins/disabled/"
		tf2_install "$U_GD" "$SM/gamedata/"
	fi
	# TITAN_GAMEMODES=mvm: the settings of the old MvM servers' vote plugins (titantf/titan#593). The
	# builds are in plugins/disabled/hub, TITAN_HUB_PLUGINS names them.
	[[ $TITAN_GAMEMODES == mvm ]] && tf2_install "$G/custom/mvm/configs/customvotes.cfg" "$SM/configs/"
	[[ $TITAN_GAMEMODES == mvm ]] && tf2_install "$G/tf/addons/sourcemod/translations/customvotes.phrases.txt" "$SM/translations/"   # it reads them on every map
	# Votes without the AFK players (#1408): built here over SourceMod's rockthevote and the archive's gamevoting.
	for p in rockthevote gamevoting; do
		[[ " $TITAN_SM_STOCK $TITAN_HUB_PLUGINS " == *" $p "* ]] || continue
		s=$BUILD/sm/addons/sourcemod/scripting
		"$s/spcomp64" "$G/server/plugins/$p.sp" -i"$s/include" -i"$G/tf/addons/sourcemod/scripting/include" -E -O2 -v0 -o"$BUILD/$p.smx" >>"$LOG" 2>&1 \
			|| { say "$p compile FAILED (see $LOG)"; exit 1; }
		tf2_install "$BUILD/$p.smx" "$SM/plugins/"; [[ $want == *" $p.smx "* ]] || want+="$p.smx "
	done
	[[ " $TITAN_HUB_PLUGINS " == *" gamevoting "* ]] && tf2_install "$G/tf/cfg/sourcemod/gamevoting.cfg" "$TF/cfg/sourcemod/"
	# VPhysics (V_TGZ) for trailgun; SourceMod loads it when trailgun asks for it.
	if [[ -n ${V_TGZ:-} ]]; then
		rm -rf "$BUILD/vphysics"; mkdir -p "$BUILD/vphysics"; tar -xzf "$V_TGZ" -C "$BUILD/vphysics"; chmod -R a+rX "$BUILD/vphysics"
		tf2_install "$BUILD/vphysics/addons/sourcemod/extensions/vphysics.ext.2.tf2.so" "$SM/extensions/"
	fi
	# The #708 game modes (M_*, titantf/titan#593). Extensions load only when a mode plugin asks for them:
	# Source Scramble for mannvsmann (ctf_), BotController for jse_jumpbot (jump_), LoadSoundScript for tfgo
	# (de_), tank.ext for Stop That Tank (pl_, plr_; its plugin stays the archive's, its gamedata is this repo's).
	# MannVsMann and Randomizer: phrases, configs and MannVsMann's plugin from the release, gamedata from this repo (setup.sh,
	# the same files). Gun Game: tfgungame-redux with its weapon list, the archive's had none. steamtools-noop:
	# chill/trade_.cfg loads it before portalmod_gun, which calls SteamTools (never installed) when a map starts.
	if [[ -n ${M_SS:-} ]]; then
		x=$BUILD/modes; rm -rf "$x"; mkdir -p "$x"/{ss,mvm,rnd,bc,lss,stt}
		tar -xzf "$M_SS" -C "$x/ss"; tar -xzf "$M_BC" -C "$x/bc"
		unzip -qo "$M_MVM" -d "$x/mvm"; unzip -qo "$M_RND" -d "$x/rnd"; unzip -qo "$M_LSS" -d "$x/lss"; unzip -qo "$M_STT" -d "$x/stt"
		chmod -R a+rX "$x"; a=addons/sourcemod
		# tank.ext moves the start of the functions it hooks and knows "get my own address" calls (get_pc_thunk) only for
		# eax to ebx. Three of its TF2 functions keep that address in edi, so it wrote eax and the server crashed in
		# PassServerEntityFilter as soon as a map script traced a hull (#3579). Two compares go from 4 to all 8 registers,
		# only in the file of the pinned release; another result gives a warning, a new release may not need it.
		stt=$x/stt/$a/extensions/tank.ext.2.tf2.so
		if echo "f8ecd61615f384e1fd9d6063e8942df6794c9579df3b215a5bec6f0ed267b96c  $stt" | sha256sum -c --status; then
			for at in 0x7cad 0x8331; do printf '\010' | dd of="$stt" bs=1 seek=$((at)) conv=notrunc status=none; done
		fi
		echo "d2602066f87d2592442fed3fcc3d44744bae90b34361b862c8869a605c95aff8  $stt" | sha256sum -c --status || say "WARNING: tank.ext is not the file #3579 corrects, Stop That Tank can crash the server"
		tf2_install "$x/ss/$a/extensions/sourcescramble.ext.so" "$x/bc/$a/extensions/botcontroller.ext.2.tf2.so" \
			"$x/lss/$a/extensions/loadsoundscript.ext.2.tf2.so" "$x/stt/$a/extensions/tank.ext.2.tf2.so" "$SM/extensions/"
		# Only where none is installed: the 13 Dec archive copy (socket 3.0.1) is on the x1000 server and loads.
		[[ -f $SM/extensions/socket.ext.so ]] || tf2_install "$M_SOCK" "$SM/extensions/"
		as_tf2 mkdir -p "$SM/plugins/disabled/mannvsmann" "$SM/plugins/disabled/randomizer" "$SM/plugins/disabled/gungame" "$SM/plugins/disabled/jump" \
			"$SM/configs/randomizer" "$SM/translations/ru" "$SM/translations/pt" "$TF/scripts/items"
		tf2_install "$x/mvm/$a/plugins/mannvsmann.smx" "$SM/plugins/disabled/mannvsmann/"
		tf2_install "$x/mvm/$a/translations/mannvsmann.phrases.txt" "$x/rnd/$a/translations/randomizer.phrases.txt" "$M_GG_TR" "$SM/translations/"
		tf2_install "$x/mvm/scripts/items/mvm_upgrades_custom.txt" "$TF/scripts/items/"
		# Randomizer is our build of the release's source: no class gets a weapon it has no pose for (plugins/randomizer, #2904).
		bash "$G/scripts/compile-randomizer.sh" "$BUILD/sm/addons/sourcemod/scripting/spcomp64" "$x/randomizer.smx" >>"$LOG" 2>&1 \
			|| { say "Randomizer compile FAILED (see $LOG)"; exit 1; }
		chmod a+r "$x/randomizer.smx"
		tf2_install "$x/randomizer.smx" "$SM/plugins/disabled/randomizer/"
		tf2_install "$x/rnd/$a"/configs/randomizer/*.cfg "$SM/configs/randomizer/"
		for p in ru pt; do tf2_install "$x/rnd/$a/translations/$p/randomizer.phrases.txt" "$SM/translations/$p/"; done
		# JSE Tracker is our build too: the archive's needs a MySQL database that no server has (plugins/jse-tracker, #3540).
		bash "$G/scripts/compile-jse-tracker.sh" "$BUILD/sm/addons/sourcemod/scripting/spcomp64" "$x/jse_tracker.smx" >>"$LOG" 2>&1 \
			|| { say "JSE Tracker compile FAILED (see $LOG)"; exit 1; }
		chmod a+r "$x/jse_tracker.smx"
		tf2_install "$x/jse_tracker.smx" "$SM/plugins/disabled/jump/"
		# jse_core makes data/jse with mode 0x775, not 0775: tf2 can't write there, no jump bot recordings (#4143). chmod repairs it.
		as_tf2 mkdir -p "$SM/data/jse"; as_tf2 chmod 755 "$SM/data/jse"; as_tf2 mkdir -p "$SM/data/jse/jumpbot/.cache"
		tf2_install "$M_GG" "$SM/plugins/disabled/gungame/"
		tf2_install "$M_GG_DATA" "$SM/data/"; tf2_install "$M_GG_GD" "$SM/gamedata/"
		s=$BUILD/sm/addons/sourcemod/scripting
		"$s/spcomp64" "$G/server/plugins/steamtools-noop.sp" -i"$s/include" -i"$G/tf/addons/sourcemod/scripting/include" -E -O2 -v0 -o"$x/steamtools-noop.smx" >>"$LOG" 2>&1 \
			|| { say "steamtools-noop compile FAILED (see $LOG)"; exit 1; }
		tf2_install "$x/steamtools-noop.smx" "$SM/plugins/disabled/"
	fi
	# Bowling (B_ZIP): map-cfg/bowling/bowl_.cfg loads disabled/bowling. Plugin, configs/bowling/maps.cfg and the
	# texts from the release, sounds into tf/sound. High scores are in the plugin's own data/sqlite/bowling.sq3.
	# An idle server has no map-cfg: the plugin is always loaded there and does nothing on other maps (#3173).
	if [[ -n ${B_ZIP:-} ]]; then
		x=$BUILD/bowling; rm -rf "$x"; mkdir -p "$x"; unzip -qo "$B_ZIP" -d "$x"; chmod -R a+rX "$x"
		as_tf2 mkdir -p "$SM/plugins/disabled" "$SM/configs/bowling" "$TF/sound/bowling"
		if [[ ${TITAN_IDLE:-0} == 1 ]]; then tf2_install "$x/addons/sourcemod/plugins/bowling.smx" "$SM/plugins/"; want+="bowling.smx "
		else tf2_install "$x/addons/sourcemod/plugins/bowling.smx" "$SM/plugins/disabled/"; fi
		tf2_install "$x/addons/sourcemod/configs/bowling/maps.cfg" "$SM/configs/bowling/"
		tf2_install "$x/addons/sourcemod/translations/bowling.phrases.txt" "$SM/translations/"
		tf2_install "$B_HIT" "$B_ROLL" "$TF/sound/bowling/"
	fi
	# Archive plugins corrected by dodgeball_maps.py, which says how: Dodgeball and Fort Wars on Workshop maps (#4086, #4096),
	# MGE's error on the map after an MGE map (#4142), Deathrun's count of runners at the round end (#4144), a Medic's revives against Freak Fortress's Blitzkrieg (#4540), its Gray Mann's bomb (#4750).
	for x in dodgeball/tf2_dodgeball fortwars/fortwars mge/mgemod deathrun/saxtonhale_saxton freakfortress/ff2r_gray_abilities freakfortress/ff2r_danmaku_abilities; do
		[[ -f $SM/plugins/disabled/$x.smx ]] || continue
		n=${x#*/}.smx
		if python3 -I "$G/server/dodgeball_maps.py" "$SM/plugins/disabled/$x.smx" "$BUILD/$n" >>"$LOG" 2>&1; then
			chmod a+r "$BUILD/$n"; tf2_install "$BUILD/$n" "$SM/plugins/disabled/${x%/*}/"
		elif [[ $? != 3 ]]; then say "WARNING: $n is not the file dodgeball_maps.py corrects (#4086, #4096, #4142, #4144, #4540, #4750)"; fi
	done
	# Prop Hunt (P_CFG): map-cfg/prophunt/ph_.cfg loads the archive's disabled/prophunt/prophunt, which turns itself off
	# on a map without data/prophunt/maps/<first two parts of the map name>.cfg (data/prophunt/README.md).
	if [[ -n ${P_CFG:-} ]]; then
		as_tf2 mkdir -p "$SM/data/prophunt/maps"
		tf2_install "$P_NAMES" "$P_CFG" "$G"/tf/addons/sourcemod/data/prophunt/*.txt "$SM/data/prophunt/"
		tf2_install "$G"/tf/addons/sourcemod/data/prophunt/maps/*.cfg "$SM/data/prophunt/maps/"
	fi
	# Deathrun Rebalance (D_ZIP): map-cfg/deathrun/dr_.cfg loads disabled/deathrun/deathrun-rebalance after tf2x1000.
	if [[ -n ${D_ZIP:-} ]]; then
		x=$BUILD/deathrun-rebalance; rm -rf "$x"; mkdir -p "$x"; unzip -qo "$D_ZIP" -d "$x"; chmod -R a+rX "$x"
		as_tf2 mkdir -p "$SM/plugins/disabled/deathrun" "$SM/configs" "$TF/cfg/sourcemod"
		tf2_install "$x/addons/sourcemod/plugins/deathrun-rebalance.smx" "$SM/plugins/disabled/deathrun/"
		tf2_install "$x/addons/sourcemod/configs/deathrun-rebalance.attributes.txt" "$SM/configs/"
		tf2_install "$x/cfg/sourcemod/plugin.deathrun-rebalance.cfg" "$TF/cfg/sourcemod/"
	fi
	# Zombie Mod (Z_ZIP): map-cfg/zombiemod loads disabled/zombiemod on the maps of its vote group. Never in plugins/:
	# there it would run in every mode. It needs TF2Attributes, which every server has.
	if [[ -n ${Z_ZIP:-} ]]; then
		x=$BUILD/zombie-mod; rm -rf "$x"; mkdir -p "$x"; unzip -qo "$Z_ZIP" -d "$x"; chmod -R a+rX "$x"
		as_tf2 mkdir -p "$SM/plugins/disabled" "$SM/configs"
		tf2_install "$x/addons/sourcemod/plugins/zombiemod.smx" "$SM/plugins/disabled/"
		tf2_install "$x/addons/sourcemod/configs/zombiemod.cfg" "$SM/configs/"
		tf2_install "$x/addons/sourcemod/gamedata/zombiemod.txt" "$SM/gamedata/"
		tf2_install "$x/addons/sourcemod/translations/zombiemod.phrases.txt" "$SM/translations/"
	fi
	# CBaseNPC (S_NPC) for Slender Fortress and the walking pets (pets_tf2, #1378), on every server once
	# CBASENPC_HOLD is 0; its gamedata/cbasenpc.txt is this repo's (setup.sh puts it on every server).
	# CBaseNPC 1.15.4.126 crashes TF2 build 11345174 (16 Dec) on the first slender_ map: it reads TheNavMesh and
	# TheNavAreas as fixed addresses inside CNavMesh::Load, and the 32-bit server_srv.so now reaches them through
	# the GOT, so it gets 0 and garbage (x1000 SIGSEGV, 21 Dec 15:10 UTC). 1.15.4.127 finds
	# them by symbol, but its memory patch for the animation event limit hit the wrong bytes of this build (x1000, 22 Dec);
	# 1.15.4.128 patches only where the limit is; .129 no longer crashes a map change when a plugin with NPCs is unloaded (#1767). Held back (CBASENPC_HOLD=1, #1289) where TITAN_CBASENPC is not 1: sf2 then refuses to load and a slender_ map plays as a plain map
	# instead of crashing, and pets fly as before.
	if [[ $CBASENPC_HOLD == 0 && -n ${S_NPC:-} ]]; then
		x=$BUILD/cbasenpc; rm -rf "$x"; mkdir -p "$x"; tar -xzf "$S_NPC" -C "$x"; chmod -R a+rX "$x"
		tf2_install "$x/addons/sourcemod/extensions/cbasenpc.ext.2.tf2.so" "$SM/extensions/"
	else
		as_tf2 rm -f "$SM/extensions/cbasenpc.ext.2.tf2.so"
	fi
	# Slender Fortress (S_CH, with CBaseNPC above; titantf/titan#43): map-cfg/slender/slender_.cfg loads
	# disabled/slender/sf2, built here from titantf's fork (game/server/plugins/slender) by game/scripts/compile-sf2.sh. SourceMod
	# loads the cbasenpc and collisionhook extensions when sf2 asks for them; their gamedata comes with them
	# (cbasenpc.txt is also this repo's copy of the same file, which setup.sh puts over it). configs/sf2 (boss
	# profiles, packs, class stats, special rounds, restricted weapons), sf2.phrases.txt and gamedata/sf2.txt are
	# this repo's.
	if [[ -n ${S_CH:-} ]]; then
		x=$BUILD/sf2; rm -rf "$x"; mkdir -p "$x"/{npc,ch}
		tar -xzf "$S_NPC" -C "$x/npc"; tar -xzf "$S_CH" -C "$x/ch"; a=addons/sourcemod
		"$G/scripts/compile-sf2.sh" "$BUILD/sm/addons/sourcemod/scripting/spcomp64" "$x/sf2.smx" >>"$LOG" 2>&1 \
			|| { say "Slender Fortress compile FAILED (see $LOG)"; exit 1; }
		chmod -R a+rX "$x"
		tf2_install "$x/ch/$a/extensions/collisionhook.ext.2.tf2.so" "$SM/extensions/"
		tf2_install "$x/npc/$a/gamedata/cbasenpc.txt" "$x/ch/$a/gamedata/collisionhook.txt" "$SM/gamedata/"
		as_tf2 mkdir -p "$SM/plugins/disabled/slender"
		tf2_install "$x/sf2.smx" "$SM/plugins/disabled/slender/"
		tf2_install "$G/tf/addons/sourcemod/translations/sf2.phrases.txt" "$SM/translations/"
		s=$G/tf/addons/sourcemod/configs/sf2
		while IFS= read -r -d '' d; do
			p=$SM/configs/sf2${d#"$s"}; as_tf2 mkdir -p "$p"
			if compgen -G "$d/*.cfg" >/dev/null; then tf2_install "$d"/*.cfg "$p/"; fi
		done < <(find "$s" -type d -print0)
		. "$G/server/setup-slender.sh"   # the boss models and own sounds on the server's disk (slender-files.txt)
	fi
	addons_dances install
	# titan's wording and colours for votes, nominate, rtv and menus (titantf/titan#682), over the stock phrase
	# files on every run. setup.sh copies SourceMod's own translations after this, only where a file is missing.
	as_tf2 mkdir -p "$SM/translations"
	tf2_install "$G"/tf/addons/sourcemod/translations/{basevotes,common,core,funvotes,mapchooser,nativevotes,nominations,rockthevote,ultimate-mapchooser}.phrases.txt "$SM/translations/"
	# The texts of titan's own plugins (titantf/titan#2055), with the language folders: a plugin stops at a text it does not find.
	local texts=$G/tf/addons/sourcemod/translations
	for p in "$texts"/titan-*.phrases.txt "$texts"/*/titan-*.phrases.txt; do
		[[ -f $p ]] || continue
		d=$(dirname "$SM/translations/${p#"$texts/"}"); as_tf2 mkdir -p "$d"; tf2_install "$p" "$d/"
	done
}
