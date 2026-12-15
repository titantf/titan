#!/usr/bin/env bash
# titan TF2 game server: install from zero, or update in place. Safe to run again at any time.
#
#   New server (Ubuntu 22.04+, as root):
#     curl -fsSL https://raw.githubusercontent.com/titantf/titan/main/game/server/setup.sh | sudo bash
#   Update an existing one (same thing, from its checkout):
#     sudo /srv/titan/src/game/server/setup.sh [--ref <branch|sha>] [--restart] [--no-restart]
#
# What it does (game/server/README.md):
#   1. packages, the tf2 user, SteamCMD and TF2 (app 232250)
#   2. this repo (sparse: game/, packages/game-contract) in /srv/titan/src at --ref (default main)
#   3. Metamod, SourceMod, REST in Pawn from game/vendor/lock.json (sha256 checked, game stopped first)
#   4. compiles titan-mapfetch and the titan plugins of TITAN_PLUGINS with the pinned compiler
#      (TITAN_MODE=x1000 adds tf2x1000 and tf2attributes and runs the 32-bit server; with
#      TITAN_GAMEMODES=1 tf2x1000 sits in plugins/disabled and loads only on the x1000/ maps;
#      TITAN_GAMEMODES=1 adds titan-mapconfigs and the old Hub's per-map game mode configs;
#      TITAN_GAMEMODES=mvm adds it with game/custom/mvm (no x1000 on Machine Attacks, cash regen);
#      TITAN_HUB_PLUGINS loads the old Hub's always-on plugins from plugins/disabled/hub)
#   5. server.cfg, mapcycle, rcon secret, SourceMod admins (from a list kept only on the VM)
#   6. the map helper (maps on demand from FastDL, disk cap) and the rotation's maps
#   7. systemd: titan-tf2 (the game), titan-mapfetch (the helper), hourly TF2 update check, log cleanup
#   8. restarts the game only when nobody is on (or --restart); otherwise says a restart is pending
#
# Per-server settings: /etc/titan/server.env (created with defaults on the first run, never
# overwritten; new keys are appended). Rotation: /etc/titan/mapcycle.txt. Admins (SteamID64, one per
# line): /srv/titan/admins/titan-admins.list. Secrets stay in /srv/titan/secrets (root, 600).
# Nothing here opens ports: the cloud firewall (Azure NSG) must allow only UDP on the game port, and
# SSH only from admin addresses. No TCP rule for the game port: RCON listens on TCP there.
#
# Production: pin the ref (TITAN_REF=<sha> or --ref <sha>, and the curl URL at that sha), so a push
# to main does not reach a game server's root shell on its next setup run.
set -euo pipefail

REPO_URL=${TITAN_REPO_URL:-https://github.com/titantf/titan.git}
REF=${TITAN_REF:-main}
RESTART=auto
while [[ $# -gt 0 ]]; do
	case "$1" in
		--ref) REF="$2"; shift 2 ;;
		--restart) RESTART=yes; shift ;;
		--no-restart) RESTART=no; shift ;;
		-h|--help) sed -n '2,25p' "${BASH_SOURCE[0]:-$0}"; exit 0 ;;
		*) echo "setup.sh: unknown option $1" >&2; exit 2 ;;
	esac
done
[[ $(id -u) -eq 0 ]] || { echo "setup.sh: run as root (sudo)" >&2; exit 2; }

T=/srv/tf2                 # tf2 user home: steamcmd/, server/
SRV=$T/server
TF=$SRV/tf
SM=$TF/addons/sourcemod
R=/srv/titan               # our files
SRC=$R/src
ENV=/etc/titan/server.env
LOG=$R/setup.log
mkdir -p "$R" /etc/titan
say() { echo "$(TZ=Asia/Singapore date '+%F %T') SGT setup: $*" | tee -a "$LOG"; }
# Write stdin to $1 (mode $2) as the tf2 user, through a temp file and mv -T: the game's folders
# belong to tf2, so root never writes, chmods or chowns through a link tf2 could have put there.
tf2_write() { sudo -u tf2 sh -c 'umask 077; t=$(mktemp "$1.XXXXXX") && cat > "$t" && chmod "$2" "$t" && mv -fT "$t" "$1"' sh "$1" "$2"; }
# Copy files into a tf2 folder, as tf2 (the sources under /srv/titan are world-readable).
tf2_install() { sudo -u tf2 install -m 644 "$@"; }
# Run a command as tf2. Every step that writes under /srv/tf2 goes through tf2_write, tf2_install or
# this: tf2 owns that tree and the game keeps running during setup, so a hijacked game process could
# swap a folder for a link at any moment. As tf2, such a link only reaches what tf2 could write anyway.
as_tf2() { sudo -u tf2 "$@"; }
# Older setup.sh versions wrote these as root. Root never chowns the game tree itself (tf2 could have
# put links or hard links in it): setup stops and prints the command for the operator to check and run.
tf2_own() {
	local d l=()
	for d in "$T/steamcmd" "$TF/addons" "$TF/cfg" "$TF/maps"; do [[ -d $d && ! -L $d ]] && l+=("$d"); done
	[[ ${#l[@]} -gt 0 && -n $(find "${l[@]}" ! -user tf2 -print -quit) ]] || return 0
	say "STOP: files not owned by tf2 under ${l[*]} (left by an older setup.sh). Check them, then run:"
	say "  chown -R tf2:tf2 ${l[*]}"
	say "and run setup.sh again."
	exit 3
}
# Second guard (root no longer writes in the game tree): stop when a folder on the way is a link, or
# when anything under tf/addons or tf/cfg is a link (a stock install has none).
no_links() {
	local d l
	for d in "$T/steamcmd" "$SRV" "$TF" "$TF/addons" "$TF/cfg" "$TF/maps"; do
		[[ -e $d || -L $d ]] || continue
		[[ "$(readlink -f -- "$d")" == "$d" ]] || { say "STOP: $d is or passes through a link; remove it, then run setup.sh again"; exit 3; }
	done
	for d in "$TF/addons" "$TF/cfg"; do
		[[ -d $d ]] || continue
		l=$(find "$d" -type l -print -quit)
		[[ -z $l ]] || { say "STOP: link found at $l; remove it, then run setup.sh again"; exit 3; }
	done
}

# Humans on the server, empty if unknown (public query: titan-server blanks rcon_password every minute)
humans() { [[ -f $R/bin/players.py ]] || return 0; python3 "$R/bin/players.py" local "$TITAN_PORT" 2>/dev/null || true; }

# ------------------------------------------------------------------ 0. run from the checkout
# Piped from curl or started from an old copy: get the repo first, then run its setup.sh.
self="$(readlink -f "${BASH_SOURCE[0]:-/dev/null}" 2>/dev/null || true)"
if [[ "${TITAN_SETUP_INNER:-}" != 1 ]]; then
	export DEBIAN_FRONTEND=noninteractive
	command -v git >/dev/null || { apt-get update -qq; apt-get install -y -qq git ca-certificates curl; }
	if [[ ! -d $SRC/.git ]]; then
		say "cloning $REPO_URL"
		git clone -q --depth 1 --filter=blob:none --sparse "$REPO_URL" "$SRC"
		git -C "$SRC" sparse-checkout set game packages/game-contract
	fi
	git -C "$SRC" sparse-checkout set game packages/game-contract
	git -C "$SRC" fetch -q --depth 1 origin "$REF"
	git -C "$SRC" checkout -q --force FETCH_HEAD
	[[ "$self" == "$SRC/game/server/setup.sh" ]] || say "running $SRC/game/server/setup.sh"
	TITAN_SETUP_INNER=1 TITAN_REF="$REF" exec bash "$SRC/game/server/setup.sh" "$@" \
		$([[ $RESTART == yes ]] && echo --restart) $([[ $RESTART == no ]] && echo --no-restart)
fi
G=$SRC/game
cd /   # tf2 steps run from here: the caller's folder may be closed to tf2 (find, vendor.sh)
COMMIT=$(git -C "$SRC" rev-parse --short=12 HEAD)
COMMIT_FULL=$(git -C "$SRC" rev-parse HEAD)   # baked into the plugins (TITAN_COMMIT, !version)
say "titan $COMMIT ($REF)"

# ------------------------------------------------------------------ settings
defaults() {
	cat <<'EOF'
# titan TF2 server settings (game/server/setup.sh). Edit, then run setup.sh again.
TITAN_HOSTNAME="titan.tf | Test Server"
TITAN_PORT=27015
TITAN_MAXPLAYERS=24
TITAN_MAP=ctf_2fort
# titan-* plugins to compile and load (game/plugins.txt names). Without a Game API key only this set
# is safe: no broken menus; titan-admin must stay out (it kicks everyone).
TITAN_PLUGINS="titan-api titan-law titan-server titan-chat titan-maps titan-seasonal titan-mvm"
# Stock SourceMod plugins to load (game/vendor/stock-plugins.json "keep", plus the map vote set).
TITAN_SM_STOCK="admin-flatfile adminmenu antiflood basebans basechat basecomm basecommands basetriggers basevotes funcommands funvotes nextmap playercommands reservedslots sounds mapchooser nominations rockthevote"
# Maps on demand (mapfetch.py): FastDL maps base, cap on downloaded maps, disk share kept free.
TITAN_FASTDL_MAPS=https://zeus.titan.tf/tf/maps/
TITAN_MAP_CAP_GB=15
TITAN_MIN_FREE_PCT=20
TITAN_MAP_MAX_MB=600
TITAN_MAP_MAX_BSP_MB=2048
TITAN_MAPFETCH_PORT=27080
# 1 = titan-lock holds sv_cheats, sv_allowupload, sv_allowdownload 0 and map server commands off
# (titan-server turns uploads, downloads and point_servercommand on). 0 only for a production server.
TITAN_LOCK=1
# Game mode: empty = plain TF2; x1000 = TF2x1000 (weapon stats x1000). x1000 runs the 32-bit server:
# its tf2attributes has no 64-bit build.
TITAN_MODE=
# 1 = the old Hub's game modes: titan-mapconfigs runs cfg/sourcemod/map-cfg/<mode>/<map prefix>.cfg
# on every map; those load the archived game mode plugins from plugins/disabled/<mode>/ (installed
# from the server archive, not from this repo). The configs also set hostname and cvars per mode.
# mvm = the MvM server: titan-mapconfigs with game/custom/mvm/map-cfg (x1000 off on Machine
# Attacks maps) and game/custom/mvm/cfg (cash regen for the comcycle hub plugin).
TITAN_GAMEMODES=0
# The old Hub's always-on plugins (fov, map vote, killstreaks...): names from plugins/disabled/hub/
# (server archive, not this repo), loaded with their configs from game/custom/hub/cfg. umc-core
# (Ultimate Mapchooser, game mode nominate) replaces mapchooser, nominations and rockthevote.
TITAN_HUB_PLUGINS=
# MvM: most human defenders (RED) on MvM maps, 6 to 10 (TF2's tf_mvm_defenders_team_size, in
# cfg/titan-mvm.cfg). TITAN_MAXPLAYERS must leave room for the robots: 10 defenders + 22 robots = 32.
TITAN_MVM_DEFENDERS=6
EOF
}
if [[ ! -f $ENV ]]; then
	defaults > "$ENV"; say "wrote $ENV with defaults"
else
	while IFS= read -r line; do
		[[ $line =~ ^(TITAN_[A-Z0-9_]+)= ]] || continue
		grep -q "^${BASH_REMATCH[1]}=" "$ENV" || { echo "$line" >> "$ENV"; say "added ${BASH_REMATCH[1]} to $ENV"; }
	done < <(defaults)
fi
chmod 644 "$ENV"
set -a; . "$ENV"; set +a
[[ $TITAN_PORT =~ ^[0-9]+$ && $TITAN_MAXPLAYERS =~ ^[0-9]+$ && $TITAN_MAP =~ ^[A-Za-z0-9_.-]+$ ]] || { say "bad TITAN_PORT/MAXPLAYERS/MAP in $ENV"; exit 2; }
TITAN_MODE=${TITAN_MODE:-}
[[ -z $TITAN_MODE || $TITAN_MODE == x1000 ]] || { say "bad TITAN_MODE in $ENV (empty or x1000)"; exit 2; }
TITAN_GAMEMODES=${TITAN_GAMEMODES:-0}
[[ $TITAN_GAMEMODES == [01] || $TITAN_GAMEMODES == mvm ]] || { say "bad TITAN_GAMEMODES in $ENV (0, 1 or mvm)"; exit 2; }
TITAN_HUB_PLUGINS=${TITAN_HUB_PLUGINS:-}
[[ $TITAN_HUB_PLUGINS =~ ^[A-Za-z0-9_.\ -]*$ ]] || { say "bad TITAN_HUB_PLUGINS in $ENV"; exit 2; }
TITAN_MVM_DEFENDERS=${TITAN_MVM_DEFENDERS:-6}
[[ $TITAN_MVM_DEFENDERS =~ ^([6-9]|10)$ ]] || { say "bad TITAN_MVM_DEFENDERS in $ENV (6 to 10)"; exit 2; }

# ------------------------------------------------------------------ 1. packages, user, TF2
export DEBIAN_FRONTEND=noninteractive
need=(lib32gcc-s1 lib32stdc++6 libcurl4-gnutls-dev:i386 libtinfo5:i386 libncurses5:i386 libsdl2-2.0-0:i386 ca-certificates curl tar jq unzip git python3 bzip2)
if ! dpkg -s "${need[@]}" >/dev/null 2>&1; then
	say "installing packages"
	dpkg --add-architecture i386
	apt-get update -qq
	apt-get install -y -qq "${need[@]}" >/dev/null
fi
id tf2 >/dev/null 2>&1 || useradd -m -d $T -s /bin/bash tf2
chown -h tf2:tf2 $T
chmod 755 "$R"   # tf2 reads the checkout, the build and the vendor cache from here
no_links
tf2_own
as_tf2 mkdir -p $T/steamcmd
if [[ ! -x $T/steamcmd/steamcmd.sh ]]; then
	curl -fsSL https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz | as_tf2 tar -xz -C $T/steamcmd
fi
if [[ ! -f $TF/steam.inf ]]; then
	say "installing TF2 (about 14 GB, 10 to 30 minutes)"
	ok=0
	for i in 1 2 3; do
		sudo -u tf2 $T/steamcmd/steamcmd.sh +force_install_dir $SRV +login anonymous +app_update 232250 validate +quit >>"$LOG" 2>&1 && ok=1 && break
		sleep 15
	done
	[[ $ok == 1 && -f $TF/steam.inf ]] || { say "TF2 install FAILED (see $LOG)"; exit 1; }
fi
sudo -u tf2 mkdir -p $T/.steam/sdk32 $T/.steam/sdk64
sudo -u tf2 ln -sf $T/steamcmd/linux32/steamclient.so $T/.steam/sdk32/steamclient.so
sudo -u tf2 ln -sf $T/steamcmd/linux64/steamclient.so $T/.steam/sdk64/steamclient.so
say "TF2 $(grep -m1 PatchVersion $TF/steam.inf | tr -dc '0-9.')"

# ------------------------------------------------------------------ 2+3. runtime
no_links
tf2_own
# root downloads and checks the archives into its own cache; tf2 installs from it (read-only for tf2)
export VENDOR_CACHE=$R/vendor-cache
bash "$G/scripts/vendor.sh" verify >>"$LOG" 2>&1 || { say "vendor download FAILED (see $LOG)"; exit 1; }
chmod -R a+rX "$VENDOR_CACHE"
# The game maps the Metamod/SourceMod .so files: change them only with it stopped (13 Dec 2026 an in-place
# rewrite crashed the 64-bit server). Stop it if nobody is on or --restart, else leave the change pending.
vendor() { as_tf2 env VENDOR_CACHE="$VENDOR_CACHE" bash "$G/scripts/vendor.sh" "$@" "$TF"; }
RUNTIME=current; [[ -d $TF/addons/sourcemod ]] && ! vendor check >>"$LOG" 2>&1 && RUNTIME=changed
if [[ $RUNTIME == changed ]] && systemctl is-active -q titan-tf2.service; then
	h=$(humans)
	if [[ $RESTART != no ]] && [[ $RESTART == yes || $h == 0 ]]; then
		systemctl stop titan-tf2.service; say "stopped titan-tf2 to update SourceMod/Metamod (${h:-unknown} players were on)"
	else
		RUNTIME=pending; say "SourceMod/Metamod update pending (--no-restart, or ${h:-unknown} players on; see $LOG): run setup.sh --restart, or again when nobody is on"
	fi
fi
[[ $RUNTIME == pending ]] || vendor install >>"$LOG" 2>&1 || { say "vendor install FAILED (see $LOG)"; exit 1; }
# Metamod loads SourceMod through this file; vendor.sh copies only the metamod binaries, not it.
printf '"Metamod Plugin"\n{\n\t"alias"\t\t"sourcemod"\n\t"file"\t\t"addons/sourcemod/bin/sourcemod_mm"\n}\n' | tf2_write "$TF/addons/metamod/sourcemod.vdf" 644
# TITAN_MODE=x1000: tf2attributes 1.7.5.1 (FlaminSarge). The release build, pinned by sha256 like
# lock.json: its source does not compile with the SourceMod 1.12 compiler. root downloads, tf2 installs.
pinned() { # url sha256 -> verified file in the vendor cache
	local f; f=$VENDOR_CACHE/x1000/$(basename "$1")
	mkdir -p "$VENDOR_CACHE/x1000"
	if ! echo "$2  $f" | sha256sum -c --quiet - >/dev/null 2>&1; then
		curl -fsSL --retry 3 -o "$f.dl" "$1" && echo "$2  $f.dl" | sha256sum -c --quiet - >/dev/null 2>&1 \
			|| { rm -f "$f.dl"; say "download or sha256 FAILED: $1" >&2; return 1; }
		mv -f "$f.dl" "$f"
	fi
	chmod -R a+rX "$VENDOR_CACHE/x1000"; echo "$f"
}
if [[ $TITAN_MODE == x1000 ]]; then
	u=https://github.com/FlaminSarge/tf2attributes/releases/download/v1.7.5.1
	X_SMX=$(pinned "$u/tf2attributes.smx" 4f0ceeaf8318c493a7430c3f8c707f5b98d6dfe931c3734262d1b2ffb88d1b4d) || exit 1
	X_GD=$(pinned "$u/tf2.attributes.txt" be6c3c62b2bda83da2c33ecde00a111572591d3386fe51e59c7f2283078dda22) || exit 1
	# RTD 2.5.5 (Phil25): rtd.smx with its perks and phrases, all from the one release zip.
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

# ------------------------------------------------------------------ 4. plugins
BUILD=$R/build
rm -rf "$BUILD.new"; mkdir -p "$BUILD.new/plugins"
bash "$G/scripts/vendor.sh" fetch compiler "$BUILD.new/sm" >>"$LOG" 2>&1
SPCOMP=$BUILD.new/sm/addons/sourcemod/scripting/spcomp64
INC=$BUILD.new/sm/addons/sourcemod/scripting/include
own=(titan-mapfetch); [[ ${TITAN_LOCK:-1} == 1 ]] && own+=(titan-lock)
[[ $TITAN_MODE == x1000 ]] && own+=(tf2x1000)
[[ $TITAN_GAMEMODES != 0 ]] && own+=(titan-mapconfigs)
for p in "${own[@]}"; do
	"$SPCOMP" "$G/server/plugins/$p.sp" -i"$INC" -i"$G/tf/addons/sourcemod/scripting/include" -E -O2 -v0 \
		-o"$BUILD.new/plugins/$p.smx" >>"$LOG" 2>&1 || { say "$p compile FAILED (see $LOG)"; exit 1; }
done
list=()
for p in $TITAN_PLUGINS; do
	[[ $p =~ ^titan-[a-z0-9-]+$ ]] || { say "bad plugin name $p"; exit 2; }
	# The key slot (below) installs the key in this same run: skip only when there is no key to install.
	if [[ $p == titan-admin ]] && ! [[ -s $R/secrets/api-token && -n ${TITAN_API_URL:-} ]]; then
		say "titan-admin needs the Game API key (it kicks every player without it): skipped"; continue
	fi
	list+=("$p.sp")
done
if [[ ${#list[@]} -gt 0 ]]; then
	SPCOMP=$SPCOMP SM_INCLUDE=$INC bash "$G/scripts/compile.sh" --out "$BUILD.new/plugins" --version "$COMMIT" --commit "$COMMIT_FULL" "${list[@]}" >>"$LOG" 2>&1 \
		|| { say "titan plugin compile FAILED (see $LOG)"; exit 1; }
fi
rm -rf "$BUILD.old"; [[ -d $BUILD ]] && mv "$BUILD" "$BUILD.old"; mv "$BUILD.new" "$BUILD"
echo "$COMMIT" > "$BUILD/COMMIT"
chmod -R a+rX "$BUILD"

# install: titan plugins + chosen stock plugins; everything else goes to plugins/disabled
no_links
as_tf2 mkdir -p "$SM/plugins/disabled" "$SM/data/sqlite" "$SM/configs/titan" "$SM/gamedata"
want=" titan-mapfetch.smx "
for f in "$BUILD"/plugins/*.smx; do
	# TITAN_GAMEMODES=1: x1000 is one game mode among the others, as on the old Hub. map-cfg/load_base.cfg
	# (exec'd by the x1000/ map configs) loads plugins/disabled/tf2x1000 and unload_gamemodes.cfg unloads
	# it on every other map. In plugins/ it would load on every map, game modes included.
	if [[ $TITAN_GAMEMODES == 1 && $(basename "$f") == tf2x1000.smx ]]; then
		as_tf2 rm -f "$SM/plugins/tf2x1000.smx"; tf2_install "$f" "$SM/plugins/disabled/"; continue
	fi
	tf2_install "$f" "$SM/plugins/"; want+="$(basename "$f") "
done
for p in $TITAN_SM_STOCK; do
	s=$BUILD/sm/addons/sourcemod/plugins/$p.smx
	[[ -f $s ]] || s=$BUILD/sm/addons/sourcemod/plugins/disabled/$p.smx   # mapchooser, nominations, rockthevote ship here
	[[ -f $s ]] && { tf2_install "$s" "$SM/plugins/"; want+="$p.smx "; } || say "stock plugin $p not in SourceMod: skipped"
done
if [[ $TITAN_MODE == x1000 ]]; then
	tf2_install "$X_SMX" "$SM/plugins/"; want+="tf2attributes.smx "
	tf2_install "$X_GD" "$SM/gamedata/"
	tf2_install "$G/tf/addons/sourcemod/configs/x1000.default.txt" "$SM/configs/"
	# RTD (!rtd, the Pocket RTD item): rtd.smx, perks and phrases from the pinned release (X_RTD), cvars
	# from this repo (on, no Updater). With TITAN_GAMEMODES=1 map-cfg/load_base.cfg loads
	# plugins/disabled/rtd.smx on each map; without it nothing would, so it also goes into plugins/.
	rm -rf "$BUILD/rtd"; unzip -qo "$X_RTD" -d "$BUILD/rtd"; chmod -R a+rX "$BUILD/rtd"
	tf2_install "$BUILD/rtd/plugins/rtd.smx" "$SM/plugins/disabled/"
	tf2_install "$BUILD/rtd/configs/rtd2_perks.default.cfg" "$SM/configs/"
	tf2_install "$BUILD"/rtd/translations/rtd2*.phrases.txt "$SM/translations/"
	tf2_install "$G/custom/hub/cfg/plugin.rtd.cfg" "$TF/cfg/sourcemod/"
	if [[ $TITAN_GAMEMODES == 0 ]]; then tf2_install "$BUILD/rtd/plugins/rtd.smx" "$SM/plugins/"; want+="rtd.smx "; fi
fi
# WarioWare (W_ZIP above): game/custom/hub/map-cfg/minigame/warioware loads disabled/tf_econ_data and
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
for p in $TITAN_HUB_PLUGINS; do
	s=$SM/plugins/disabled/hub/$p.smx
	[[ -f $s ]] && { as_tf2 cp -p "$s" "$SM/plugins/"; want+="$p.smx "; } || say "hub plugin $p not in plugins/disabled/hub: skipped"
done
# umc-core and the stock map vote both own sm_nominate and rtv: UMC wins
if [[ $want == *" umc-core.smx "* ]]; then for p in mapchooser nominations rockthevote; do want=${want/ $p.smx / }; done; fi
for f in "$SM"/plugins/*.smx; do
	[[ $want == *" $(basename "$f") "* ]] || { as_tf2 mv -f "$f" "$SM/plugins/disabled/"; say "disabled $(basename "$f")"; }
done
# A loader put in by hand is disabled above: say so, the game modes (and their RTD) stop with it.
[[ $TITAN_GAMEMODES == 0 && -f $SM/plugins/disabled/titan-mapconfigs.smx ]] \
	&& say "TITAN_GAMEMODES=0: titan-mapconfigs is off, map-cfg game modes do not load (set it to 1 in $ENV)"
# data the titan plugins read (never api.cfg / secrets.cfg: those hold the key, see the key slot below)
tf2_install "$G/tf/addons/sourcemod/gamedata/tf2.titan.txt" "$SM/gamedata/"
tf2_install "$G/tf/addons/sourcemod/configs/titan/bootstrap.default.json" "$G/tf/addons/sourcemod/configs/titan/precache.default.txt" "$SM/configs/titan/"
as_tf2 cp -rn "$BUILD/sm/addons/sourcemod/translations/." "$SM/translations/" 2>/dev/null || true
as_tf2 cp -rn "$BUILD/sm/addons/sourcemod/configs/." "$SM/configs/" 2>/dev/null || true   # stock defaults only where missing
# SourceMod's gamedata updater stays off, forced on every run: it put git7265 gamedata on the git7255 x1000
# server on 13 Dec 2026 and the teleporter detour crashed it (docs/game/VENDOR.md).
CORE=$SM/configs/core.cfg
if ! as_tf2 grep -Eq '^[[:space:]]*"DisableAutoUpdate"[[:space:]]+"yes"' "$CORE"; then
	as_tf2 grep -Eq '^[[:space:]]*"DisableAutoUpdate"' "$CORE" || { say "STOP: no DisableAutoUpdate key in $CORE"; exit 3; }
	as_tf2 sed -E 's/^([[:space:]]*"DisableAutoUpdate"[[:space:]]+)"[^"]*"/\1"yes"/' "$CORE" | tf2_write "$CORE" 644; say "SourceMod gamedata auto-update turned off in $CORE"
fi
as_tf2 cp -rn "$BUILD/sm/cfg/sourcemod" "$TF/cfg/" 2>/dev/null || true
# TITAN_GAMEMODES=1: the Hub's per-map configs (game/custom/hub/map-cfg); mvm: game/custom/mvm/map-cfg
# and its cfg/ (cash regen). map-cfg is replaced as a whole.
if [[ $TITAN_GAMEMODES != 0 ]]; then
	mc=$G/custom/hub/map-cfg
	[[ $TITAN_GAMEMODES == mvm ]] && { mc=$G/custom/mvm/map-cfg; tf2_install "$G"/custom/mvm/cfg/*.cfg "$TF/cfg/sourcemod/"; }
	as_tf2 rm -rf "$TF/cfg/sourcemod/map-cfg.new"
	as_tf2 cp -r "$mc" "$TF/cfg/sourcemod/map-cfg.new"
	as_tf2 rm -rf "$TF/cfg/sourcemod/map-cfg"
	as_tf2 mv -T "$TF/cfg/sourcemod/map-cfg.new" "$TF/cfg/sourcemod/map-cfg"
fi
# TITAN_HUB_PLUGINS: their configs, and UMC's map cycle (tf/umc_mapcycle.txt, maps grouped by mode)
if [[ -n $TITAN_HUB_PLUGINS ]]; then
	tf2_install "$G"/custom/hub/cfg/*.cfg "$TF/cfg/sourcemod/"
	tf2_install "$G/custom/hub/umc_mapcycle.txt" "$TF/"
fi
# Machine Attacks (redmyclan's MvM campaign, game/custom/mvm/README.md): its popfiles, from which titan-mvm
# picks each MvM map's mission. Its maps come from FastDL like any other.
as_tf2 mkdir -p "$TF/scripts/population"
tf2_install "$G"/custom/mvm/population/*.pop "$TF/scripts/population/"

# ------------------------------------------------------------------ 5. config, secrets, admins
S=$R/secrets
mkdir -p "$S" "$R/admins" "$R/state"; chmod 700 "$S"
umask 077
# (not tr </dev/urandom | head: tr dies of SIGPIPE and pipefail stops the script)
[[ -s $S/rcon ]] || python3 -c 'import secrets; print(secrets.token_hex(16), end="")' > "$S/rcon"
[[ -e $S/join ]] || : > "$S/join"   # empty = open server, no join password
{ echo "sv_password \"$(cat "$S/join")\""; echo "rcon_password \"$(cat "$S/rcon")\""; } | tf2_write "$TF/cfg/titan-secrets.cfg" 600
umask 022
# Game API key slot: put the server token in $S/api-token (root, 600), set TITAN_API_URL in $ENV
# and run setup.sh again (then add the titan plugins that need the key to TITAN_PLUGINS). Without
# it titan-api stays "misconfigured" and the other plugins run offline. Delete
# $SM/data/sqlite/titan_local.sq3 first unless the offline queue should go to production.
if [[ -s $S/api-token && -n ${TITAN_API_URL:-} ]]; then
	tok=$(tr -dc 'A-Za-z0-9_-' < "$S/api-token"); url=${TITAN_API_URL//\"/}
	umask 077
	printf '// Written by game/server/setup.sh from %s/api-token. Never commit.\n"TitanAPI"\n{\n\t"base_url"\t"%s"\n\t"token"\t"%s"\n\t"allow_insecure"\t"0"\n\t"timeout"\t"10"\n\t"hibernation"\t"0"\n\t"allowed_hosts"\t""\n}\n' \
		"$S" "$url" "$tok" | tf2_write "$SM/configs/titan/api.cfg" 600
	umask 022
	unset tok
	say "Game API key installed"
elif [[ -s $S/api-token ]]; then
	say "api-token present but TITAN_API_URL is not set in $ENV: key not installed"
fi
hostname_q=${TITAN_HOSTNAME//\"/}
# MvM defenders: TF2's own limits, no plugin. sm_cvar sets them even where TF2 hides them from cfgs.
tf2_write "$TF/cfg/titan-mvm.cfg" 644 <<CFG
// MvM defenders, written by game/server/setup.sh from TITAN_MVM_DEFENDERS in $ENV.
sm_cvar tf_mvm_defenders_team_size $TITAN_MVM_DEFENDERS
sm_cvar tf_mvm_max_connected_players 10
CFG
tf2_write "$TF/cfg/server.cfg" 644 <<CFG
// titan TF2 server, written by game/server/setup.sh ($COMMIT) from $ENV. Edit those, not this file.
hostname "$hostname_q"
sv_lan 0
sv_region 4
exec titan-secrets.cfg            // sv_password (empty: open server) and rcon_password
// No uploads (sprays) and no file transfer from the game server: players download from FastDL only.
sv_allowupload 0
sv_allowdownload 0
sv_downloadurl "https://zeus.titan.tf/tf/"
sv_allow_point_servercommand "disallow"
// RCON is TCP on the game port: the cloud firewall must not allow TCP there. This line only spares
// local scripts from failed-login bans; it does not limit where RCON is accepted from.
sv_rcon_whitelist_address "127.0.0.1"
sv_rcon_maxfailures 5
sv_rcon_minfailures 3
sv_rcon_minfailuretime 30
sv_rcon_banpenalty 60
sv_cheats 0
sv_pausable 0
tv_enable 0
mp_timelimit 30
mp_autoteambalance 1
titan_mapfetch_port $TITAN_MAPFETCH_PORT
exec titan-mvm.cfg               // MvM defenders (TITAN_MVM_DEFENDERS)
log on
sv_logbans 1
sv_logecho 1
sv_logfile 1
sv_log_onefile 0
CFG
if [[ ! -f /etc/titan/mapcycle.txt ]]; then
	printf '%s\n' "// titan rotation (game/server/setup.sh). One map per line; maps not on disk come from FastDL." \
		ctf_2fort cp_badlands koth_viaduct pl_upward pl_badwater koth_harvest_final cp_process_final \
		koth_orbit_final ctf_2fort_cool > /etc/titan/mapcycle.txt
fi
tf2_write "$TF/cfg/mapcycle.txt" 644 < /etc/titan/mapcycle.txt
# Join MOTD: dynamic_motd (in TITAN_HUB_PLUGINS) opens titan_dynamicmotd_url on join. Players with
# cl_disablehtmlmotd 1 get this text instead of the stock Valve map list (cfg/motd_default.txt).
tf2_write "$TF/cfg/motd.txt" 644 < "$G/tf/cfg/motd_default.txt"
tf2_write "$TF/cfg/motd_text.txt" 644 < "$G/tf/cfg/motd_default.txt"
# SourceMod admins: titan.tf staff, same group and flags as the Renown servers (all but root z and rcon m)
c=$SM/configs
{
	echo "// Written by game/server/setup.sh. Hand edits are lost."; echo 'Groups'; echo '{'
	printf '\t"titan-admins"\n\t{\n\t\t"flags"\t\t\t"abcdefghijklnopqrst"\n\t\t"immunity"\t\t"90"\n\t}\n'
	echo '}'
} | tf2_write "$c/admin_groups.cfg" 644
{
	echo "// Written by game/server/setup.sh from $R/admins/titan-admins.list. Hand edits are lost."
	if [[ -f $R/admins/titan-admins.list ]]; then
		while read -r id _; do
			[[ $id =~ ^7656119[0-9]{10}$ ]] || continue
			echo "\"[U:1:$((id - 76561197960265728))]\" \"@titan-admins\""
		done < "$R/admins/titan-admins.list"
	fi
} | tf2_write "$c/admins_simple.ini" 644
n=$(grep -c '"@titan-admins"' "$c/admins_simple.ini" || true)   # the loop ran in a subshell
say "$n titan-admins"
install -d -o tf2 -g tf2 "$R/state"   # the map helper's state: only the folder, never its contents

# ------------------------------------------------------------------ 6. tools, map helper, rotation maps
no_links
mkdir -p "$R/bin"
install -m 755 "$G/server/mapfetch.py" "$G/server/tf2-update.sh" "$G/server/rcon.py" "$G/server/players.py" "$R/bin/"
as_tf2 mkdir -p "$TF/maps"
say "fetching the rotation's maps"
sudo -u tf2 python3 "$R/bin/mapfetch.py" rotation 2>>"$LOG" | while read -r l; do say "  $l"; done || true

# ------------------------------------------------------------------ 7. systemd
# shellcheck source=game/server/setup-systemd.sh
. "$G/server/setup-systemd.sh"

# ------------------------------------------------------------------ 8. (re)start the game
if ! systemctl is-active -q titan-tf2.service; then
	systemctl start titan-tf2.service; say "started titan-tf2"
elif [[ $RESTART == no ]]; then
	say "restart skipped (--no-restart): new files load on the next start"
else
	h=$(humans); h=${h:-0}
	if [[ $RESTART == yes || $h == 0 ]]; then
		systemctl restart titan-tf2.service; say "restarted titan-tf2 ($h players were on)"
	else
		say "restart pending: $h players on. Run setup.sh --restart, or it loads on the next start"
	fi
fi
say "done: titan $COMMIT, port $TITAN_PORT, plugins: $(cd "$SM/plugins" && ls *.smx | tr '\n' ' ')"
