#!/usr/bin/env bash
# titan TF2 game server: install from zero, or update in place. Safe to run again at any time.
#
#   New server (Ubuntu 22.04+, as root):
#     curl -fsSL https://raw.githubusercontent.com/titantf/titan/main/game/server/setup.sh | sudo bash
#   Update an existing one (same thing, from its checkout):
#     sudo /srv/titan/src/game/server/setup.sh [--ref <branch|sha>] [--restart] [--no-restart]
#
# What it does (details in game/server/README.md): 1. packages, the tf2 user, SteamCMD and TF2
#   (app 232250); 2. this repo (sparse) in /srv/titan/src at --ref (default main); 3. Metamod,
#   SourceMod, REST in Pawn from game/vendor/lock.json (sha256 checked, game stopped first); 4. the
#   plugins of TITAN_PLUGINS, TITAN_MODE, TITAN_GAMEMODES and TITAN_HUB_PLUGINS, pinned compiler;
#   5. server.cfg, mapcycle, rcon secret, admins; 6. the map helper and the rotation's maps;
#   7. systemd units; 8. restarts the game only when nobody is on (or --restart), else says pending.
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
tf2_install() { sudo -u tf2 install -C -m 644 "$@"; }   # -C: same content keeps its file time, so no plugin reload or StAC alarm (#995)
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
TITAN_PLUGINS="titan-api titan-law titan-modes titan-server titan-chat titan-maps titan-seasonal titan-mvm"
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
# Game mode: empty = plain TF2; x1000 = TF2x1000 (weapon stats x1000).
TITAN_MODE=
# 1 = the old Hub's game modes: titan-mapconfigs runs cfg/sourcemod/map-cfg/<mode>/<map prefix>.cfg
# on every map; those load the archived game mode plugins from plugins/disabled/<mode>/ (installed
# from the server archive, not from this repo). The configs also set hostname and cvars per mode.
# mvm = the MvM server: titan-mapconfigs with game/custom/mvm/map-cfg (x1000 off on Machine
# Attacks maps), game/custom/mvm/cfg (cash regen for the comcycle hub plugin) and the MvM votes
# (/voterestart, /wave, /ready) with nativevotes from plugins/disabled/hub.
TITAN_GAMEMODES=0
# The old Hub's always-on plugins (fov, map vote, killstreaks...): names from plugins/disabled/hub/, plugins/disabled/
# or plugins/disabled/archive/{multi-mod,aot,hub-aot,hub-dev}/ (server archive, not this repo), loaded with their configs from
# game/custom/hub/cfg. umc-core (Ultimate Mapchooser, game mode nominate) replaces mapchooser, nominations and rockthevote.
TITAN_HUB_PLUGINS=
# MvM: most human defenders (RED) on MvM maps, 6 to 10 (TF2's tf_mvm_defenders_team_size, in
# cfg/titan-mvm.cfg). TITAN_MAXPLAYERS must leave room for the robots: 10 defenders + 22 robots = 32.
TITAN_MVM_DEFENDERS=6
# MvM: 1 = the extended upgrade station on every MvM map without a list of its own (titan#1640), 0 = TF2's own list.
TITAN_MVM_EXTENDED_UPGRADES=1
# MvM: 1 = !buffs, leftover cash buys buffs for a wave (titan#2006), 0 = no such menu.
TITAN_MVM_BUFFS=1
# Steam server browser region (sv_region): 0 US East, 1 US West, 3 Europe, 4 Asia, 255 world.
TITAN_SV_REGION=4
# Where the machine runs, in the server name and the hop list (US, DE, HK: game/server/places.tsv). Empty = from Azure's location.
TITAN_PLACE=
EOF
}
if [[ ! -f $ENV ]]; then
	{ defaults; printf '%s\n' "# 1 = CBaseNPC: Slender Fortress and pets that walk. Only a new file gets this line (#1289)." TITAN_CBASENPC=1; } > "$ENV"; say "wrote $ENV with defaults"
else
	while IFS= read -r line; do
		[[ $line =~ ^(TITAN_[A-Z0-9_]+)= ]] || continue
		grep -q "^${BASH_REMATCH[1]}=" "$ENV" || { echo "$line" >> "$ENV"; say "added ${BASH_REMATCH[1]} to $ENV"; }
	done < <(defaults)
fi
chmod 644 "$ENV"; set -a; . "$ENV"; set +a
[[ $TITAN_PORT =~ ^[0-9]+$ && $TITAN_MAXPLAYERS =~ ^[0-9]+$ && $TITAN_MAP =~ ^[A-Za-z0-9_.-]+$ ]] || { say "bad TITAN_PORT/MAXPLAYERS/MAP in $ENV"; exit 2; }
TITAN_MODE=${TITAN_MODE:-}
[[ -z $TITAN_MODE || $TITAN_MODE == x1000 ]] || { say "bad TITAN_MODE in $ENV (empty or x1000)"; exit 2; }
TITAN_GAMEMODES=${TITAN_GAMEMODES:-0}
[[ $TITAN_GAMEMODES == [01] || $TITAN_GAMEMODES == mvm ]] || { say "bad TITAN_GAMEMODES in $ENV (0, 1 or mvm)"; exit 2; }
TITAN_HUB_PLUGINS=${TITAN_HUB_PLUGINS:-}
[[ $TITAN_HUB_PLUGINS =~ ^[A-Za-z0-9_.\ -]*$ ]] || { say "bad TITAN_HUB_PLUGINS in $ENV"; exit 2; }
TITAN_MVM_DEFENDERS=${TITAN_MVM_DEFENDERS:-6}
[[ $TITAN_MVM_DEFENDERS =~ ^([6-9]|10)$ ]] || { say "bad TITAN_MVM_DEFENDERS in $ENV (6 to 10)"; exit 2; }
[[ ${TITAN_SV_REGION:=4} =~ ^([0-7]|255)$ ]] || { say "bad TITAN_SV_REGION in $ENV (0 to 7 or 255)"; exit 2; }
# Empty TITAN_PLACE (#1138): Azure's instance metadata names the datacenter, places.tsv its code. Off Azure it stays empty, never an error.
[[ -n ${TITAN_PLACE:=} ]] || TITAN_PLACE=$(l=$(curl -sf --noproxy '*' -H Metadata:true --max-time 3 "http://169.254.169.254/metadata/instance/compute/location?api-version=2021-02-01&format=text" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]') && awk -F'\t' -v l="$l" 'l != "" && $1 == l { sub(/\r$/, "", $2); print $2; exit }' "$G/server/places.tsv" 2>/dev/null || true)
[[ $TITAN_PLACE =~ ^[A-Z]{2,3}$ ]] || { [[ -z $TITAN_PLACE ]] || say "bad TITAN_PLACE in $ENV (2 or 3 capital letters): left out"; TITAN_PLACE=; }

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
no_links; tf2_own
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
no_links; tf2_own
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
# Release downloads pinned by sha256 like lock.json (here and in setup-addons.sh). root downloads, tf2 installs.
# TITAN_MODE=x1000 and TITAN_IDLE=1: tf2attributes 1.7.5.1's gamedata; the plugin is built from game/server/plugins (#885).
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
if [[ $TITAN_MODE == x1000 || ${TITAN_IDLE:-0} == 1 ]]; then
	u=https://github.com/FlaminSarge/tf2attributes/releases/download/v1.7.5.1
	X_GD=$(pinned "$u/tf2.attributes.txt" be6c3c62b2bda83da2c33ecde00a111572591d3386fe51e59c7f2283078dda22) || exit 1
fi
# RTD 2.5.5 and WarioWare v6 (game/server/setup-addons.sh): downloads here, builds and installs in step 4. Default Titan content (setup-defaults.sh, #53).
# shellcheck source=game/server/setup-addons.sh
. "$G/server/setup-addons.sh"; . "$G/server/setup-defaults.sh"
addons_supply; addons_loadout; addons_hire; addons_idle; addons_hunt; addons_merchants; addons_autoplay; addons_fetch; defaults_fetch; defaults_install

# ------------------------------------------------------------------ 4. plugins
BUILD=$R/build
rm -rf "$BUILD.new"; mkdir -p "$BUILD.new/plugins"
bash "$G/scripts/vendor.sh" fetch compiler "$BUILD.new/sm" >>"$LOG" 2>&1
SPCOMP=$BUILD.new/sm/addons/sourcemod/scripting/spcomp64
INC=$BUILD.new/sm/addons/sourcemod/scripting/include
own=(titan-mapfetch titan-chattag); own+=(brofist sm_dev_cmds); [[ ${TITAN_LOCK:-1} == 1 ]] && own+=(titan-lock)
[[ $TITAN_MODE == x1000 ]] && own+=(tf2x1000 tf2attributes)   # tf2attributes 1.7.5.1, unload fix (#885)
[[ $TITAN_GAMEMODES != 0 ]] && own+=(titan-mapconfigs); [[ ${TITAN_IDLE:-0} == 1 ]] && own+=(achievement_strange tf2attributes)   # idle server only (IDLE-SERVER.md)
# MvM (titantf/titan#603): the old titan MvM votes /voterestart, /wave <n> and /ready (+ !votespeed,
# !voteskip, !voteready). They need NativeVotes, which the hub loop below installs.
[[ $TITAN_GAMEMODES == mvm ]] && own+=(mvm_restart_wave mvm_jumptowave mvm_speedmode)
# titantf/titan#593: MvM headshots, Machine Attacks subtitles, next episode (#643), talk timing (#715); !fov; x10 for vsh_ maps.
[[ $TITAN_GAMEMODES == mvm ]] && own+=(mvm_headshots translationhook titan-episodes titan-matalk titan-ma-balance)
[[ $TITAN_GAMEMODES == mvm ]] && own+=(map-downloads)   # per-map downloads of the Memes vs Machines missions (#962, setup-potato-memes.sh)
# cash: Set Cash 1.2.0 (#829, #1327), the archive has 1.1.0, which errors when a player leaves right after spawning.
# buildinghats, tf2attributes: the archive's builds error on a removed building and on unload (#885). customvotes to votemute: tag and names in chat (#1729).
for p in unrestricted_fov addcond pets_tf2 cash buildinghats tf2attributes default-dance smugdance customvotes extendmap pose preventnsfwsprays tradechat votemute engipads TF2_DrivableVehicles workshopbrowserstrip supersapper; do if [[ " $TITAN_HUB_PLUGINS " == *" $p "* && " ${own[*]} " != *" $p "* ]]; then own+=("$p"); fi; done   # engipads, TF2_DrivableVehicles: fixed for players who left (#593)
[[ $TITAN_MODE == x1000 && $TITAN_GAMEMODES == 1 ]] && own+=(tf2x10)
[[ $TITAN_GAMEMODES == 1 ]] && own+=(titan-ware sandbox-noupdater sandbox-limits qswf tpa)   # tpa: !tpa (#6106); qswf: floating dropped weapons, unload_gamemodes.cfg loads it (#3969); TF2Ware without sv_cheats (titantf/titan#636); Updater stand-in for Sandbox's /build (#970); Sandbox's prop limits (#3500)
# Amplifier (#818): x1000 maps (map-cfg/load_base.cfg), FF2, trade_ and gm_ on the hub; every MvM map.
[[ $TITAN_GAMEMODES == 1 || $TITAN_GAMEMODES == mvm ]] && own+=(Amplifier)
for p in "${own[@]}"; do
	"$SPCOMP" "$G/server/plugins/$p.sp" -i"$INC" -i"$G/tf/addons/sourcemod/scripting/include" -i"$G/server/plugins/include" -E -O2 -v0 \
		-o"$BUILD.new/plugins/$p.smx" >>"$LOG" 2>&1 || { say "$p compile FAILED (see $LOG)"; exit 1; }
done
# Ultimate Mapchooser from game/server/plugins/umc (UMC_DEBUG 0, #827), not the archive's debug builds
umc=(); for p in $TITAN_HUB_PLUGINS; do [[ $p == umc-* ]] && umc+=("$p"); done
if [[ ${#umc[@]} -gt 0 ]]; then
	bash "$G/scripts/compile-umc.sh" "$SPCOMP" "$BUILD.new/plugins" "${umc[@]}" >>"$LOG" 2>&1 || { say "UMC compile FAILED (see $LOG)"; exit 1; }
fi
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
echo "$COMMIT" > "$BUILD/COMMIT"; chmod -R a+rX "$BUILD"

# install: titan plugins + chosen stock plugins; everything else goes to plugins/disabled
no_links
as_tf2 mkdir -p "$SM/plugins/disabled" "$SM/data/sqlite" "$SM/configs/titan/modes" "$SM/gamedata/custom"
want=" titan-mapfetch.smx "
for f in "$BUILD"/plugins/*.smx; do
	# TITAN_GAMEMODES=1: x1000 is one game mode among the others, as on the old Hub. map-cfg/load_base.cfg
	# (exec'd by the x1000/ map configs) loads plugins/disabled/tf2x1000 and unload_gamemodes.cfg unloads
	# it on every other map. In plugins/ it would load on every map, game modes included.
	# tf2x10 too: freakfortress/vsh_.cfg loads it. sandbox-noupdater, sandbox-limits: sandbox/gm_.cfg. tpa: trade_, surf_, jump_, gm_.
	# Amplifier: map configs load it on both kinds of server (#818).
	if [[ $TITAN_GAMEMODES == 1 && $(basename "$f") =~ ^(tf2x10(00)?|sandbox-(noupdater|limits)|qswf|tpa)\.smx$ || $(basename "$f") == Amplifier.smx ]]; then
		as_tf2 rm -f "$SM/plugins/$(basename "$f")"; tf2_install "$f" "$SM/plugins/disabled/"; continue
	fi
	tf2_install "$f" "$SM/plugins/"; want+="$(basename "$f") "
done
for p in $TITAN_SM_STOCK; do
	s=$BUILD/sm/addons/sourcemod/plugins/$p.smx
	[[ -f $s ]] || s=$BUILD/sm/addons/sourcemod/plugins/disabled/$p.smx   # mapchooser, nominations, rockthevote ship here
	[[ -f $s ]] && { tf2_install "$s" "$SM/plugins/"; want+="$p.smx "; } || say "stock plugin $p not in SourceMod: skipped"
done; [[ -n ${X_GD:-} ]] && tf2_install "$X_GD" "$SM/gamedata/"   # tf2attributes: x1000 and idle servers
if [[ $TITAN_MODE == x1000 ]]; then
	tf2_install "$G/tf/addons/sourcemod/configs/x1000.mvm.txt" "$SM/configs/"; tf2_install "$G/tf/addons/sourcemod/configs/x1000.pvp.txt" "$SM/configs/"  # MvM (#1517), normal maps (#1924)
	# weapon-config-pull.py (titan #60) keeps this file on the Weapon-Multipliers release: its copy wins over this one.
	if [[ -f /var/lib/weapon-config-pull/installed.json && -f $SM/configs/x1000.default.txt ]]; then
		say "x1000 weapon config: follows the Weapon-Multipliers release (weapon-config-pull), repo copy not installed"
	else
		tf2_install "$G/tf/addons/sourcemod/configs/x1000.default.txt" "$SM/configs/"
	fi
fi
[[ ${TITAN_IDLE:-0} == 1 ]] && tf2_install "$G/tf/addons/sourcemod/configs/strange_config.txt" "$SM/configs/"; addons_install   # achievement_strange
# TITAN_GAMEMODES=mvm: NativeVotes for the MvM votes, the vendored build pinned in game/vendor/plugins.json.
hub=" $TITAN_HUB_PLUGINS "
[[ $TITAN_GAMEMODES == mvm && $hub != *" nativevotes "* ]] && hub+="nativevotes "
for p in $hub; do
	# built from this repo above (titan-mapconfigs, the MvM votes): the archive's older build stays out
	[[ $want == *" $p.smx "* ]] && { say "hub plugin $p: built from this repo, archive copy not used"; continue; }
	s=; for d in hub . archive/multi-mod archive/aot archive/hub-aot archive/hub-dev; do [[ -f $SM/plugins/disabled/$d/$p.smx ]] && { s=$SM/plugins/disabled/$d/$p.smx; break; }; done # old Hub first, then old Multi-Mod (#593); hub-aot/hub-dev: the MvM set on the DE/VA boxes (#1193)
	if [[ $p == nativevotes && -f $s ]]; then
		pin=$(jq -r '.plugins[] | select(.path == "nativevotes.smx") | .sha256' "$G/vendor/plugins.json")
		[[ $(as_tf2 sha256sum "$s" | cut -d' ' -f1) == "$pin" ]] \
			|| { say "hub plugin nativevotes: sha256 differs from game/vendor/plugins.json: skipped"; continue; }
	fi
	[[ -f $s ]] && { as_tf2 cp -p "$s" "$SM/plugins/"; want+="$p.smx "; } || say "hub plugin $p not in the archive's plugins/disabled: skipped"
done
# umc-core and the stock map vote both own sm_nominate and rtv: UMC wins. A plugin switched off (#329, plugins.sp) stays in disabled/, as the new build.
if [[ $want == *" umc-core.smx "* ]]; then for p in mapchooser nominations rockthevote; do want=${want/ $p.smx / }; done; fi; for p in $(as_tf2 cut -f1 "$SM/data/titan_plugins_moved.txt" 2>/dev/null || true); do want=${want/ $p / }; done
for f in "$SM"/plugins/*.smx; do
	[[ $want == *" $(basename "$f") "* ]] || { as_tf2 mv -f "$f" "$SM/plugins/disabled/"; say "disabled $(basename "$f")"; }
done
# A loader put in by hand is disabled above: say so, the game modes (and their RTD) stop with it.
[[ $TITAN_GAMEMODES == 0 && -f $SM/plugins/disabled/titan-mapconfigs.smx ]] \
	&& say "TITAN_GAMEMODES=0: titan-mapconfigs is off, map-cfg game modes do not load (set it to 1 in $ENV)"
# data the titan plugins read (never api.cfg / secrets.cfg: those hold the key, see the key slot below)
tf2_install "$G"/tf/addons/sourcemod/gamedata/*.txt "$SM/gamedata/"   # over the archive's: their old offsets crash the server
tf2_install "$G"/tf/addons/sourcemod/gamedata/custom/*.txt "$SM/gamedata/custom/"   # SourceMod reads these after its own files of that name
tf2_install "$G"/tf/addons/sourcemod/data/*.cfg "$SM/data/"; tf2_install "$G/tf/addons/sourcemod/configs/pets.cfg" "$SM/configs/"; tf2_install "$G/tf/addons/sourcemod/configs/sb_weapons.cfg" "$SM/configs/"   # projectile_replacer/_particles (hub plugins); pets_tf2 does not load without its list
tf2_install "$G/tf/addons/sourcemod/configs/titan/bootstrap.default.json" "$G/tf/addons/sourcemod/configs/titan/precache.default.txt" "$G/tf/addons/sourcemod/configs/titan/content-defaults.txt" "$SM/configs/titan/"; tf2_install "$G"/tf/addons/sourcemod/configs/titan/modes/*.ini "$SM/configs/titan/modes/"   # titan-modes
as_tf2 rm -f "$SM/configs/titan-mvm-autoupgrade.txt"   # the auto-upgrade plans are built into titan-mvm, the old file is not read (#1327)
as_tf2 cp -rn "$BUILD/sm/addons/sourcemod/translations/." "$SM/translations/" 2>/dev/null || true
as_tf2 cp -rn "$BUILD/sm/addons/sourcemod/configs/." "$SM/configs/" 2>/dev/null || true   # stock defaults only where missing
# SourceMod's gamedata updater stays off, forced on every run: it put git7265 gamedata on the git7255 x1000
# server on 13 Dec 2026 and the teleporter detour crashed it (docs/game/VENDOR.md). JITMetadata none: the game's main loop writes no /tmp/perf-<pid>.map (#2834).
CORE=$SM/configs/core.cfg
if ! as_tf2 grep -Eq '^[[:space:]]*"DisableAutoUpdate"[[:space:]]+"yes"' "$CORE"; then
	as_tf2 grep -Eq '^[[:space:]]*"DisableAutoUpdate"' "$CORE" || { say "STOP: no DisableAutoUpdate key in $CORE"; exit 3; }
	as_tf2 sed -E 's/^([[:space:]]*"DisableAutoUpdate"[[:space:]]+)"[^"]*"/\1"yes"/' "$CORE" | tf2_write "$CORE" 644; say "SourceMod gamedata auto-update turned off in $CORE"
fi; if as_tf2 grep -Eq '^[[:space:]]*"JITMetadata"[[:space:]]+"default"' "$CORE"; then as_tf2 sed -E 's/^([[:space:]]*"JITMetadata"[[:space:]]+)"[^"]*"/\1"none"/' "$CORE" | tf2_write "$CORE" 644; say "SourceMod's perf map turned off in $CORE"; fi
as_tf2 cp -rn "$BUILD/sm/cfg/sourcemod" "$TF/cfg/" 2>/dev/null || true
# TITAN_GAMEMODES=1: the Hub's per-map configs (game/custom/hub/map-cfg); mvm: game/custom/mvm/map-cfg
# and its cfg/ (cash regen), map script guards (setup-mvm-vscripts.sh, #905), subtitles, talk timing (setup-ma-talk.sh, #715), challenges (setup-mvm-challenges.sh, #934). map-cfg is replaced as a whole.
if [[ $TITAN_GAMEMODES != 0 ]]; then
	mc=$G/custom/hub/map-cfg
	[[ $TITAN_GAMEMODES == mvm ]] && { mc=$G/custom/mvm/map-cfg; tf2_install "$G"/custom/mvm/cfg/*.cfg "$TF/cfg/sourcemod/"; . "$G/server/setup-mvm-vscripts.sh"; }
	[[ $TITAN_GAMEMODES == mvm ]] && { as_tf2 mkdir -p "$SM/configs/maps_translation"; tf2_install "$G"/custom/mvm/maps_translation/*.cfg "$SM/configs/maps_translation/"; . "$G/server/setup-ma-talk.sh"; }
	[[ $TITAN_GAMEMODES == mvm ]] && . "$G/server/setup-mvm-challenges.sh"
	as_tf2 rm -rf "$TF/cfg/sourcemod/map-cfg.new"
	as_tf2 cp -r "$mc" "$TF/cfg/sourcemod/map-cfg.new"
	[[ ! -d /etc/titan/map-cfg ]] || as_tf2 cp -r /etc/titan/map-cfg "$TF/cfg/sourcemod/map-cfg.new/zz-server"   # #7057: one server's own lines, run last
	as_tf2 rm -rf "$TF/cfg/sourcemod/map-cfg"
	as_tf2 mv -T "$TF/cfg/sourcemod/map-cfg.new" "$TF/cfg/sourcemod/map-cfg"
fi
# TITAN_HUB_PLUGINS: their configs, and UMC's map cycle (tf/umc_mapcycle.txt, maps grouped by mode)
if [[ -n $TITAN_HUB_PLUGINS ]]; then
	tf2_install "$G"/custom/hub/cfg/*.cfg "$TF/cfg/sourcemod/"
	tf2_install "$G/custom/hub/umc_mapcycle.txt" "$TF/"; [[ ! -s /etc/titan/umc_mapcycle.txt ]] || tf2_write "$TF/umc_mapcycle.txt" 644 < /etc/titan/umc_mapcycle.txt   # a server with its own vote list (#7057)
fi
# Machine Attacks (game/custom/mvm/README.md): popfiles, upgrade stations (Ep7, Ep8), soundscapes. The game reads tf/custom first: a ma_pu folder there is set aside (.old).
as_tf2 mkdir -p "$TF/custom"; as_tf2 find "$TF/custom" -depth -maxdepth 3 -type d -path '*/scripts/ma_pu' -exec mv -T --backup=numbered {} {}.old \;
[[ -z $(find "$TF/custom" -maxdepth 3 -ipath '*/scripts/ma_pu' -print -quit) ]] || say "WARNING: tf/custom still has a scripts/ma_pu folder: the game reads it instead of this version's upgrade files"
. "$G/server/setup-missions.sh"   # popfiles, their scripts and lists, upgrade stations, soundscapes (#5310)
. "$G/server/setup-ma-latest.sh"   # #791: older MA versions go
[[ $TITAN_GAMEMODES == 1 || $TITAN_GAMEMODES == mvm ]] && . "$G/server/setup-amplifier.sh"   # #1345: the Amplifier model where Amplifier runs
. "$G/server/setup-golden.sh"; . "$G/server/setup-taunts.sh"; . "$G/server/setup-fox-tail.sh"   # #1346: the Golden skin's statue class models; #1696: the custom taunts; #368: the Fox Tail (titan-cosmetics)

# ------------------------------------------------------------------ 5. config, secrets, admins
S=$R/secrets; mkdir -p "$S" "$R/admins" "$R/state"; chmod 700 "$S"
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
. "$G/server/setup-mvm-cfg.sh"   # cfg/titan-mvm.cfg: defenders, extended upgrades (#1640)
ma_name=${hostname_q%% |*}; [[ -z $TITAN_PLACE || $ma_name != titan.tf* ]] || ma_name="titan.tf $TITAN_PLACE"   # the place is the name's region part (#1138)
printf 'hostname "%s | Machine Attacks"\n' "$ma_name" | tf2_write "$TF/cfg/titan-ma-hostname.cfg" 644 # #929, mvm/map-cfg
tf2_write "$TF/cfg/server.cfg" 644 <<CFG
// titan TF2 server, written by game/server/setup.sh ($COMMIT) from $ENV. Edit those, not this file.
hostname "$hostname_q"
$([[ -z $TITAN_PLACE ]] || echo "titan_place \"$TITAN_PLACE\"          // TITAN_PLACE: titan-server puts it in the name")
sv_lan 0
sv_region $TITAN_SV_REGION
exec titan-secrets.cfg            // sv_password (empty: open server) and rcon_password
// No uploads (sprays) and no file transfer from the game server: players download from FastDL only.
sv_allowupload 0
sv_allowdownload 0
sv_downloadurl "https://fastdl.titan.tf/tf/"
sv_allow_point_servercommand "disallow"
// RCON is TCP on the game port: the cloud firewall must not allow TCP there. This line only spares
// this machine's own address from failed-login bans (a ban also stops players.py); it does not limit where RCON is accepted from.
sv_rcon_whitelist_address "$(python3 "$G/server/players.py" address 2>/dev/null || echo 127.0.0.1)"
sv_rcon_maxfailures 5
sv_rcon_minfailures 3
sv_rcon_minfailuretime 30
sv_rcon_banpenalty 60
sv_cheats 0
sv_pausable 0
tv_enable 0
mp_timelimit 30; mp_autoteambalance 1; mp_bonusroundtime 5   // the wait after a round, the lowest TF2 takes (#7064); MvM has its own
titan_idle ${TITAN_IDLE:-0}; titan_idle_target "${TITAN_IDLE_TARGET:-}" // TITAN_IDLE=1: idle server, TITAN_IDLE_TARGET: SteamID64 of its farm target (IDLE-SERVER.md)
titan_mapfetch_port $TITAN_MAPFETCH_PORT$([[ ${TITAN_IDLE:-0} != 1 ]] || echo '; bowling_shared 1   // the pins join only for a match (IDLE-SERVER.md)')
exec titan-mvm.cfg               // MvM defenders and upgrades (TITAN_MVM_*)
titan_weather_snow ${TITAN_SNOWFLAKES:-0}; titan_weather_snowfall ${TITAN_SNOWFALL:-0} // TITAN_SNOWFALL=1 (2: MvM maps too), TITAN_SNOWFLAKES=1 for bigger flakes with it (titan#1326)
sv_logfilename_format "l%m%d_%H%M%S_"; log on   // the time in the name: no search through the day's files at each map change (#2466)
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
# SourceMod admins (titan.tf staff, written from titan-admins.list): setup-admins.sh
# shellcheck source=game/server/setup-admins.sh
. "$G/server/setup-admins.sh"
install -d -o tf2 -g tf2 "$R/state"   # the map helper's state: only the folder, never its contents

# ------------------------------------------------------------------ 6. tools, map helper, rotation maps
no_links; mkdir -p "$R/bin"
install -m 755 "$G/server/mapfetch.py" "$G/server/mapcheck.py" "$G/server/mapguard.py" "$G/server/gamedata-check.py" "$G/server/tf2-update.sh" "$G/server/rcon.py" "$G/server/players.py" "$G/server/boot-map.sh" "$G/server/stac-watch.py" "$G/server/staff-alert.py" "$R/bin/"; . "$G/server/setup-crash.sh"   # crash uploads (#1093)
as_tf2 mkdir -p "$TF/maps"
say "fetching the rotation's maps, then the map guard: maps without a FastDL copy leave the lists (#724)"
{ sudo -u tf2 python3 "$R/bin/mapfetch.py" rotation; sudo -u tf2 python3 "$R/bin/mapguard.py" --apply --quick 2>&1 >/dev/null; } 2>>"$LOG" | while read -r l; do say "  $l"; done || true
bash "$G/server/server-archive.sh" check 2>>"$LOG" | while read -r l; do say "$l (game/server/NEW-SERVER.md)"; done || true

# ------------------------------------------------------------------ 7. systemd
# shellcheck source=game/server/setup-systemd.sh
. "$G/server/setup-systemd.sh"

# ------------------------------------------------------------------ 8. (re)start the game
if ! systemctl is-active -q titan-tf2.service; then
	if [[ -e $R/health-hold ]]; then say "titan-tf2 stays stopped: staff hold it down ($R/health-hold, #6460)"
	else systemctl start titan-tf2.service; say "started titan-tf2"; fi
elif [[ $RESTART == no ]]; then
	say "restart skipped (--no-restart): new files load on the next start"
else
	h=$(humans)   # empty when the game does not answer: that is not "nobody on"
	if [[ $RESTART == yes || $h == 0 ]]; then
		systemctl restart titan-tf2.service; say "restarted titan-tf2 (${h:-unknown} players were on)"
	else
		say "restart pending: ${h:-unknown} players on. Run setup.sh --restart, or it loads on the next start"
	fi
fi
say "done: titan $COMMIT, port $TITAN_PORT, place ${TITAN_PLACE:-none}, plugins: $(cd "$SM/plugins" && ls *.smx | tr '\n' ' ')"
