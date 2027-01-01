#!/bin/bash
# titan TF2 server: keep TF2 (app 232250) at Steam's current build (installed by game/server/setup.sh).
#   --boot   run before srcds starts (systemd ExecStartPre): always app_update, no validate (addons and cfg stay)
#   (none)   timer, every 5 min (titantf/titan#940): is the running build current? Steam's UpToDateCheck says so
#            (the master server's own restart request reaches titan-server through SteamWorks, never through the
#            console: players can put any text there). When it is not:
#            nobody on -> restart now (the restart runs the --boot update). Players on -> write the pending file
#            with a deadline 15 min out; titan-server warns in game (10, 5, 1 min) and restarts at the next map
#            change, when the server empties, or at the deadline. If the plugin does not, this script restarts
#            2 min after the deadline. During an MvM run the plugin waits for the end of the mission, 4 h at most,
#            so on an MvM server or an mvm_ map this script waits that long too. In a New Year show (titantf/titan#2770) the plugin
#            waits up to 20 min with players on, so this script does not restart then, nor in the 3 min after it.
#            Also: a game process over MEM_MAX restarts when nobody is on (titantf/titan#72).
set -u
T=/srv/tf2/server; S=/srv/tf2/steamcmd/steamcmd.sh; R=/srv/titan; L=$R/tf2-update.log
PORT=$(sed -n 's/^TITAN_PORT=\([0-9]*\).*/\1/p' /etc/titan/server.env 2>/dev/null); PORT=${PORT:-27015}
P=$R/tf2-update.pending   # read by titan-server (tf2update.sp): one line, the deadline in unix seconds. In $R
F=$R/tf2-update.restarted # (root's) and not $R/state (tf2's): root never writes where the game can plant a link.
WINDOW=900; GRACE=120; QUIET=2700
MVM_GRACE=14580   # TF2UPDATE_RUN_MAX (titan-server/pure.sp) + its last 1 min warning + GRACE
MEM_MAX=2000   # MB
KIND=$(sed -n 's/^TITAN_GAMEMODES="\{0,1\}\([a-z0-9]*\).*/\1/p' "${TITAN_ENV:-/etc/titan/server.env}" 2>/dev/null)
PAUSE=${TITAN_PAUSE:-/usr/local/lib/plugin-pull}   # plugin_pause.py: the minutes of the shows
X=$R/tf2-update.failed   # since when --boot does not get the build that Steam asks for (titantf/titan#3188)
G=$R/gamedata.alert   # the gamedata does not fit the TF2 update, and staff are not told yet
FAILED_AFTER=1800   # a new build can take some minutes to reach Steam's servers
# Is the installed build the current one? true, false, or anything else when Steam does not answer.
current(){ curl -fsS -m 20 "https://api.steampowered.com/ISteamApps/UpToDateCheck/v1/?appid=440&version=$(ver | tr -d '.')" | jq -r '.response.up_to_date' 2>/dev/null; }
say(){ echo "$(TZ=Asia/Singapore date '+%F %T') SGT $*" >> "$L"; }
exec 9>$R/update.lock; flock -w 900 9 || { say "lock busy"; exit 75; }
upd(){ for i in 1 2 3; do sudo -u tf2 "$S" +force_install_dir "$T" +login anonymous +app_update 232250 +quit >/dev/null 2>&1 && return 0; sleep 10; done; return 1; }
# A TF2 update can move vtable offsets, and a plugin with an old one crashes the server: name file and key in
# the log and the journal. It never stops the start (the check itself failing is a warning too).
gamedata(){
  local w rc=0
  w=$(timeout 60 python3 -I $R/bin/gamedata-check.py --quiet --like $R/src/game/tf/addons/sourcemod/gamedata \
    "$T/tf/bin/server_srv.so" "$T/tf/addons/sourcemod/gamedata" 2>&1) || rc=$?
  [ $rc -ne 0 ] && [ -z "$w" ] && w="the check did not finish"
  [ -n "$w" ] && while IFS= read -r l; do say "GAMEDATA WARNING: $l"; echo "GAMEDATA WARNING: $l" >&2; done <<< "$w"
  if [ $rc -eq 0 ]; then say "gamedata check ok"; else say "GAMEDATA WARNING: check exit $rc, plugins with a WRONG offset can crash the server"; fi
  GD_RC=$rc; GD_OUT=$w
  return 0
}
# Staff Discord alert (#940): <kind> <message> <details>. staff-alert.py sends it through our API as the titan.tf bot (#1339).
alert(){
  printf '%s\n' "${3:-}" | timeout 60 python3 -I "$R/bin/staff-alert.py" "$1" "$2" >/dev/null 2>&1 \
    || { say "staff alert failed"; return 1; }
}
ver(){ grep -m1 PatchVersion "$T/tf/steam.inf" | tr -dc '0-9.'; }
# After the update of a start: still not the current build? Players with the new one cannot join, so staff are told once
# a day from FAILED_AFTER on (#3188). The timer below starts the server again and again until the update works.
failed(){
  local up since
  up=$(current)
  [ "$up" = "true" ] && rm -f "$X" "$X.told"
  [ "$up" = "false" ] || return 0
  since=$({ tr -dc '0-9' < "$X"; } 2>/dev/null)
  [ -n "$since" ] || { since=$(date +%s); echo "$since" > "$X"; }
  say "the boot update did not bring the build that Steam asks for, still $(ver)"
  [ $(($(date +%s) - since)) -ge $FAILED_AFTER ] || return 0
  [ -z "$(find "$X.told" -mmin -1440 2>/dev/null)" ] || return 0
  alert updateFailed "$1: the TF2 update does not install. The server still runs $(ver), and players with the new version cannot join. It tries again by itself." \
    "$(tail -n 5 "$L")" && touch "$X.told"
  return 0
}
if [ "${1:-}" = "--boot" ]; then
  # A start with an update pending is the update restart: note when, so a build Steam has not handed out yet
  # does not restart a busy server again and again. Never leave the file: the plugin would restart at once.
  [ -e "$P" ] && date +%s > "$F"; rm -f "$P"
  b=$(ver); if upd; then say "boot update ok: $b -> $(ver)"; else say "boot update FAILED, starting $b"; fi
  name=$(sed -n 's/^TITAN_HOSTNAME="\{0,1\}\([^"]*\).*/\1/p' /etc/titan/server.env 2>/dev/null)
  failed "${name:-a titan server}"
  GD_RC=0; GD_OUT=""
  gamedata
  # Also when only a signature is gone (exit 0): nothing crashes, but a plugin or extension runs without it or not at all.
  # An alert that was not sent goes out at a later start.
  [ "$b" != "$(ver)" ] && touch "$G"
  if [ -z "$GD_OUT" ]; then
    rm -f "$G"
  elif [ -e "$G" ]; then
    alert gamedata "${name:-a titan server}: the gamedata does not fit TF2 $(ver). WRONG can crash the server, STALE switches something off." \
      "$GD_OUT" && rm -f "$G"
  fi
  exit 0   # no chown here: root does not write in the game tree (setup.sh gives old root files back)
fi
now=$(date +%s)
restart(){ say "$1"; rm -f "$P"; exec 9>&-; systemctl restart titan-tf2; exit 0; }   # ExecStartPre runs --boot
update(){ date +%s > "$F"; restart "$1"; }   # QUIET starts here: --boot finds no pending file any more (#6464)
# Staff keep a stopped server down with this file (HEALTH-CHECK.md): no update starts it (#5396).
[ -e "$R/health-hold" ] && ! systemctl is-active -q titan-tf2 && exit 0
# setup.sh stops the game, changes its files and starts it again: a start in between mixes old and new ones (#6459).
pgrep -f 'game/server/setup\.sh' >/dev/null && { say "setup.sh runs: no look at updates now"; exit 0; }
n=$(python3 $R/bin/players.py local "$PORT" 2>/dev/null)   # public query: titan-server blanks rcon_password
# TF2 keeps 20 to 30 MB on most map changes and never gives it back: about 900 MB after a start, 2.4 GB a day and a
# half later. The game is 32-bit and dies near 4 GB (#691), so a big one restarts while the server is empty.
mem=$(ps -eo rss=,unit=,comm= | awk '$2=="titan-tf2.service" && $3=="srcds_linux" && $1>m {m=$1} END {print int(m/1024)}')
if [ "$mem" -ge "$MEM_MAX" ] && [ "$n" = "0" ]; then
  restart "the game uses $mem MB (limit $MEM_MAX), nobody on: restarting to free it"
fi
up=$(current)
[ "$up" = "true" ] && { [ -e "$P" ] && say "up to date again ($(ver)), update cancelled"; rm -f "$P"; exit 0; }
[ "$up" = "false" ] || { say "steam check failed ($up)"; exit 0; }
why="Steam has a newer build"
if [ "$n" = "0" ] || ! systemctl is-active -q titan-tf2; then
  update "out of date ($(ver), $why), nobody on: restarting to update"
fi
# Players on, or no answer (the game can ban this machine's own address after failed rcon logins): an unknown
# count is not "nobody", so it gets the warned window too, and the plugin restarts at once if it is empty.
who="${n:-an unknown number of} players on"
last=$({ tr -dc '0-9' < "$F"; } 2>/dev/null); last=${last:-0}
if [ $((now - last)) -lt $QUIET ]; then
  say "still out of date ($(ver), $why) $(( (now - last) / 60 )) min after an update restart, $who: waiting for an empty server"
  exit 0
fi
if ! [ -s "$P" ]; then
  echo $((now + WINDOW)) > "$P.tmp" && chmod 644 "$P.tmp" && mv -f "$P.tmp" "$P"
  say "out of date ($(ver), $why), $who: players warned, restart at the next map change or by $(TZ=Asia/Singapore date -d @$((now + WINDOW)) '+%T') SGT"
  exit 0
fi
dl=$(tr -dc '0-9' < "$P"); dl=${dl:-0}
run=""
# Attack on Teufort missions run on cp_, pl_ and koth_ maps, so an MvM server waits on every map (#6457).
map=mvm_; [ "$KIND" = mvm ] || map=$(python3 $R/bin/players.py map local "$PORT" 2>/dev/null)
case "$map" in
  mvm_*) GRACE=$MVM_GRACE; run=" (during an MvM run: after the mission, 4 h later at most)" ;;
esac
# A show, or the 3 min after it in which the plugin warns and restarts. No plugin_pause.py: no show.
show(){ python3 -I -c 'import sys, time
sys.path.insert(0, sys.argv[1])
import plugin_pause as p
t = time.time()
sys.exit(0 if not p.urgent(t) and (p.until(t) or p.until(t - 180)) else 1)' "$PAUSE" 2>/dev/null; }
if [ "$now" -ge $((dl + GRACE)) ] && show; then
  say "update pending ($(ver)), $who: the restart waits for the New Year show"
  exit 0
fi
if [ "$now" -ge $((dl + GRACE)) ]; then
  update "update deadline passed ($(ver), $why), $who: restarting to update"
fi
say "update pending ($(ver)), $who: restart at the next map change or by $(TZ=Asia/Singapore date -d @"$dl" '+%T') SGT$run"
