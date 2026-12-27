#!/bin/bash
# Makes maps/<map>.nav on a real, empty TF2 server, then plays on it with the bots of the Idle server (titantf/titan#1530).
# .github/workflows/nav-mesh.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   nav-mesh.sh "<map> [map ...]" <out dir> [mesh]     the maps come from FastDL; <out dir> gets <map>.nav and the logs
#
# With more than one map, or with "mesh", no bots play. A mesh then passes when both teams can walk from their spawn to at
# least half of it. A map that fails is named at the end, its mesh goes in the folder failed, and the other maps go on.
# The game can leave a spawn room apart from the rest of the mesh, at its door. Such a room is joined to the area right
# next to it, where nothing but doors is in between, also when the way out is a drop (titantf/titan#2367).
#
# The mesh covers what can be walked to from the first spawn point. Where the only way out of the spawn room is a teleport
# (achievement_engineer), it starts at the other end of that teleport instead: a mesh of the spawn room alone is no use.
#
# The second part runs titan-server with `titan_idle 1`, built with TITAN_LIVETEST: a bot named "AFK dummy" that does not
# count toward the quota stands in for a player who is AFK. It passes when the match fills to 8 over both teams, a bot
# leaves for a second dummy, "Titan Bot" comes and goes with the Steam bot (#1332), also when another plugin renames it as it joins (#1864), a bot that stands in for our own account as a target stays until that account trades (#1950), bots of both teams get kills (so they leave the spawn rooms) and no bot kills a dummy.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
read -ra MAPS <<<"$1"
OUT=$2 ONLY=${3:-}
((${#MAPS[@]})) || { echo "no map"; exit 2; }
for MAP in "${MAPS[@]}"; do [[ $MAP =~ ^[A-Za-z0-9_-]+$ ]] || { echo "bad map name"; exit 2; }; done
MAP=${MAPS[0]}
((${#MAPS[@]} == 1)) || ONLY=mesh
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
T=/srv/tf2 SRV=/srv/tf2/server TF=/srv/tf2/server/tf
SM=$TF/addons/sourcemod
FIFO=/run/nav-console LOG=/var/log/srcds.log
FIGHT=240  # seconds of play
say() { echo; echo "=== $*"; }
keep() { mkdir -p "$OUT"; cp "$LOG" "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; tail -n 150 "$LOG" 2>/dev/null || true; keep; exit 1; }
as_tf2() { runuser -u tf2 -- env HOME=$T "$@"; }

say "packages and TF2 (app 232250)"
export DEBIAN_FRONTEND=noninteractive
rm -rf /usr/share/dotnet /usr/local/lib/android /opt/ghc /opt/hostedtoolcache/CodeQL  # room for the game
dpkg --add-architecture i386
apt-get -o DPkg::Lock::Timeout=300 -o Acquire::Retries=3 update -qq
apt-get -o DPkg::Lock::Timeout=300 -o Acquire::Retries=3 install -y -qq lib32gcc-s1 lib32stdc++6 libcurl4-gnutls-dev:i386 libtinfo5:i386 libncurses5:i386 libsdl2-2.0-0:i386 jq unzip >/dev/null
useradd -m -d $T -s /bin/bash tf2
as_tf2 mkdir -p $T/steamcmd $T/.steam/sdk32
curl -fsSL --retry 3 https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz | as_tf2 tar -xz -C $T/steamcmd
for _ in 1 2 3; do
	as_tf2 $T/steamcmd/steamcmd.sh +force_install_dir $SRV +login anonymous +app_update 232250 +quit >/tmp/steamcmd.log 2>&1 && [[ -f $TF/steam.inf ]] && break
	sleep 15
done
[[ -f $TF/steam.inf ]] || { tail -n 30 /tmp/steamcmd.log; die "no TF2"; }
as_tf2 ln -sf $T/steamcmd/linux32/steamclient.so $T/.steam/sdk32/steamclient.so
grep PatchVersion $TF/steam.inf

send() { echo "$1" >&9; }
start() { # server.cfg lines on stdin
	{ printf 'hostname "nav mesh"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nlog on\nsv_logecho 1\nsv_logfile 0\n'; cat; } >$TF/cfg/server.cfg
	chown tf2:tf2 $TF/cfg/server.cfg
	cd $SRV
	# script gives the server a terminal, so its output reaches the log at once
	setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
	until_log 240 "started map \"$MAP\"|Log file started" || die "$MAP did not start"
	sleep 10
}
smlog() { cat $SM/logs/L*.log 2>/dev/null || true; }
until_log() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do { cat $LOG; smlog; } | grep -aE "$2" >/dev/null && return 0; sleep 2; done
	return 1
}
alive() { pgrep -x srcds_linux >/dev/null; }
mkfifo $FIFO; : >$LOG
exec 9<>$FIFO

mkdir -p $TF/scripts/vscripts
cat >$TF/scripts/vscripts/navstart.nut <<'END'
// The game starts a mesh at the first spawn point: put that one where its spawn room's teleport goes.
local spawn = Entities.FindByClassname(null, "info_player_teamspawn")
local best = 128.0, dest = null, door = null
while (spawn && (door = Entities.FindByClassname(door, "trigger_teleport")))
{
	local far = (door.GetOrigin() - spawn.GetOrigin()).Length()
	local to = Entities.FindByName(null, NetProps.GetPropString(door, "m_target"))
	if (far < best && to) { best = far; dest = to.GetOrigin() }
}
foreach (name in ["info_player_teamspawn", "info_player_start"])
{
	local first = Entities.FindByClassname(null, name)
	if (first && dest) first.SetAbsOrigin(dest)
	if (first) printl("Mesh start: " + name + " at " + first.GetOrigin())
}
END
cat >$TF/scripts/vscripts/navcheck.nut <<'END'
// Every area that can be walked to from this one, by id.
::Flood <- function(start)
{
	local seen = {}, queue = [start]
	seen[start.GetID()] <- start
	while (queue.len())
	{
		local from = queue.pop()
		for (local dir = 0; dir < 4; dir++)
		{
			local next = {}
			from.GetAdjacentAreas(dir, next)
			foreach (to in next)
			{
				if (to.GetID() in seen) continue
				seen[to.GetID()] <- to
				queue.append(to)
			}
		}
	}
	return seen
}
// The areas that spawn points stand on, by id. Team 0: of all teams. A spawn point off the mesh gives the id -1.
::SpawnAreas <- function(team)
{
	local areas = {}, spawn = null
	while (spawn = Entities.FindByClassname(spawn, "info_player_teamspawn"))
	{
		if (team && spawn.GetTeam() != team) continue
		local area = NavMesh.GetNearestNavArea(spawn.GetOrigin(), 256.0, false, false)
		if (area) areas[area.GetID()] <- area
		else areas[-1] <- null
	}
	return areas
}
// How many areas of the mesh each team can walk to from its best spawn point. In some payload race maps every spawn point
// belongs to one team until a round starts: then the other team gets the worst of all spawn points.
::MeshCheck <- function(team)
{
	local all = {}
	NavMesh.GetAllAreas(all)
	local spawns = SpawnAreas(team), own = spawns.len() > 0, result = -1
	if (!own) spawns = SpawnAreas(0)
	foreach (area in spawns)
	{
		local count = area ? Flood(area).len() : 0
		if (result < 0 || (own ? count > result : count < result)) result = count
	}
	if (result < 0) result = 0
	printl("Mesh check: team " + team + " reaches " + result + " of " + all.len() + " areas" + (own ? "" : ", the worst of all spawn points"))
}
// Only doors between two points: they open for the team that spawns there.
::Blocker <- "nothing"
::OnlyDoors <- function(from, to)
{
	local ignore = null
	for (local i = 0; i < 6; i++)
	{
		local trace = { start = from, end = to, mask = 81931, ignore = ignore } // MASK_PLAYERSOLID_BRUSHONLY
		TraceLineEx(trace)
		if (!trace.hit) return true
		if (!("enthit" in trace) || !trace.enthit) return false
		local what = trace.enthit.GetClassname()
		if (what == "prop_dynamic" && trace.enthit.GetModelName().find("door") != null) what = "func_door" // the door you see
		::Blocker <- what + " at " + trace.pos
		if (what != "func_door" && what != "func_door_rotating" && what != "func_respawnroomvisualizer") return false
		ignore = trace.enthit
		ignore.AddSolidFlags(4) // not solid: a door and the brush that moves it can fill the same place
		from = trace.pos
	}
	return false
}
::Box <- function(area)
{
	local a = area.GetCorner(0), b = area.GetCorner(2)
	return { area = area, x0 = a.x, y0 = a.y, x1 = b.x, y1 = b.y, z = area.GetCenter().z }
}
::JoinRooms <- function()
{
	local all = {}, done = {}
	NavMesh.GetAllAreas(all)
	foreach (id, area in SpawnAreas(0))
	{
		if (!area || id in done) continue
		local room = Flood(area)
		if (room.len() * 2 >= all.len()) continue
		local inside = [], x0 = 99999.0, y0 = 99999.0, x1 = -99999.0, y1 = -99999.0
		foreach (roomId, part in room)
		{
			done[roomId] <- true
			local a = Box(part)
			inside.append(a)
			if (a.x0 < x0) x0 = a.x0
			if (a.y0 < y0) y0 = a.y0
			if (a.x1 > x1) x1 = a.x1
			if (a.y1 > y1) y1 = a.y1
		}
		local reach = 80.0, near = 0, doors = 0
		foreach (other in all)
		{
			if (other.GetID() in room) continue
			local b = Box(other)
			if (b.x0 > x1 + reach || b.x1 < x0 - reach || b.y0 > y1 + reach || b.y1 < y0 - reach) continue
			foreach (a in inside)
			{
				local z = b.z - a.z
				if (z > 40 || z < -200) continue // a way out can be a drop
				// The gap on each axis. Below zero they overlap there, by that much.
				local gx = b.x0 - a.x1 > a.x0 - b.x1 ? b.x0 - a.x1 : a.x0 - b.x1
				local gy = b.y0 - a.y1 > a.y0 - b.y1 ? b.y0 - a.y1 : a.y0 - b.y1
				// "gx > gy" alone is never stored when the next thing tests it: a slip in the script language's compiler.
				local alongX = gx > gy ? true : false, gap = alongX ? gx : gy, overlap = alongX ? -gy : -gx
				if (gap < -1 || gap > reach || overlap < 20) continue
				near++
				local p, q
				if (alongX)
				{
					local y = ((a.y0 > b.y0 ? a.y0 : b.y0) + (a.y1 < b.y1 ? a.y1 : b.y1)) / 2
					local east = b.x0 >= a.x1 - 1
					p = Vector(east ? a.x1 - 8 : a.x0 + 8, y, a.z + 40)
					q = Vector(east ? b.x0 + 8 : b.x1 - 8, y, b.z + 40)
				}
				else
				{
					local x = ((a.x0 > b.x0 ? a.x0 : b.x0) + (a.x1 < b.x1 ? a.x1 : b.x1)) / 2
					local south = b.y0 >= a.y1 - 1
					p = Vector(x, south ? a.y1 - 8 : a.y0 + 8, a.z + 40)
					q = Vector(x, south ? b.y0 + 8 : b.y1 - 8, b.z + 40)
				}
				// Out through the door first, then down to the floor behind it.
				local over = Vector(q.x, q.y, p.z > q.z ? p.z : q.z)
				p.z = over.z
				if (!OnlyDoors(p, over) || !OnlyDoors(over, q)) continue
				local side = alongX ? (b.x0 >= a.x1 - 1 ? 1 : 3) : (b.y0 >= a.y1 - 1 ? 2 : 0) // north 0, east 1, south 2, west 3
				a.area.ConnectTo(b.area, side)
				if (z >= -40) b.area.ConnectTo(a.area, (side + 2) % 4) // nobody walks back up a drop
				doors++
				printl("Join: " + p + " to " + q + ", gap " + gap)
			}
		}
		if (doors) printl("Rooms joined: " + room.len() + " areas at " + area.GetCenter() + ", in " + doors + " places")
		else printl("Room apart: " + room.len() + " areas at " + area.GetCenter() + ", no way out found, " + near + " areas are near, blocked by " + Blocker)
	}
}
END
chmod -R a+rX $TF/scripts

fetch_map() {
	if [[ ! -f $TF/maps/$MAP.bsp ]]; then
		# FastDL serves game clients only, so with the game's own client name
		curl -fsSL --retry 3 -A "Half-Life 2" "https://zeus.titan.tf/tf/maps/$MAP.bsp.bz2" | bunzip2 >"$TF/maps/$MAP.bsp" || die "$MAP is not on FastDL"
		chown tf2:tf2 "$TF/maps/$MAP.bsp"
	fi
	rm -f "$TF/maps/$MAP.nav"
}
make_mesh() {
	say "make the mesh of $MAP"
	echo 'tf_bot_quota 0' | start
	send "sv_cheats 1"; send "script_execute navstart"; sleep 2; send "nav_quicksave 0"; send "nav_generate"
	end=$((SECONDS + 1500))
	while [[ ! -s $TF/maps/$MAP.nav ]] && ((SECONDS < end)); do alive || die "the server stopped while it made the mesh"; sleep 3; done
	[[ -s $TF/maps/$MAP.nav ]] || die "no mesh after 25 minutes"
	sleep 5
	ls -l "$TF/maps/$MAP.nav"; sha256sum "$TF/maps/$MAP.nav"
	grep -aiE 'nav|areas|sampl|mesh start|error' $LOG | tail -n 15 || true
}
stop() {
	send quit
	for _ in $(seq 30); do alive || break; sleep 1; done
	pkill -KILL -x srcds_linux || true
	timeout 1 cat <&9 >/dev/null || true # what a stopped server did not read must not reach the next one
}
reach() { grep -aoE "Mesh check: team $1 reaches [0-9]+ of [0-9]+" $LOG | tail -1 | grep -oE '[0-9]+ of [0-9]+' || true; }
check_mesh() { # the game loads the map again when it has saved the mesh
	local end=$((SECONDS + 120)) team got before
	while ((SECONDS < end)); do
		sleep 10
		alive || die "the server stopped after it made the mesh"
		send "sv_cheats 1"; send "script_execute navcheck"; send "script JoinRooms()"; send "script MeshCheck(2)"; send "script MeshCheck(3)"
		sleep 5
		got=$(reach 3)
		[[ -n $got && ${got##* } != 0 ]] && break
	done
	grep -aE '(Room apart|Rooms joined|Join): ' $LOG || true
	if grep -aq 'Rooms joined: ' $LOG; then
		before=$(sha256sum <"$TF/maps/$MAP.nav")
		send "nav_save"; sleep 8
		[[ $(sha256sum <"$TF/maps/$MAP.nav") != "$before" ]] || die "the joined mesh was not saved"
	fi
	for team in 2 3; do
		got=$(reach $team)
		echo "team $team walks to $got areas"
		[[ -n $got ]] || die "no answer about the mesh"
		((${got##* } >= 100)) || die "a mesh of ${got##* } areas is too small"
		((${got%% *} * 2 >= ${got##* })) || die "team $team walks to only $got areas"
	done
}

if [[ $ONLY == mesh ]]; then
	mkdir -p "$OUT"
	BAD=() ROWS=
	for MAP in "${MAPS[@]}"; do
		set +e # a map that fails must not end the loop
		(set -e; fetch_map; make_mesh; check_mesh)
		RC=$?
		set -e
		stop
		cp $LOG "$OUT/$MAP.log"
		if ((RC == 0)); then
			cp "$TF/maps/$MAP.nav" "$OUT/"
			ROWS+="| $MAP | passed | $(reach 2) | $(reach 3) | \`$(sha256sum "$OUT/$MAP.nav" | cut -d' ' -f1)\` |"$'\n'
		else
			BAD+=("$MAP")
			mkdir -p "$OUT/failed"; cp "$TF/maps/$MAP.nav" "$OUT/failed/" 2>/dev/null || true
			ROWS+="| $MAP | **failed** | $(reach 2) | $(reach 3) | |"$'\n'
		fi
		: >$LOG
	done
	rm -f "$OUT/console.log" # each map has its own
	chmod -R a+rX "$OUT"
	printf '**Navigation meshes, no bots played on them**\n\n| Map | Mesh | Areas RED walks to | Areas BLU walks to | sha256 |\n|---|---|---|---|---|\n%s' "$ROWS" >>"$GITHUB_STEP_SUMMARY"
	((${#BAD[@]} == 0)) || { echo "FAILED: ${BAD[*]}"; exit 1; }
	say "PASSED"
	exit 0
fi

fetch_map
make_mesh
mkdir -p "$OUT"; cp "$TF/maps/$MAP.nav" "$OUT/"
stop
cp $LOG "$OUT/make.log"; : >$LOG

say "titan-server with titan_idle 1"
export VENDOR_CACHE=/var/cache/titan-vendor
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64 SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include \
	bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins --define TITAN_LIVETEST --include "$ROOT/game/tests/include" titan-api.sp titan-server.sp >/tmp/compile.log 2>&1 \
	|| { tail -n 40 /tmp/compile.log; die "the plugins do not compile"; }
cp /tmp/plugins/titan-api.smx /tmp/plugins/titan-server.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
# Renames Titan Bot at its first spawn, like titan-chat did (#1864). Loaded further down, for that check only.
cat >/tmp/rename-bot.sp <<'END'
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
public void OnPluginStart() { HookEvent("player_spawn", Event_Spawn); }
public void Event_Spawn(Event event, const char[] event_name, bool silent)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	char name[MAX_NAME_LENGTH];
	if (client > 0 && IsClientInGame(client) && IsFakeClient(client) && GetClientName(client, name, sizeof(name)) && StrEqual(name, "Titan Bot"))
	{
		SetClientInfo(client, "name", "Renamed Bot");
	}
}
END
mkdir -p $SM/plugins/disabled
(cd /tmp && /tmp/sm/addons/sourcemod/scripting/spcomp64 rename-bot.sp -i/tmp/sm/addons/sourcemod/scripting/include -o$SM/plugins/disabled/rename-bot.smx) || die "rename-bot.sp does not compile"
mkdir -p $SM/logs; chown -R tf2:tf2 $TF/addons
echo 'titan_idle 1' | start
until_log 60 'Idle server on: ' || { send "sm plugins list"; sleep 3; die "titan-server did not turn the idle server on"; }

bots() { smlog | grep -aoE 'Idle bots: [0-9].*' | tail -1 | tr -d '\r'; }
wait_bots() { # seconds, text of the line
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do [[ $(bots) == *"$2"* ]] && return 0; sleep 2; done
	why
	die "wanted '$2', the last line is '$(bots)'"
}
why() { # no bots: what the bot manager works with
	local c
	say "why there are not enough bots"
	for c in tf_bot_quota tf_bot_quota_mode tf_bot_join_after_player tf_bot_auto_vacate tf_bot_offline_practice mp_teams_unbalance_limit mp_tournament tf_training_client_message tf_allow_server_hibernation sv_pausable; do send "$c"; done
	send status; sleep 3
}
# The game adds no bots while nobody at all is on, so the first dummy goes in by hand. It counts as somebody who plays.
send 'tf_bot_add 1 heavyweapons red noquota "AFK dummy"'
wait_bots 90 "8 bots (4 RED, 4 BLU)"
FULL=$(bots); echo "$FULL"

say "a second AFK player joins: a bot leaves"
humans_and_bots() { local at; at=$(stat -c %s $LOG); send status; sleep 3; tail -c +$((at + 1)) $LOG | grep -acE '^# +[0-9]+ .*BOT' || true; }
send 'tf_bot_add 1 heavyweapons blue noquota "AFK dummy 2"'
sleep 15
N=$(humans_and_bots); echo "$N in the match"
[[ $N == 8 ]] || die "$N in the match, wanted 8"
wait_bots 20 "8 bots (4 RED, 4 BLU)"

say "the Steam bot goes idle: Titan Bot joins; it goes to work: Titan Bot leaves (#1332)"
named() { local at; at=$(stat -c %s $LOG); send status; sleep 3; tail -c +$((at + 1)) $LOG | grep -acE "^# +[0-9]+ +\"${1:-Titan Bot}\" +BOT" || true; }
wait_named() { # seconds, how many, the name (Titan Bot)
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do [[ $(named "${3:-}") == "$2" ]] && return 0; sleep 2; done
	smlog | grep -a 'Idle bots: ' | tail -n 20; send status; sleep 3
	die "wanted $2 bots with the name ${3:-Titan Bot}"
}
[[ $(named) == 0 ]] || die "Titan Bot is there while the Steam bot is not idle"
send 'tf_bot_add 1 heavyweapons red noquota "AFK dummy idle"'
wait_named 40 1
sleep 10
N=$(humans_and_bots); echo "$N in the match with Titan Bot"
[[ $N == 8 && $(named) == 1 ]] || die "$N in the match with Titan Bot, wanted 8 and one Titan Bot"
send 'kick "AFK dummy idle"'
wait_named 40 0
wait_bots 30 "8 bots"

say "another plugin renames Titan Bot as it joins: no second one comes, and it still leaves (#1864)"
joins() { smlog | grep -acE 'Idle bots: .* joins' || true; }
BEFORE=$(joins)
send 'sm plugins load disabled/rename-bot'
send 'tf_bot_add 1 heavyweapons red noquota "AFK dummy idle"'
wait_named 60 1 "Renamed Bot"
sleep 75 # it was added again every 30 seconds
RENAMED=$(humans_and_bots); echo "$RENAMED in the match with the renamed bot, added $(($(joins) - BEFORE)) time"
[[ $RENAMED == 8 && $(named "Renamed Bot") == 1 && $(named) == 0 && $(joins) == $((BEFORE + 1)) ]] || die "$RENAMED in the match, wanted 8 with one renamed bot, added once"
send 'kick "AFK dummy idle"'
wait_named 40 0 "Renamed Bot"
send 'sm plugins unload disabled/rename-bot'
wait_bots 30 "8 bots"
until_log 30 'Idle bots: Steam shows .* TF2' || die "no answer about the Steam status"
smlog | grep -aE 'Idle bots: (Steam shows|.* (joins|leaves))' | tail -n 6

say "our own account is here as a target: no Titan Bot beside it, and it leaves for a trade (#1950)"
send 'tf_bot_add 1 heavyweapons blue noquota "Farm Stand-in"'
until_log 40 'Farm target: .*Farm Stand-in.* is here as a target' || die "the farm target is not known"
send 'tf_bot_add 1 heavyweapons red noquota "AFK dummy idle"'
sleep 20
TARGET=$(humans_and_bots); echo "$TARGET in the match with the target"
[[ $TARGET == 8 && $(named "Farm Stand-in") == 1 && $(named) == 0 ]] || die "$TARGET in the match, wanted 8 with the target and without Titan Bot"
send 'tf_bot_add 1 heavyweapons red noquota "AFK dummy trades"'
until_log 40 'Farm target: .*Farm Stand-in.* leaves .the account is needed for trading' || die "the target did not leave for a trade"
wait_named 20 0 "Farm Stand-in"
wait_named 60 1 # its place is free for Titan Bot again
send 'kick "AFK dummy trades"'
send 'kick "AFK dummy idle"'
wait_named 40 0
wait_bots 40 "8 bots"
smlog | grep -a 'Farm target: ' | tail -n 4

say "$FIGHT seconds of play"
AT=$(stat -c %s $LOG)
sleep $FIGHT
alive || die "the server crashed"
[[ $(humans_and_bots) == 8 ]] || die "the server does not answer, or the match is not at 8"
tail -c +$((AT + 1)) $LOG | tr -d '\r' >/tmp/play.log
KILLS=$(grep -aE '" killed "' /tmp/play.log || true)
count() { grep -cE "$1" <<<"$KILLS" || true; }
RED=$(count '^L .*<BOT><Red>" killed "') BLU=$(count '^L .*<BOT><Blue>" killed "') DUMMY=$(count '" killed "AFK dummy<')
STUCK=$(grep -acE '<BOT><(Red|Blue)>" stuck ' /tmp/play.log || true)
echo "kills: RED $RED, BLU $BLU; of the dummies: $DUMMY; bots stuck: $STUCK lines"
grep -aE '<BOT><(Red|Blue)>" stuck ' /tmp/play.log | sed -E 's/.*position "(-?[0-9]+)\.[0-9]+ (-?[0-9]+)\.[0-9]+ (-?[0-9]+).*/\1 \2 \3/' | sort | uniq -c | sort -rn | head -n 12 || true
sed -nE 's/^.*" killed "(.*)<[0-9]+><BOT>.*/\1/p' <<<"$KILLS" | sort | uniq -c | sort -rn
echo "plugin errors:"; cat $SM/logs/errors_*.log 2>/dev/null | cut -c1-200 | sort | uniq -c | sort -rn | head -n 20 || true
smlog | grep -aE 'Idle |detour' | tail -n 30 || true
AGAIN=$(smlog | grep -acE 'Idle bots: .* spawns again' || true)
# No bot stays stuck: the longest run of stuck lines of one bot with no spawn in between, in seconds.
LONGEST=$(python3 - /tmp/play.log <<'END'
import re, sys
first, last, worst = {}, {}, 0
for line in open(sys.argv[1], errors="replace"):
	when = re.search(r" - (\d+):(\d+):(\d+): ", line)
	if not when:
		continue
	now = int(when[1]) * 3600 + int(when[2]) * 60 + int(when[3])
	bot = re.search(r'"([^"]*)<\d+><BOT><(?:Red|Blue)>" stuck ', line)
	again = re.search(r"Idle bots: (.*) got nowhere ", line)
	dead = re.search(r'" killed "([^"]*)<\d+><', line)
	if again or dead:
		first.pop((again or dead)[1], None)
	elif bot and "AFK dummy" not in bot[1]:
		name = bot[1]
		if name not in first or now - last[name] > 10:
			first[name] = now
		last[name] = now
		worst = max(worst, now - first[name])
print(worst)
END
)
LATE=$(awk -v from="$(date -d "-$((FIGHT / 2)) seconds" +%H:%M:%S)" '$4 >= from' <<<"$KILLS" | grep -c . || true)
echo "kills in the last $((FIGHT / 2)) seconds: $LATE; flags brought home: $(grep -acE '<BOT><.*"flagevent" \(event "captured"' /tmp/play.log || true)"
echo "bots that spawned again: $AGAIN; longest time stuck: $LONGEST seconds"
keep
[[ $DUMMY == 0 ]] || die "bots killed the AFK dummies $DUMMY times"
! cat $SM/logs/errors_*.log 2>/dev/null | grep -aqE 'Idle bots: .*detour is missing' || die "a detour is missing"
((LATE >= 5)) || die "the bots stopped fighting: $LATE kills in the last $((FIGHT / 2)) seconds"
((LONGEST <= 45)) || die "a bot was stuck for $LONGEST seconds"
((RED >= 5 && BLU >= 5)) || die "too few kills: the bots do not reach each other"

say "PASSED"
cat >>"$GITHUB_STEP_SUMMARY" <<END
**Navigation mesh of $MAP made, and bots play on it** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r'))

| Check | Result |
|---|---|
| Match | $FULL |
| After one more AFK stand-in joined | $N in the match, so one bot left |
| Titan Bot (#1332) | joined when the Steam bot went idle, left when it went to work |
| Titan Bot, renamed as it joined (#1864) | $RENAMED in the match, no second one came, and it left |
| Our own account as a target (#1950) | $TARGET in the match with it, no Titan Bot beside it, and it left for a trade |
| Kills in $FIGHT seconds | RED $RED, BLU $BLU |
| Bots killed an AFK stand-in | $DUMMY times |
| Bots stuck | $STUCK log lines, $LONGEST seconds at most; $AGAIN spawned again |
| $MAP.nav | $(stat -c %s "$OUT/$MAP.nav") bytes, sha256 \`$(sha256sum "$OUT/$MAP.nav" | cut -d' ' -f1)\` |
END
send quit
